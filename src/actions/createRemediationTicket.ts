// src/actions/createRemediationTicket.ts

import api, { route } from '@forge/api';
import {
  ensureOkResponse,
  fetchCreatableIssueTypes,
  formatJiraBrowseUrl,
  resolveTenantSiteBaseUrl,
} from '../core/harvester';
import {
  CreateRemediationTicketInput,
  CreateRemediationTicketResult,
  FailLoudError,
  JiraCreatableIssueType,
} from '../types/decisionReport';

/**
 * Pillar 4 — Human-in-the-Loop Actionable Remediation (`create-remediation-ticket-action`).
 *
 * Enforces:
 * 1. Mandatory `humanApproved === true`; otherwise aborts immediately with `HUMAN_APPROVAL_REQUIRED`.
 * 2. Dynamic Issue Type resolution from `/rest/api/3/issue/createmeta/{projectKey}/issuetypes`
 *    (prioritizing user-selected `issueTypeId`, then `Task`, then first non-subtask issue type).
 * 3. Live `POST /rest/api/3/issue` creation with structured Atlassian Document Format (ADF) payload.
 */

interface RawCreateIssueResponse {
  readonly id?: string;
  readonly key?: string;
  readonly self?: string;
}

function selectTargetIssueType(
  creatableTypes: readonly JiraCreatableIssueType[],
  requestedIssueTypeId?: string
): JiraCreatableIssueType {
  if (creatableTypes.length === 0) {
    throw new FailLoudError({
      code: 'FAIL_LOUD_NO_CREATABLE_ISSUETYPE',
      sourceOperation: 'selectTargetIssueType',
      message: 'No creatable Jira Issue Types were returned for this project and user.',
      remediationHint:
        'Verify that your account has Create Issues permission in the selected Jira project.',
    });
  }

  const trimmedRequested = requestedIssueTypeId?.trim();
  if (trimmedRequested) {
    const exactMatch = creatableTypes.find(
      (item) => item.id === trimmedRequested || item.name.toLowerCase() === trimmedRequested.toLowerCase()
    );
    if (!exactMatch) {
      throw new FailLoudError({
        code: 'FAIL_LOUD_INVALID_INPUT',
        sourceOperation: 'selectTargetIssueType',
        message: `Requested issueTypeId "${trimmedRequested}" is not valid for this Jira project.`,
        remediationHint: `Choose one of the valid issue types: ${creatableTypes
          .map((t) => `${t.name} (${t.id})`)
          .join(', ')}.`,
      });
    }
    return exactMatch;
  }

  const standardTypes = creatableTypes.filter((item) => !item.subtask);
  const taskMatch = standardTypes.find((item) => item.name.toLowerCase() === 'task');
  if (taskMatch) {
    return taskMatch;
  }

  return standardTypes[0] ?? creatableTypes[0];
}

function buildRemediationAdfDocument(input: CreateRemediationTicketInput): Record<string, unknown> {
  const evidenceRefs = [
    ...(input.contradictionRefs ?? []),
    ...(input.missingEvidenceRefs ?? []),
  ].filter((ref) => ref.trim().length > 0);

  const bulletItems =
    evidenceRefs.length > 0
      ? evidenceRefs.map((ref) => ({
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: ref }],
            },
          ],
        }))
      : [
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [
                  {
                    type: 'text',
                    text: `Audit Reference: ${input.auditId} (no existing artifact links found — new verification evidence required).`,
                  },
                ],
              },
            ],
          },
        ];

  const remediationSteps = [
    'Inspect the cited Confluence specification page(s) and open Jira blocker/risk tickets.',
    'Attach concrete verification evidence (test run links, architecture/privacy sign-off, or fallback runbook) and update Acceptance Criteria.',
    'Re-run App Decision Report to confirm the deterministic governance verdict clears BLOCKED_BY_EVIDENCE / INSUFFICIENT_DATA.',
  ];

  return {
    version: 1,
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'App Decision Report — Governance Remediation' }],
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Audit Verdict ID: ', marks: [{ type: 'strong' }] },
          { type: 'text', text: input.auditId, marks: [{ type: 'code' }] },
        ],
      },
      {
        type: 'heading',
        attrs: { level: 3 },
        content: [{ type: 'text', text: 'Detected Governance Gap / Contradiction' }],
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text:
              input.gapDetails?.trim() ||
              `Actionable governance gap identified during deterministic inspection (${input.summary}).`,
          },
        ],
      },
      {
        type: 'heading',
        attrs: { level: 3 },
        content: [{ type: 'text', text: 'Cited Jira & Confluence Evidence' }],
      },
      {
        type: 'bulletList',
        content: bulletItems,
      },
      {
        type: 'heading',
        attrs: { level: 3 },
        content: [{ type: 'text', text: 'Required Remediation Steps & Acceptance Criteria' }],
      },
      {
        type: 'orderedList',
        attrs: { order: 1 },
        content: remediationSteps.map((step) => ({
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: [{ type: 'text', text: step }],
            },
          ],
        })),
      },
    ],
  };
}

export async function createRemediationTicket(
  input: CreateRemediationTicketInput
): Promise<CreateRemediationTicketResult> {
  if (input.humanApproved !== true) {
    throw new FailLoudError({
      status: 'HUMAN_APPROVAL_REQUIRED',
      code: 'HUMAN_APPROVAL_REQUIRED',
      sourceOperation: 'createRemediationTicket',
      message:
        'Remediation ticket creation rejected: explicit Human-in-the-Loop confirmation (humanApproved: true) is required.',
      remediationHint:
        'Present the proposed remediation summary and evidence links to the human user first, then invoke with humanApproved: true after approval.',
    });
  }

  const normalizedProjectKey = (input.projectKey ?? '').trim().toUpperCase();
  const cleanSummary = (input.summary ?? '').trim();
  const cleanAuditId = (input.auditId ?? '').trim();

  if (!normalizedProjectKey || !cleanSummary || !cleanAuditId) {
    throw new FailLoudError({
      code: 'FAIL_LOUD_INVALID_INPUT',
      sourceOperation: 'createRemediationTicket',
      message: 'projectKey, summary, and auditId are mandatory to create a Jira remediation issue.',
      remediationHint: 'Provide non-empty projectKey, summary, and auditId parameters.',
    });
  }

  const creatableTypes = await fetchCreatableIssueTypes(normalizedProjectKey);
  const chosenIssueType = selectTargetIssueType(creatableTypes, input.issueTypeId);
  const adfDescription = buildRemediationAdfDocument(input);
  const siteBaseUrl = await resolveTenantSiteBaseUrl(input.siteUrl);

  const requestBody = {
    fields: {
      project: { key: normalizedProjectKey },
      summary: cleanSummary.slice(0, 250),
      issuetype: { id: chosenIssueType.id },
      description: adfDescription,
      labels: ['adr-remediation', 'governance-gap'],
    },
  };

  const endpoint = '/rest/api/3/issue';
  const response = await api.asUser().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(requestBody),
  });

  await ensureOkResponse(response, 'createRemediationTicket', endpoint);
  const created = (await response.json()) as RawCreateIssueResponse;
  const issueKey = String(created.key ?? '');

  if (!issueKey) {
    throw new FailLoudError({
      code: 'FAIL_LOUD_API_ERROR',
      endpoint,
      sourceOperation: 'createRemediationTicket',
      message: 'Jira POST /rest/api/3/issue succeeded without returning a valid issue key.',
      remediationHint: 'Check Jira project workflow schemes and required custom fields for issue creation.',
    });
  }

  return {
    created: true,
    issueId: String(created.id ?? issueKey),
    issueKey,
    issueTypeUsed: chosenIssueType.name,
    issueUrl: formatJiraBrowseUrl(siteBaseUrl, issueKey),
    auditId: cleanAuditId,
    createdAtIso: new Date().toISOString(),
  };
}
