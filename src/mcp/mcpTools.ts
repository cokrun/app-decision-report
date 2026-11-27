// src/mcp/mcpTools.ts

import { createRemediationTicket } from '../actions/createRemediationTicket';
import { detectClaimContradictions } from '../core/contradictions';
import { evaluateWorkspaceGovernance } from '../core/evaluator';
import {
  getAuditHistoryComparison,
  recordAuditSnapshotInStorage,
  resolveFrameworkById,
} from '../core/frameworks';
import { harvestWorkspaceContext } from '../core/harvester';
import {
  AuditRequestInput,
  AuditVerdict,
  ContradictionCheckInput,
  ContradictionCheckResult,
  CreateRemediationTicketInput,
  CreateRemediationTicketResult,
  FailLoudError,
  FailLoudErrorPayload,
} from '../types/decisionReport';

/**
 * Pillar 5 — Shift-Left Developer Bridge (`rovo:mcp` & Rovo Action Tool Handlers).
 *
 * Connects all 3 MCP/Rovo tools directly to live Jira REST API v3, Confluence REST API v2,
 * Deterministic Evaluator, and Forge Storage with zero synthetic data:
 * 1. run_decision_audit (`run-decision-audit-action`)
 * 2. check_claim_contradictions (`check-claim-contradictions-action`)
 * 3. create_remediation_ticket (`create-remediation-ticket-action`)
 */

export type ToolExecutionResponse<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: FailLoudErrorPayload };

export function toFailLoudPayload(error: unknown, sourceOperation: string): FailLoudErrorPayload {
  if (error instanceof FailLoudError) {
    return error.payload;
  }

  const message =
    error instanceof Error ? error.message : 'Unexpected runtime failure in governance engine.';
  return {
    status: 'FAIL_LOUD',
    code: 'FAIL_LOUD_API_ERROR',
    message,
    sourceOperation,
    remediationHint:
      'Verify Jira projectKey, Confluence spaceId, user permissions, and Forge function logs.',
    occurredAtIso: new Date().toISOString(),
  };
}

export async function runDecisionAuditMcpTool(
  input: AuditRequestInput
): Promise<ToolExecutionResponse<AuditVerdict>> {
  try {
    const framework = await resolveFrameworkById(input.frameworkId);
    const context = await harvestWorkspaceContext(
      input.projectKey,
      input.spaceId,
      input.confluencePageId,
      input.siteUrl
    );
    const contradictions = detectClaimContradictions(context);
    const priorHistory = await getAuditHistoryComparison(context.projectKey, framework.id);
    const { verdict, snapshot } = evaluateWorkspaceGovernance(
      context,
      framework,
      contradictions,
      priorHistory
    );
    const updatedHistory = await recordAuditSnapshotInStorage(snapshot);

    return {
      ok: true,
      data: {
        ...verdict,
        historyComparison: updatedHistory,
      },
    };
  } catch (error: unknown) {
    return { ok: false, error: toFailLoudPayload(error, 'run_decision_audit') };
  }
}

export async function checkClaimContradictionsMcpTool(
  input: ContradictionCheckInput
): Promise<ToolExecutionResponse<ContradictionCheckResult>> {
  try {
    const context = await harvestWorkspaceContext(
      input.projectKey,
      input.spaceId,
      input.confluencePageId,
      input.siteUrl
    );
    const contradictions = detectClaimContradictions(context);

    return {
      ok: true,
      data: {
        projectKey: context.projectKey,
        spaceId: context.spaceId,
        spaceName: context.spaceName,
        inspectedPagesCount: context.confluencePages.length,
        inspectedIssuesCount: context.jiraIssues.length,
        contradictions,
        checkedAtIso: new Date().toISOString(),
      },
    };
  } catch (error: unknown) {
    return { ok: false, error: toFailLoudPayload(error, 'check_claim_contradictions') };
  }
}

export async function createRemediationTicketMcpTool(
  input: CreateRemediationTicketInput
): Promise<ToolExecutionResponse<CreateRemediationTicketResult>> {
  try {
    const result = await createRemediationTicket(input);
    return { ok: true, data: result };
  } catch (error: unknown) {
    return { ok: false, error: toFailLoudPayload(error, 'create_remediation_ticket') };
  }
}
