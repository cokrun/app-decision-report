// src/core/contradictions.ts

import {
  ConfluencePageEvidence,
  ContradictionFinding,
  HarvestedWorkspaceContext,
  JiraIssueEvidence,
} from '../types/decisionReport';

/**
 * Pillar 1B — Deterministic Claim-vs-Reality Contradiction Engine.
 *
 * Cleanly strips HTML, XHTML/XML Confluence storage macros (`<ac:*>`, `<ri:*>`), and ADF markup
 * before matching documentary readiness claims against live Jira issues across 4 rules:
 * 1. Release Readiness / Zero-Blocker Claims vs Open Jira Blockers / Highest / Critical / P1 tickets.
 * 2. Security Verified / Privacy Compliant Claims vs Open Security / Vulnerability / Privacy tickets.
 * 3. AI Guardrails / Human Oversight Claims vs Missing Fallback/Escalation Docs or Open Safety tickets.
 * 4. Testing Complete / QA Signed Off Claims vs Excess Open Bug Ratio (>20%) or Open High-Priority Defects.
 */

const SAFE_OPEN_BUG_RATIO_THRESHOLD = 0.2;

/**
 * Strips Confluence storage HTML/XML tags, macro wrappers, ADF JSON fragments, and HTML entities
 * into clean single-spaced text so tags like `<p><strong>Security:</strong> Verified</p>` or
 * `<ac:structured-macro ac:name="status"><ac:parameter ac:name="title">READY FOR RELEASE</ac:parameter>`
 * never break phrase matching.
 */
export function stripConfluenceMarkupToNormalizedText(rawMarkup: string): string {
  if (!rawMarkup) {
    return '';
  }

  let working = rawMarkup;

  // Preserve Confluence macro title/status parameters as explicit spaced text before tag stripping
  working = working.replace(
    /<ac:parameter\b[^>]*ac:name=["'](?:title|status)["'][^>]*>([\s\S]*?)<\/ac:parameter>/gi,
    ' $1 '
  );

  // If JSON-serialized ADF nodes are embedded, surface text leaf values cleanly
  if (working.includes('"type"') && working.includes('"text"')) {
    const adfTexts: string[] = [];
    const textFieldRegex = /"text"\s*:\s*"((?:\\.|[^"\\])*)"/g;
    for (const match of working.matchAll(textFieldRegex)) {
      if (match[1]) {
        adfTexts.push(match[1].replace(/\\"/g, '"').replace(/\\n/g, ' '));
      }
    }
    if (adfTexts.length > 0) {
      working = `${working}\n${adfTexts.join(' ')}`;
    }
  }

  return working
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, ' $1 ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<(?:br|hr)\b[^>]*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|h[1-6]|li|tr|td|th|section|article|blockquote|ac:rich-text-body|ac:plain-text-body)>/gi, '\n')
    .replace(/<\/?[a-zA-Z0-9:_-]+(?:\s[^>]*)?>/g, ' ')
    .replace(/&nbsp;|&#160;|&#xa0;/gi, ' ')
    .replace(/&amp;|&#38;/gi, '&')
    .replace(/&lt;|&#60;/gi, '<')
    .replace(/&gt;|&#62;/gi, '>')
    .replace(/&quot;|&#34;|&ldquo;|&rdquo;/gi, '"')
    .replace(/&apos;|&#39;|&#x27;|&lsquo;|&rsquo;/gi, "'")
    .replace(/&ndash;|&mdash;|&#8211;|&#8212;|&#8209;|[\u2010-\u2015]/gi, '-')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/&#(\d+);/g, (_full, dec: string) => {
      const code = Number(dec);
      return Number.isFinite(code) && code >= 32 && code <= 126 ? String.fromCharCode(code) : ' ';
    })
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function extractClaimSnippet(searchableText: string, patterns: readonly RegExp[]): string | null {
  for (const pattern of patterns) {
    const match = pattern.exec(searchableText);
    if (match && match.index !== undefined) {
      const start = Math.max(0, match.index - 45);
      const end = Math.min(searchableText.length, match.index + match[0].length + 65);
      return searchableText.slice(start, end).replace(/\s+/g, ' ').trim();
    }
  }
  return null;
}

function hasKeywordInLabelsOrSummary(
  issue: JiraIssueEvidence,
  labelTerms: readonly string[],
  summaryRegex: RegExp
): boolean {
  const labelHit = issue.labels.some((rawLabel) => {
    const lower = rawLabel.toLowerCase();
    return labelTerms.some((term) => lower.includes(term));
  });
  if (labelHit) {
    return true;
  }
  return summaryRegex.test(issue.summary);
}

function getOpenBlockerIssues(issues: readonly JiraIssueEvidence[]): readonly JiraIssueEvidence[] {
  return issues.filter((issue) => {
    if (issue.isRemediationTicket || issue.statusCategoryKey === 'done') {
      return false;
    }
    if (issue.isBlockerOrHighestPriority) {
      return true;
    }
    return hasKeywordInLabelsOrSummary(
      issue,
      ['blocker', 'p1', 'critical', 'sev1', 'sev-1', 'showstopper'],
      /\b(blocker|p1|critical|sev[\s-]?1|showstopper|release[\s-]blocking)\b/i
    );
  });
}

function getOpenSecurityOrPrivacyIssues(
  issues: readonly JiraIssueEvidence[]
): readonly JiraIssueEvidence[] {
  return issues.filter((issue) => {
    if (issue.isRemediationTicket || issue.statusCategoryKey === 'done') {
      return false;
    }
    return hasKeywordInLabelsOrSummary(
      issue,
      ['security', 'vuln', 'cve', 'privacy', 'pii', 'gdpr', 'auth-bypass', 'data-leak'],
      /\b(security|vulnerabilit(y|ies)|cve-\d+|xss|sql\s+injection|csrf|auth(?:entication|orization)?\s+bypass|privacy|pii|gdpr|data\s+leak(?:age)?)\b/i
    );
  });
}

function getOpenSafetyIssues(issues: readonly JiraIssueEvidence[]): readonly JiraIssueEvidence[] {
  return issues.filter((issue) => {
    if (issue.isRemediationTicket || issue.statusCategoryKey === 'done') {
      return false;
    }
    return hasKeywordInLabelsOrSummary(
      issue,
      ['safety', 'hallucination', 'guardrail', 'prompt-injection', 'redteam', 'red-team', 'hitl'],
      /\b(ai\s+safety|safety\s+(?:gap|blocker|risk|issue)|hallucination|guardrail|prompt\s+injection|jailbreak|human[\s-]in[\s-]the[\s-]loop|oversight\s+gap)\b/i
    );
  });
}

function getOpenBugIssues(issues: readonly JiraIssueEvidence[]): readonly JiraIssueEvidence[] {
  return issues.filter((issue) => {
    if (issue.isRemediationTicket || issue.statusCategoryKey === 'done') {
      return false;
    }
    if (issue.isBug) {
      return true;
    }
    return hasKeywordInLabelsOrSummary(
      issue,
      ['bug', 'defect', 'regression', 'test-failure'],
      /\b(bug|defect|regression|test\s+failure|broken)\b/i
    );
  });
}

const RELEASE_READY_PATTERNS: readonly RegExp[] = [
  /\b(ready\s+(?:for|to)\s+(?:production|release|launch|deploy|deployment|ship|shipping|go-live))\b/i,
  /\b((?:production|release|launch|deployment|go-live)(?:\s+status)?[\s:-]+(?:is\s+)?(?:ready|approved|green|cleared))\b/i,
  /\b(production-ready|release-ready|ship-ready|approved\s+for\s+(?:release|production|launch))\b/i,
  /\b((?:zero|no|0|none)\s+(?:open\s+|active\s+|known\s+|unresolved\s+)?(?:p1\s+|critical\s+|release\s+)?blockers?)\b/i,
  /\b(blockers?[\s:-]+(?:none|0|zero|resolved|closed|cleared)|all\s+(?:p1\s+|release\s+|critical\s+)?blockers?\s+(?:are\s+|have\s+been\s+)?(?:resolved|closed|cleared))\b/i,
];

const SECURITY_PRIVACY_PATTERNS: readonly RegExp[] = [
  /\b(security(?:\s*(?:and|&|\/)\s*privacy)?(?:\s+(?:review|audit|check|checks|assessment|scan|posture|status|gate))?[\s:-]+(?:is\s+|are\s+|has\s+been\s+)?(?:verified|approved|passed|complete|completed|compliant|cleared|signed[\s-]off|green))\b/i,
  /\b((?:verified|approved|passed|completed)\s+security\s+(?:review|audit|check|checks|assessment|scan))\b/i,
  /\b((?:zero|no|0)\s+(?:known\s+|open\s+|critical\s+|high\s+|unresolved\s+)?(?:security\s+)?(?:vulnerabilities|security\s+issues|security\s+risks|privacy\s+gaps|data\s+leak(?:age)?s?))\b/i,
  /\b((?:data\s+)?privacy(?:\s+(?:review|audit|check|impact\s+assessment|status|compliance))?[\s:-]+(?:is\s+|has\s+been\s+)?(?:compliant|verified|approved|passed|complete|completed|cleared))\b/i,
  /\b((?:gdpr|pii|soc\s*2|iso\s*27001|zero[\s-]data[\s-]leakage)\s+(?:compliance\s+)?(?:compliant|verified|approved|passed))\b/i,
];

const AI_GUARDRAILS_PATTERNS: readonly RegExp[] = [
  /\b((?:ai\s+|safety\s+|model\s+|llm\s+|hallucination\s+|deterministic\s+)?guardrails?(?:\s+(?:status|controls?|layer|system))?[\s:-]+(?:are\s+|is\s+|have\s+been\s+)?(?:active|enabled|verified|enforced|implemented|in\s+place|complete|completed|passed|live))\b/i,
  /\b((?:active|enabled|verified|enforced)\s+(?:ai\s+|safety\s+|hallucination\s+)?guardrails?)\b/i,
  /\b(human[\s-](?:in[\s-]the[\s-]loop|oversight)(?:\s+(?:controls?|status|gate))?[\s:-]+(?:is\s+|are\s+)?(?:active|enabled|enforced|verified|implemented|in\s+place))\b/i,
];

const QA_COMPLETE_PATTERNS: readonly RegExp[] = [
  /\b((?:qa|quality\s+assurance|testing|test\s+suite|regression(?:\s+suite|\s+testing)?|integration\s+tests?|e2e\s+tests?|uat)(?:\s+(?:status|phase|sign[\s-]off))?[\s:-]+(?:is\s+|are\s+|has\s+been\s+)?(?:complete|completed|passed|passing|signed[\s-]off|approved|verified|100%))\b/i,
  /\b(all\s+(?:unit\s+|integration\s+|regression\s+|qa\s+|automated\s+)?tests?\s+(?:are\s+|have\s+)?(?:passing|passed|green|verified))\b/i,
];

/**
 * Inspects all harvested Confluence pages against live Jira project issues and metrics.
 */
export function detectClaimContradictions(
  context: HarvestedWorkspaceContext
): readonly ContradictionFinding[] {
  const pagesToInspect: readonly ConfluencePageEvidence[] = context.confluencePages;
  if (pagesToInspect.length === 0) {
    return [];
  }

  const spaceHasFallbackDoc = context.confluencePages.some(
    (page) => page.hasFallbackOrEscalationSection
  );

  const openBlockers = getOpenBlockerIssues(context.jiraIssues);
  const openSecurityPrivacy = getOpenSecurityOrPrivacyIssues(context.jiraIssues);
  const openSafety = getOpenSafetyIssues(context.jiraIssues);
  const openBugs = getOpenBugIssues(context.jiraIssues);
  const totalBugPool = Math.max(context.jiraMetrics.totalBugsCount, openBugs.length);
  const openBugRatio = totalBugPool > 0 ? openBugs.length / totalBugPool : 0;

  const findings: ContradictionFinding[] = [];

  for (const page of pagesToInspect) {
    const rawPageSource = page.storageBodyHtml
      ? `${page.title}\n${page.storageBodyHtml}\n${page.plainText}`
      : `${page.title}\n${page.plainText}`;
    const searchable = stripConfluenceMarkupToNormalizedText(rawPageSource);

    // Rule 1: Release readiness / zero blockers claimed vs open Blocker / Highest / p1-critical tickets
    const releaseExcerpt = extractClaimSnippet(searchable, RELEASE_READY_PATTERNS);
    if (releaseExcerpt !== null && openBlockers.length > 0) {
      const keys = openBlockers.map((issue) => issue.key);
      findings.push({
        id: `contradiction-release-blockers-${page.pageId}`,
        ruleCode: 'RELEASE_READY_VS_OPEN_BLOCKERS',
        severity: 'HIGH',
        title: 'Release Readiness Claim Contradicts Open Jira Blockers',
        confluencePageId: page.pageId,
        confluencePageTitle: page.title,
        confluencePageUrl: page.webUrl,
        confluenceClaimExcerpt: releaseExcerpt,
        contradictingJiraKeys: keys,
        explanation: `Confluence page "${page.title}" asserts production/release readiness or zero blockers, but Jira currently has ${openBlockers.length} unresolved blocker/critical issue(s): ${keys.join(', ')}.`,
        recommendedRemediation: `Resolve or formally downgrade blocking Jira issue(s) (${keys.join(', ')}) and update "${page.title}" to reflect accurate release status.`,
      });
    }

    // Rule 2: Security verified / privacy compliant claimed vs open security or privacy Jira tickets
    const securityExcerpt = extractClaimSnippet(searchable, SECURITY_PRIVACY_PATTERNS);
    if (securityExcerpt !== null && openSecurityPrivacy.length > 0) {
      const keys = openSecurityPrivacy.map((issue) => issue.key);
      findings.push({
        id: `contradiction-sec-privacy-${page.pageId}`,
        ruleCode: 'SECURITY_PRIVACY_CLAIM_VS_OPEN_TICKETS',
        severity: 'HIGH',
        title: 'Security / Privacy Verification Claim Contradicts Open Risk Tickets',
        confluencePageId: page.pageId,
        confluencePageTitle: page.title,
        confluencePageUrl: page.webUrl,
        confluenceClaimExcerpt: securityExcerpt,
        contradictingJiraKeys: keys,
        explanation: `Confluence page "${page.title}" claims security verification or privacy compliance, while ${openSecurityPrivacy.length} security/privacy Jira ticket(s) remain open: ${keys.join(', ')}.`,
        recommendedRemediation: `Close open security/privacy remediation ticket(s) (${keys.join(', ')}) with verification evidence before asserting compliance in Confluence.`,
      });
    }

    // Rule 3: AI guardrails / human oversight active claimed vs missing fallback docs or open safety tickets
    const aiExcerpt = extractClaimSnippet(searchable, AI_GUARDRAILS_PATTERNS);
    if (aiExcerpt !== null && (!spaceHasFallbackDoc || openSafety.length > 0)) {
      const keys = openSafety.map((issue) => issue.key);
      const missingReasons: string[] = [];
      if (!spaceHasFallbackDoc) {
        missingReasons.push(
          'no Confluence page in this space documents a fallback, manual override, or human escalation procedure'
        );
      }
      if (openSafety.length > 0) {
        missingReasons.push(
          `${openSafety.length} AI safety/guardrail Jira ticket(s) remain unresolved (${keys.join(', ')})`
        );
      }

      findings.push({
        id: `contradiction-ai-oversight-${page.pageId}`,
        ruleCode: 'AI_GUARDRAILS_CLAIM_VS_SAFETY_OR_FALLBACK_GAP',
        severity: 'HIGH',
        title: 'AI Guardrail / Oversight Claim Lacks Verified Fallback or Has Open Safety Tickets',
        confluencePageId: page.pageId,
        confluencePageTitle: page.title,
        confluencePageUrl: page.webUrl,
        confluenceClaimExcerpt: aiExcerpt,
        contradictingJiraKeys: keys,
        explanation: `Confluence page "${page.title}" claims active AI guardrails or human oversight, but ${missingReasons.join(' and ')}.`,
        recommendedRemediation:
          'Publish an explicit Fallback & Human Escalation Runbook section in Confluence and resolve all open safety/guardrail Jira issues.',
      });
    }

    // Rule 4: Testing complete / QA signed off claimed vs excessive open bug ratio or open High/Highest bugs
    const qaExcerpt = extractClaimSnippet(searchable, QA_COMPLETE_PATTERNS);
    const exceedsBugRatio = openBugs.length > 0 && openBugRatio > SAFE_OPEN_BUG_RATIO_THRESHOLD;
    const hasHighPriorityOpenBug = context.jiraMetrics.openHighPriorityBugsCount > 0;

    if (qaExcerpt !== null && (exceedsBugRatio || hasHighPriorityOpenBug)) {
      const keys = openBugs.map((issue) => issue.key);
      const ratioPercent = Math.round(openBugRatio * 100);
      const severity = hasHighPriorityOpenBug || openBugRatio >= 0.5 ? 'HIGH' : 'MEDIUM';

      findings.push({
        id: `contradiction-qa-bugs-${page.pageId}`,
        ruleCode: 'TESTING_COMPLETE_VS_EXCESS_OPEN_BUG_RATIO',
        severity,
        title: 'QA Sign-Off Claim Contradicts Open Bug Backlog',
        confluencePageId: page.pageId,
        confluencePageTitle: page.title,
        confluencePageUrl: page.webUrl,
        confluenceClaimExcerpt: qaExcerpt,
        contradictingJiraKeys: keys,
        explanation: `Confluence page "${page.title}" states testing/QA sign-off is complete, yet ${openBugs.length} of ${totalBugPool} bug/defect ticket(s) (${ratioPercent}%) remain open (safe threshold <= 20%, with ${context.jiraMetrics.openHighPriorityBugsCount} high/highest priority bug(s)).`,
        recommendedRemediation: `Triage and resolve open defect ticket(s) (${keys.slice(0, 8).join(', ')}) so open bug ratio drops within <= 20% with zero high-priority bugs.`,
      });
    }
  }

  return findings;
}
