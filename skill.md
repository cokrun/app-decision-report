<!-- skill.md -->
# App Decision Report — Shift-Left Governance Skill (`rovo:mcp`)

## Overview

Use this skill in any MCP-compatible IDE or coding agent (VS Code, Cursor, Claude Code, Antigravity, or Atlassian Rovo) to execute deterministic software/AI governance audits, detect contradictions between Confluence documentation claims and live Jira tickets, and create Human-in-the-Loop Jira remediation issues via the **App Decision Report MCP** server (`app-decision-report-mcp-server`).

All operations strictly obey the **Zero-Camouflage Charter V2.0**:
- **Zero Synthetic Fallbacks (`FAIL_LOUD`):** Non-2xx Jira/Confluence responses return structured HTTP error diagnostics (`status: "FAIL_LOUD"`).
- **Evidence-Backed Scoring (`INSUFFICIENT_DATA`):** Criteria without verifiable Jira issues or Confluence pages resolve to `INSUFFICIENT_DATA` (`evidenceRatio: null`).
- **Deterministic Overrule (`BLOCKED_BY_EVIDENCE`):** Any open hard blocker (`security-blocker`, `p1-critical`, or Blocker/Highest priority issue) or `HIGH`-severity claim contradiction forces `verdictStatus: "BLOCKED_BY_EVIDENCE"` regardless of total score.

---

## Exposed MCP Tools & Exact Schemas

### 1. `run_decision_audit` (Manifest Action Key: `run-decision-audit-action`)

Runs the full 5-Pillar inspection, contradiction check, weighted rubric calculation ($S_{\text{total}} = \sum (w_i \times E_i)$), Deterministic Overrule check, and Baseline-vs-Current audit history comparison.

#### Input Parameters
```json
{
  "projectKey": "ENG",
  "spaceId": "98305",
  "frameworkId": "software-release-readiness",
  "confluencePageId": "131074"
}
```
- `projectKey` (`string`, required): Uppercase Jira project key (e.g., `"ENG"`).
- `spaceId` (`string`, required): Numeric Confluence REST API v2 space ID.
- `frameworkId` (`string`, optional): `"software-release-readiness"` (default), `"responsible-ai-risk-governance"`, `"product-business-viability"`, or a saved `custom-*` framework ID.
- `confluencePageId` (`string`, optional): Optional numeric Confluence page ID to guarantee inclusion alongside space pages.

#### JSON Response Envelope (`ToolExecutionResponse<AuditVerdict>`)
```json
{
  "ok": true,
  "data": {
    "auditId": "ADR-ENG-98305-1764231600000",
    "projectKey": "ENG",
    "spaceId": "98305",
    "spaceName": "Engineering Specs",
    "frameworkId": "software-release-readiness",
    "frameworkName": "Software & Release Readiness",
    "verdictStatus": "BLOCKED_BY_EVIDENCE",
    "totalScorePercent": 78.5,
    "evaluatedWeightPercent": 100,
    "overrule": {
      "triggered": true,
      "ruleCode": "OPEN_HARD_BLOCKER_TICKET",
      "forcedStatus": "BLOCKED_BY_EVIDENCE",
      "blockingReferences": ["ENG-42"],
      "explanation": "Deterministic Overrule forced BLOCKED_BY_EVIDENCE: 1 unresolved hard-blocker Jira ticket(s) detected (ENG-42)."
    },
    "criteriaResults": [],
    "contradictions": [],
    "personaAdvisory": [],
    "remediationCandidates": [],
    "historyComparison": {
      "projectKey": "ENG",
      "frameworkId": "software-release-readiness",
      "totalRunsCount": 2,
      "baseline": {},
      "current": {},
      "scoreDeltaPercent": 6.5,
      "recentRuns": []
    },
    "evaluatedAtIso": "2026-11-27T08:20:00.000Z"
  }
}
```

---

### 2. `check_claim_contradictions` (Manifest Action Key: `check-claim-contradictions-action`)

Executes targeted Pillar 1 contradiction detection across 4 deterministic rules (Release Ready vs Open Blockers, Security/Privacy Verified vs Open Risk Tickets, AI Guardrails Active vs Missing Fallback/Safety Tickets, QA Signed Off vs Excess Open Bug Ratio).

#### Input Parameters
```json
{
  "projectKey": "ENG",
  "spaceId": "98305",
  "confluencePageId": "131074"
}
```

#### JSON Response Envelope (`ToolExecutionResponse<ContradictionCheckResult>`)
```json
{
  "ok": true,
  "data": {
    "projectKey": "ENG",
    "spaceId": "98305",
    "spaceName": "Engineering Specs",
    "inspectedPagesCount": 6,
    "inspectedIssuesCount": 24,
    "contradictions": [
      {
        "id": "contradiction-release-blockers-131074",
        "ruleCode": "RELEASE_READY_VS_OPEN_BLOCKERS",
        "severity": "HIGH",
        "title": "Release Readiness Claim Contradicts Open Jira Blockers",
        "confluencePageId": "131074",
        "confluencePageTitle": "v2.4 Release Readiness Checklist",
        "confluencePageUrl": "https://example.atlassian.net/wiki/spaces/ENG/pages/131074",
        "confluenceClaimExcerpt": "Status: Production Ready with zero open blockers.",
        "contradictingJiraKeys": ["ENG-42"],
        "explanation": "Confluence page asserts production/release readiness, but Jira has 1 unresolved blocker issue: ENG-42.",
        "recommendedRemediation": "Resolve ENG-42 and update the Confluence status."
      }
    ],
    "checkedAtIso": "2026-11-27T08:20:00.000Z"
  }
}
```

---

### 3. `create_remediation_ticket` (Manifest Action Key: `create-remediation-ticket-action`)

Dynamically resolves creatable Jira Issue Types (`/rest/api/3/issue/createmeta/{projectKey}/issuetypes`) and creates a structured ADF Jira remediation ticket via `POST /rest/api/3/issue`.

#### Mandatory Human-in-the-Loop Protocol
1. Present `projectKey`, `summary`, `gapDetails`, and cited artifacts to the user first.
2. Only after the user explicitly approves, invoke `create_remediation_ticket` with `"humanApproved": true`.
3. Passing `"humanApproved": false` returns `{ "ok": false, "error": { "status": "HUMAN_APPROVAL_REQUIRED", "code": "HUMAN_APPROVAL_REQUIRED", ... } }`.

#### Input Parameters
```json
{
  "projectKey": "ENG",
  "summary": "[ADR Governance] Reconcile contradiction: Release Readiness Claim Contradicts Open Jira Blockers",
  "auditId": "ADR-ENG-98305-1764231600000",
  "gapDetails": "Confluence page #131074 claims zero blockers while ENG-42 remains open.",
  "issueTypeId": "10002",
  "humanApproved": true
}
```

#### JSON Response Envelope (`ToolExecutionResponse<CreateRemediationTicketResult>`)
```json
{
  "ok": true,
  "data": {
    "created": true,
    "issueId": "10118",
    "issueKey": "ENG-59",
    "issueTypeUsed": "Task",
    "issueUrl": "https://example.atlassian.net/browse/ENG-59",
    "auditId": "ADR-ENG-98305-1764231600000",
    "createdAtIso": "2026-11-27T08:22:00.000Z"
  }
}
```
