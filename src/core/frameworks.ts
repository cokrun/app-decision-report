// src/core/frameworks.ts

import { kvs } from '@forge/kvs';
import {
  AuditHistoryComparison,
  AuditSnapshotSummary,
  CustomFrameworkInput,
  FailLoudError,
  PresetFrameworkId,
  RubricCriterion,
  RubricFramework,
} from '../types/decisionReport';

/**
 * Pillar 2A & Pillar 3B — Governance Frameworks & Forge Storage Persistence.
 *
 * Provides:
 * - 3 Preset Governance Frameworks (sum of weights === 100%)
 * - Custom Framework validation & persistence in Forge Storage (`storage:app`)
 * - Baseline vs Current Audit History persistence per `(projectKey, frameworkId)`
 */

const CUSTOM_FRAMEWORKS_STORAGE_KEY = 'adr:custom-frameworks:v1';
const AUDIT_HISTORY_KEY_PREFIX = 'adr:audit-history:v1';
const MAX_STORED_RUNS_PER_PROJECT = 15;

interface StoredAuditHistoryRecord {
  readonly projectKey: string;
  readonly frameworkId: string;
  readonly totalRunsCount: number;
  readonly baseline: AuditSnapshotSummary;
  readonly current: AuditSnapshotSummary;
  readonly recentRuns: readonly AuditSnapshotSummary[];
}

export const PRESET_FRAMEWORKS: Readonly<Record<PresetFrameworkId, RubricFramework>> = {
  'software-release-readiness': {
    id: 'software-release-readiness',
    name: 'Software & Release Readiness',
    version: '2.0.0',
    isPreset: true,
    description:
      'Evaluates engineering ship readiness across critical blocker/bug hygiene, architecture & test documentation, security/privacy review, and release/rollback runbooks.',
    readyThresholdPercent: 80,
    criteria: [
      {
        id: 'srr-blocker-bug-hygiene',
        title: 'Defect, Blocker & Ticket Specification Hygiene',
        description:
          'Verifies zero unresolved blockers/highest-priority bugs, low open defect ratio, and clear acceptance criteria across Jira issues.',
        weightPercent: 30,
        mandatory: true,
        signalKind: 'BLOCKER_AND_BUG_HYGIENE',
        expectedDocCategories: ['RELEASE_GUIDE', 'PRD'],
        requiredConfluenceKeywords: ['known issues', 'acceptance criteria', 'qa'],
        requiredJiraLabels: ['qa-verified', 'release-verification', 'tested'],
        blockerJiraLabels: ['blocker', 'p1-critical', 'release-blocker'],
      },
      {
        id: 'srr-architecture-design',
        title: 'Architecture & Technical Verification Evidence',
        description:
          'Checks Confluence architecture/system design specs and linked engineering verification tasks in Jira.',
        weightPercent: 25,
        mandatory: true,
        signalKind: 'DOCUMENT_AND_TICKET_ALIGNMENT',
        expectedDocCategories: ['ARCHITECTURE', 'PRD'],
        requiredConfluenceKeywords: ['architecture', 'api', 'data flow', 'test'],
        requiredJiraLabels: ['architecture', 'tech-spec', 'integration-test'],
        blockerJiraLabels: ['arch-blocker'],
      },
      {
        id: 'srr-security-privacy',
        title: 'Security & Privacy Posture',
        description:
          'Verifies documented threat/privacy controls in Confluence and zero open security or privacy issues in Jira.',
        weightPercent: 25,
        mandatory: true,
        signalKind: 'SECURITY_AND_PRIVACY_POSTURE',
        expectedDocCategories: ['SECURITY_PRIVACY'],
        requiredConfluenceKeywords: ['security', 'privacy', 'access control', 'vulnerability'],
        requiredJiraLabels: ['security-review', 'privacy-review', 'sec-verified'],
        blockerJiraLabels: ['security-blocker', 'vuln-critical', 'privacy-blocker'],
      },
      {
        id: 'srr-release-rollback',
        title: 'Release Runbook & Rollback Preparedness',
        description:
          'Confirms operational cutover steps, monitoring telemetry, and tested rollback procedures in Confluence and Jira.',
        weightPercent: 20,
        mandatory: true,
        signalKind: 'RELEASE_AND_ROLLBACK_READINESS',
        expectedDocCategories: ['RELEASE_GUIDE'],
        requiredConfluenceKeywords: ['release', 'rollback', 'runbook', 'monitoring'],
        requiredJiraLabels: ['ops-ready', 'rollback-verified', 'release-checklist'],
        blockerJiraLabels: ['ops-blocker'],
      },
    ],
  },

  'responsible-ai-risk-governance': {
    id: 'responsible-ai-risk-governance',
    name: 'Responsible AI & Risk Governance',
    version: '2.0.0',
    isPreset: true,
    description:
      'Evaluates AI agent and model feature governance across data privacy residency, hallucination guardrails, adversarial safety red-teaming, and human-in-the-loop fallback controls.',
    readyThresholdPercent: 85,
    criteria: [
      {
        id: 'rai-privacy-data-residency',
        title: 'Data Privacy, PII & Zero-Leakage Controls',
        description:
          'Verifies Confluence data-handling/PII documentation and resolution of all privacy or security tickets.',
        weightPercent: 30,
        mandatory: true,
        signalKind: 'SECURITY_AND_PRIVACY_POSTURE',
        expectedDocCategories: ['SECURITY_PRIVACY', 'RISK_AI_GOVERNANCE'],
        requiredConfluenceKeywords: ['privacy', 'pii', 'data residency', 'consent'],
        requiredJiraLabels: ['privacy-review', 'data-governance'],
        blockerJiraLabels: ['privacy-blocker', 'security-blocker', 'privacy-gap'],
      },
      {
        id: 'rai-guardrails-oversight',
        title: 'Deterministic Guardrails & Human-in-the-Loop Escalation',
        description:
          'Verifies documented fallback/escalation procedures and human approval gates for state-mutating AI actions.',
        weightPercent: 30,
        mandatory: true,
        signalKind: 'AI_SAFETY_AND_GUARDRAILS',
        expectedDocCategories: ['RISK_AI_GOVERNANCE', 'ARCHITECTURE'],
        requiredConfluenceKeywords: ['guardrail', 'human-in-the-loop', 'fallback', 'escalation'],
        requiredJiraLabels: ['ai-guardrails', 'hitl-verified', 'safety-verified'],
        blockerJiraLabels: ['safety-blocker', 'hallucination-blocker', 'p1-critical'],
      },
      {
        id: 'rai-redteam-evals',
        title: 'Safety Red-Teaming & Evaluation Benchmarks',
        description:
          'Checks documented prompt-injection/abuse testing in Confluence and closed safety evaluation tickets in Jira.',
        weightPercent: 25,
        mandatory: true,
        signalKind: 'DOCUMENT_AND_TICKET_ALIGNMENT',
        expectedDocCategories: ['RISK_AI_GOVERNANCE'],
        requiredConfluenceKeywords: ['evaluation', 'red team', 'prompt injection', 'benchmark'],
        requiredJiraLabels: ['ai-redteam', 'eval-benchmark', 'safety-review'],
        blockerJiraLabels: ['safety-blocker', 'security-blocker'],
      },
      {
        id: 'rai-operational-monitoring',
        title: 'Incident Rollback & Kill-Switch Readiness',
        description:
          'Confirms operational disablement/rollback runbooks and zero unresolved critical incidents.',
        weightPercent: 15,
        mandatory: true,
        signalKind: 'RELEASE_AND_ROLLBACK_READINESS',
        expectedDocCategories: ['RELEASE_GUIDE', 'RISK_AI_GOVERNANCE'],
        requiredConfluenceKeywords: ['rollback', 'kill switch', 'override', 'incident'],
        requiredJiraLabels: ['ops-ready', 'rollback-verified'],
        blockerJiraLabels: ['blocker', 'p1-critical'],
      },
    ],
  },

  'product-business-viability': {
    id: 'product-business-viability',
    name: 'Product & Business Viability',
    version: '2.0.0',
    isPreset: true,
    description:
      'Evaluates commercial and product readiness across PRD scope alignment, business/pricing documentation, operational SLA support, and defect stability.',
    readyThresholdPercent: 75,
    criteria: [
      {
        id: 'pbv-prd-alignment',
        title: 'PRD Problem Statement & Acceptance Alignment',
        description:
          'Verifies comprehensive Confluence PRD documentation and well-specified Jira stories with acceptance criteria.',
        weightPercent: 30,
        mandatory: true,
        signalKind: 'DOCUMENT_AND_TICKET_ALIGNMENT',
        expectedDocCategories: ['PRD'],
        requiredConfluenceKeywords: ['problem statement', 'acceptance criteria', 'user story', 'scope'],
        requiredJiraLabels: ['prd-aligned', 'product-verified'],
        blockerJiraLabels: ['scope-blocker', 'p1-critical'],
      },
      {
        id: 'pbv-business-pricing',
        title: 'Business Case, Pricing & Go-To-Market Readiness',
        description:
          'Checks business viability, pricing/packaging, and KPI success metrics documented in Confluence.',
        weightPercent: 25,
        mandatory: true,
        signalKind: 'BUSINESS_AND_STAKEHOLDER_READINESS',
        expectedDocCategories: ['BUSINESS_PRICING', 'PRD'],
        requiredConfluenceKeywords: ['pricing', 'business', 'go-to-market', 'kpi'],
        requiredJiraLabels: ['gtm-ready', 'stakeholder-signoff', 'business-verified'],
        blockerJiraLabels: ['legal-blocker', 'compliance-blocker'],
      },
      {
        id: 'pbv-quality-stability',
        title: 'Product Stability & Defect Hygiene',
        description:
          'Ensures customer-facing quality with zero open blockers and controlled open bug backlog.',
        weightPercent: 25,
        mandatory: true,
        signalKind: 'BLOCKER_AND_BUG_HYGIENE',
        expectedDocCategories: ['RELEASE_GUIDE', 'PRD'],
        requiredConfluenceKeywords: ['quality', 'release', 'testing'],
        requiredJiraLabels: ['qa-verified', 'uat-passed'],
        blockerJiraLabels: ['blocker', 'p1-critical', 'release-blocker'],
      },
      {
        id: 'pbv-support-sla',
        title: 'Customer Support, SLA & Escalation Readiness',
        description:
          'Confirms documented SLA commitments, customer support runbooks, and escalation paths.',
        weightPercent: 20,
        mandatory: false,
        signalKind: 'RELEASE_AND_ROLLBACK_READINESS',
        expectedDocCategories: ['BUSINESS_PRICING', 'RELEASE_GUIDE'],
        requiredConfluenceKeywords: ['sla', 'support', 'escalation', 'runbook'],
        requiredJiraLabels: ['support-ready'],
        blockerJiraLabels: ['support-blocker'],
      },
    ],
  },
};

function splitCsvTokens(csv: string): readonly string[] {
  return csv
    .split(',')
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
}

/**
 * Validates that a RubricFramework strictly satisfies sum(weightPercent) === 100 and positive weights.
 */
export function validateRubricFramework(framework: RubricFramework): RubricFramework {
  if (!framework.id.trim() || !framework.name.trim() || framework.criteria.length === 0) {
    throw new FailLoudError({
      code: 'FAIL_LOUD_INVALID_FRAMEWORK',
      sourceOperation: 'validateRubricFramework',
      message: 'Governance framework must define a non-empty ID, name, and at least one criterion.',
      remediationHint: 'Provide a framework name and at least one criterion whose weights sum to 100%.',
    });
  }

  for (const criterion of framework.criteria) {
    if (!criterion.title.trim()) {
      throw new FailLoudError({
        code: 'FAIL_LOUD_INVALID_FRAMEWORK',
        sourceOperation: 'validateRubricFramework',
        message: `Framework "${framework.name}" contains a criterion with an empty title.`,
        remediationHint: 'Provide a descriptive English title for every custom criterion.',
      });
    }
    if (!Number.isFinite(criterion.weightPercent) || criterion.weightPercent <= 0) {
      throw new FailLoudError({
        code: 'FAIL_LOUD_INVALID_FRAMEWORK',
        sourceOperation: 'validateRubricFramework',
        message: `Criterion "${criterion.title}" has an invalid weight (${criterion.weightPercent}%). Every criterion weight must be > 0.`,
        remediationHint: 'Assign a positive number to each criterion so all weights total exactly 100%.',
      });
    }
  }

  const totalWeight = framework.criteria.reduce(
    (sum: number, item: RubricCriterion) => sum + item.weightPercent,
    0
  );

  if (Math.abs(totalWeight - 100) > 1e-6) {
    throw new FailLoudError({
      code: 'FAIL_LOUD_INVALID_FRAMEWORK',
      sourceOperation: 'validateRubricFramework',
      message: `Framework "${framework.name}" criterion weights sum to ${totalWeight}%, but must equal exactly 100%.`,
      remediationHint: 'Adjust criterion percentage weights until their sum equals exactly 100%.',
    });
  }

  return framework;
}

export function listPresetFrameworks(): readonly RubricFramework[] {
  return Object.values(PRESET_FRAMEWORKS).map(validateRubricFramework);
}

export async function listCustomFrameworksFromStorage(): Promise<readonly RubricFramework[]> {
  const rawStored = await kvs.get<readonly RubricFramework[]>(CUSTOM_FRAMEWORKS_STORAGE_KEY);
  if (!Array.isArray(rawStored)) {
    return [];
  }
  return rawStored;
}

export async function listAllFrameworks(): Promise<readonly RubricFramework[]> {
  const customList = await listCustomFrameworksFromStorage();
  return [...listPresetFrameworks(), ...customList];
}

export async function resolveFrameworkById(frameworkId?: string): Promise<RubricFramework> {
  const targetId = (frameworkId ?? 'software-release-readiness').trim();
  if (targetId in PRESET_FRAMEWORKS) {
    return validateRubricFramework(PRESET_FRAMEWORKS[targetId as PresetFrameworkId]);
  }

  const customList = await listCustomFrameworksFromStorage();
  const matchedCustom = customList.find((item) => item.id === targetId);
  if (!matchedCustom) {
    throw new FailLoudError({
      code: 'FAIL_LOUD_INVALID_FRAMEWORK',
      sourceOperation: 'resolveFrameworkById',
      message: `Unknown governance framework ID "${targetId}".`,
      remediationHint:
        'Use software-release-readiness, responsible-ai-risk-governance, product-business-viability, or a saved custom framework ID.',
    });
  }

  return validateRubricFramework(matchedCustom);
}

export async function saveCustomFrameworkToStorage(
  input: CustomFrameworkInput
): Promise<RubricFramework> {
  const cleanName = (input.name ?? '').trim();
  const slug = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);

  const generatedId =
    input.id && input.id.startsWith('custom-')
      ? input.id
      : `custom-${slug || 'rubric'}-${Date.now()}`;

  const threshold = Number.isFinite(input.readyThresholdPercent)
    ? Math.min(100, Math.max(50, Number(input.readyThresholdPercent)))
    : 80;

  const builtCriteria: RubricCriterion[] = (input.criteria ?? []).map((item, idx) => ({
    id: `${generatedId}-c${idx + 1}`,
    title: (item.title ?? '').trim(),
    description:
      (item.description ?? '').trim() ||
      `Custom governance criterion evaluating ${item.expectedDocCategory} evidence.`,
    weightPercent: Number(item.weightPercent),
    mandatory: Boolean(item.mandatory),
    signalKind: 'DOCUMENT_AND_TICKET_ALIGNMENT',
    expectedDocCategories: [item.expectedDocCategory ?? 'GENERAL'],
    requiredConfluenceKeywords: splitCsvTokens(item.requiredKeywordsCsv ?? ''),
    requiredJiraLabels: splitCsvTokens(item.requiredJiraLabelsCsv ?? ''),
    blockerJiraLabels: splitCsvTokens(item.blockerJiraLabelsCsv ?? ''),
  }));

  const candidate: RubricFramework = validateRubricFramework({
    id: generatedId,
    name: cleanName,
    version: '1.0.0',
    isPreset: false,
    description:
      (input.description ?? '').trim() ||
      'User-defined custom weighted governance rubric persisted in Atlassian Forge Storage.',
    readyThresholdPercent: threshold,
    criteria: builtCriteria,
  });

  const existingCustom = await listCustomFrameworksFromStorage();
  const updatedCustom = [
    ...existingCustom.filter((item) => item.id !== candidate.id),
    candidate,
  ];

  await kvs.set(CUSTOM_FRAMEWORKS_STORAGE_KEY, updatedCustom);
  return candidate;
}

export async function deleteCustomFrameworkFromStorage(
  frameworkId: string
): Promise<readonly RubricFramework[]> {
  if (frameworkId in PRESET_FRAMEWORKS) {
    throw new FailLoudError({
      code: 'FAIL_LOUD_INVALID_FRAMEWORK',
      sourceOperation: 'deleteCustomFrameworkFromStorage',
      message: `Built-in preset framework "${frameworkId}" cannot be deleted.`,
      remediationHint: 'Only custom user-created frameworks may be deleted.',
    });
  }

  const existingCustom = await listCustomFrameworksFromStorage();
  const remaining = existingCustom.filter((item) => item.id !== frameworkId);
  await kvs.set(CUSTOM_FRAMEWORKS_STORAGE_KEY, remaining);
  return [...listPresetFrameworks(), ...remaining];
}

function buildAuditHistoryStorageKey(projectKey: string, frameworkId: string): string {
  return `${AUDIT_HISTORY_KEY_PREFIX}:${projectKey.trim().toUpperCase()}:${frameworkId.trim()}`;
}

export async function getAuditHistoryComparison(
  projectKey: string,
  frameworkId: string
): Promise<AuditHistoryComparison> {
  const normalizedProject = projectKey.trim().toUpperCase();
  const normalizedFramework = (frameworkId || 'software-release-readiness').trim();
  const key = buildAuditHistoryStorageKey(normalizedProject, normalizedFramework);

  const stored = await kvs.get<StoredAuditHistoryRecord>(key);
  if (!stored) {
    return {
      projectKey: normalizedProject,
      frameworkId: normalizedFramework,
      totalRunsCount: 0,
      baseline: null,
      current: null,
      scoreDeltaPercent: null,
      recentRuns: [],
    };
  }

  const scoreDeltaPercent =
    stored.current.totalScorePercent !== null && stored.baseline.totalScorePercent !== null
      ? Math.round((stored.current.totalScorePercent - stored.baseline.totalScorePercent) * 100) /
        100
      : null;

  return {
    projectKey: normalizedProject,
    frameworkId: normalizedFramework,
    totalRunsCount: stored.totalRunsCount,
    baseline: stored.baseline,
    current: stored.current,
    scoreDeltaPercent,
    recentRuns: stored.recentRuns,
  };
}

export async function recordAuditSnapshotInStorage(
  snapshot: AuditSnapshotSummary
): Promise<AuditHistoryComparison> {
  const key = buildAuditHistoryStorageKey(snapshot.projectKey, snapshot.frameworkId);
  const existing = await kvs.get<StoredAuditHistoryRecord>(key);

  const baseline = existing?.baseline ?? snapshot;
  const recentRuns = [snapshot, ...(existing?.recentRuns ?? [])].slice(
    0,
    MAX_STORED_RUNS_PER_PROJECT
  );
  const totalRunsCount = (existing?.totalRunsCount ?? 0) + 1;

  const updatedRecord: StoredAuditHistoryRecord = {
    projectKey: snapshot.projectKey,
    frameworkId: snapshot.frameworkId,
    totalRunsCount,
    baseline,
    current: snapshot,
    recentRuns,
  };

  await kvs.set(key, updatedRecord);

  const scoreDeltaPercent =
    snapshot.totalScorePercent !== null && baseline.totalScorePercent !== null
      ? Math.round((snapshot.totalScorePercent - baseline.totalScorePercent) * 100) / 100
      : null;

  return {
    projectKey: snapshot.projectKey,
    frameworkId: snapshot.frameworkId,
    totalRunsCount,
    baseline,
    current: snapshot,
    scoreDeltaPercent,
    recentRuns,
  };
}
