<!-- CODEGEIST2026_OPERATIONAL_RULES.md -->
# Codegeist 2026 — Operational Rules & Zero-Camouflage Governance Charter

- **Project Name:** App Decision Report
- **Tagline:** AI-Powered App & AI Inspection, Advisory & Governance for Jira and Confluence
- **Workspace Root:** `D:\codegeist2026`
- **Official Competition Category:** Apps for Software Teams
- **Target Bonus Prizes:** Best Agents (Rovo) + Best App with Atlassian MCP
- **Runtime & Cost Mandate:** 100% Native Atlassian Forge (*Runs on Atlassian*), `$0` Paid LLM Cost

---

## 1. Chain of Command & Role Segregation

All engineering, architectural, and operational decisions within `D:\codegeist2026` follow a strict three-tier chain of command:

1. **Decision Maker (User):**
   - Holds final authority over product scope, feature prioritization, competition category, bonus prize selection, and deployment/submission approval.
   - No baseline directory structure or core governance rule may be altered without explicit Decision Maker approval.
2. **Consultant & Auditor (Gemini):**
   - Designs system architecture, defines phase specifications, verifies strict compliance with official Codegeist 2026 rules, and conducts objective, zero-sugarcoating code and narrative audits.
3. **Executor (Antigravity):**
   - Executes TypeScript implementation, Forge `manifest.yml` configuration, automated verification scripts, and CLI deployments inside `D:\codegeist2026`.
   - **Mandatory Executor Discipline:**
     - Every newly created file must include its relative workspace path as a comment on line 1 (or the first valid metadata field for strict JSON files such as `package.json`).
     - Every file must be written completely (zero partial snippets or elided placeholders).
     - Do not modify the approved directory layout without explicit instruction.
     - Every phase must pass syntax checks and `node scripts/smoke_gate.mjs` before completion reporting.

---

## 2. Official Codegeist 2026 Compliance Mandate

Every technical artifact in **App Decision Report** must satisfy the official Devpost and Atlassian Codegeist 2026 requirements:

| Requirement Area | Mandatory Standard |
| :--- | :--- |
| **Forge Platform** | Built natively on **Atlassian Forge** with a valid `manifest.yml`, integrating directly with **Jira**, **Confluence**, and **Atlassian Rovo**. |
| **Primary Category** | **Apps for Software Teams** — empowering engineering, security, and release teams to ship software and AI features with verifiable evidence. |
| **Bonus Prize #1** | **Best Agents** — powered by `rovo:agent` (Multi-Persona Governance Advisor) and Rovo `action` (`createRemediationTicket` with Human-in-the-Loop confirmation). |
| **Bonus Prize #2** | **Best App with Atlassian MCP** — powered by `rovo:mcp` exposing three shift-left governance tools alongside an open-source `skill.md` companion specification for third-party IDEs. |
| **LLM Cost Ceiling** | **`$0` LLM API Cost** — zero paid Forge LLM modules and zero external paid LLM API keys. Core scoring and overrule logic run in a 100% deterministic TypeScript engine paired with native Rovo platform capabilities. |
| **Judge Testability** | Must install cleanly onto a fresh judge Jira/Confluence Cloud site via an official Forge **Installation Link** (*Start Sharing Your App*) with zero complex external setup. |
| **Demo Video** | Public video under **5 minutes**, capturing authentic live execution (no mockups or simulated screens) with royalty-free audio only. |
| **100% English Standard** | All UI components, error payloads, technical comments, documentation, `skill.md`, and submission materials must be **100% English**. Zero Indonesian text leakage is permitted. |

---

## 3. The 7 Laws of the Zero-Camouflage Charter (V2.0)

To guarantee auditability and institutional trust, **App Decision Report** enforces the **Zero-Camouflage Charter V2.0** across every module:

### Law 1 — Zero Synthetic Fallbacks (`FAIL_LOUD`)
Silent mock, dummy, or fallback datasets are strictly forbidden. If a Jira REST API v3 or Confluence REST API v2 request fails, times out, lacks OAuth scopes, or targets a nonexistent project/page, the harvester must immediately emit a structured `FAIL_LOUD` error (`FailLoudError`) with explicit HTTP status, remediation steps, and source endpoint context.

### Law 2 — Zero Synthetic Telemetry & Randomness
`Math.random()`, pseudo-random jitter, arbitrary baseline offsets (e.g., `0.85 + ...`), and fabricated confidence metrics are prohibited across the codebase. No metric may be displayed unless computed deterministically from retrieved workspace records.

### Law 3 — Evidence-Backed Scoring (`INSUFFICIENT_DATA`)
Every rubric criterion score $E_i \in [0, 1]$ must cite concrete Jira issues or Confluence pages (keys, IDs, URLs, timestamps, and statuses). Whenever required evidence for a criterion cannot be located in Jira or Confluence, the engine must assign `INSUFFICIENT_DATA` rather than fabricating a score or silently defaulting to passing/failing numbers.

### Law 4 — Deterministic Overrule (Post-AI Sanity Interlock)
AI and Rovo agent narratives are strictly **advisory** and can never override deterministic governance rules. If the deterministic evaluator detects any active hard blocker—such as an unresolved Jira ticket labeled `security-blocker` or `p1-critical`, an unresolved critical Confluence-to-Jira claim contradiction, or `INSUFFICIENT_DATA` on a mandatory gate—the final verdict is forcibly locked to `BLOCKED_BY_EVIDENCE`, even if an advisory persona suggests readiness.

### Law 5 — Zero-Leak Native Execution (*Runs on Atlassian*)
All inspection, contradiction detection, and weighted rubric calculations execute natively inside the Atlassian Forge runtime using `@forge/api`. Customer Jira issues and Confluence documents never leave the Atlassian trust boundary.

### Law 6 — Honest Classification & Transparency
Documentation and UI surfaces must clearly distinguish between **Built & Verified** capabilities and **Planned** roadmap extensions. Any sample Confluence pages or Jira tickets created for judge demonstrations must be explicitly labeled as `Sample Fixture`.

### Law 7 — Zero Silent Catch & Automated Pre-Commit Smoke Gate
Empty `catch` blocks (`catch (err) {}`) that swallow exceptions are strictly prohibited. Every catch block must construct or rethrow an explicit typed failure. Prior to every commit, deployment (`forge deploy`), or phase handoff, `node scripts/smoke_gate.mjs` must pass with exit code `0`.
