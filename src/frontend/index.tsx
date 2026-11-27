// src/frontend/index.tsx

import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  ButtonGroup,
  Checkbox,
  Code,
  DynamicTable,
  Heading,
  Inline,
  Label,
  Link,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  ProgressBar,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  TextArea,
  Textfield,
  useProductContext,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import type { WorkspaceBootstrapData } from '../index';
import type { ToolExecutionResponse } from '../mcp/mcpTools';
import type {
  AuditHistoryComparison,
  AuditVerdict,
  ConfluenceSpaceSummary,
  CreateRemediationTicketResult,
  CriterionStatus,
  CustomCriterionInput,
  CustomFrameworkInput,
  DocumentCategory,
  FailLoudErrorPayload,
  JiraCreatableIssueType,
  JiraProjectSummary,
  RemediationCandidate,
  RubricFramework,
  VerdictStatus,
} from '../types/decisionReport';

/**
 * Forge UI Kit 2 Governance Dashboard (`src/frontend/index.tsx`).
 *
 * 100% English Marketplace-ready UI enforcing Zero-Camouflage Charter V2.0:
 * - Context Selector Bar populated strictly from live Jira v3 & Confluence v2 APIs
 * - Custom Framework Builder with strict 100% weight validation persisted in Forge Storage
 * - Verdict & Deterministic Overrule Interlock Banner
 * - Evidence-Backed Scorecard Table with clickable Jira & Confluence artifact links
 * - Claim-vs-Reality Contradiction Findings Panel
 * - Multi-Persona Decision Advisory Panel
 * - Dynamic Issue Type Human-in-the-Loop Remediation Panel
 * - Baseline vs Current Governance Audit History
 */

interface SelectOption {
  readonly label: string;
  readonly value: string;
}

const cardStyle = xcss({
  backgroundColor: 'elevation.surface.raised',
  padding: 'space.250',
  borderRadius: 'radius.medium',
  borderWidth: 'border.width',
  borderStyle: 'solid',
  borderColor: 'color.border',
});

const subtlePanelStyle = xcss({
  backgroundColor: 'elevation.surface.sunken',
  padding: 'space.200',
  borderRadius: 'radius.small',
});

const DOC_CATEGORY_OPTIONS: readonly SelectOption[] = [
  { label: 'PRD / Requirements', value: 'PRD' },
  { label: 'Architecture / System Design', value: 'ARCHITECTURE' },
  { label: 'Security & Privacy', value: 'SECURITY_PRIVACY' },
  { label: 'Risk & Responsible AI Governance', value: 'RISK_AI_GOVERNANCE' },
  { label: 'Business / Pricing / SLA', value: 'BUSINESS_PRICING' },
  { label: 'Release & Rollback Guide', value: 'RELEASE_GUIDE' },
];

const INITIAL_CUSTOM_CRITERIA: readonly CustomCriterionInput[] = [
  {
    title: 'Specification & Acceptance Hygiene',
    description: 'Verifies PRD completeness and Jira acceptance criteria.',
    weightPercent: 40,
    mandatory: true,
    expectedDocCategory: 'PRD',
    requiredKeywordsCsv: 'acceptance criteria, scope',
    requiredJiraLabelsCsv: 'prd-aligned, qa-verified',
    blockerJiraLabelsCsv: 'blocker, p1-critical',
  },
  {
    title: 'Security & Privacy Verification',
    description: 'Verifies threat review and zero open security blockers.',
    weightPercent: 35,
    mandatory: true,
    expectedDocCategory: 'SECURITY_PRIVACY',
    requiredKeywordsCsv: 'security, privacy',
    requiredJiraLabelsCsv: 'security-review',
    blockerJiraLabelsCsv: 'security-blocker',
  },
  {
    title: 'Operational Rollback Readiness',
    description: 'Verifies deployment runbook and rollback plan.',
    weightPercent: 25,
    mandatory: false,
    expectedDocCategory: 'RELEASE_GUIDE',
    requiredKeywordsCsv: 'rollback, runbook',
    requiredJiraLabelsCsv: 'ops-ready',
    blockerJiraLabelsCsv: 'ops-blocker',
  },
];

function getVerdictLozengeAppearance(
  status: VerdictStatus
): 'success' | 'moved' | 'removed' | 'inprogress' | 'default' {
  switch (status) {
    case 'READY':
      return 'success';
    case 'NEEDS_WORK':
      return 'moved';
    case 'BLOCKED_BY_EVIDENCE':
    case 'FAIL_LOUD':
      return 'removed';
    case 'INSUFFICIENT_DATA':
      return 'inprogress';
    default:
      return 'default';
  }
}

function getVerdictSectionAppearance(
  status: VerdictStatus
): 'success' | 'warning' | 'error' | 'information' {
  switch (status) {
    case 'READY':
      return 'success';
    case 'NEEDS_WORK':
      return 'warning';
    case 'BLOCKED_BY_EVIDENCE':
    case 'FAIL_LOUD':
      return 'error';
    case 'INSUFFICIENT_DATA':
      return 'information';
  }
}

function getCriterionLozengeAppearance(
  status: CriterionStatus
): 'success' | 'moved' | 'removed' | 'inprogress' {
  switch (status) {
    case 'VERIFIED':
      return 'success';
    case 'PARTIAL':
      return 'moved';
    case 'BLOCKED':
      return 'removed';
    case 'INSUFFICIENT_DATA':
      return 'inprogress';
  }
}

function pickDefaultIssueTypeId(types: readonly JiraCreatableIssueType[]): string {
  const nonSubtask = types.filter((item) => !item.subtask);
  const taskMatch = nonSubtask.find((item) => item.name.toLowerCase() === 'task');
  if (taskMatch) {
    return taskMatch.id;
  }
  return nonSubtask[0]?.id ?? types[0]?.id ?? '';
}

function sanitizeClientSiteUrl(rawSiteUrl?: string): string {
  if (!rawSiteUrl) {
    return '';
  }
  const cleaned = rawSiteUrl.trim().replace(/\/+$/, '').replace(/\/wiki$/i, '');
  if (!/^https:\/\/[a-zA-Z0-9.-]+$/i.test(cleaned)) {
    return '';
  }
  if (cleaned.toLowerCase().includes('api.atlassian.com')) {
    return '';
  }
  return cleaned;
}

function resolveJiraBrowseHref(rawUrl: string, issueKey: string, siteUrl: string): string {
  const cleanSite = sanitizeClientSiteUrl(siteUrl);
  if (cleanSite && issueKey.trim()) {
    return `${cleanSite}/browse/${issueKey.trim()}`;
  }
  if (
    rawUrl.startsWith('https://') &&
    !rawUrl.toLowerCase().includes('api.atlassian.com')
  ) {
    return rawUrl;
  }
  return cleanSite ? `${cleanSite}/browse/${issueKey.trim()}` : `/browse/${issueKey.trim()}`;
}

function resolveConfluenceHref(rawUrl: string, siteUrl: string): string {
  const cleanSite = sanitizeClientSiteUrl(siteUrl);
  if (
    rawUrl.startsWith('https://') &&
    !rawUrl.toLowerCase().includes('api.atlassian.com')
  ) {
    return rawUrl;
  }
  if (cleanSite && rawUrl.startsWith('/')) {
    return rawUrl.startsWith('/wiki/')
      ? `${cleanSite}${rawUrl}`
      : `${cleanSite}/wiki${rawUrl}`;
  }
  return rawUrl;
}

const AppDecisionReportDashboard: React.FC = () => {
  const productContext = useProductContext();
  const contextSiteUrl = sanitizeClientSiteUrl(productContext?.siteUrl);

  const [isBootstrapping, setIsBootstrapping] = useState<boolean>(true);
  const [projects, setProjects] = useState<readonly JiraProjectSummary[]>([]);
  const [spaces, setSpaces] = useState<readonly ConfluenceSpaceSummary[]>([]);
  const [frameworks, setFrameworks] = useState<readonly RubricFramework[]>([]);

  const [selectedProjectKey, setSelectedProjectKey] = useState<string>('');
  const [selectedSpaceId, setSelectedSpaceId] = useState<string>('');
  const [selectedFrameworkId, setSelectedFrameworkId] = useState<string>(
    'software-release-readiness'
  );
  const [optionalPageId, setOptionalPageId] = useState<string>('');

  const [isRunningAudit, setIsRunningAudit] = useState<boolean>(false);
  const [verdict, setVerdict] = useState<AuditVerdict | null>(null);
  const [standaloneHistory, setStandaloneHistory] = useState<AuditHistoryComparison | null>(null);
  const [failLoudError, setFailLoudError] = useState<FailLoudErrorPayload | null>(null);

  // Remediation state
  const [selectedIssueTypeId, setSelectedIssueTypeId] = useState<string>('');
  const [creatingCandidateId, setCreatingCandidateId] = useState<string | null>(null);
  const [createdTicketsByCandidate, setCreatedTicketsByCandidate] = useState<
    Record<string, CreateRemediationTicketResult>
  >({});
  const [remediationError, setRemediationError] = useState<FailLoudErrorPayload | null>(null);
  const [customTicketSummary, setCustomTicketSummary] = useState<string>('');
  const [customTicketDetails, setCustomTicketDetails] = useState<string>('');

  // Custom Framework Builder Modal state
  const [isBuilderOpen, setIsBuilderOpen] = useState<boolean>(false);
  const [builderName, setBuilderName] = useState<string>('');
  const [builderDescription, setBuilderDescription] = useState<string>('');
  const [builderThreshold, setBuilderThreshold] = useState<string>('80');
  const [builderCriteria, setBuilderCriteria] =
    useState<readonly CustomCriterionInput[]>(INITIAL_CUSTOM_CRITERIA);
  const [isSavingFramework, setIsSavingFramework] = useState<boolean>(false);
  const [builderError, setBuilderError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    const loadWorkspace = async (): Promise<void> => {
      setIsBootstrapping(true);
      setFailLoudError(null);
      try {
        const res = await invoke<ToolExecutionResponse<WorkspaceBootstrapData>>(
          'getWorkspaceBootstrap'
        );
        if (!mounted) {
          return;
        }
        if (res.ok) {
          setProjects(res.data.projects);
          setSpaces(res.data.spaces);
          setFrameworks(res.data.frameworks);
        } else {
          setFailLoudError(res.error);
        }
      } catch (err: unknown) {
        if (!mounted) {
          return;
        }
        const message =
          err instanceof Error ? err.message : 'Failed to load Jira and Confluence context.';
        setFailLoudError({
          status: 'FAIL_LOUD',
          code: 'FAIL_LOUD_API_ERROR',
          message,
          sourceOperation: 'ui.getWorkspaceBootstrap',
          remediationHint:
            'Confirm app scopes are granted and refresh the Jira/Confluence page.',
          occurredAtIso: new Date().toISOString(),
        });
      } finally {
        if (mounted) {
          setIsBootstrapping(false);
        }
      }
    };

    void loadWorkspace();
    return () => {
      mounted = false;
    };
  }, []);

  // Safely synchronize host context across jira:globalPage, jira:projectPage, and confluence:spacePage
  useEffect(() => {
    const extCtx = productContext?.extension as
      | {
          readonly type?: string;
          readonly project?: { readonly key?: string };
          readonly space?: { readonly id?: string | number };
        }
      | undefined;

    if (!selectedProjectKey && projects.length > 0) {
      const ctxProjectKey = extCtx?.project?.key;
      if (ctxProjectKey && projects.some((proj) => proj.key === ctxProjectKey)) {
        setSelectedProjectKey(ctxProjectKey);
      } else if (projects.length === 1) {
        setSelectedProjectKey(projects[0].key);
      }
    }

    if (!selectedSpaceId && spaces.length > 0) {
      const ctxSpaceId =
        extCtx?.space?.id !== undefined ? String(extCtx.space.id) : undefined;
      if (ctxSpaceId && spaces.some((sp) => sp.id === ctxSpaceId)) {
        setSelectedSpaceId(ctxSpaceId);
      } else if (spaces.length === 1) {
        setSelectedSpaceId(spaces[0].id);
      }
    }
  }, [productContext, projects, spaces, selectedProjectKey, selectedSpaceId]);

  useEffect(() => {
    if (!selectedProjectKey || !selectedFrameworkId) {
      setStandaloneHistory(null);
      return;
    }
    let active = true;
    const loadHistory = async (): Promise<void> => {
      try {
        const res = await invoke<ToolExecutionResponse<AuditHistoryComparison>>(
          'getAuditHistory',
          {
            projectKey: selectedProjectKey,
            frameworkId: selectedFrameworkId,
          }
        );
        if (active && res.ok) {
          setStandaloneHistory(res.data);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unable to fetch audit history.';
        setFailLoudError({
          status: 'FAIL_LOUD',
          code: 'FAIL_LOUD_API_ERROR',
          message: msg,
          sourceOperation: 'ui.getAuditHistory',
          remediationHint: 'Verify storage:app permission in manifest.yml.',
          occurredAtIso: new Date().toISOString(),
        });
      }
    };

    void loadHistory();
    return () => {
      active = false;
    };
  }, [selectedProjectKey, selectedFrameworkId]);

  const handleRunAudit = async (): Promise<void> => {
    setIsRunningAudit(true);
    setFailLoudError(null);
    setRemediationError(null);

    try {
      const response = await invoke<ToolExecutionResponse<AuditVerdict>>('runDecisionAudit', {
        projectKey: selectedProjectKey,
        spaceId: selectedSpaceId,
        frameworkId: selectedFrameworkId,
        confluencePageId: optionalPageId.trim() || undefined,
        siteUrl: contextSiteUrl || undefined,
      });

      if (response.ok) {
        setVerdict(response.data);
        setStandaloneHistory(response.data.historyComparison);
        setSelectedIssueTypeId(pickDefaultIssueTypeId(response.data.creatableIssueTypes));
      } else {
        setVerdict(null);
        setFailLoudError(response.error);
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unexpected bridge invocation failure.';
      setFailLoudError({
        status: 'FAIL_LOUD',
        code: 'FAIL_LOUD_API_ERROR',
        message,
        sourceOperation: 'ui.runDecisionAudit',
        remediationHint: 'Check Forge backend logs and ensure required scopes are consented.',
        occurredAtIso: new Date().toISOString(),
      });
    } finally {
      setIsRunningAudit(false);
    }
  };

  const handleApproveAndCreateTicket = async (candidate: RemediationCandidate): Promise<void> => {
    if (!verdict) {
      return;
    }
    setCreatingCandidateId(candidate.id);
    setRemediationError(null);

    try {
      const response = await invoke<ToolExecutionResponse<CreateRemediationTicketResult>>(
        'createRemediationTicket',
        {
          projectKey: verdict.projectKey,
          summary: candidate.suggestedSummary,
          auditId: verdict.auditId,
          gapDetails: candidate.gapDetails,
          issueTypeId: selectedIssueTypeId || undefined,
          missingEvidenceRefs: candidate.evidenceRefs,
          siteUrl: sanitizeClientSiteUrl(verdict.siteUrl) || contextSiteUrl || undefined,
          humanApproved: true,
        }
      );

      if (response.ok) {
        setCreatedTicketsByCandidate((prev) => ({
          ...prev,
          [candidate.id]: response.data,
        }));
      } else {
        setRemediationError(response.error);
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Remediation ticket creation failed unexpectedly.';
      setRemediationError({
        status: 'FAIL_LOUD',
        code: 'FAIL_LOUD_API_ERROR',
        message,
        sourceOperation: 'ui.createRemediationTicket',
        remediationHint: 'Verify write:jira-work scope and Create Issues permission in Jira.',
        occurredAtIso: new Date().toISOString(),
      });
    } finally {
      setCreatingCandidateId(null);
    }
  };

  const handleCreateCustomRemediation = async (): Promise<void> => {
    if (!verdict || !customTicketSummary.trim()) {
      return;
    }
    const customCandidate: RemediationCandidate = {
      id: `custom-rem-${Date.now()}`,
      sourceType: 'CRITERION_GAP',
      severity: 'MEDIUM',
      suggestedSummary: customTicketSummary.trim(),
      gapDetails:
        customTicketDetails.trim() ||
        `Human-initiated governance remediation linked to Audit ID ${verdict.auditId}.`,
      evidenceRefs: [`Audit ID: ${verdict.auditId}`],
    };
    await handleApproveAndCreateTicket(customCandidate);
    setCustomTicketSummary('');
    setCustomTicketDetails('');
  };

  const totalBuilderWeight = builderCriteria.reduce(
    (sum, item) => sum + (Number.isFinite(item.weightPercent) ? item.weightPercent : 0),
    0
  );
  const isBuilderWeightValid = Math.abs(totalBuilderWeight - 100) <= 1e-6;

  const handleUpdateCriterionField = <K extends keyof CustomCriterionInput>(
    index: number,
    key: K,
    value: CustomCriterionInput[K]
  ): void => {
    setBuilderCriteria((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, [key]: value } : item))
    );
  };

  const handleAddCriterionRow = (): void => {
    setBuilderCriteria((prev) => [
      ...prev,
      {
        title: '',
        description: '',
        weightPercent: 0,
        mandatory: false,
        expectedDocCategory: 'GENERAL',
        requiredKeywordsCsv: '',
        requiredJiraLabelsCsv: '',
        blockerJiraLabelsCsv: '',
      },
    ]);
  };

  const handleRemoveCriterionRow = (index: number): void => {
    if (builderCriteria.length <= 1) {
      return;
    }
    setBuilderCriteria((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSaveCustomFramework = async (): Promise<void> => {
    setBuilderError(null);
    if (!builderName.trim()) {
      setBuilderError('Framework name is required.');
      return;
    }
    if (!isBuilderWeightValid) {
      setBuilderError(
        `Total criterion weight is currently ${totalBuilderWeight}%, but must equal exactly 100%.`
      );
      return;
    }

    setIsSavingFramework(true);
    try {
      const payload: CustomFrameworkInput = {
        name: builderName.trim(),
        description: builderDescription.trim(),
        readyThresholdPercent: Number(builderThreshold) || 80,
        criteria: builderCriteria,
      };
      const res = await invoke<ToolExecutionResponse<RubricFramework>>(
        'saveCustomFramework',
        payload
      );
      if (res.ok) {
        const listRes = await invoke<ToolExecutionResponse<readonly RubricFramework[]>>(
          'listFrameworks'
        );
        if (listRes.ok) {
          setFrameworks(listRes.data);
        }
        setSelectedFrameworkId(res.data.id);
        setIsBuilderOpen(false);
      } else {
        setBuilderError(`[${res.error.code}] ${res.error.message}`);
      }
    } catch (err: unknown) {
      setBuilderError(
        err instanceof Error ? err.message : 'Failed to save custom framework in Forge Storage.'
      );
    } finally {
      setIsSavingFramework(false);
    }
  };

  const handleDeleteSelectedCustomFramework = async (): Promise<void> => {
    const activeFw = frameworks.find((f) => f.id === selectedFrameworkId);
    if (!activeFw || activeFw.isPreset) {
      return;
    }
    try {
      const res = await invoke<ToolExecutionResponse<readonly RubricFramework[]>>(
        'deleteCustomFramework',
        { frameworkId: activeFw.id }
      );
      if (res.ok) {
        setFrameworks(res.data);
        setSelectedFrameworkId('software-release-readiness');
      } else {
        setFailLoudError(res.error);
      }
    } catch (err: unknown) {
      setFailLoudError({
        status: 'FAIL_LOUD',
        code: 'FAIL_LOUD_API_ERROR',
        message: err instanceof Error ? err.message : 'Failed to delete custom framework.',
        sourceOperation: 'ui.deleteCustomFramework',
        remediationHint: 'Verify storage:app permission.',
        occurredAtIso: new Date().toISOString(),
      });
    }
  };

  const projectOptions: SelectOption[] = projects.map((proj) => ({
    label: `${proj.key} — ${proj.name}`,
    value: proj.key,
  }));

  const spaceOptions: SelectOption[] = spaces.map((sp) => ({
    label: `${sp.name} (Space ID: ${sp.id})`,
    value: sp.id,
  }));

  const frameworkOptions: SelectOption[] = frameworks.map((fw) => ({
    label: `${fw.name}${fw.isPreset ? ' (Preset)' : ' (Custom)'}`,
    value: fw.id,
  }));

  const issueTypeOptions: SelectOption[] = (verdict?.creatableIssueTypes ?? []).map((it) => ({
    label: `${it.name}${it.subtask ? ' (Sub-task)' : ''}`,
    value: it.id,
  }));

  const activeFramework = frameworks.find((f) => f.id === selectedFrameworkId);
  const activeHistory = verdict?.historyComparison ?? standaloneHistory;
  const activeSiteUrl = sanitizeClientSiteUrl(verdict?.siteUrl) || contextSiteUrl;

  const rawExtensionType = (
    productContext?.extension as { readonly type?: string } | undefined
  )?.type;
  const hostSurfaceLabel =
    rawExtensionType === 'jira:projectPage'
      ? 'Jira Project Context'
      : rawExtensionType === 'confluence:spacePage'
        ? 'Confluence Space Context'
        : 'Jira Global Workspace';

  const scorecardHead = {
    cells: [
      { key: 'pillar', content: 'Governance Pillar', isSortable: true },
      { key: 'weight', content: 'Weight', isSortable: true },
      { key: 'ratio', content: 'Evidence Ratio (E_i)', isSortable: false },
      { key: 'points', content: 'Weighted Score', isSortable: false },
      { key: 'status', content: 'Status', isSortable: false },
      { key: 'evidence', content: 'Cited Jira & Confluence Evidence', isSortable: false },
    ],
  };

  const scorecardRows = (verdict?.criteriaResults ?? []).map((criterion) => ({
    key: criterion.criterionId,
    cells: [
      {
        key: `${criterion.criterionId}-title`,
        content: (
          <Stack space="space.050">
            <Inline space="space.100" alignBlock="center">
              <Text weight="bold">{criterion.title}</Text>
              {criterion.mandatory && <Lozenge appearance="new">Mandatory</Lozenge>}
            </Inline>
            <Text size="small">{criterion.rationale}</Text>
          </Stack>
        ),
      },
      {
        key: `${criterion.criterionId}-weight`,
        content: <Badge>{`${criterion.weightPercent}%`}</Badge>,
      },
      {
        key: `${criterion.criterionId}-ratio`,
        content: (
          <Code>
            {criterion.evidenceRatio !== null ? criterion.evidenceRatio.toFixed(2) : 'N/A'}
          </Code>
        ),
      },
      {
        key: `${criterion.criterionId}-points`,
        content: (
          <Text weight="bold">
            {criterion.weightedPoints !== null
              ? `${criterion.weightedPoints.toFixed(2)} / ${criterion.weightPercent}`
              : 'INSUFFICIENT_DATA'}
          </Text>
        ),
      },
      {
        key: `${criterion.criterionId}-status`,
        content: (
          <Lozenge appearance={getCriterionLozengeAppearance(criterion.status)} isBold>
            {criterion.status}
          </Lozenge>
        ),
      },
      {
        key: `${criterion.criterionId}-evidence`,
        content:
          criterion.evidenceItems.length === 0 ? (
            <Text size="small">No verifiable artifacts found in Jira or Confluence.</Text>
          ) : (
            <Stack space="space.050">
              {criterion.evidenceItems.slice(0, 5).map((ev) => (
                <Inline key={ev.id} space="space.100" alignBlock="center">
                  <Lozenge
                    appearance={
                      ev.verificationStatus === 'HARD_BLOCKER'
                        ? 'removed'
                        : ev.verificationStatus === 'VERIFIED'
                          ? 'success'
                          : 'moved'
                    }
                  >
                    {ev.source}
                  </Lozenge>
                  <Link
                    href={
                      ev.source === 'JIRA'
                        ? resolveJiraBrowseHref(ev.url, ev.idOrKey, activeSiteUrl)
                        : resolveConfluenceHref(ev.url, activeSiteUrl)
                    }
                    openNewTab
                  >
                    {`${ev.idOrKey}: ${ev.title}`}
                  </Link>
                </Inline>
              ))}
              {criterion.evidenceItems.length > 5 && (
                <Text size="small">{`+ ${criterion.evidenceItems.length - 5} additional artifact(s)`}</Text>
              )}
            </Stack>
          ),
      },
    ],
  }));

  return (
    <Box padding="space.300">
      <Stack space="space.300">
        {/* Header */}
        <Box xcss={cardStyle}>
          <Stack space="space.100">
            <Inline spread="space-between" alignBlock="center">
              <Inline space="space.150" alignBlock="center">
                <Heading size="large">App Decision Report</Heading>
                <Lozenge appearance="new" isBold>
                  Zero-Camouflage Governance V2.0
                </Lozenge>
                <Lozenge appearance="inprogress">{hostSurfaceLabel}</Lozenge>
              </Inline>
              <ButtonGroup>
                <Button appearance="subtle" onClick={() => setIsBuilderOpen(true)}>
                  + Custom Framework Builder
                </Button>
                {activeFramework && !activeFramework.isPreset && (
                  <Button appearance="danger" onClick={handleDeleteSelectedCustomFramework}>
                    Delete Custom Rubric
                  </Button>
                )}
              </ButtonGroup>
            </Inline>
            <Text>
              Evidence-backed Jira & Confluence inspection, claim-vs-reality contradiction detection,
              deterministic overrule governance, and Human-in-the-Loop remediation ($0 paid LLM cost).
            </Text>
          </Stack>
        </Box>

        {/* Context Selector Bar */}
        <Box xcss={cardStyle}>
          <Stack space="space.200">
            <Heading size="medium">1. Governance Inspection Context</Heading>

            {isBootstrapping ? (
              <Inline space="space.150" alignBlock="center">
                <Spinner size="medium" />
                <Text>Loading accessible Jira projects, Confluence spaces, and rubrics...</Text>
              </Inline>
            ) : (
              <Stack space="space.200">
                <Stack space="space.100">
                  <Label labelFor="jira-project-select">Target Jira Project (Live API v3)</Label>
                  <Select
                    inputId="jira-project-select"
                    placeholder={
                      projectOptions.length > 0
                        ? 'Select a Jira Project...'
                        : 'No accessible Jira Projects found on this site'
                    }
                    options={projectOptions}
                    value={projectOptions.find((opt) => opt.value === selectedProjectKey)}
                    onChange={(opt) => {
                      if (opt && 'value' in opt) {
                        setSelectedProjectKey(String(opt.value));
                      }
                    }}
                  />
                </Stack>

                <Stack space="space.100">
                  <Label labelFor="confluence-space-select">
                    Target Confluence Documentation Space (Live API v2)
                  </Label>
                  <Select
                    inputId="confluence-space-select"
                    placeholder={
                      spaceOptions.length > 0
                        ? 'Select a Confluence Space...'
                        : 'No accessible Confluence Spaces found on this site'
                    }
                    options={spaceOptions}
                    value={spaceOptions.find((opt) => opt.value === selectedSpaceId)}
                    onChange={(opt) => {
                      if (opt && 'value' in opt) {
                        setSelectedSpaceId(String(opt.value));
                      }
                    }}
                  />
                </Stack>

                <Stack space="space.100">
                  <Label labelFor="framework-select">
                    Weighted Governance Rubric (Total Weight = 100%)
                  </Label>
                  <Select
                    inputId="framework-select"
                    options={frameworkOptions}
                    value={frameworkOptions.find((opt) => opt.value === selectedFrameworkId)}
                    onChange={(opt) => {
                      if (opt && 'value' in opt) {
                        setSelectedFrameworkId(String(opt.value));
                      }
                    }}
                  />
                  {activeFramework && (
                    <Text size="small">
                      {`${activeFramework.description} (READY Threshold: >= ${activeFramework.readyThresholdPercent}%)`}
                    </Text>
                  )}
                </Stack>

                <Stack space="space.100">
                  <Label labelFor="optional-page-id">
                    Optional Prioritized Confluence Page ID (Leave blank to inspect entire space)
                  </Label>
                  <Textfield
                    id="optional-page-id"
                    name="optionalPageId"
                    placeholder="e.g., 131074"
                    value={optionalPageId}
                    onChange={(e) => setOptionalPageId(e.target.value)}
                  />
                </Stack>

                <Inline space="space.150" alignBlock="center">
                  <Button
                    appearance="primary"
                    isDisabled={isRunningAudit || !selectedProjectKey || !selectedSpaceId}
                    onClick={handleRunAudit}
                  >
                    {isRunningAudit ? 'Inspecting Live Jira & Confluence Evidence...' : 'Run Deterministic Governance Audit'}
                  </Button>
                  {isRunningAudit && <Spinner size="small" />}
                </Inline>
              </Stack>
            )}
          </Stack>
        </Box>

        {/* Fail-Loud Banner */}
        {failLoudError !== null && (
          <SectionMessage
            title={`${failLoudError.status}: ${failLoudError.code}${failLoudError.httpStatus ? ` (HTTP ${failLoudError.httpStatus})` : ''}`}
            appearance="error"
          >
            <Stack space="space.100">
              <Text weight="bold">{failLoudError.message}</Text>
              {failLoudError.endpoint && (
                <Text size="small">{`Endpoint: ${failLoudError.endpoint}`}</Text>
              )}
              <Text>{`Remediation Hint: ${failLoudError.remediationHint}`}</Text>
            </Stack>
          </SectionMessage>
        )}

        {/* Helpful 3-Step Empty State when no audit has been executed yet */}
        {verdict === null && failLoudError === null && !isBootstrapping && (
          <Box xcss={cardStyle}>
            <Stack space="space.200">
              <Heading size="medium">Getting Started in 3 Steps (Zero Synthetic Data)</Heading>
              <Text>
                App Decision Report never displays fabricated demo scores. Follow these 3 steps to run a real closed-loop governance inspection on your workspace:
              </Text>
              <Box xcss={subtlePanelStyle}>
                <Stack space="space.150">
                  <Text>
                    <Text as="strong">Step 1 — Select Context:</Text> Choose an active Jira Project and the Confluence Space holding your PRD, Architecture, Security/Privacy, or Release Readiness pages above.
                  </Text>
                  <Text>
                    <Text as="strong">Step 2 — Pick or Build a 100% Weighted Rubric:</Text> Select one of the 3 built-in governance presets (Software Release Readiness, Responsible AI & Risk Governance, or Product & Business Viability) or create your own custom rubric.
                  </Text>
                  <Text>
                    <Text as="strong">Step 3 — Audit, Inspect Contradictions & Remediate:</Text> Run the deterministic engine to verify Confluence claims against open Jira blockers, review Multi-Persona Advisory guidance, and approve 1-click Jira remediation tickets.
                  </Text>
                </Stack>
              </Box>
            </Stack>
          </Box>
        )}

        {/* Active Audit Verdict & Closed-Loop Governance Workspace */}
        {verdict !== null && (
          <Stack space="space.300">
            {/* Verdict & Deterministic Overrule Banner */}
            <SectionMessage
              title={`Overall Governance Verdict: ${verdict.verdictStatus}`}
              appearance={getVerdictSectionAppearance(verdict.verdictStatus)}
            >
              <Stack space="space.150">
                <Inline space="space.150" alignBlock="center">
                  <Lozenge
                    appearance={getVerdictLozengeAppearance(verdict.verdictStatus)}
                    isBold
                  >
                    {verdict.verdictStatus}
                  </Lozenge>
                  <Text weight="bold">
                    {verdict.totalScorePercent !== null
                      ? `Weighted Score: ${verdict.totalScorePercent}% (Evaluated Weight: ${verdict.evaluatedWeightPercent}%)`
                      : 'Weighted Score: INSUFFICIENT_DATA (0% ratable evidence)'}
                  </Text>
                  <Code>{verdict.auditId}</Code>
                </Inline>

                {verdict.totalScorePercent !== null && (
                  <ProgressBar
                    ariaLabel="Weighted Governance Readiness Score"
                    value={Math.min(1, Math.max(0, verdict.totalScorePercent / 100))}
                  />
                )}

                {verdict.overrule.triggered && (
                  <Box xcss={subtlePanelStyle}>
                    <Stack space="space.050">
                      <Inline space="space.100" alignBlock="center">
                        <Lozenge appearance="removed" isBold>
                          DETERMINISTIC OVERRULE ACTIVE
                        </Lozenge>
                        <Code>{verdict.overrule.ruleCode}</Code>
                      </Inline>
                      <Text weight="bold">{verdict.overrule.explanation}</Text>
                    </Stack>
                  </Box>
                )}

                <Inline space="space.200">
                  <Text size="small">{`Product Issues Inspected: ${verdict.jiraMetrics.totalIssuesInspected}`}</Text>
                  <Text size="small">{`Open Blockers: ${verdict.jiraMetrics.openBlockersCount}`}</Text>
                  <Text size="small">{`Open Bugs: ${verdict.jiraMetrics.openBugsCount}/${verdict.jiraMetrics.totalBugsCount}`}</Text>
                  <Text size="small">{`Open Security/Privacy/Safety: ${
                    verdict.jiraMetrics.openSecurityIssuesCount +
                    verdict.jiraMetrics.openPrivacyIssuesCount +
                    verdict.jiraMetrics.openSafetyIssuesCount
                  }`}</Text>
                  <Text size="small">{`Confluence Pages Inspected: ${verdict.inspectedPagesCount}`}</Text>
                  <Text size="small">{`Contradictions: ${verdict.contradictions.length}`}</Text>
                  <Text size="small">{`Tracked Remediation Tickets: ${verdict.jiraMetrics.trackedRemediationTicketsCount}`}</Text>
                </Inline>
              </Stack>
            </SectionMessage>

            {/* Tabbed Closed-Loop Governance Panels */}
            <Box xcss={cardStyle}>
              <Tabs id="governance-report-tabs">
                <TabList>
                  <Tab>Evidence Scorecard</Tab>
                  <Tab>{`Contradictions (${verdict.contradictions.length})`}</Tab>
                  <Tab>Multi-Persona Advisory</Tab>
                  <Tab>{`Remediation Loop (${verdict.remediationCandidates.length})`}</Tab>
                  <Tab>Audit History</Tab>
                </TabList>

                {/* Tab 1: Evidence-Backed Scorecard */}
                <TabPanel>
                  <Box paddingBlockStart="space.200">
                    <Stack space="space.200">
                      <Heading size="medium">
                        Evidence-Backed Weighted Scorecard (S_total = sum(w_i * E_i))
                      </Heading>
                      <DynamicTable
                        caption="Per-pillar deterministic governance breakdown and cited Atlassian artifacts"
                        head={scorecardHead}
                        rows={scorecardRows}
                        isFixedSize={false}
                      />
                    </Stack>
                  </Box>
                </TabPanel>

                {/* Tab 2: Contradiction Findings Panel */}
                <TabPanel>
                  <Box paddingBlockStart="space.200">
                    <Stack space="space.200">
                      <Heading size="medium">
                        Confluence Claim vs Jira Reality Contradictions
                      </Heading>
                      {verdict.contradictions.length === 0 ? (
                        <SectionMessage
                          title="Zero Documentary Contradictions Detected"
                          appearance="success"
                        >
                          <Text>
                            No conflicting readiness, security, AI-guardrail, or QA sign-off claims were found across the {verdict.inspectedPagesCount} inspected Confluence page(s) in "{verdict.spaceName}".
                          </Text>
                        </SectionMessage>
                      ) : (
                        verdict.contradictions.map((finding) => (
                          <Box key={finding.id} xcss={subtlePanelStyle}>
                            <Stack space="space.100">
                              <Inline space="space.100" alignBlock="center">
                                <Lozenge
                                  appearance={finding.severity === 'HIGH' ? 'removed' : 'moved'}
                                  isBold
                                >
                                  {`${finding.severity} CONTRADICTION`}
                                </Lozenge>
                                <Text weight="bold">{finding.title}</Text>
                                <Code>{finding.ruleCode}</Code>
                              </Inline>
                              <Text>{finding.explanation}</Text>
                              <Text size="small">
                                <Text as="strong">Confluence Claim Excerpt: </Text>
                                {`"${finding.confluenceClaimExcerpt}" — `}
                                <Link
                                  href={resolveConfluenceHref(
                                    finding.confluencePageUrl,
                                    activeSiteUrl
                                  )}
                                  openNewTab
                                >
                                  {`${finding.confluencePageTitle} (Page #${finding.confluencePageId})`}
                                </Link>
                              </Text>
                              {finding.contradictingJiraKeys.length > 0 && (
                                <Inline space="space.100" alignBlock="center">
                                  <Text size="small" weight="bold">
                                    Contradicting Open Jira Issues:
                                  </Text>
                                  {finding.contradictingJiraKeys.map((jiraKey) => (
                                    <Link
                                      key={`${finding.id}-${jiraKey}`}
                                      href={resolveJiraBrowseHref('', jiraKey, activeSiteUrl)}
                                      openNewTab
                                    >
                                      {jiraKey}
                                    </Link>
                                  ))}
                                </Inline>
                              )}
                              <Text size="small">
                                <Text as="strong">Recommended Remediation: </Text>
                                {finding.recommendedRemediation}
                              </Text>
                            </Stack>
                          </Box>
                        ))
                      )}
                    </Stack>
                  </Box>
                </TabPanel>

                {/* Tab 3: Multi-Persona Advisory */}
                <TabPanel>
                  <Box paddingBlockStart="space.200">
                    <Stack space="space.200">
                      <Heading size="medium">
                        Multi-Persona Governance Advisory (Deterministic + Rovo Agent Aligned)
                      </Heading>
                      <Text size="small">
                        Tip: Open Atlassian Rovo Chat and invoke the "App Decision Auditor" agent for interactive multi-persona follow-up grounded in this exact audit report.
                      </Text>
                      {verdict.personaAdvisory.map((note) => (
                        <Box key={note.persona} xcss={subtlePanelStyle}>
                          <Stack space="space.100">
                            <Inline space="space.100" alignBlock="center">
                              <Heading size="small">{note.personaTitle}</Heading>
                              <Lozenge
                                appearance={
                                  note.stance === 'APPROVE'
                                    ? 'success'
                                    : note.stance === 'HOLD_RELEASE'
                                      ? 'removed'
                                      : 'moved'
                                }
                                isBold
                              >
                                {note.stance}
                              </Lozenge>
                            </Inline>
                            <Text>{note.summary}</Text>
                            {note.citedArtifacts.length > 0 && (
                              <Text size="small">
                                <Text as="strong">Cited Artifacts: </Text>
                                {note.citedArtifacts.join(' | ')}
                              </Text>
                            )}
                            <Stack space="space.050">
                              {note.recommendedActions.map((act, idx) => (
                                <Text key={`${note.persona}-act-${idx}`} size="small">
                                  {`• ${act}`}
                                </Text>
                              ))}
                            </Stack>
                          </Stack>
                        </Box>
                      ))}
                    </Stack>
                  </Box>
                </TabPanel>

                {/* Tab 4: Human-in-the-Loop Remediation Panel */}
                <TabPanel>
                  <Box paddingBlockStart="space.200">
                    <Stack space="space.200">
                      <Heading size="medium">
                        Human-in-the-Loop Jira Remediation Loop
                      </Heading>
                      <Text>
                        Remediation issues are never created silently. Select a valid Jira Issue Type dynamically fetched from project {verdict.projectKey} and explicitly approve each remediation ticket.
                      </Text>

                      <Stack space="space.100">
                        <Label labelFor="remediation-issuetype-select">
                          Target Jira Issue Type (Dynamic from /rest/api/3/issue/createmeta)
                        </Label>
                        <Select
                          inputId="remediation-issuetype-select"
                          options={issueTypeOptions}
                          value={issueTypeOptions.find((o) => o.value === selectedIssueTypeId)}
                          onChange={(opt) => {
                            if (opt && 'value' in opt) {
                              setSelectedIssueTypeId(String(opt.value));
                            }
                          }}
                        />
                      </Stack>

                      {remediationError !== null && (
                        <SectionMessage
                          title={`${remediationError.status}: ${remediationError.code}`}
                          appearance="error"
                        >
                          <Stack space="space.050">
                            <Text>{remediationError.message}</Text>
                            <Text size="small">{remediationError.remediationHint}</Text>
                          </Stack>
                        </SectionMessage>
                      )}

                      {verdict.remediationCandidates.length === 0 ? (
                        <SectionMessage
                          title="No Open Governance Gaps Requiring Remediation"
                          appearance="success"
                        >
                          <Text>
                            All rubric pillars achieved high evidence verification with zero contradictions. You can still log a custom follow-up task below if needed.
                          </Text>
                        </SectionMessage>
                      ) : (
                        verdict.remediationCandidates.map((candidate) => {
                          const createdTicket = createdTicketsByCandidate[candidate.id];
                          const isCreatingThis = creatingCandidateId === candidate.id;

                          return (
                            <Box key={candidate.id} xcss={subtlePanelStyle}>
                              <Stack space="space.100">
                                <Inline spread="space-between" alignBlock="center">
                                  <Inline space="space.100" alignBlock="center">
                                    <Lozenge
                                      appearance={
                                        candidate.severity === 'HIGH' ? 'removed' : 'moved'
                                      }
                                      isBold
                                    >
                                      {`${candidate.severity} ${candidate.sourceType}`}
                                    </Lozenge>
                                    <Text weight="bold">{candidate.suggestedSummary}</Text>
                                  </Inline>

                                  {createdTicket ? (
                                    <Inline space="space.100" alignBlock="center">
                                      <Lozenge appearance="success" isBold>
                                        CREATED
                                      </Lozenge>
                                      <Link
                                        href={resolveJiraBrowseHref(
                                          createdTicket.issueUrl,
                                          createdTicket.issueKey,
                                          activeSiteUrl
                                        )}
                                        openNewTab
                                      >
                                        {`${createdTicket.issueKey} (${createdTicket.issueTypeUsed})`}
                                      </Link>
                                    </Inline>
                                  ) : (
                                    <Button
                                      appearance="primary"
                                      isDisabled={isCreatingThis || issueTypeOptions.length === 0}
                                      onClick={() => handleApproveAndCreateTicket(candidate)}
                                    >
                                      {isCreatingThis
                                        ? 'Creating Jira Issue...'
                                        : 'Approve & Create Remediation Ticket'}
                                    </Button>
                                  )}
                                </Inline>
                                <Text size="small">{candidate.gapDetails}</Text>
                                {candidate.evidenceRefs.length > 0 && (
                                  <Text size="small">
                                    <Text as="strong">Linked Evidence: </Text>
                                    {candidate.evidenceRefs.join(' | ')}
                                  </Text>
                                )}
                              </Stack>
                            </Box>
                          );
                        })
                      )}

                      {/* Informational Tracked ADR Remediation Tickets in Jira */}
                      {verdict.trackedRemediationIssues.length > 0 && (
                        <Box xcss={subtlePanelStyle}>
                          <Stack space="space.100">
                            <Inline space="space.100" alignBlock="center">
                              <Heading size="small">
                                Tracked ADR Remediation Tickets in Jira
                              </Heading>
                              <Lozenge appearance="inprogress">
                                Excluded from Defect & Blocker Counts
                              </Lozenge>
                            </Inline>
                            <Text size="small">
                              These governance remediation tickets (`adr-remediation` / `[ADR ...`) are tracked transparently without duplicating product blocker status:
                            </Text>
                            <Stack space="space.050">
                              {verdict.trackedRemediationIssues.map((remIssue) => (
                                <Inline
                                  key={`tracked-rem-${remIssue.key}`}
                                  space="space.100"
                                  alignBlock="center"
                                >
                                  <Lozenge
                                    appearance={
                                      remIssue.statusCategoryKey === 'done'
                                        ? 'success'
                                        : 'inprogress'
                                    }
                                  >
                                    {remIssue.statusName}
                                  </Lozenge>
                                  <Link
                                    href={resolveJiraBrowseHref(
                                      remIssue.browseUrl,
                                      remIssue.key,
                                      activeSiteUrl
                                    )}
                                    openNewTab
                                  >
                                    {`${remIssue.key}: ${remIssue.summary}`}
                                  </Link>
                                </Inline>
                              ))}
                            </Stack>
                          </Stack>
                        </Box>
                      )}

                      {/* Custom Human-Approved Ticket Box */}
                      <Box xcss={subtlePanelStyle}>
                        <Stack space="space.150">
                          <Heading size="small">
                            Create Custom Governance Follow-Up Ticket
                          </Heading>
                          <Textfield
                            name="customSummary"
                            placeholder="Summary (e.g., [ADR Governance] Add Threat Model section to Architecture Spec)"
                            value={customTicketSummary}
                            onChange={(e) => setCustomTicketSummary(e.target.value)}
                          />
                          <TextArea
                            name="customDetails"
                            placeholder="Detailed remediation scope and acceptance criteria..."
                            value={customTicketDetails}
                            onChange={(e) => setCustomTicketDetails(e.target.value)}
                          />
                          <Inline>
                            <Button
                              appearance="default"
                              isDisabled={
                                !customTicketSummary.trim() ||
                                creatingCandidateId !== null ||
                                issueTypeOptions.length === 0
                              }
                              onClick={handleCreateCustomRemediation}
                            >
                              Approve & Create Custom Ticket
                            </Button>
                          </Inline>
                        </Stack>
                      </Box>
                    </Stack>
                  </Box>
                </TabPanel>

                {/* Tab 5: Governance Audit History */}
                <TabPanel>
                  <Box paddingBlockStart="space.200">
                    <Stack space="space.200">
                      <Heading size="medium">
                        Governance Audit History — Baseline vs Current (Forge Storage)
                      </Heading>
                      {activeHistory && activeHistory.baseline && activeHistory.current ? (
                        <Stack space="space.200">
                          <Box xcss={subtlePanelStyle}>
                            <Stack space="space.100">
                              <Inline space="space.300">
                                <Stack space="space.050">
                                  <Text size="small">Baseline Audit Score</Text>
                                  <Text weight="bold">
                                    {activeHistory.baseline.totalScorePercent !== null
                                      ? `${activeHistory.baseline.totalScorePercent}% (${activeHistory.baseline.verdictStatus})`
                                      : `INSUFFICIENT_DATA (${activeHistory.baseline.verdictStatus})`}
                                  </Text>
                                  <Text size="small">
                                    {activeHistory.baseline.evaluatedAtIso}
                                  </Text>
                                </Stack>

                                <Stack space="space.050">
                                  <Text size="small">Current Audit Score</Text>
                                  <Text weight="bold">
                                    {activeHistory.current.totalScorePercent !== null
                                      ? `${activeHistory.current.totalScorePercent}% (${activeHistory.current.verdictStatus})`
                                      : `INSUFFICIENT_DATA (${activeHistory.current.verdictStatus})`}
                                  </Text>
                                  <Text size="small">
                                    {activeHistory.current.evaluatedAtIso}
                                  </Text>
                                </Stack>

                                <Stack space="space.050">
                                  <Text size="small">Net Score Delta vs Baseline</Text>
                                  <Lozenge
                                    appearance={
                                      activeHistory.scoreDeltaPercent === null
                                        ? 'default'
                                        : activeHistory.scoreDeltaPercent > 0
                                          ? 'success'
                                          : activeHistory.scoreDeltaPercent < 0
                                            ? 'removed'
                                            : 'inprogress'
                                    }
                                    isBold
                                  >
                                    {activeHistory.scoreDeltaPercent === null
                                      ? 'N/A'
                                      : `${activeHistory.scoreDeltaPercent >= 0 ? '+' : ''}${activeHistory.scoreDeltaPercent}%`}
                                  </Lozenge>
                                  <Text size="small">
                                    {`Total Recorded Runs: ${activeHistory.totalRunsCount}`}
                                  </Text>
                                </Stack>
                              </Inline>
                            </Stack>
                          </Box>

                          <Stack space="space.100">
                            <Heading size="small">Recent Recorded Audit Snapshots</Heading>
                            {activeHistory.recentRuns.map((snap) => (
                              <Inline
                                key={snap.auditId}
                                spread="space-between"
                                alignBlock="center"
                              >
                                <Inline space="space.100" alignBlock="center">
                                  <Code>{snap.auditId}</Code>
                                  <Lozenge
                                    appearance={getVerdictLozengeAppearance(snap.verdictStatus)}
                                  >
                                    {snap.verdictStatus}
                                  </Lozenge>
                                  <Text size="small">
                                    {snap.totalScorePercent !== null
                                      ? `Score: ${snap.totalScorePercent}%`
                                      : 'Score: INSUFFICIENT_DATA'}
                                  </Text>
                                </Inline>
                                <Text size="small">
                                  {`Blockers: ${snap.openBlockersCount} | Contradictions: ${snap.contradictionsCount} | ${snap.evaluatedAtIso}`}
                                </Text>
                              </Inline>
                            ))}
                          </Stack>
                        </Stack>
                      ) : (
                        <Text>
                          No historical audit snapshots stored yet for this project and rubric.
                        </Text>
                      )}
                    </Stack>
                  </Box>
                </TabPanel>
              </Tabs>
            </Box>
          </Stack>
        )}

        {/* Standalone Baseline History Preview before running a new audit */}
        {verdict === null &&
          standaloneHistory !== null &&
          standaloneHistory.baseline !== null && (
            <Box xcss={cardStyle}>
              <Stack space="space.100">
                <Heading size="small">
                  {`Previous Recorded Audit History for ${standaloneHistory.projectKey}`}
                </Heading>
                <Text size="small">
                  {`Baseline: ${standaloneHistory.baseline.totalScorePercent ?? 'N/A'}% (${standaloneHistory.baseline.verdictStatus}) | Latest: ${standaloneHistory.current?.totalScorePercent ?? 'N/A'}% (${standaloneHistory.current?.verdictStatus ?? 'N/A'}) across ${standaloneHistory.totalRunsCount} run(s).`}
                </Text>
              </Stack>
            </Box>
          )}

        {/* Custom Framework Builder Modal */}
        <ModalTransition>
          {isBuilderOpen && (
            <Modal onClose={() => setIsBuilderOpen(false)} width="large">
              <ModalHeader>
                <ModalTitle>Custom Weighted Governance Framework Builder</ModalTitle>
              </ModalHeader>
              <ModalBody>
                <Stack space="space.200">
                  <Text size="small">
                    Define custom rubric pillars tailored to your engineering, security, or AI governance workflow. All criterion weights must sum to exactly 100%.
                  </Text>

                  {builderError !== null && (
                    <SectionMessage title="Framework Validation Error" appearance="error">
                      <Text>{builderError}</Text>
                    </SectionMessage>
                  )}

                  <Stack space="space.100">
                    <Label labelFor="builder-fw-name">Custom Framework Name</Label>
                    <Textfield
                      id="builder-fw-name"
                      name="builderName"
                      placeholder="e.g., Enterprise Fintech Release Gate"
                      value={builderName}
                      onChange={(e) => setBuilderName(e.target.value)}
                    />
                  </Stack>

                  <Stack space="space.100">
                    <Label labelFor="builder-fw-desc">Framework Description</Label>
                    <Textfield
                      id="builder-fw-desc"
                      name="builderDescription"
                      placeholder="Describes the governance scope for this custom rubric..."
                      value={builderDescription}
                      onChange={(e) => setBuilderDescription(e.target.value)}
                    />
                  </Stack>

                  <Stack space="space.100">
                    <Label labelFor="builder-fw-threshold">READY Score Threshold (%)</Label>
                    <Textfield
                      id="builder-fw-threshold"
                      name="builderThreshold"
                      value={builderThreshold}
                      onChange={(e) => setBuilderThreshold(e.target.value)}
                    />
                  </Stack>

                  <Inline spread="space-between" alignBlock="center">
                    <Heading size="small">Rubric Criteria</Heading>
                    <Inline space="space.100" alignBlock="center">
                      <Lozenge appearance={isBuilderWeightValid ? 'success' : 'removed'} isBold>
                        {`Total Weight: ${totalBuilderWeight}% / 100%`}
                      </Lozenge>
                      <Button appearance="subtle" onClick={handleAddCriterionRow}>
                        + Add Criterion
                      </Button>
                    </Inline>
                  </Inline>

                  {builderCriteria.map((crit, index) => (
                    <Box key={`crit-row-${index}`} xcss={subtlePanelStyle}>
                      <Stack space="space.100">
                        <Inline spread="space-between" alignBlock="center">
                          <Text weight="bold">{`Criterion #${index + 1}`}</Text>
                          {builderCriteria.length > 1 && (
                            <Button
                              appearance="danger"
                              onClick={() => handleRemoveCriterionRow(index)}
                            >
                              Remove
                            </Button>
                          )}
                        </Inline>
                        <Textfield
                          name={`crit-title-${index}`}
                          placeholder="Criterion Title"
                          value={crit.title}
                          onChange={(e) =>
                            handleUpdateCriterionField(index, 'title', e.target.value)
                          }
                        />
                        <Textfield
                          name={`crit-weight-${index}`}
                          placeholder="Weight % (e.g., 25)"
                          value={String(crit.weightPercent)}
                          onChange={(e) =>
                            handleUpdateCriterionField(
                              index,
                              'weightPercent',
                              Number(e.target.value) || 0
                            )
                          }
                        />
                        <Select
                          inputId={`crit-cat-${index}`}
                          options={[...DOC_CATEGORY_OPTIONS]}
                          value={DOC_CATEGORY_OPTIONS.find(
                            (o) => o.value === crit.expectedDocCategory
                          )}
                          onChange={(opt) => {
                            if (opt && 'value' in opt) {
                              handleUpdateCriterionField(
                                index,
                                'expectedDocCategory',
                                opt.value as DocumentCategory
                              );
                            }
                          }}
                        />
                        <Textfield
                          name={`crit-kw-${index}`}
                          placeholder="Required Confluence keywords (comma-separated)"
                          value={crit.requiredKeywordsCsv}
                          onChange={(e) =>
                            handleUpdateCriterionField(
                              index,
                              'requiredKeywordsCsv',
                              e.target.value
                            )
                          }
                        />
                        <Textfield
                          name={`crit-req-labels-${index}`}
                          placeholder="Required Jira verification labels (comma-separated)"
                          value={crit.requiredJiraLabelsCsv}
                          onChange={(e) =>
                            handleUpdateCriterionField(
                              index,
                              'requiredJiraLabelsCsv',
                              e.target.value
                            )
                          }
                        />
                        <Textfield
                          name={`crit-blk-labels-${index}`}
                          placeholder="Blocker Jira labels (comma-separated)"
                          value={crit.blockerJiraLabelsCsv}
                          onChange={(e) =>
                            handleUpdateCriterionField(
                              index,
                              'blockerJiraLabelsCsv',
                              e.target.value
                            )
                          }
                        />
                        <Checkbox
                          label="Mandatory Gate (INSUFFICIENT_DATA blocks READY verdict)"
                          isChecked={crit.mandatory}
                          onChange={(e) =>
                            handleUpdateCriterionField(index, 'mandatory', Boolean(e.target.checked))
                          }
                        />
                      </Stack>
                    </Box>
                  ))}
                </Stack>
              </ModalBody>
              <ModalFooter>
                <Button appearance="subtle" onClick={() => setIsBuilderOpen(false)}>
                  Cancel
                </Button>
                <Button
                  appearance="primary"
                  isDisabled={!isBuilderWeightValid || isSavingFramework}
                  onClick={handleSaveCustomFramework}
                >
                  {isSavingFramework ? 'Saving to Forge Storage...' : 'Save Custom Rubric'}
                </Button>
              </ModalFooter>
            </Modal>
          )}
        </ModalTransition>
      </Stack>
    </Box>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <AppDecisionReportDashboard />
  </React.StrictMode>
);
