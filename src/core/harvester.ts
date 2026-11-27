// src/core/harvester.ts

import api, { APIResponse, route } from '@forge/api';
import {
  ConfluencePageEvidence,
  ConfluenceSpaceSummary,
  DocumentCategory,
  FailLoudError,
  HarvestedWorkspaceContext,
  JiraCreatableIssueType,
  JiraIssueEvidence,
  JiraProjectMetrics,
  JiraProjectSummary,
} from '../types/decisionReport';
import { stripConfluenceMarkupToNormalizedText } from './contradictions';

/**
 * Pillar 1A — Real Atlassian Context Harvester.
 *
 * Uses `@forge/api` (`api.asUser().requestJira` and `api.asUser().requestConfluence`) so every
 * query strictly honors the authenticated user's permissions on the target Atlassian Cloud site.
 *
 * Zero-Camouflage Charter Law 1:
 * - Zero mock/dummy fallbacks.
 * - Non-2xx HTTP responses immediately throw FailLoudError with HTTP code, endpoint, and remediation hint.
 * - All Jira/Confluence artifact URLs resolve strictly to the tenant Cloud site (`<siteUrl>/browse/<KEY>`),
 *   never exposing internal Forge proxy URLs (`api.atlassian.com`).
 */

interface RawJiraServerInfoResponse {
  readonly baseUrl?: string;
}

interface RawJiraProjectSearchResponse {
  readonly values?: ReadonlyArray<{
    readonly id?: string;
    readonly key?: string;
    readonly name?: string;
    readonly projectTypeKey?: string;
  }>;
}

interface RawJiraCreateMetaResponse {
  readonly issueTypes?: ReadonlyArray<{
    readonly id?: string;
    readonly name?: string;
    readonly description?: string;
    readonly subtask?: boolean;
  }>;
  readonly values?: ReadonlyArray<{
    readonly id?: string;
    readonly name?: string;
    readonly description?: string;
    readonly subtask?: boolean;
  }>;
}

interface RawJiraJqlSearchResponse {
  readonly issues?: ReadonlyArray<{
    readonly id?: string;
    readonly key?: string;
    readonly self?: string;
    readonly fields?: {
      readonly summary?: string;
      readonly description?: unknown;
      readonly updated?: string;
      readonly labels?: readonly string[];
      readonly status?: {
        readonly name?: string;
        readonly statusCategory?: {
          readonly key?: string;
        };
      };
      readonly priority?: {
        readonly name?: string;
      };
      readonly issuetype?: {
        readonly name?: string;
      };
    };
  }>;
}

interface RawConfluenceSpacesResponse {
  readonly results?: ReadonlyArray<{
    readonly id?: string | number;
    readonly key?: string;
    readonly name?: string;
    readonly type?: string;
    readonly status?: string;
  }>;
}

interface RawConfluenceSpaceSingle {
  readonly id?: string | number;
  readonly key?: string;
  readonly name?: string;
  readonly _links?: {
    readonly base?: string;
    readonly webui?: string;
  };
}

interface RawConfluencePageItem {
  readonly id?: string | number;
  readonly spaceId?: string | number;
  readonly title?: string;
  readonly createdAt?: string;
  readonly version?: {
    readonly number?: number;
    readonly createdAt?: string;
  };
  readonly body?: {
    readonly storage?: {
      readonly value?: string;
    };
  };
  readonly _links?: {
    readonly webui?: string;
    readonly base?: string;
  };
}

interface RawConfluencePagesResponse {
  readonly results?: ReadonlyArray<RawConfluencePageItem>;
  readonly _links?: {
    readonly base?: string;
  };
}

const HARD_BLOCKER_PRIORITIES = new Set(['highest', 'blocker', 'critical']);
const HIGH_BUG_PRIORITIES = new Set(['highest', 'blocker', 'critical', 'high']);
const BLOCKER_LABEL_SIGNALS = new Set([
  'blocker',
  'p1',
  'p1-critical',
  'release-blocker',
  'security-blocker',
  'privacy-blocker',
  'safety-blocker',
]);

/**
 * Sanitizes an Atlassian Cloud tenant site URL, stripping trailing `/wiki` or `/`
 * and explicitly rejecting internal Forge OAuth gateway URLs (`api.atlassian.com`).
 */
export function sanitizeTenantSiteUrl(candidate?: string): string {
  if (!candidate) {
    return '';
  }
  const cleaned = candidate
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/wiki$/i, '');

  if (!/^https:\/\/[a-zA-Z0-9.-]+$/i.test(cleaned)) {
    return '';
  }
  if (cleaned.toLowerCase().includes('api.atlassian.com')) {
    return '';
  }
  return cleaned;
}

/**
 * Resolves the canonical Atlassian Cloud site URL (e.g. `https://one-atlas-ltjk.atlassian.net`)
 * from Forge invocation context or Jira `/rest/api/3/serverInfo`.
 */
export async function resolveTenantSiteBaseUrl(hintedSiteUrl?: string): Promise<string> {
  const fromHint = sanitizeTenantSiteUrl(hintedSiteUrl);
  if (fromHint) {
    return fromHint;
  }

  const response = await api.asUser().requestJira(route`/rest/api/3/serverInfo`, {
    headers: { Accept: 'application/json' },
  });

  if (response.ok) {
    const info = (await response.json()) as RawJiraServerInfoResponse;
    const fromServer = sanitizeTenantSiteUrl(info.baseUrl);
    if (fromServer) {
      return fromServer;
    }
  }

  return '';
}

export function formatJiraBrowseUrl(siteBaseUrl: string, issueKey: string): string {
  const cleanSite = sanitizeTenantSiteUrl(siteBaseUrl);
  return cleanSite ? `${cleanSite}/browse/${issueKey}` : `/browse/${issueKey}`;
}

/**
 * Identifies Jira issues generated by App Decision Report's Human-in-the-Loop Remediation Loop
 * (`adr-remediation` label or `[ADR ` summary prefix) so they can be tracked transparently
 * without self-referentially inflating product blocker or defect counts.
 */
export function isAdrRemediationIssue(summary: string, labels: readonly string[]): boolean {
  const hasRemediationLabel = labels.some(
    (label) => label.trim().toLowerCase() === 'adr-remediation'
  );
  if (hasRemediationLabel) {
    return true;
  }
  return /^\[adr\s/i.test(summary.trim());
}

async function readSafeErrorSnippet(response: APIResponse): Promise<string> {
  try {
    const rawText = await response.text();
    const cleaned = rawText.replace(/\s+/g, ' ').trim();
    return cleaned.length > 240 ? `${cleaned.slice(0, 240)}...` : cleaned;
  } catch (readErr: unknown) {
    const fallbackReason =
      readErr instanceof Error ? readErr.message : 'Unable to parse error response body';
    return fallbackReason;
  }
}

export async function ensureOkResponse(
  response: APIResponse,
  sourceOperation: string,
  endpoint: string
): Promise<void> {
  if (response.ok) {
    return;
  }

  const detail = await readSafeErrorSnippet(response);
  const status = response.status;

  if (status === 401 || status === 403) {
    throw new FailLoudError({
      code: 'FAIL_LOUD_PERMISSION_DENIED',
      httpStatus: status,
      endpoint,
      sourceOperation,
      message: `Atlassian API returned HTTP ${status} for ${endpoint}${detail ? `: ${detail}` : '.'}`,
      remediationHint:
        'Ensure your user account has browse/create access to this Jira project and Confluence space, and confirm all Forge app scopes (read:jira-work, write:jira-work, read:space:confluence, read:page:confluence) are consented.',
    });
  }

  if (status === 404) {
    throw new FailLoudError({
      code: 'FAIL_LOUD_RESOURCE_NOT_FOUND',
      httpStatus: 404,
      endpoint,
      sourceOperation,
      message: `Target Atlassian resource was not found (HTTP 404) at ${endpoint}${detail ? `: ${detail}` : '.'}`,
      remediationHint:
        'Verify that the selected Jira projectKey, Confluence spaceId, or Confluence pageId exists and has not been archived or restricted.',
    });
  }

  throw new FailLoudError({
    code: 'FAIL_LOUD_API_ERROR',
    httpStatus: status,
    endpoint,
    sourceOperation,
    message: `Atlassian REST API call failed with HTTP ${status} on ${endpoint}${detail ? `: ${detail}` : '.'}`,
    remediationHint:
      'Check input formatting, verify Atlassian Cloud service availability, and retry once transient rate limits clear.',
  });
}

export function assertValidWorkspaceInputs(
  projectKey: string,
  spaceId: string,
  optionalPageId?: string
): { normalizedProjectKey: string; normalizedSpaceId: string; normalizedPageId?: string } {
  const normalizedProjectKey = (projectKey ?? '').trim().toUpperCase();
  const normalizedSpaceId = (spaceId ?? '').trim();
  const normalizedPageId = optionalPageId?.trim() ? optionalPageId.trim() : undefined;

  if (!/^[A-Z][A-Z0-9_]{0,19}$/.test(normalizedProjectKey)) {
    throw new FailLoudError({
      code: 'FAIL_LOUD_INVALID_INPUT',
      sourceOperation: 'assertValidWorkspaceInputs',
      message: `Invalid Jira projectKey "${projectKey}". Expected an uppercase Jira key (e.g., ENG, ADP, SEC).`,
      remediationHint: 'Select a valid Jira Project from the Context Selector Bar or pass an uppercase projectKey.',
    });
  }

  if (!/^[0-9]+$/.test(normalizedSpaceId)) {
    throw new FailLoudError({
      code: 'FAIL_LOUD_INVALID_INPUT',
      sourceOperation: 'assertValidWorkspaceInputs',
      message: `Invalid Confluence spaceId "${spaceId}". Confluence REST API v2 requires a numeric space ID.`,
      remediationHint: 'Select a valid Confluence Space from the Context Selector Bar or pass its numeric v2 spaceId.',
    });
  }

  if (normalizedPageId !== undefined && !/^[0-9]+$/.test(normalizedPageId)) {
    throw new FailLoudError({
      code: 'FAIL_LOUD_INVALID_INPUT',
      sourceOperation: 'assertValidWorkspaceInputs',
      message: `Invalid optional confluencePageId "${optionalPageId}". Expected a numeric Confluence content ID.`,
      remediationHint: 'Provide a numeric Confluence page ID or omit confluencePageId to inspect the full space.',
    });
  }

  return { normalizedProjectKey, normalizedSpaceId, normalizedPageId };
}

/**
 * Recursively extracts plain text and checklist markers from Jira v3 Atlassian Document Format (ADF).
 */
function extractAdfInspectionSummary(node: unknown): { text: string; hasTaskList: boolean } {
  if (!node || typeof node !== 'object') {
    return { text: '', hasTaskList: false };
  }

  const record = node as {
    readonly type?: string;
    readonly text?: string;
    readonly content?: readonly unknown[];
  };

  let hasTaskList = record.type === 'taskList' || record.type === 'taskItem';
  const parts: string[] = [];

  if (typeof record.text === 'string') {
    parts.push(record.text);
  }

  if (Array.isArray(record.content)) {
    for (const child of record.content) {
      const childSummary = extractAdfInspectionSummary(child);
      if (childSummary.text) {
        parts.push(childSummary.text);
      }
      if (childSummary.hasTaskList) {
        hasTaskList = true;
      }
    }
  }

  return {
    text: parts.join(' ').replace(/\s+/g, ' ').trim(),
    hasTaskList,
  };
}

function classifyConfluenceDocument(title: string, plainText: string): readonly DocumentCategory[] {
  const combined = `${title}\n${plainText}`.toLowerCase();
  const categories: DocumentCategory[] = [];

  if (
    /\b(prd|product requirements|user stor(y|ies)|acceptance criteria|functional spec|problem statement)\b/.test(
      combined
    )
  ) {
    categories.push('PRD');
  }
  if (
    /\b(architecture|system design|sequence diagram|data flow|api contract|technical spec|adr|infrastructure)\b/.test(
      combined
    )
  ) {
    categories.push('ARCHITECTURE');
  }
  if (
    /\b(security|privacy|threat model|vulnerability|gdpr|pii|data residency|least privilege|encryption|access control)\b/.test(
      combined
    )
  ) {
    categories.push('SECURITY_PRIVACY');
  }
  if (
    /\b(responsible ai|ai governance|guardrail|hallucination|red team|prompt injection|human-in-the-loop|human oversight|model risk)\b/.test(
      combined
    )
  ) {
    categories.push('RISK_AI_GOVERNANCE');
  }
  if (
    /\b(pricing|business case|go-to-market|gtm|monetization|roi|sla|customer support|viability|kpi)\b/.test(
      combined
    )
  ) {
    categories.push('BUSINESS_PRICING');
  }
  if (
    /\b(release guide|release readiness|release notes|rollback|runbook|deployment plan|cutover|incident response)\b/.test(
      combined
    )
  ) {
    categories.push('RELEASE_GUIDE');
  }

  return categories.length > 0 ? categories : ['GENERAL'];
}

function detectFallbackOrEscalationContent(title: string, plainText: string): boolean {
  const combined = `${title}\n${plainText}`.toLowerCase();
  return /\b(fallback|escalation path|escalation procedure|manual override|kill switch|rollback plan|circuit breaker|fail-safe|human escalation)\b/.test(
    combined
  );
}

/**
 * Lists accessible Jira projects for the UI Context Selector Bar (`/rest/api/3/project/search`).
 */
export async function listAccessibleJiraProjects(): Promise<readonly JiraProjectSummary[]> {
  const endpoint = '/rest/api/3/project/search?maxResults=50&orderBy=name';
  const response = await api.asUser().requestJira(
    route`/rest/api/3/project/search?maxResults=50&orderBy=name`,
    { headers: { Accept: 'application/json' } }
  );

  await ensureOkResponse(response, 'listAccessibleJiraProjects', endpoint);
  const body = (await response.json()) as RawJiraProjectSearchResponse;
  const values = body.values ?? [];

  return values
    .filter((item) => Boolean(item.key && item.name))
    .map((item) => ({
      id: String(item.id ?? item.key),
      key: String(item.key),
      name: String(item.name),
      projectTypeKey: String(item.projectTypeKey ?? 'software'),
    }));
}

/**
 * Lists accessible Confluence spaces for the UI Context Selector Bar (`/wiki/api/v2/spaces`).
 */
export async function listAccessibleConfluenceSpaces(): Promise<readonly ConfluenceSpaceSummary[]> {
  const endpoint = '/wiki/api/v2/spaces?limit=50&status=current';
  const response = await api.asUser().requestConfluence(
    route`/wiki/api/v2/spaces?limit=50&status=current`,
    { headers: { Accept: 'application/json' } }
  );

  await ensureOkResponse(response, 'listAccessibleConfluenceSpaces', endpoint);
  const body = (await response.json()) as RawConfluenceSpacesResponse;
  const results = body.results ?? [];

  return results
    .filter((space) => space.id !== undefined && Boolean(space.name))
    .map((space) => ({
      id: String(space.id),
      key: String(space.key ?? space.id),
      name: String(space.name),
      type: String(space.type ?? 'global'),
      status: String(space.status ?? 'current'),
    }));
}

/**
 * Fetches dynamic creatable Jira Issue Types (`/rest/api/3/issue/createmeta/{projectKey}/issuetypes`).
 */
export async function fetchCreatableIssueTypes(
  projectKey: string
): Promise<readonly JiraCreatableIssueType[]> {
  const normalizedKey = projectKey.trim().toUpperCase();
  if (!normalizedKey) {
    throw new FailLoudError({
      code: 'FAIL_LOUD_INVALID_INPUT',
      sourceOperation: 'fetchCreatableIssueTypes',
      message: 'Jira projectKey cannot be empty when querying creatable issue types.',
      remediationHint: 'Provide a valid Jira project key.',
    });
  }

  const endpoint = `/rest/api/3/issue/createmeta/${normalizedKey}/issuetypes?maxResults=50`;
  const response = await api.asUser().requestJira(
    route`/rest/api/3/issue/createmeta/${normalizedKey}/issuetypes?maxResults=50`,
    { headers: { Accept: 'application/json' } }
  );

  await ensureOkResponse(response, 'fetchCreatableIssueTypes', endpoint);
  const body = (await response.json()) as RawJiraCreateMetaResponse;
  const rawList = body.issueTypes ?? body.values ?? [];

  return rawList
    .filter((item) => Boolean(item.id && item.name))
    .map((item) => ({
      id: String(item.id),
      name: String(item.name),
      description: String(item.description ?? ''),
      subtask: Boolean(item.subtask),
    }));
}

/**
 * Harvests live Jira issues and computes deterministic governance metrics via `/rest/api/3/search/jql`.
 */
export async function fetchJiraProjectIssuesAndMetrics(
  projectKey: string,
  siteBaseUrl: string
): Promise<{
  readonly issues: readonly JiraIssueEvidence[];
  readonly metrics: JiraProjectMetrics;
}> {
  const normalizedKey = projectKey.trim().toUpperCase();
  const jql = `project = "${normalizedKey}" ORDER BY updated DESC`;
  const fields = 'summary,description,status,priority,issuetype,labels,updated';
  const endpoint = `/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&maxResults=100`;

  const response = await api.asUser().requestJira(
    route`/rest/api/3/search/jql?jql=${jql}&maxResults=100&fields=${fields}`,
    { headers: { Accept: 'application/json' } }
  );

  await ensureOkResponse(response, 'fetchJiraProjectIssuesAndMetrics', endpoint);
  const payload = (await response.json()) as RawJiraJqlSearchResponse;
  const rawIssues = payload.issues ?? [];

  let productIssuesInspected = 0;
  let trackedRemediationTicketsCount = 0;
  let openBlockersCount = 0;
  let openHighPriorityBugsCount = 0;
  let openBugsCount = 0;
  let totalBugsCount = 0;
  let openSecurityIssuesCount = 0;
  let openSafetyIssuesCount = 0;
  let openPrivacyIssuesCount = 0;
  let issuesMissingDescriptionOrAcCount = 0;

  const issues: JiraIssueEvidence[] = rawIssues.map((raw) => {
    const key = String(raw.key ?? '');
    const summary = String(raw.fields?.summary ?? 'Untitled Issue');
    const summaryLower = summary.toLowerCase();
    const labels = (raw.fields?.labels ?? []).map((label) => String(label));
    const labelsLower = labels.map((label) => label.toLowerCase());
    const isRemediationTicket = isAdrRemediationIssue(summary, labels);

    const rawCatKey = (raw.fields?.status?.statusCategory?.key ?? 'unknown').toLowerCase();
    const statusCategoryKey: JiraIssueEvidence['statusCategoryKey'] =
      rawCatKey === 'new' || rawCatKey === 'indeterminate' || rawCatKey === 'done'
        ? rawCatKey
        : 'unknown';
    const isOpen = statusCategoryKey !== 'done';

    const statusName = String(raw.fields?.status?.name ?? 'Unknown');
    const priorityName = String(raw.fields?.priority?.name ?? 'Medium');
    const priorityLower = priorityName.toLowerCase();
    const issueTypeName = String(raw.fields?.issuetype?.name ?? 'Task');
    const issueTypeLower = issueTypeName.toLowerCase();

    const adfSummary = extractAdfInspectionSummary(raw.fields?.description);
    const hasDescription = adfSummary.text.length >= 15;
    const combinedDescLower = `${summaryLower}\n${adfSummary.text.toLowerCase()}`;
    const hasAcceptanceCriteria =
      adfSummary.hasTaskList ||
      /\b(acceptance criteria|given\s+.+\s+when|expected behavior|definition of done|ac:|verification steps)\b/.test(
        combinedDescLower
      );

    let isBug = false;
    let isBlockerOrHighestPriority = false;

    if (isRemediationTicket) {
      trackedRemediationTicketsCount += 1;
    } else {
      productIssuesInspected += 1;

      isBug =
        issueTypeLower === 'bug' ||
        labelsLower.some((l) => l === 'bug' || l.includes('defect')) ||
        /\b(bug|defect|regression)\b/i.test(summary);

      const hasBlockerLabelOrTitle =
        labelsLower.some(
          (label) => BLOCKER_LABEL_SIGNALS.has(label) || label.includes('blocker')
        ) || /\b(blocker|p1|sev[\s-]?1|showstopper|critical\s+blocker)\b/i.test(summary);

      isBlockerOrHighestPriority =
        HARD_BLOCKER_PRIORITIES.has(priorityLower) ||
        issueTypeLower === 'blocker' ||
        hasBlockerLabelOrTitle;

      if (!hasDescription || !hasAcceptanceCriteria) {
        issuesMissingDescriptionOrAcCount += 1;
      }

      if (isBug) {
        totalBugsCount += 1;
        if (isOpen) {
          openBugsCount += 1;
          if (HIGH_BUG_PRIORITIES.has(priorityLower)) {
            openHighPriorityBugsCount += 1;
          }
        }
      }

      if (isOpen && isBlockerOrHighestPriority) {
        openBlockersCount += 1;
      }

      if (
        isOpen &&
        (labelsLower.some((label) => label.includes('security') || label.includes('vuln')) ||
          /\b(security|vulnerabilit(y|ies)|cve-\d+|xss|sql\s+injection|auth\s+bypass)\b/i.test(
            summary
          ))
      ) {
        openSecurityIssuesCount += 1;
      }

      if (
        isOpen &&
        (labelsLower.some(
          (label) =>
            label.includes('safety') ||
            label.includes('hallucination') ||
            label.includes('guardrail')
        ) ||
          /\b(safety|hallucination|guardrail|prompt\s+injection)\b/i.test(summary))
      ) {
        openSafetyIssuesCount += 1;
      }

      if (
        isOpen &&
        (labelsLower.some(
          (label) => label.includes('privacy') || label.includes('pii') || label.includes('gdpr')
        ) ||
          /\b(privacy|pii|gdpr|data\s+leak)\b/i.test(summary))
      ) {
        openPrivacyIssuesCount += 1;
      }
    }

    const browseUrl = formatJiraBrowseUrl(siteBaseUrl, key);

    return {
      id: String(raw.id ?? key),
      key,
      summary,
      isRemediationTicket,
      hasDescription,
      hasAcceptanceCriteria,
      statusCategoryKey,
      statusName,
      priorityName,
      isBlockerOrHighestPriority,
      issueTypeName,
      isBug,
      labels,
      browseUrl,
      updatedIso: String(raw.fields?.updated ?? new Date().toISOString()),
    };
  });

  return {
    issues,
    metrics: {
      totalIssuesInspected: productIssuesInspected,
      trackedRemediationTicketsCount,
      openBlockersCount,
      openHighPriorityBugsCount,
      openBugsCount,
      totalBugsCount,
      openSecurityIssuesCount,
      openSafetyIssuesCount,
      openPrivacyIssuesCount,
      issuesMissingDescriptionOrAcCount,
    },
  };
}

function buildConfluenceWebUrl(
  rawPage: RawConfluencePageItem,
  fallbackSpaceId: string,
  baseWikiUrl: string,
  tenantSiteBaseUrl: string
): string {
  const pageId = String(rawPage.id ?? '');
  const spaceId = String(rawPage.spaceId ?? fallbackSpaceId);
  const webuiPath = rawPage._links?.webui ?? `/spaces/${spaceId}/pages/${pageId}`;
  const cleanWebui = webuiPath.startsWith('/') ? webuiPath : `/${webuiPath}`;

  const candidateTenant =
    sanitizeTenantSiteUrl(rawPage._links?.base) ||
    sanitizeTenantSiteUrl(baseWikiUrl) ||
    sanitizeTenantSiteUrl(tenantSiteBaseUrl);

  if (candidateTenant) {
    return cleanWebui.startsWith('/wiki/')
      ? `${candidateTenant}${cleanWebui}`
      : `${candidateTenant}/wiki${cleanWebui}`;
  }

  return cleanWebui.startsWith('/wiki/') ? cleanWebui : `/wiki${cleanWebui}`;
}

function mapRawConfluencePage(
  rawPage: RawConfluencePageItem,
  fallbackSpaceId: string,
  baseWikiUrl: string,
  tenantSiteBaseUrl: string
): ConfluencePageEvidence {
  const pageId = String(rawPage.id ?? '');
  const spaceId = String(rawPage.spaceId ?? fallbackSpaceId);
  const title = String(rawPage.title ?? 'Untitled Page');
  const storageBodyHtml = String(rawPage.body?.storage?.value ?? '');
  const plainText = stripConfluenceMarkupToNormalizedText(storageBodyHtml);
  const plainTextExcerpt =
    plainText.length > 320 ? `${plainText.slice(0, 320)}...` : plainText;
  const detectedCategories = classifyConfluenceDocument(title, plainText);
  const hasFallbackOrEscalationSection = detectFallbackOrEscalationContent(title, plainText);
  const webUrl = buildConfluenceWebUrl(rawPage, fallbackSpaceId, baseWikiUrl, tenantSiteBaseUrl);

  return {
    pageId,
    spaceId,
    title,
    storageBodyHtml,
    plainText,
    plainTextExcerpt,
    detectedCategories,
    hasFallbackOrEscalationSection,
    versionNumber: Number(rawPage.version?.number ?? 1),
    webUrl,
    updatedIso: String(rawPage.version?.createdAt ?? rawPage.createdAt ?? new Date().toISOString()),
  };
}

/**
 * Harvests Confluence space metadata and active pages with storage-format body via Confluence REST API v2.
 * Guarantees full storage body hydration even if list endpoints omit body payloads.
 */
export async function fetchConfluenceSpaceEvidence(
  spaceId: string,
  optionalPageId: string | undefined,
  tenantSiteBaseUrl: string
): Promise<{
  readonly spaceName: string;
  readonly inferredSiteUrl: string;
  readonly pages: readonly ConfluencePageEvidence[];
}> {
  const normalizedSpaceId = spaceId.trim();

  const spaceEndpoint = `/wiki/api/v2/spaces/${normalizedSpaceId}`;
  const spaceResponse = await api.asUser().requestConfluence(
    route`/wiki/api/v2/spaces/${normalizedSpaceId}`,
    { headers: { Accept: 'application/json' } }
  );
  await ensureOkResponse(spaceResponse, 'fetchConfluenceSpaceEvidence.space', spaceEndpoint);
  const spaceMeta = (await spaceResponse.json()) as RawConfluenceSpaceSingle;
  const spaceName = String(spaceMeta.name ?? `Space ${normalizedSpaceId}`);

  const pagesEndpoint = `/wiki/api/v2/spaces/${normalizedSpaceId}/pages?body-format=storage&limit=50&status=current`;
  const pagesResponse = await api.asUser().requestConfluence(
    route`/wiki/api/v2/spaces/${normalizedSpaceId}/pages?body-format=storage&limit=50&status=current`,
    { headers: { Accept: 'application/json' } }
  );
  await ensureOkResponse(pagesResponse, 'fetchConfluenceSpaceEvidence.pages', pagesEndpoint);
  const pagesPayload = (await pagesResponse.json()) as RawConfluencePagesResponse;
  const baseWikiUrl = String(pagesPayload._links?.base ?? spaceMeta._links?.base ?? '');
  const effectiveSiteUrl =
    sanitizeTenantSiteUrl(tenantSiteBaseUrl) || sanitizeTenantSiteUrl(baseWikiUrl);

  const rawItems = (pagesPayload.results ?? []).filter((item) => item.id !== undefined);

  // Hydrate any page whose storage body was omitted in the space pages list response
  const hydratedRawItems: RawConfluencePageItem[] = await Promise.all(
    rawItems.map(async (item): Promise<RawConfluencePageItem> => {
      if (item.body?.storage?.value && item.body.storage.value.trim().length > 0) {
        return item;
      }
      const pageId = String(item.id);
      const singleResp = await api.asUser().requestConfluence(
        route`/wiki/api/v2/pages/${pageId}?body-format=storage`,
        { headers: { Accept: 'application/json' } }
      );
      if (singleResp.ok) {
        return (await singleResp.json()) as RawConfluencePageItem;
      }
      return item;
    })
  );

  const mappedPages: ConfluencePageEvidence[] = hydratedRawItems.map((item) =>
    mapRawConfluencePage(item, normalizedSpaceId, baseWikiUrl, effectiveSiteUrl)
  );

  if (optionalPageId && !mappedPages.some((page) => page.pageId === optionalPageId)) {
    const singleEndpoint = `/wiki/api/v2/pages/${optionalPageId}?body-format=storage`;
    const singleResp = await api.asUser().requestConfluence(
      route`/wiki/api/v2/pages/${optionalPageId}?body-format=storage`,
      { headers: { Accept: 'application/json' } }
    );
    await ensureOkResponse(singleResp, 'fetchConfluenceSpaceEvidence.singlePage', singleEndpoint);
    const singlePage = (await singleResp.json()) as RawConfluencePageItem;
    mappedPages.unshift(
      mapRawConfluencePage(singlePage, normalizedSpaceId, baseWikiUrl, effectiveSiteUrl)
    );
  }

  return {
    spaceName,
    inferredSiteUrl: effectiveSiteUrl,
    pages: mappedPages,
  };
}

/**
 * Orchestrates full live context harvesting across Jira REST API v3 and Confluence REST API v2.
 */
export async function harvestWorkspaceContext(
  projectKey: string,
  spaceId: string,
  optionalPageId?: string,
  hintedSiteUrl?: string
): Promise<HarvestedWorkspaceContext> {
  const { normalizedProjectKey, normalizedSpaceId, normalizedPageId } =
    assertValidWorkspaceInputs(projectKey, spaceId, optionalPageId);

  const resolvedSiteUrl = await resolveTenantSiteBaseUrl(hintedSiteUrl);

  const [jiraBundle, confluenceBundle, creatableIssueTypes] = await Promise.all([
    fetchJiraProjectIssuesAndMetrics(normalizedProjectKey, resolvedSiteUrl),
    fetchConfluenceSpaceEvidence(normalizedSpaceId, normalizedPageId, resolvedSiteUrl),
    fetchCreatableIssueTypes(normalizedProjectKey),
  ]);

  const finalSiteUrl = resolvedSiteUrl || confluenceBundle.inferredSiteUrl;

  const normalizedIssues =
    !resolvedSiteUrl && finalSiteUrl
      ? jiraBundle.issues.map((issue) => ({
          ...issue,
          browseUrl: formatJiraBrowseUrl(finalSiteUrl, issue.key),
        }))
      : jiraBundle.issues;

  return {
    siteUrl: finalSiteUrl,
    projectKey: normalizedProjectKey,
    spaceId: normalizedSpaceId,
    spaceName: confluenceBundle.spaceName,
    prioritizedPageId: normalizedPageId,
    confluencePages: confluenceBundle.pages,
    jiraIssues: normalizedIssues,
    jiraMetrics: jiraBundle.metrics,
    creatableIssueTypes,
    harvestedAtIso: new Date().toISOString(),
  };
}
