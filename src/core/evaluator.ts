// src/core/evaluator.ts

import {
  AdvisoryPersonaNote,
  AuditHistoryComparison,
  AuditSnapshotSummary,
  AuditVerdict,
  ConfluencePageEvidence,
  ContradictionFinding,
  CriterionEvaluationResult,
  DeterministicOverruleRecord,
  EvidenceItem,
  HarvestedWorkspaceContext,
  JiraIssueEvidence,
  RemediationCandidate,
  RubricCriterion,
  RubricFramework,
  VerdictStatus,
} from '../types/decisionReport';
import { validateRubricFramework } from './frameworks';

/**
 * Pillar 2B & Pillar 3A — Deterministic Weighted Scoring & Overrule Interlock Engine.
 *
 * Formula: S_total = sum(w_i * E_i), where sum(w_i) === 100% and E_i in [0, 1].
 *
 * Strictly enforces Zero-Camouflage Charter V2.0:
 * - Zero pseudo-random generation or fabricated confidence offsets.
 * - Missing evidence resolves explicitly to INSUFFICIENT_DATA (never silently defaulted to 100% or 0%).
 * - Deterministic Overrule Interlock forces BLOCKED_BY_EVIDENCE whenever any open hard blocker
 *   ticket (`security-blocker`, `p1-critical`, Blocker/Highest blocker) or HIGH-severity contradiction exists.
 */

const GLOBAL_HARD_BLOCKER_LABELS = new Set([
  'security-blocker',
  'p1-critical',
  'release-blocker',
  'privacy-blocker',
  'safety-blocker',
]);

function roundToTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundToFourDecimals(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function findMatchingConfluencePages(
  criterion: RubricCriterion,
  pages: readonly ConfluencePageEvidence[]
): readonly ConfluencePageEvidence[] {
  const expectedCategories = new Set(criterion.expectedDocCategories);
  return pages.filter((page) => {
    const categoryMatches = page.detectedCategories.some((cat) => expectedCategories.has(cat));
    if (categoryMatches) {
      return true;
    }
    if (criterion.requiredConfluenceKeywords.length === 0) {
      return false;
    }
    const textLower = `${page.title}\n${page.plainText}`.toLowerCase();
    return criterion.requiredConfluenceKeywords.some((kw) =>
      textLower.includes(kw.toLowerCase())
    );
  });
}

function computeConfluenceEvidenceRatio(
  criterion: RubricCriterion,
  matchedPages: readonly ConfluencePageEvidence[]
): number | null {
  if (matchedPages.length === 0) {
    return null;
  }

  const combinedText = matchedPages
    .map((page) => `${page.title}\n${page.plainText}`.toLowerCase())
    .join('\n');

  let ratio = 1;
  if (criterion.requiredConfluenceKeywords.length > 0) {
    const hitCount = criterion.requiredConfluenceKeywords.filter((kw) =>
      combinedText.includes(kw.toLowerCase())
    ).length;
    // Dedicated page existence provides 0.4 base; keyword coverage provides remaining 0.6.
    ratio = 0.4 + 0.6 * (hitCount / criterion.requiredConfluenceKeywords.length);
  }

  if (criterion.signalKind === 'AI_SAFETY_AND_GUARDRAILS') {
    const hasFallback = matchedPages.some((page) => page.hasFallbackOrEscalationSection);
    if (!hasFallback) {
      ratio = Math.min(ratio, 0.5);
    }
  }

  return roundToFourDecimals(Math.min(1, Math.max(0, ratio)));
}

function findCriterionBlockerIssues(
  criterion: RubricCriterion,
  issues: readonly JiraIssueEvidence[]
): readonly JiraIssueEvidence[] {
  const blockerLabelSet = new Set(criterion.blockerJiraLabels.map((label) => label.toLowerCase()));

  return issues.filter((issue) => {
    if (issue.isRemediationTicket || issue.statusCategoryKey === 'done') {
      return false;
    }

    const labelsLower = issue.labels.map((label) => label.toLowerCase());
    if (labelsLower.some((label) => blockerLabelSet.has(label))) {
      return true;
    }

    if (criterion.signalKind === 'BLOCKER_AND_BUG_HYGIENE' && issue.isBlockerOrHighestPriority) {
      return true;
    }

    if (
      criterion.signalKind === 'SECURITY_AND_PRIVACY_POSTURE' &&
      labelsLower.some(
        (label) =>
          (label.includes('security') || label.includes('privacy') || label.includes('vuln')) &&
          label.includes('blocker')
      )
    ) {
      return true;
    }

    return false;
  });
}

function evaluateCriterion(
  criterion: RubricCriterion,
  context: HarvestedWorkspaceContext
): CriterionEvaluationResult {
  const productIssues = context.jiraIssues.filter((issue) => !issue.isRemediationTicket);
  const matchedPages = findMatchingConfluencePages(criterion, context.confluencePages);
  const openCriterionBlockers = findCriterionBlockerIssues(criterion, productIssues);

  const requiredLabelSet = new Set(
    criterion.requiredJiraLabels.map((label) => label.toLowerCase())
  );
  const labeledIssues = productIssues.filter((issue) =>
    issue.labels.some((label) => requiredLabelSet.has(label.toLowerCase()))
  );

  // Also detect domain-relevant issues for specialized signal kinds
  const domainRelevantIssues: JiraIssueEvidence[] = [...labeledIssues];
  if (criterion.signalKind === 'BLOCKER_AND_BUG_HYGIENE') {
    for (const issue of productIssues.slice(0, 10)) {
      if (!domainRelevantIssues.some((existing) => existing.key === issue.key)) {
        domainRelevantIssues.push(issue);
      }
    }
  } else if (criterion.signalKind === 'SECURITY_AND_PRIVACY_POSTURE') {
    for (const issue of productIssues) {
      const hasSecPriv = issue.labels.some((l) =>
        /security|privacy|vuln|pii|gdpr/i.test(l)
      );
      if (hasSecPriv && !domainRelevantIssues.some((existing) => existing.key === issue.key)) {
        domainRelevantIssues.push(issue);
      }
    }
  } else if (criterion.signalKind === 'AI_SAFETY_AND_GUARDRAILS') {
    for (const issue of productIssues) {
      const hasSafety = issue.labels.some((l) =>
        /safety|guardrail|hallucination|hitl|ai/i.test(l)
      );
      if (hasSafety && !domainRelevantIssues.some((existing) => existing.key === issue.key)) {
        domainRelevantIssues.push(issue);
      }
    }
  }

  const evidenceItems: EvidenceItem[] = [];

  for (const page of matchedPages) {
    const matchedKeywords = criterion.requiredConfluenceKeywords.filter((kw) =>
      `${page.title}\n${page.plainText}`.toLowerCase().includes(kw.toLowerCase())
    );
    const fullCoverage =
      criterion.requiredConfluenceKeywords.length === 0 ||
      matchedKeywords.length === criterion.requiredConfluenceKeywords.length;

    evidenceItems.push({
      id: `conf-${criterion.id}-${page.pageId}`,
      source: 'CONFLUENCE',
      idOrKey: `Page #${page.pageId}`,
      title: page.title,
      url: page.webUrl,
      verificationStatus: fullCoverage ? 'VERIFIED' : 'PARTIAL',
      detail:
        criterion.requiredConfluenceKeywords.length > 0
          ? `Confluence v${page.versionNumber} (${matchedKeywords.length}/${criterion.requiredConfluenceKeywords.length} governance keywords matched)`
          : `Confluence v${page.versionNumber} (${page.detectedCategories.join(', ')})`,
    });
  }

  for (const blocker of openCriterionBlockers) {
    evidenceItems.push({
      id: `jira-blocker-${criterion.id}-${blocker.key}`,
      source: 'JIRA',
      idOrKey: blocker.key,
      title: blocker.summary,
      url: blocker.browseUrl,
      verificationStatus: 'HARD_BLOCKER',
      detail: `Open ${blocker.priorityName} ${blocker.issueTypeName} [${blocker.statusName}]`,
    });
  }

  for (const issue of domainRelevantIssues) {
    if (openCriterionBlockers.some((b) => b.key === issue.key)) {
      continue;
    }
    const isDone = issue.statusCategoryKey === 'done';
    evidenceItems.push({
      id: `jira-ev-${criterion.id}-${issue.key}`,
      source: 'JIRA',
      idOrKey: issue.key,
      title: issue.summary,
      url: issue.browseUrl,
      verificationStatus: isDone
        ? 'VERIFIED'
        : issue.hasDescription && issue.hasAcceptanceCriteria
          ? 'PARTIAL'
          : 'OPEN_GAP',
      detail: `${issue.issueTypeName} [${issue.statusName}] — AC: ${issue.hasAcceptanceCriteria ? 'Present' : 'Missing'}`,
    });
  }

  // Hard blocker on this criterion -> score = 0, status = BLOCKED
  if (openCriterionBlockers.length > 0) {
    const blockerKeys = openCriterionBlockers.map((item) => item.key).join(', ');
    return {
      criterionId: criterion.id,
      title: criterion.title,
      description: criterion.description,
      weightPercent: criterion.weightPercent,
      mandatory: criterion.mandatory,
      status: 'BLOCKED',
      evidenceRatio: 0,
      weightedPoints: 0,
      evidenceItems,
      rationale: `Blocked by ${openCriterionBlockers.length} unresolved Jira blocker issue(s): ${blockerKeys}.`,
    };
  }

  // Zero verifiable evidence in both Confluence and Jira -> INSUFFICIENT_DATA
  if (matchedPages.length === 0 && domainRelevantIssues.length === 0) {
    return {
      criterionId: criterion.id,
      title: criterion.title,
      description: criterion.description,
      weightPercent: criterion.weightPercent,
      mandatory: criterion.mandatory,
      status: 'INSUFFICIENT_DATA',
      evidenceRatio: null,
      weightedPoints: null,
      evidenceItems: [],
      rationale:
        'INSUFFICIENT_DATA: Zero matching Confluence documentation pages or Jira verification issues were found for this criterion.',
    };
  }

  const docRatio = computeConfluenceEvidenceRatio(criterion, matchedPages);

  let jiraRatio: number | null = null;
  if (criterion.signalKind === 'BLOCKER_AND_BUG_HYGIENE' && productIssues.length > 0) {
    const totalIssues = context.jiraMetrics.totalIssuesInspected;
    const specQualityRatio =
      (totalIssues - context.jiraMetrics.issuesMissingDescriptionOrAcCount) / totalIssues;
    const bugHygieneRatio =
      context.jiraMetrics.totalBugsCount > 0
        ? (context.jiraMetrics.totalBugsCount - context.jiraMetrics.openBugsCount) /
          context.jiraMetrics.totalBugsCount
        : 1;
    jiraRatio = roundToFourDecimals(0.5 * specQualityRatio + 0.5 * bugHygieneRatio);
  } else if (domainRelevantIssues.length > 0) {
    const doneCount = domainRelevantIssues.filter(
      (issue) => issue.statusCategoryKey === 'done'
    ).length;
    jiraRatio = roundToFourDecimals(doneCount / domainRelevantIssues.length);
  }

  let combinedRatio = 0;
  if (docRatio !== null && jiraRatio !== null) {
    combinedRatio = roundToFourDecimals(0.55 * docRatio + 0.45 * jiraRatio);
  } else if (docRatio !== null) {
    // Only Confluence doc exists without Jira verification tickets -> cap at 0.75 unless non-mandatory
    combinedRatio = roundToFourDecimals(criterion.mandatory ? Math.min(0.8, docRatio) : docRatio);
  } else if (jiraRatio !== null) {
    // Only Jira issues exist without expected Confluence spec page -> cap at 0.65
    combinedRatio = roundToFourDecimals(Math.min(0.65, jiraRatio));
  }

  const weightedPoints = roundToTwoDecimals(criterion.weightPercent * combinedRatio);
  const status = combinedRatio >= 0.85 ? 'VERIFIED' : 'PARTIAL';

  return {
    criterionId: criterion.id,
    title: criterion.title,
    description: criterion.description,
    weightPercent: criterion.weightPercent,
    mandatory: criterion.mandatory,
    status,
    evidenceRatio: combinedRatio,
    weightedPoints,
    evidenceItems,
    rationale: `Evaluated deterministically across ${matchedPages.length} Confluence page(s) and ${domainRelevantIssues.length} Jira issue(s) (E_i = ${combinedRatio}).`,
  };
}

/**
 * Pillar 3 — Deterministic Overrule Interlock.
 * Forces BLOCKED_BY_EVIDENCE if >= 1 open hard blocker or HIGH-severity contradiction exists.
 */
function evaluateDeterministicOverrule(
  context: HarvestedWorkspaceContext,
  criteriaResults: readonly CriterionEvaluationResult[],
  contradictions: readonly ContradictionFinding[]
): DeterministicOverruleRecord {
  const openHardBlockers = context.jiraIssues.filter((issue) => {
    if (issue.isRemediationTicket || issue.statusCategoryKey === 'done') {
      return false;
    }
    if (issue.isBlockerOrHighestPriority) {
      return true;
    }
    return issue.labels.some((label) => GLOBAL_HARD_BLOCKER_LABELS.has(label.toLowerCase()));
  });

  if (openHardBlockers.length > 0) {
    const keys = openHardBlockers.map((issue) => issue.key);
    return {
      triggered: true,
      ruleCode: 'OPEN_HARD_BLOCKER_TICKET',
      forcedStatus: 'BLOCKED_BY_EVIDENCE',
      blockingReferences: keys,
      explanation: `Deterministic Overrule forced BLOCKED_BY_EVIDENCE: ${openHardBlockers.length} unresolved hard-blocker Jira ticket(s) detected (${keys.join(', ')}). AI/advisory layers cannot override this gate.`,
    };
  }

  const highContradictions = contradictions.filter((item) => item.severity === 'HIGH');
  if (highContradictions.length > 0) {
    const refs = Array.from(
      new Set([
        ...highContradictions.map((c) => `Page #${c.confluencePageId}`),
        ...highContradictions.flatMap((c) => c.contradictingJiraKeys),
      ])
    );
    return {
      triggered: true,
      ruleCode: 'CRITICAL_HIGH_CONTRADICTION',
      forcedStatus: 'BLOCKED_BY_EVIDENCE',
      blockingReferences: refs,
      explanation: `Deterministic Overrule forced BLOCKED_BY_EVIDENCE: ${highContradictions.length} HIGH-severity claim contradiction(s) detected between Confluence documentation and live Jira tickets.`,
    };
  }

  const missingMandatory = criteriaResults.filter(
    (item) => item.mandatory && item.status === 'INSUFFICIENT_DATA'
  );
  if (missingMandatory.length > 0) {
    return {
      triggered: true,
      ruleCode: 'MISSING_MANDATORY_EVIDENCE',
      forcedStatus: 'INSUFFICIENT_DATA',
      blockingReferences: missingMandatory.map((item) => item.title),
      explanation: `Deterministic Interlock forced INSUFFICIENT_DATA: ${missingMandatory.length} mandatory rubric pillar(s) have zero verifiable artifacts (${missingMandatory
        .map((item) => item.title)
        .join(', ')}).`,
    };
  }

  return {
    triggered: false,
    ruleCode: 'NONE',
    forcedStatus: null,
    blockingReferences: [],
    explanation: 'No deterministic overrule interlock conditions triggered.',
  };
}

function buildMultiPersonaAdvisory(
  context: HarvestedWorkspaceContext,
  verdictStatus: VerdictStatus,
  criteriaResults: readonly CriterionEvaluationResult[],
  contradictions: readonly ContradictionFinding[]
): readonly AdvisoryPersonaNote[] {
  const stance: AdvisoryPersonaNote['stance'] =
    verdictStatus === 'READY'
      ? 'APPROVE'
      : verdictStatus === 'BLOCKED_BY_EVIDENCE'
        ? 'HOLD_RELEASE'
        : 'CAUTION';

  const openBlockerKeys = context.jiraIssues
    .filter(
      (i) => !i.isRemediationTicket && i.statusCategoryKey !== 'done' && i.isBlockerOrHighestPriority
    )
    .map((i) => i.key);

  const archDocs = context.confluencePages
    .filter((p) => p.detectedCategories.includes('ARCHITECTURE') || p.detectedCategories.includes('RELEASE_GUIDE'))
    .map((p) => `${p.title} (#${p.pageId})`);

  const secDocs = context.confluencePages
    .filter((p) => p.detectedCategories.includes('SECURITY_PRIVACY') || p.detectedCategories.includes('RISK_AI_GOVERNANCE'))
    .map((p) => `${p.title} (#${p.pageId})`);

  const prdDocs = context.confluencePages
    .filter((p) => p.detectedCategories.includes('PRD') || p.detectedCategories.includes('BUSINESS_PRICING'))
    .map((p) => `${p.title} (#${p.pageId})`);

  const insufficientTitles = criteriaResults
    .filter((c) => c.status === 'INSUFFICIENT_DATA')
    .map((c) => c.title);

  return [
    {
      persona: 'SYSTEM_ARCHITECT',
      personaTitle: 'System Architect',
      stance,
      summary:
        openBlockerKeys.length > 0
          ? `Hold deployment: ${openBlockerKeys.length} active blocker/highest-priority issue(s) (${openBlockerKeys.join(', ')}) and ${context.jiraMetrics.openBugsCount} open bug(s) threaten technical stability.`
          : `Inspected ${context.jiraMetrics.totalIssuesInspected} Jira issue(s) and ${archDocs.length} architecture/release page(s). ${context.jiraMetrics.issuesMissingDescriptionOrAcCount} issue(s) still lack full descriptions or acceptance criteria.`,
      citedArtifacts: [...openBlockerKeys.slice(0, 4), ...archDocs.slice(0, 3)],
      recommendedActions: [
        ...(openBlockerKeys.length > 0
          ? [`Resolve blocking engineering ticket(s): ${openBlockerKeys.join(', ')}.`]
          : []),
        ...(archDocs.length === 0
          ? ['Publish an Architecture & Rollback Runbook page in the selected Confluence space.']
          : []),
        ...(context.jiraMetrics.issuesMissingDescriptionOrAcCount > 0
          ? [
              `Backfill clear Acceptance Criteria on ${context.jiraMetrics.issuesMissingDescriptionOrAcCount} incomplete Jira issue(s).`,
            ]
          : ['Maintain regression suite and rollback verification before release cutover.']),
      ],
    },
    {
      persona: 'RISK_AND_SAFETY_OFFICER',
      personaTitle: 'Risk & Safety Officer',
      stance:
        contradictions.length > 0 ||
        context.jiraMetrics.openSecurityIssuesCount > 0 ||
        context.jiraMetrics.openPrivacyIssuesCount > 0 ||
        context.jiraMetrics.openSafetyIssuesCount > 0
          ? 'HOLD_RELEASE'
          : stance,
      summary:
        contradictions.length > 0
          ? `Detected ${contradictions.length} documentary claim contradiction(s) alongside ${context.jiraMetrics.openSecurityIssuesCount} security, ${context.jiraMetrics.openPrivacyIssuesCount} privacy, and ${context.jiraMetrics.openSafetyIssuesCount} AI-safety open ticket(s).`
          : `Zero claim contradictions found; ${secDocs.length} security/AI-governance Confluence document(s) verified.`,
      citedArtifacts: [
        ...contradictions.map((c) => `${c.confluencePageTitle} (#${c.confluencePageId})`),
        ...secDocs.slice(0, 3),
      ],
      recommendedActions:
        contradictions.length > 0 || secDocs.length === 0
          ? [
              'Reconcile all Confluence readiness/security claims with open Jira risk tickets before sign-off.',
              'Ensure explicit AI Fallback & Human-in-the-Loop Escalation documentation is published.',
            ]
          : ['Continue enforcing least-privilege OAuth scopes and human-approved remediation workflows.'],
    },
    {
      persona: 'PRODUCT_BUSINESS_ADVISOR',
      personaTitle: 'Product / Business Advisor',
      stance,
      summary:
        insufficientTitles.length > 0
          ? `Decision posture is ${verdictStatus}: missing verifiable artifacts in ${insufficientTitles.join(', ')}.`
          : `Evaluated ${prdDocs.length} PRD/business page(s); overall governance posture is ${verdictStatus}.`,
      citedArtifacts: prdDocs.slice(0, 4),
      recommendedActions:
        verdictStatus === 'READY'
          ? ['Proceed with stakeholder go-live communication referencing this Audit ID.']
          : [
              'Create tracked Jira remediation tickets via Human-in-the-Loop approval for every unverified pillar before external launch.',
            ],
    },
  ];
}

function buildRemediationCandidates(
  projectKey: string,
  criteriaResults: readonly CriterionEvaluationResult[],
  contradictions: readonly ContradictionFinding[]
): readonly RemediationCandidate[] {
  const candidates: RemediationCandidate[] = [];

  for (const contradiction of contradictions) {
    candidates.push({
      id: `rem-${contradiction.id}`,
      sourceType: 'CONTRADICTION',
      severity: contradiction.severity,
      suggestedSummary: `[ADR Governance] Reconcile contradiction: ${contradiction.title}`,
      gapDetails: `${contradiction.explanation}\nClaim excerpt on Confluence page "${contradiction.confluencePageTitle}" (#${contradiction.confluencePageId}): "${contradiction.confluenceClaimExcerpt}".\nRecommended Action: ${contradiction.recommendedRemediation}`,
      evidenceRefs: [
        `Confluence Page #${contradiction.confluencePageId} (${contradiction.confluencePageTitle})`,
        ...contradiction.contradictingJiraKeys,
      ],
    });
  }

  for (const criterion of criteriaResults) {
    if (criterion.status === 'BLOCKED') {
      const refs = criterion.evidenceItems
        .filter((e) => e.verificationStatus === 'HARD_BLOCKER')
        .map((e) => e.idOrKey);
      candidates.push({
        id: `rem-blocked-${criterion.criterionId}`,
        sourceType: 'HARD_BLOCKER',
        severity: 'HIGH',
        suggestedSummary: `[ADR Blocker] Unblock governance pillar: ${criterion.title}`,
        gapDetails: `Rubric pillar "${criterion.title}" (${criterion.weightPercent}% weight) is BLOCKED in project ${projectKey}.\n${criterion.rationale}`,
        evidenceRefs: refs,
      });
    } else if (criterion.status === 'INSUFFICIENT_DATA' || (criterion.evidenceRatio !== null && criterion.evidenceRatio < 0.75)) {
      candidates.push({
        id: `rem-gap-${criterion.criterionId}`,
        sourceType: 'CRITERION_GAP',
        severity: criterion.mandatory ? 'HIGH' : 'MEDIUM',
        suggestedSummary: `[ADR Evidence Gap] Provide verification artifacts for: ${criterion.title}`,
        gapDetails: `Rubric pillar "${criterion.title}" (${criterion.weightPercent}% weight, mandatory=${criterion.mandatory}) requires verifiable Confluence documentation and/or closed Jira verification tickets.\nCurrent Rationale: ${criterion.rationale}`,
        evidenceRefs: criterion.evidenceItems.map((e) => `${e.idOrKey}: ${e.title}`).slice(0, 5),
      });
    }
  }

  return candidates;
}

/**
 * Runs deterministic weighted rubric evaluation, overrule interlock, and advisory synthesis.
 */
export function evaluateWorkspaceGovernance(
  context: HarvestedWorkspaceContext,
  rawFramework: RubricFramework,
  contradictions: readonly ContradictionFinding[],
  priorHistory?: AuditHistoryComparison
): { verdict: AuditVerdict; snapshot: AuditSnapshotSummary } {
  const framework = validateRubricFramework(rawFramework);
  const criteriaResults = framework.criteria.map((criterion) =>
    evaluateCriterion(criterion, context)
  );

  const ratableResults = criteriaResults.filter(
    (item): item is CriterionEvaluationResult & { weightedPoints: number } =>
      item.weightedPoints !== null
  );

  const evaluatedWeightPercent = ratableResults.reduce(
    (sum, item) => sum + item.weightPercent,
    0
  );

  const totalScorePercent =
    ratableResults.length > 0
      ? roundToTwoDecimals(ratableResults.reduce((sum, item) => sum + item.weightedPoints, 0))
      : null;

  const overrule = evaluateDeterministicOverrule(context, criteriaResults, contradictions);

  let verdictStatus: VerdictStatus;
  if (overrule.triggered && overrule.forcedStatus !== null) {
    verdictStatus = overrule.forcedStatus;
  } else if (totalScorePercent === null || evaluatedWeightPercent === 0) {
    verdictStatus = 'INSUFFICIENT_DATA';
  } else if (
    evaluatedWeightPercent === 100 &&
    totalScorePercent >= framework.readyThresholdPercent &&
    !criteriaResults.some((item) => item.status === 'BLOCKED')
  ) {
    verdictStatus = 'READY';
  } else {
    verdictStatus = 'NEEDS_WORK';
  }

  const evaluatedAtIso = new Date().toISOString();
  const auditId = `ADR-${context.projectKey}-${context.spaceId}-${Date.parse(evaluatedAtIso)}`;

  const snapshot: AuditSnapshotSummary = {
    auditId,
    projectKey: context.projectKey,
    spaceId: context.spaceId,
    frameworkId: framework.id,
    frameworkName: framework.name,
    verdictStatus,
    totalScorePercent,
    openBlockersCount: context.jiraMetrics.openBlockersCount,
    contradictionsCount: contradictions.length,
    evaluatedAtIso,
  };

  const fallbackHistory: AuditHistoryComparison = priorHistory ?? {
    projectKey: context.projectKey,
    frameworkId: framework.id,
    totalRunsCount: 1,
    baseline: snapshot,
    current: snapshot,
    scoreDeltaPercent: 0,
    recentRuns: [snapshot],
  };

  const verdict: AuditVerdict = {
    auditId,
    siteUrl: context.siteUrl,
    projectKey: context.projectKey,
    spaceId: context.spaceId,
    spaceName: context.spaceName,
    frameworkId: framework.id,
    frameworkName: framework.name,
    verdictStatus,
    totalScorePercent,
    evaluatedWeightPercent,
    jiraMetrics: context.jiraMetrics,
    inspectedPagesCount: context.confluencePages.length,
    creatableIssueTypes: context.creatableIssueTypes,
    overrule,
    criteriaResults,
    contradictions,
    personaAdvisory: buildMultiPersonaAdvisory(
      context,
      verdictStatus,
      criteriaResults,
      contradictions
    ),
    remediationCandidates: buildRemediationCandidates(
      context.projectKey,
      criteriaResults,
      contradictions
    ),
    trackedRemediationIssues: context.jiraIssues.filter((issue) => issue.isRemediationTicket),
    historyComparison: fallbackHistory,
    evaluatedAtIso,
  };

  return { verdict, snapshot };
}
