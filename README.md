<!-- README.md -->
# App Decision Report

**AI-Powered App & AI Inspection, Advisory & Governance for Jira and Confluence**

- **Competition:** Atlassian Codegeist 2026 (*"Build with context. Ship with confidence."*)
- **Primary Category:** Apps for Software Teams
- **Bonus Prize Targets:** Best Agents (`rovo:agent` + `action`) & Best App with Atlassian MCP (`rovo:mcp` + `skill.md`)
- **Product Portal & Docs:** `https://app-decision.cmedia.my.id`
- **Runtime & Privacy Posture:** 100% Native Atlassian Forge (*Runs on Atlassian*) | `$0` External/Paid LLM Cost | Zero-Camouflage Charter V2.0

---

## 1. Overview & Problem Statement

Engineering, security, and AI product teams frequently suffer from **Documentation-Reality Drift**: a Confluence Release Readiness or Responsible AI specification page claims *"Production Ready — Security Verified — Zero Open Blockers,"* while Jira simultaneously holds unresolved `Highest` blockers, security vulnerabilities, or unverified acceptance criteria.

**App Decision Report** eliminates release blind spots natively inside **Jira**, **Confluence**, **Atlassian Rovo**, and **Developer IDEs** without synthetic scores, mock fallbacks, or external data exfiltration.

---

## 2. The 5-Pillar Closed-Loop Governance Architecture

### Pillar 1 — Deep Inspection & Contradiction Engine (`src/core/harvester.ts`, `src/core/contradictions.ts`)
- Queries live **Jira REST API v3** (`/rest/api/3/project/search`, `/rest/api/3/search/jql`, `/rest/api/3/issue/createmeta/{projectKey}/issuetypes`, `/rest/api/3/serverInfo`) and **Confluence REST API v2** (`/wiki/api/v2/spaces`, `/wiki/api/v2/spaces/{spaceId}/pages?body-format=storage`, `/wiki/api/v2/pages/{id}?body-format=storage`) via `api.asUser()` to strictly honor user permissions.
- Strips Confluence XHTML/XML storage tags, macros, and entities before evaluating **4 deterministic contradiction rules**:
  1. **Release Readiness / Zero-Blocker Claims** vs open Jira Blockers / Highest / P1 tickets.
  2. **Security Verified / Privacy Compliant Claims** vs open Security / Vulnerability / Privacy tickets.
  3. **AI Guardrails / Human Oversight Claims** vs missing Fallback/Escalation runbooks or open AI Safety tickets.
  4. **Testing Complete / QA Sign-Off Claims** vs open bug backlog exceeding `20%` or open High/Highest bugs.
- **Fail-Loud Integrity:** Non-2xx responses immediately return structured `FAIL_LOUD` diagnostics (`FailLoudError`) with HTTP status and remediation guidance—never silent empty fallbacks.

### Pillar 2 — Modular Weighted Scoring & Multi-Persona Advisory (`src/core/frameworks.ts`, `src/core/evaluator.ts`, `rovo:agent`)
- Computes deterministic readiness scores using verified Atlassian evidence:
  $$S_{\text{total}} = \sum_{i=1}^{n} \left( w_i \times E_i \right), \quad \sum_{i=1}^{n} w_i = 100\%, \quad E_i \in [0, 1]$$
- Ships with **3 Built-In Preset Frameworks** (`Software & Release Readiness`, `Responsible AI & Risk Governance`, and `Product & Business Viability`) plus a **Custom Framework Builder** persisted in `@forge/kvs` (`storage:app`) enforcing $\sum w_i = 100\%$.
- Criteria lacking verifiable Confluence pages and Jira issues resolve explicitly to `INSUFFICIENT_DATA`.
- Synthesizes **Multi-Persona Advisory** across three governance viewpoints: **System Architect**, **Risk & Safety Officer**, and **Product / Business Advisor**.

### Pillar 3 — Accountable Governance & Deterministic Overrule Interlock (`src/core/evaluator.ts`)
- **Deterministic Overrule Interlock:** Neither numeric scores nor AI advisory narratives can approve an unsafe release. If any active hard blocker (`security-blocker`, `p1-critical`, or Blocker/Highest issue) or `HIGH`-severity claim contradiction is present, `verdictStatus` is forcibly locked to `BLOCKED_BY_EVIDENCE`.
- Persists **Baseline vs Current Governance Audit History** in `@forge/kvs` to track longitudinal readiness improvements per project.

### Pillar 4 — Human-in-the-Loop Remediation Loop (`src/actions/createRemediationTicket.ts`)
- Dynamically fetches creatable Jira Issue Types (`/rest/api/3/issue/createmeta/{projectKey}/issuetypes`, prioritizing `Task`) and creates structured **Atlassian Document Format (ADF)** Jira remediation tickets via `POST /rest/api/3/issue` only when `humanApproved === true` (otherwise rejecting with `HUMAN_APPROVAL_REQUIRED`).
- **Self-Referential Loop Isolation:** Remediation tickets tagged `adr-remediation` (or prefixed `[ADR `) are tracked transparently in the Remediation Loop panel while being excluded from new product defect/blocker counts so governance tracking never artificially inflates defect metrics.

### Pillar 5 — Shift-Left Developer Bridge (`rovo:mcp` + `skill.md`, `src/mcp/mcpTools.ts`)
- Exposes three native Atlassian MCP tools (`run-decision-audit-action`, `check-claim-contradictions-action`, `create-remediation-ticket-action`) via `rovo:mcp` alongside an open-source `skill.md` so engineers can audit release readiness directly from MCP-compatible IDEs before cutting a release PR.

---

## 3. Installation & Judge Quick-Start Guide

### Option A — Install via Forge Share / Installation Link (Recommended for Judges)
1. Open the official **Forge Installation Link** provided in the Codegeist submission form.
2. Select your target **Atlassian Cloud site** (with Jira and Confluence enabled) and approve the requested least-privilege scopes (`read:jira-work`, `write:jira-work`, `read:space:confluence`, `read:page:confluence`, `storage:app`).
3. Launch **App Decision Report** from any of three native entry points:
   - **Jira Global Apps Menu:** `Apps` -> **App Decision Report** (`jira:globalPage`)
   - **Jira Project Sidebar:** Open any Jira project -> **App Decision Report** (`jira:projectPage`)
   - **Confluence Space Sidebar:** Open any Confluence space -> `Apps` -> **App Decision Report** (`confluence:spacePage`)
4. In the **Governance Inspection Context** bar, select a **Jira Project**, a **Confluence Space**, and a **Governance Rubric**, then click **Run Deterministic Governance Audit**.

### Option B — Deploy from Source via Forge CLI (`@forge/cli@16.0.0+`)
```bash
npm install
npm run verify
forge lint
forge deploy -e development
forge install -e development
```

---

## 4. How to Use the Rovo Agent (`App Decision Auditor`)

1. Open **Atlassian Rovo Chat** inside Jira or Confluence.
2. Select **App Decision Auditor** (`app-decision-auditor-agent`).
3. Ask a governance prompt referencing your real Jira `projectKey` and numeric Confluence `spaceId`, for example:
   - *"Run a Software & Release Readiness audit for Jira project ADP and Confluence space 98305."*
   - *"Check if our Confluence release claims in space 98305 contradict open blockers in project ADP."*
4. The agent invokes the deterministic Forge actions (`run-decision-audit-action` and `check-claim-contradictions-action`), honors any `BLOCKED_BY_EVIDENCE` or `INSUFFICIENT_DATA` interlock without overriding it, and delivers structured guidance from the **System Architect**, **Risk & Safety Officer**, and **Product / Business Advisor** personas.
5. If gaps are found, ask the agent to draft a remediation ticket; once you confirm, it invokes `create-remediation-ticket-action` with `humanApproved: true`.

---

## 5. How to Connect Atlassian MCP (`rovo:mcp`) & `skill.md` in Your IDE

1. **Enable Connected App MCP Tools (Site Admin):**
   - In **Atlassian Administration** (`admin.atlassian.com`), navigate to **Apps** -> **Sites** -> **Connected apps** -> **App Decision Report**, and ensure MCP tool access is enabled for your site.
2. **Connect Your MCP Client (VS Code, Cursor, Claude Code, Antigravity):**
   - Configure the Atlassian Remote MCP connection for your Cloud site so the `App Decision Report MCP` server (`app-decision-report-mcp-server`) is discoverable.
3. **Load [`skill.md`](./skill.md) into Your Agent Workspace:**
   - Copy or reference [`skill.md`](./skill.md) in your IDE agent's skills directory. It documents exact parameter contracts and JSON response envelopes for:
     - `run_decision_audit` (`run-decision-audit-action`)
     - `check_claim_contradictions` (`check-claim-contradictions-action`)
     - `create_remediation_ticket` (`create-remediation-ticket-action`, enforcing mandatory Human-in-the-Loop confirmation)

---

## 6. Automated Pre-Commit Quality Gates

Every build and deployment is verified against three strict local gates:

```bash
# 1. Strict TypeScript compilation check (0 errors)
npm run typecheck

# 2. Zero-Camouflage Smoke Gate (0 Math.random(), 0 silent catches, 100% English, path headers)
node scripts/smoke_gate.mjs

# 3. Atlassian Forge manifest & AST permission linter
forge lint
```

---

## 7. Repository Structure

```text
app-decision-report/
├── README.md                          # Product, installation, Rovo Agent & MCP guide
├── PRIVACY.md                         # Zero-egress Runs on Atlassian privacy & data policy
├── ARCHITECTURE_AND_METHODOLOGY.md    # Deep-dive 5-Pillar architecture & scoring math
├── CODEGEIST2026_OPERATIONAL_RULES.md # Governance charter & Zero-Camouflage V2.0 rules
├── manifest.yml                       # Forge modules: globalPage, projectPage, spacePage, rovo:agent, action, rovo:mcp
├── skill.md                           # Companion IDE agent skill for Atlassian MCP tools
├── package.json                       # Dependencies (@forge/api, @forge/kvs, @forge/react, @forge/bridge, @forge/resolver)
├── tsconfig.json                      # Strict TypeScript configuration
├── scripts/
│   └── smoke_gate.mjs                 # Pre-commit Zero-Camouflage & 100% English gate
├── site/                              # Static product portal & legal docs (app-decision.cmedia.my.id)
├── demo_assets/                       # Demo automation scripts, English captions & 3:2 gallery PNGs
└── src/
    ├── index.ts                       # Forge UI resolvers, Rovo action handlers & MCP entrypoints
    ├── types/
    │   └── decisionReport.ts          # End-to-end TypeScript contracts & FailLoudError
    ├── core/
    │   ├── frameworks.ts              # 3 Preset rubrics, Custom Builder & @forge/kvs history storage
    │   ├── harvester.ts               # Live Jira v3 & Confluence v2 context harvester
    │   ├── contradictions.ts          # 4-rule HTML-stripped Confluence-vs-Jira contradiction detector
    │   └── evaluator.ts               # Weighted scoring engine & Deterministic Overrule Interlock
    ├── actions/
    │   └── createRemediationTicket.ts # Dynamic issue-type ADF Jira ticket creator (HITL gated)
    ├── mcp/
    │   └── mcpTools.ts                # MCP & Rovo tool execution wrappers
    └── frontend/
        └── index.tsx                  # Native Forge UI Kit 2 Governance Dashboard
```
