// src/types/decisionReport.ts

/**
 * Core data contracts for App Decision Report (Codegeist 2026 — Phase 2 Full Implementation).
 * Strictly governed by the Zero-Camouflage Charter V2.0:
 * - Zero synthetic fallbacks
 * - Explicit FAIL_LOUD, HUMAN_APPROVAL_REQUIRED, and INSUFFICIENT_DATA states
 * - Deterministic Overrule Interlock (BLOCKED_BY_EVIDENCE)
 */

export type PresetFrameworkId =
  | 'software-release-readiness'
  | 'responsible-ai-risk-governance'
  | 'product-business-viability';

export type VerdictStatus =
  | 'READY'
  | 'NEEDS_WORK'
  | 'BLOCKED_BY_EVIDENCE'
  | 'INSUFFICIENT_DATA'
  | 'FAIL_LOUD';

export type CriterionStatus =
  | 'VERIFIED'
  | 'PARTIAL'
  | 'INSUFFICIENT_DATA'
  | 'BLOCKED';

export type ContradictionSeverity = 'HIGH' | 'MEDIUM';

export type EvidenceSourceType = 'JIRA' | 'CONFLUENCE';

export type EvidenceVerificationStatus =
  | 'VERIFIED'
  | 'PARTIAL'
  | 'OPEN_GAP'
  | 'HARD_BLOCKER';

export type DocumentCategory =
  | 'PRD'
  | 'ARCHITECTURE'
  | 'SECURITY_PRIVACY'
  | 'RISK_AI_GOVERNANCE'
  | 'BUSINESS_PRICING'
  | 'RELEASE_GUIDE'
  | 'GENERAL';

export type AuditorPersonaId =
  | 'SYSTEM_ARCHITECT'
  | 'RISK_AND_SAFETY_OFFICER'
  | 'PRODUCT_BUSINESS_ADVISOR';

export type FailLoudErrorCode =
  | 'FAIL_LOUD_API_ERROR'
  | 'FAIL_LOUD_PERMISSION_DENIED'
  | 'FAIL_LOUD_RESOURCE_NOT_FOUND'
  | 'FAIL_LOUD_INVALID_INPUT'
  | 'FAIL_LOUD_INVALID_FRAMEWORK'
  | 'HUMAN_APPROVAL_REQUIRED'
  | 'FAIL_LOUD_NO_CREATABLE_ISSUETYPE';

export interface FailLoudErrorPayload {
  readonly status: 'FAIL_LOUD' | 'HUMAN_APPROVAL_REQUIRED';
  readonly code: FailLoudErrorCode;
  readonly message: string;
  readonly sourceOperation: string;
  readonly endpoint?: string;
  readonly httpStatus?: number;
  readonly remediationHint: string;
  readonly occurredAtIso: string;
}

/**
 * Explicit Fail-Loud exception class enforcing Law 1 & Law 7 of the Zero-Camouflage Charter V2.0.
 */
export class FailLoudError extends Error {
  public readonly payload: FailLoudErrorPayload;

  constructor(params: {
    readonly status?: 'FAIL_LOUD' | 'HUMAN_APPROVAL_REQUIRED';
    readonly code: FailLoudErrorCode;
    readonly message: string;
    readonly sourceOperation: string;
    readonly endpoint?: string;
    readonly httpStatus?: number;
    readonly remediationHint: string;
  }) {
    super(`[${params.code}] ${params.message}`);
    this.name = 'FailLoudError';
    this.payload = {
      status: params.status ?? (params.code === 'HUMAN_APPROVAL_REQUIRED' ? 'HUMAN_APPROVAL_REQUIRED' : 'FAIL_LOUD'),
      code: params.code,
      message: params.message,
      sourceOperation: params.sourceOperation,
      endpoint: params.endpoint,
      httpStatus: params.httpStatus,
      remediationHint: params.remediationHint,
      occurredAtIso: new Date().toISOString(),
    };
  }
}

export interface JiraProjectSummary {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly projectTypeKey: string;
}

export interface JiraCreatableIssueType {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly subtask: boolean;
}

export interface ConfluenceSpaceSummary {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly type: string;
  readonly status: string;
}

export interface JiraIssueEvidence {
  readonly id: string;
  readonly key: string;
  readonly summary: string;
  readonly isRemediationTicket: boolean;
  readonly hasDescription: boolean;
  readonly hasAcceptanceCriteria: boolean;
  readonly statusCategoryKey: 'new' | 'indeterminate' | 'done' | 'unknown';
  readonly statusName: string;
  readonly priorityName: string;
  readonly isBlockerOrHighestPriority: boolean;
  readonly issueTypeName: string;
  readonly isBug: boolean;
  readonly labels: readonly string[];
  readonly browseUrl: string;
  readonly updatedIso: string;
}

export interface JiraProjectMetrics {
  readonly totalIssuesInspected: number;
  readonly trackedRemediationTicketsCount: number;
  readonly openBlockersCount: number;
  readonly openHighPriorityBugsCount: number;
  readonly openBugsCount: number;
  readonly totalBugsCount: number;
  readonly openSecurityIssuesCount: number;
  readonly openSafetyIssuesCount: number;
  readonly openPrivacyIssuesCount: number;
  readonly issuesMissingDescriptionOrAcCount: number;
}

export interface ConfluencePageEvidence {
  readonly pageId: string;
  readonly spaceId: string;
  readonly title: string;
  readonly storageBodyHtml: string;
  readonly plainText: string;
  readonly plainTextExcerpt: string;
  readonly detectedCategories: readonly DocumentCategory[];
  readonly hasFallbackOrEscalationSection: boolean;
  readonly versionNumber: number;
  readonly webUrl: string;
  readonly updatedIso: string;
}

export interface HarvestedWorkspaceContext {
  readonly siteUrl: string;
  readonly projectKey: string;
  readonly spaceId: string;
  readonly spaceName: string;
  readonly prioritizedPageId?: string;
  readonly confluencePages: readonly ConfluencePageEvidence[];
  readonly jiraIssues: readonly JiraIssueEvidence[];
  readonly jiraMetrics: JiraProjectMetrics;
  readonly creatableIssueTypes: readonly JiraCreatableIssueType[];
  readonly harvestedAtIso: string;
}

export type CriterionSignalKind =
  | 'BLOCKER_AND_BUG_HYGIENE'
  | 'DOCUMENT_AND_TICKET_ALIGNMENT'
  | 'SECURITY_AND_PRIVACY_POSTURE'
  | 'AI_SAFETY_AND_GUARDRAILS'
  | 'RELEASE_AND_ROLLBACK_READINESS'
  | 'BUSINESS_AND_STAKEHOLDER_READINESS';

export interface RubricCriterion {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  /** Percentage weight in (0, 100]; total across a framework must equal exactly 100. */
  readonly weightPercent: number;
  /** If true, INSUFFICIENT_DATA prevents READY verdict. */
  readonly mandatory: boolean;
  readonly signalKind: CriterionSignalKind;
  readonly expectedDocCategories: readonly DocumentCategory[];
  readonly requiredConfluenceKeywords: readonly string[];
  readonly requiredJiraLabels: readonly string[];
  readonly blockerJiraLabels: readonly string[];
}

export interface RubricFramework {
  readonly id: string;
  readonly name: string;
  readonly version: string;
  readonly isPreset: boolean;
  readonly description: string;
  readonly readyThresholdPercent: number;
  readonly criteria: readonly RubricCriterion[];
}

export interface CustomCriterionInput {
  readonly title: string;
  readonly description: string;
  readonly weightPercent: number;
  readonly mandatory: boolean;
  readonly expectedDocCategory: DocumentCategory;
  readonly requiredKeywordsCsv: string;
  readonly requiredJiraLabelsCsv: string;
  readonly blockerJiraLabelsCsv: string;
}

export interface CustomFrameworkInput {
  readonly id?: string;
  readonly name: string;
  readonly description: string;
  readonly readyThresholdPercent?: number;
  readonly criteria: readonly CustomCriterionInput[];
}

export interface EvidenceItem {
  readonly id: string;
  readonly source: EvidenceSourceType;
  readonly idOrKey: string;
  readonly title: string;
  readonly url: string;
  readonly verificationStatus: EvidenceVerificationStatus;
  readonly detail: string;
}

export interface CriterionEvaluationResult {
  readonly criterionId: string;
  readonly title: string;
  readonly description: string;
  readonly weightPercent: number;
  readonly mandatory: boolean;
  readonly status: CriterionStatus;
  /** Normalized deterministic evidence ratio E_i in [0, 1], or null when INSUFFICIENT_DATA. */
  readonly evidenceRatio: number | null;
  /** Weighted contribution (w_i * E_i), or null when INSUFFICIENT_DATA. */
  readonly weightedPoints: number | null;
  readonly evidenceItems: readonly EvidenceItem[];
  readonly rationale: string;
}

export interface ContradictionFinding {
  readonly id: string;
  readonly ruleCode:
    | 'RELEASE_READY_VS_OPEN_BLOCKERS'
    | 'SECURITY_PRIVACY_CLAIM_VS_OPEN_TICKETS'
    | 'AI_GUARDRAILS_CLAIM_VS_SAFETY_OR_FALLBACK_GAP'
    | 'TESTING_COMPLETE_VS_EXCESS_OPEN_BUG_RATIO';
  readonly severity: ContradictionSeverity;
  readonly title: string;
  readonly confluencePageId: string;
  readonly confluencePageTitle: string;
  readonly confluencePageUrl: string;
  readonly confluenceClaimExcerpt: string;
  readonly contradictingJiraKeys: readonly string[];
  readonly explanation: string;
  readonly recommendedRemediation: string;
}

export interface DeterministicOverruleRecord {
  readonly triggered: boolean;
  readonly ruleCode:
    | 'NONE'
    | 'OPEN_HARD_BLOCKER_TICKET'
    | 'CRITICAL_HIGH_CONTRADICTION'
    | 'MISSING_MANDATORY_EVIDENCE';
  readonly forcedStatus: VerdictStatus | null;
  readonly blockingReferences: readonly string[];
  readonly explanation: string;
}

export interface AdvisoryPersonaNote {
  readonly persona: AuditorPersonaId;
  readonly personaTitle: string;
  readonly stance: 'APPROVE' | 'CAUTION' | 'HOLD_RELEASE';
  readonly summary: string;
  readonly citedArtifacts: readonly string[];
  readonly recommendedActions: readonly string[];
}

export interface RemediationCandidate {
  readonly id: string;
  readonly sourceType: 'CONTRADICTION' | 'CRITERION_GAP' | 'HARD_BLOCKER';
  readonly severity: 'HIGH' | 'MEDIUM';
  readonly suggestedSummary: string;
  readonly gapDetails: string;
  readonly evidenceRefs: readonly string[];
}

export interface AuditSnapshotSummary {
  readonly auditId: string;
  readonly projectKey: string;
  readonly spaceId: string;
  readonly frameworkId: string;
  readonly frameworkName: string;
  readonly verdictStatus: VerdictStatus;
  readonly totalScorePercent: number | null;
  readonly openBlockersCount: number;
  readonly contradictionsCount: number;
  readonly evaluatedAtIso: string;
}

export interface AuditHistoryComparison {
  readonly projectKey: string;
  readonly frameworkId: string;
  readonly totalRunsCount: number;
  readonly baseline: AuditSnapshotSummary | null;
  readonly current: AuditSnapshotSummary | null;
  readonly scoreDeltaPercent: number | null;
  readonly recentRuns: readonly AuditSnapshotSummary[];
}

export interface AuditVerdict {
  readonly auditId: string;
  readonly siteUrl: string;
  readonly projectKey: string;
  readonly spaceId: string;
  readonly spaceName: string;
  readonly frameworkId: string;
  readonly frameworkName: string;
  readonly verdictStatus: VerdictStatus;
  /** Deterministic weighted score sum(w_i * E_i) in [0, 100], or null if unratable. */
  readonly totalScorePercent: number | null;
  readonly evaluatedWeightPercent: number;
  readonly jiraMetrics: JiraProjectMetrics;
  readonly inspectedPagesCount: number;
  readonly creatableIssueTypes: readonly JiraCreatableIssueType[];
  readonly overrule: DeterministicOverruleRecord;
  readonly criteriaResults: readonly CriterionEvaluationResult[];
  readonly contradictions: readonly ContradictionFinding[];
  readonly personaAdvisory: readonly AdvisoryPersonaNote[];
  readonly remediationCandidates: readonly RemediationCandidate[];
  readonly trackedRemediationIssues: readonly JiraIssueEvidence[];
  readonly historyComparison: AuditHistoryComparison;
  readonly evaluatedAtIso: string;
}

export interface AuditRequestInput {
  readonly projectKey: string;
  readonly spaceId: string;
  readonly frameworkId?: string;
  readonly confluencePageId?: string;
  readonly siteUrl?: string;
}

export interface ContradictionCheckInput {
  readonly projectKey: string;
  readonly spaceId: string;
  readonly confluencePageId?: string;
  readonly siteUrl?: string;
}

export interface ContradictionCheckResult {
  readonly projectKey: string;
  readonly spaceId: string;
  readonly spaceName: string;
  readonly inspectedPagesCount: number;
  readonly inspectedIssuesCount: number;
  readonly contradictions: readonly ContradictionFinding[];
  readonly checkedAtIso: string;
}

export interface CreateRemediationTicketInput {
  readonly projectKey: string;
  readonly summary: string;
  readonly auditId: string;
  readonly gapDetails?: string;
  readonly issueTypeId?: string;
  readonly missingEvidenceRefs?: readonly string[];
  readonly contradictionRefs?: readonly string[];
  readonly siteUrl?: string;
  /** Mandatory Human-in-the-Loop confirmation flag. */
  readonly humanApproved: boolean;
}

export interface CreateRemediationTicketResult {
  readonly created: boolean;
  readonly issueId: string;
  readonly issueKey: string;
  readonly issueTypeUsed: string;
  readonly issueUrl: string;
  readonly auditId: string;
  readonly createdAtIso: string;
}
