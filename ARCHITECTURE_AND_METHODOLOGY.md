<!-- ARCHITECTURE_AND_METHODOLOGY.md -->
# App Decision Report — Architecture & Closed-Loop Governance Methodology

- **Application Name:** App Decision Report
- **Tagline:** AI-Powered App & AI Inspection, Advisory & Governance for Jira and Confluence
- **Execution Platform:** Atlassian Forge (UI Kit 2, Forge Resolver, Rovo Agent, Rovo Action, Rovo MCP)
- **Cost & Privacy Posture:** Runs on Atlassian | `$0` External/Paid LLM Cost | Deterministic Core Engine

---

## 1. Executive Architectural Overview

Software and AI teams routinely suffer from **Documentation-Reality Drift**: a Confluence release readiness or AI governance page claims *"All security reviews passed and P1 blockers are closed,"* while Jira simultaneously holds open `p1-critical` bugs or `security-blocker` tickets.

**App Decision Report** closes this governance gap natively inside Jira, Confluence, Rovo, and developer IDEs through a **5-Pillar Closed-Loop Governance Architecture** governed by the **Zero-Camouflage Charter V2.0**.

```mermaid
flowchart TD
    subgraph Sources["Atlassian Source of Truth"]
        J["Jira REST API v3 (read:jira-work)"]
        C["Confluence REST API v2 (read:space:confluence, read:page:confluence)"]
    end

    subgraph Core["Deterministic Governance Engine (Forge Runtime)"]
        P1["Pillar 1: Deep Inspection & Contradiction Engine"]
        P2["Pillar 2: Modular Weighted Scoring Engine"]
        P3["Pillar 3: Deterministic Overrule Interlock"]
    end

    subgraph Interfaces["Native Surfaces & Advisory Loop"]
        UI["Forge UI Kit 2 Dashboard (Jira Global/Project & Confluence Space Pages)"]
        RA["Pillar 2B: Rovo Agent Multi-Persona Advisory (rovo:agent)"]
        ACT["Pillar 4: Human-in-the-Loop Remediation (action / write:jira-work)"]
        MCP["Pillar 5: Shift-Left Developer Bridge (rovo:mcp + skill.md)"]
    end

    J --> P1
    C --> P1
    P1 --> P2
    P2 --> P3
    P3 --> UI
    P3 --> RA
    P3 --> MCP
    RA --> ACT
    UI --> ACT
    MCP --> ACT
    ACT -->|"Creates Verified Jira Remediation Issue"| J
```

---

## 2. The 5 Pillars of Closed-Loop Governance

### Pillar 1 — Deep Inspection & Contradiction Engine (`src/core/harvester.ts`, `src/core/contradictions.ts`)

Pillar 1 retrieves live operational artifacts directly from Atlassian Cloud APIs—never from cached mocks or synthetic fixtures:

- **Jira Context Harvesting (`read:jira-work`):**
  - Queries `/rest/api/3/search/jql` (and project/issue endpoints) to inspect issue statuses, priority levels, labels (`security-blocker`, `p1-critical`, `privacy-gap`, `release-blocker`), assignee ownership, and linked evidence tickets.
- **Confluence Context Harvesting (`read:space:confluence`, `read:page:confluence`):**
  - Queries `/wiki/api/v2/spaces`, `/wiki/api/v2/spaces/{spaceId}/pages?body-format=storage`, and `/wiki/api/v2/pages/{id}?body-format=storage` to extract structured readiness claims, architecture sign-offs, privacy/safety declarations, and embedded Jira issue references.
- **Claim-vs-Reality Contradiction Detection:**
  - Cleanly strips Confluence XHTML/XML storage tags and macros before parsing explicit assertions in Confluence documentation (e.g., *"Zero open critical bugs"*, *"Security review approved"*, *"AI guardrails active"*) and cross-checking them against live Jira query results.
  - Emits typed `ContradictionFinding` objects containing the exact Confluence excerpt, the contradicting Jira issue keys/statuses, and severity (`HIGH`, `MEDIUM`).
- **Fail-Loud Enforcement:**
  - Any HTTP `401/403/404/429/5xx` response or malformed payload immediately throws a `FailLoudError` with code `FAIL_LOUD`, surfacing exact diagnostic metadata rather than returning empty arrays silently.

---

### Pillar 2 — Modular Weighted Scoring & Multi-Persona Advisory (`src/core/frameworks.ts`, `src/core/evaluator.ts`, `rovo:agent`)

#### 2.1 Deterministic Weighted Scoring Formula

Every audit evaluates a target Jira project and Confluence specification against a structured `RubricFramework` consisting of $n$ weighted criteria:

$$S_{\text{total}} = \sum_{i=1}^{n} (w_i \times E_i)$$

Subject to the strict mathematical invariants:

1. **Weight Normalization Invariant:**
   $$\sum_{i=1}^{n} w_i = 100\% \quad (\text{represented as percentage points summing to } 100 \text{ or normalized weights summing to } 1.0)$$
2. **Evidence Ratio Domain:**
   $$E_i \in [0, 1]$$
   where $E_i$ is computed deterministically from verified artifact completion ratios (e.g., closed verification tickets divided by required verification tickets, with zero contradicting critical blockers).
3. **Missing Evidence Handling (`INSUFFICIENT_DATA`):**
   - If a criterion has zero verifiable evidence artifacts in Jira/Confluence, $E_i$ is **not** guessed or randomized; the criterion status is marked `INSUFFICIENT_DATA`.
   - If any **mandatory** criterion resolves to `INSUFFICIENT_DATA`, the overall audit cannot achieve `READY` and transitions to `INSUFFICIENT_DATA` (or `BLOCKED_BY_EVIDENCE` if hard blockers are also active).

#### 2.2 Built-In Preset Frameworks & Custom Framework Builder

**App Decision Report** ships with three production-ready preset governance rubrics plus a validated **Custom Framework Builder**:

1. **`software-release-readiness` (Software & Release Readiness):**
   - Evaluates Defect & Blocker Hygiene (`30%`), Architecture & Test Evidence (`25%`), Security & Dependency Posture (`25%`), and Operational Runbook & Rollback Readiness (`20%`).
2. **`responsible-ai-risk-governance` (Responsible AI & Risk Governance):**
   - Evaluates Data Privacy & Zero-Leakage Controls (`30%`), Hallucination & Deterministic Guardrails (`25%`), Safety & Abuse Red-Teaming Evidence (`25%`), and Human-in-the-Loop Accountability (`20%`).
3. **`product-business-viability` (Product & Business Viability):**
   - Evaluates Problem-Evidence Alignment (`30%`), Customer & Stakeholder Sign-Off (`25%`), Support & SLA Readiness (`20%`), and Success Metrics & Telemetry Instrumentation (`25%`).
4. **Custom Framework Builder:**
   - Allows teams to define custom criteria, Jira label/JQL selectors, Confluence section keywords, mandatory flags, and percentage weights—enforcing $\sum w_i = 100\%$ before saving to Forge Storage (`storage:app`).

#### 2.3 Multi-Persona Advisory (`rovo:agent`)

Operating strictly downstream of the deterministic scorecard (for `$0` external LLM cost), the native **App Decision Auditor** `rovo:agent` synthesizes remediation guidance from three distinct governance viewpoints:

- **System Architect Persona:** Focuses on technical debt, open defect density, rollback safety, API/schema stability, and test coverage evidence.
- **Risk & Safety Officer Persona:** Focuses on `security-blocker` tickets, data privacy compliance, AI safety guardrails, and unverified Confluence security claims.
- **Product / Business Advisor Persona:** Focuses on scope completeness, stakeholder sign-off drift, SLA readiness, and release timing trade-offs.

---

### Pillar 3 — Accountable Governance & Audit Reporting (`src/core/evaluator.ts`)

Pillar 3 implements the **Deterministic Overrule Interlock**—a hard safety barrier between advisory AI interpretation and release governance:

| Condition Detected in Live Evidence | Forced Audit Verdict | Overrule Behavior |
| :--- | :--- | :--- |
| Any open Jira issue with label `security-blocker` or `p1-critical` (or Critical/Highest blocker priority rule) | `BLOCKED_BY_EVIDENCE` | Overrides any numeric score (even $S_{\text{total}} \ge 85\%$) and blocks `READY` status. |
| Any unresolved `CRITICAL` Confluence-vs-Jira claim contradiction | `BLOCKED_BY_EVIDENCE` | Flags documentation-reality drift as a governance violation. |
| Missing mandatory privacy, security, or release gate evidence (`E_i = null`) | `INSUFFICIENT_DATA` (or `BLOCKED_BY_EVIDENCE` when configured as hard gate) | Prohibits silent pass; lists exact missing Confluence/Jira artifacts. |
| API failure, missing scope, or unreachable project/space | `FAIL_LOUD` | Halts scoring completely and surfaces diagnostic error details. |
| $S_{\text{total}} \ge \text{threshold}$, zero hard blockers, zero `INSUFFICIENT_DATA` on mandatory gates | `READY` (or `CONDITIONAL_REVIEW` if within warning band) | Emits verifiable evidence manifest with timestamps and artifact links. |

---

### Pillar 4 — Actionable Remediation Loop (`src/actions/createRemediationTicket.ts`)

An audit report without follow-through becomes shelfware. Pillar 4 closes the loop via `write:jira-work`:

- **Human-in-the-Loop Gate:** Remediation tickets are **never** spammed automatically in the background. Both the Forge UI Kit 2 dashboard and the Rovo `create-remediation-ticket` action require explicit human confirmation (`humanApproved: true`) before invoking `POST /rest/api/3/issue`.
- **Evidence-Linked Payload:** Each created Jira task automatically embeds:
  - The triggering `AuditVerdict` ID and framework key,
  - Direct links to the contradicting Confluence page and blocking Jira issues,
  - Structured acceptance criteria required to clear the `BLOCKED_BY_EVIDENCE` or `INSUFFICIENT_DATA` state on re-audit.

---

### Pillar 5 — Shift-Left Developer Bridge (`src/mcp/mcpTools.ts`, `rovo:mcp`, `skill.md`)

Rather than discovering governance blockers on release day, developers invoke **App Decision Report** directly from their IDE (Cursor, VS Code, Claude Code, Antigravity) via Atlassian Forge's native `rovo:mcp` server module paired with the repository's open-source `skill.md`:

1. **`run_decision_audit`:** Executes the full Pillar 1–3 pipeline for a specified Jira `projectKey`, Confluence `pageId`, and `frameworkId`, returning the deterministic score, overrule status, and evidence breakdown.
2. **`check_claim_contradictions`:** Runs targeted Pillar 1 contradiction inspection between a Confluence specification page and live Jira backlog/sprint issues before a PR or release tag is cut.
3. **`create_remediation_ticket`:** Creates an evidence-linked Jira remediation ticket directly from the developer's IDE workflow once the developer explicitly confirms creation (`humanApproved: true`).

---

## 3. Permissions & Least-Privilege Scope Matrix

| Forge Scope | Pillar Usage | Justification |
| :--- | :--- | :--- |
| `read:jira-work` | Pillars 1, 2, 3, 5 | Read Jira projects, issues, statuses, priorities, creatable issue types, and governance labels. |
| `write:jira-work` | Pillars 4, 5 | Create Human-in-the-Loop remediation issues in Jira with linked audit evidence. |
| `read:space:confluence` | Pillars 1, 2, 3, 5 | List accessible Confluence spaces and verify target space metadata. |
| `read:page:confluence` | Pillars 1, 2, 3, 5 | Read Confluence specification and readiness pages in memory to verify documentary claims. |
| `storage:app` | Pillars 2, 3 | Persist validated Custom Framework definitions and aggregate audit snapshots inside `@forge/kvs`. |
