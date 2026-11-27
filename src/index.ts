// src/index.ts

import Resolver from '@forge/resolver';
import {
  deleteCustomFrameworkFromStorage,
  getAuditHistoryComparison,
  listAllFrameworks,
  saveCustomFrameworkToStorage,
} from './core/frameworks';
import {
  fetchCreatableIssueTypes,
  listAccessibleConfluenceSpaces,
  listAccessibleJiraProjects,
} from './core/harvester';
import {
  checkClaimContradictionsMcpTool,
  createRemediationTicketMcpTool,
  runDecisionAuditMcpTool,
  toFailLoudPayload,
  ToolExecutionResponse,
} from './mcp/mcpTools';
import {
  AuditHistoryComparison,
  AuditRequestInput,
  ConfluenceSpaceSummary,
  ContradictionCheckInput,
  CreateRemediationTicketInput,
  CustomFrameworkInput,
  JiraCreatableIssueType,
  JiraProjectSummary,
  RubricFramework,
} from './types/decisionReport';

/**
 * Primary Atlassian Forge Backend Entry Point (`src/index.ts`).
 *
 * Exports:
 * 1. `uiResolverHandler` — Forge UI Kit 2 resolver definitions for Jira & Confluence pages
 * 2. `runDecisionAuditHandler` — Rovo Action & MCP tool handler (`audit-fn`)
 * 3. `checkClaimContradictionsHandler` — Rovo Action & MCP tool handler (`contradictions-fn`)
 * 4. `createRemediationTicketHandler` — Rovo Action & MCP tool handler (`remediation-fn`)
 */

export interface WorkspaceBootstrapData {
  readonly projects: readonly JiraProjectSummary[];
  readonly spaces: readonly ConfluenceSpaceSummary[];
  readonly frameworks: readonly RubricFramework[];
}

const resolver = new Resolver();

resolver.define(
  'getWorkspaceBootstrap',
  async (): Promise<ToolExecutionResponse<WorkspaceBootstrapData>> => {
    try {
      const [projects, spaces, frameworks] = await Promise.all([
        listAccessibleJiraProjects(),
        listAccessibleConfluenceSpaces(),
        listAllFrameworks(),
      ]);
      return {
        ok: true,
        data: { projects, spaces, frameworks },
      };
    } catch (error: unknown) {
      return { ok: false, error: toFailLoudPayload(error, 'getWorkspaceBootstrap') };
    }
  }
);

resolver.define(
  'listIssueTypesForProject',
  async (req): Promise<ToolExecutionResponse<readonly JiraCreatableIssueType[]>> => {
    try {
      const payload = (req.payload ?? {}) as { projectKey?: string };
      const issueTypes = await fetchCreatableIssueTypes(payload.projectKey ?? '');
      return { ok: true, data: issueTypes };
    } catch (error: unknown) {
      return { ok: false, error: toFailLoudPayload(error, 'listIssueTypesForProject') };
    }
  }
);

resolver.define(
  'listFrameworks',
  async (): Promise<ToolExecutionResponse<readonly RubricFramework[]>> => {
    try {
      const frameworks = await listAllFrameworks();
      return { ok: true, data: frameworks };
    } catch (error: unknown) {
      return { ok: false, error: toFailLoudPayload(error, 'listFrameworks') };
    }
  }
);

resolver.define(
  'saveCustomFramework',
  async (req): Promise<ToolExecutionResponse<RubricFramework>> => {
    try {
      const payload = req.payload as CustomFrameworkInput;
      const saved = await saveCustomFrameworkToStorage(payload);
      return { ok: true, data: saved };
    } catch (error: unknown) {
      return { ok: false, error: toFailLoudPayload(error, 'saveCustomFramework') };
    }
  }
);

resolver.define(
  'deleteCustomFramework',
  async (req): Promise<ToolExecutionResponse<readonly RubricFramework[]>> => {
    try {
      const payload = (req.payload ?? {}) as { frameworkId?: string };
      const remaining = await deleteCustomFrameworkFromStorage(payload.frameworkId ?? '');
      return { ok: true, data: remaining };
    } catch (error: unknown) {
      return { ok: false, error: toFailLoudPayload(error, 'deleteCustomFramework') };
    }
  }
);

resolver.define(
  'getAuditHistory',
  async (req): Promise<ToolExecutionResponse<AuditHistoryComparison>> => {
    try {
      const payload = (req.payload ?? {}) as { projectKey?: string; frameworkId?: string };
      const history = await getAuditHistoryComparison(
        payload.projectKey ?? '',
        payload.frameworkId ?? 'software-release-readiness'
      );
      return { ok: true, data: history };
    } catch (error: unknown) {
      return { ok: false, error: toFailLoudPayload(error, 'getAuditHistory') };
    }
  }
);

resolver.define('runDecisionAudit', async (req) => {
  const payload = (req.payload ?? {}) as AuditRequestInput;
  const ctxSiteUrl = (req.context as { siteUrl?: string } | undefined)?.siteUrl;
  return runDecisionAuditMcpTool({
    ...payload,
    siteUrl: payload.siteUrl ?? ctxSiteUrl,
  });
});

resolver.define('checkClaimContradictions', async (req) => {
  const payload = (req.payload ?? {}) as ContradictionCheckInput;
  const ctxSiteUrl = (req.context as { siteUrl?: string } | undefined)?.siteUrl;
  return checkClaimContradictionsMcpTool({
    ...payload,
    siteUrl: payload.siteUrl ?? ctxSiteUrl,
  });
});

resolver.define('createRemediationTicket', async (req) => {
  const payload = (req.payload ?? {}) as CreateRemediationTicketInput;
  const ctxSiteUrl = (req.context as { siteUrl?: string } | undefined)?.siteUrl;
  return createRemediationTicketMcpTool({
    ...payload,
    siteUrl: payload.siteUrl ?? ctxSiteUrl,
  });
});

export const uiResolverHandler = resolver.getDefinitions();

export async function runDecisionAuditHandler(payload: AuditRequestInput) {
  return runDecisionAuditMcpTool(payload);
}

export async function checkClaimContradictionsHandler(payload: ContradictionCheckInput) {
  return checkClaimContradictionsMcpTool(payload);
}

export async function createRemediationTicketHandler(payload: CreateRemediationTicketInput) {
  return createRemediationTicketMcpTool(payload);
}
