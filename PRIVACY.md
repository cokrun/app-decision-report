<!-- PRIVACY.md -->
# Privacy & Data Handling Policy — App Decision Report

- **Application Name:** App Decision Report
- **Publisher:** MDG Labs (`https://app-decision.cmedia.my.id`)
- **Platform:** Atlassian Forge (*Runs on Atlassian*)
- **Stores Personal Data (PII):** No
- **Effective Date:** November 27, 2026

---

## 1. Zero-Egress Architecture (*Runs on Atlassian*)

**App Decision Report** is built and hosted 100% natively on the **Atlassian Forge** serverless platform:

- **Zero External Data Transmission:** This application declares **zero** external `remotes` or outbound egress URLs in `manifest.yml`. No Jira issues, Confluence pages, comments, user identifiers, or audit outputs ever leave Atlassian's Cloud boundary.
- **Zero Paid or Third-Party LLM Data Sharing:** All weighted scoring calculations, claim-vs-reality contradiction checks, and deterministic overrule gates execute locally within the Forge Node.js runtime. Conversational advisory features operate exclusively through native **Atlassian Rovo** (`rovo:agent`, `action`, and `rovo:mcp`) governed by your organization's Atlassian Cloud terms.

---

## 2. User-Scoped Access Enforcement (`asUser()`)

Every inspection and remediation API call to Jira REST API v3 and Confluence REST API v2 executes strictly under the invoking user's security context via `@forge/api` `api.asUser()`:

- Users can only inspect Jira projects and Confluence spaces they already have permission to view.
- Remediation tickets are created via `POST /rest/api/3/issue` only when two conditions are met simultaneously:
  1. The user explicitly approves creation (`humanApproved: true` Human-in-the-Loop gate), and
  2. The user holds native **Create Issues** permission in the target Jira project.

---

## 3. Data Stored in Atlassian Forge Key-Value Storage (`@forge/kvs`)

**App Decision Report** follows strict data minimization and **never** persists raw Confluence document bodies, Jira issue descriptions, or personal user profiles. Only two lightweight configuration/summary structures are stored inside tenant-isolated Atlassian Forge Key-Value Storage (`storage:app`):

1. **Custom Governance Frameworks (`adr:custom-frameworks:v1`):**
   - Stores user-defined rubric names, descriptions, READY thresholds, criterion titles, percentage weights, and label/keyword configuration strings.
2. **Aggregate Audit Snapshots (`adr:audit-history:v1:<PROJECT_KEY>:<FRAMEWORK_ID>`):**
   - Stores up to 15 compact summary records per project/rubric containing only: `auditId`, `projectKey`, `spaceId`, `frameworkId`, `verdictStatus`, numeric `totalScorePercent`, aggregate `openBlockersCount`, aggregate `contradictionsCount`, and `evaluatedAtIso` timestamp.

---

## 4. Required Forge OAuth Scopes

| Scope | Purpose |
| :--- | :--- |
| `read:jira-work` | Read Jira project metadata, issue summaries/statuses/labels, and creatable issue types during an active user inspection. |
| `write:jira-work` | Create Human-in-the-Loop Jira remediation issues upon explicit user confirmation. |
| `read:space:confluence` | List accessible Confluence spaces and verify target space metadata. |
| `read:page:confluence` | Read Confluence specification and readiness pages in memory to evaluate rubric coverage and claim contradictions. |
| `storage:app` | Store custom governance rubrics and aggregate Baseline-vs-Current score history in `@forge/kvs`. |

---

## 5. Data Retention, Deletion & Uninstallation

- **Custom Rubrics:** Users may delete any custom governance rubric at any time directly from the **App Decision Report** dashboard header (*Delete Custom Rubric*).
- **App Uninstallation:** Uninstalling **App Decision Report** from an Atlassian Cloud site revokes all app scopes immediately and schedules tenant `@forge/kvs` data removal in accordance with Atlassian Forge platform retention policies.
