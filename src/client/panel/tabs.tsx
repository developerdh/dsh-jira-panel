import type { ReactNode } from 'react';
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type { ProjectDto, WorkspaceBinding } from '../api.js';
import { isSafeHttpUrl } from '../wikiRenderer.js';
import { applyProjectFilterToScope, extractProjectsFromJql } from '../filterJql.js';
import { ActivityTab } from './activityTab.js';
import { IssuesTab } from './issuesTab.js';
import { ReleasesTab } from './releasesTab.js';
import type { PanelTabId, TabSubContext } from './tabKeepAlive.js';

export interface TabFilterToggleState {
  collapsed: boolean;
  activeCount: number;
  onToggle: () => void;
}

export interface PanelQueryContext {
  /** DSH client context for session composer injection (no Jira write access). */
  ctx: ClientContext;
  workspaceId: string | null;
  workspaceName: string | null;
  sessionId?: string;
  binding: WorkspaceBinding | null;
  projectCatalog?: readonly ProjectDto[];
  /** Selected project keys from the top-bar Project KEY multi-select dropdown. */
  selectedProjectKeys?: readonly string[];
  connectionName?: string;
  connectionBaseUrl?: string;
  visible: boolean;
  isActive?: boolean;
  refreshIntervalMs: number;
  /** Global signal from AI writes / bind success / settings close (activity tab ignores it). */
  refreshSignal: number;
  /** Per-tab signal incremented only by the active tab's second-row refresh button. */
  tabRefreshSignal?: number;
  /** Incremented only when a hidden tab is reactivated after >= refreshIntervalMs. */
  probeSignal?: number;
  tabSubContext?: TabSubContext;
  onBindingChanged: (nextBinding: WorkspaceBinding | null) => void;
  onSubContextChange?: (subContext: TabSubContext | undefined) => void;
  onLoadingChange?: (loading: boolean) => void;
  /** Optional callback for a tab (e.g. Issues) to publish its filter toggle button into Row 2 TabBar. */
  onFilterToggleStateChange?: (state: TabFilterToggleState | null) => void;
}

export interface TabExternalLink {
  url: string;
  label: string;
}

export interface PanelTabDefinition {
  readonly id: PanelTabId;
  readonly label: string;
  readonly render: (queryCtx: PanelQueryContext) => ReactNode;
  readonly resolveExternalUrl?: (queryCtx: PanelQueryContext) => TabExternalLink | null;
}

function normalizeSafeBase(baseUrl: string | undefined): string | null {
  if (!baseUrl) return null;
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  return trimmed && isSafeHttpUrl(trimmed) ? trimmed : null;
}

function safeUrl(raw: string): string | null {
  return isSafeHttpUrl(raw) ? raw : null;
}

/**
 * Resolves the Jira web URL for the Issues tab:
 * - projectKey bound -> Project Issues page
 * - custom JQL bound (with optional top-bar project filter) -> Issue Navigator with exact JQL
 * - unbound -> All Issues navigator
 */
export function resolveIssuesTabExternalUrl(
  queryCtx: Pick<PanelQueryContext, 'connectionBaseUrl' | 'binding' | 'selectedProjectKeys'>,
): TabExternalLink | null {
  const base = normalizeSafeBase(queryCtx.connectionBaseUrl);
  if (!base) return null;

  const effectiveScope =
    applyProjectFilterToScope(queryCtx.binding, queryCtx.selectedProjectKeys ?? []) ??
    queryCtx.binding;
  if (effectiveScope?.projectKey) {
    return {
      url: `${base}/projects/${encodeURIComponent(effectiveScope.projectKey)}/issues`,
      label: `在 Jira 中打开 ${effectiveScope.projectKey} 的 Issues`,
    };
  }
  if (effectiveScope?.jql) {
    return {
      url: `${base}/issues/?jql=${encodeURIComponent(effectiveScope.jql)}`,
      label: '在 Jira 中打开当前 JQL 查询',
    };
  }
  return {
    url: `${base}/issues/?jql=`,
    label: '在 Jira 中打开全部 Issues',
  };
}

/** Resolves the first unambiguous project key from a binding (project or JQL). */
export function resolveBindingProjectKey(binding: WorkspaceBinding | null): string | undefined {
  if (!binding) return undefined;
  if (binding.projectKey) return binding.projectKey;
  const projects = binding.jql ? extractProjectsFromJql(binding.jql) : [];
  return projects.length === 1 ? projects[0] : undefined;
}

/** Releases tab external link follows L1 (single release page or filtered issues), L2 (version page), L3 (issue browse). */
export function resolveReleasesTabExternalUrl(
  queryCtx: Pick<
    PanelQueryContext,
    'connectionBaseUrl' | 'binding' | 'tabSubContext' | 'selectedProjectKeys'
  >,
): TabExternalLink | null {
  const base = normalizeSafeBase(queryCtx.connectionBaseUrl);
  if (!base) return null;
  const sub = queryCtx.tabSubContext;
  const selected = queryCtx.selectedProjectKeys ?? [];
  const fallbackProject =
    selected.length === 1
      ? selected[0]
      : selected.length > 1
        ? undefined
        : resolveBindingProjectKey(queryCtx.binding);
  const projectKey = sub?.projectKey ?? fallbackProject;

  if (sub?.level === 'L3' && sub.issueKey) {
    const url = safeUrl(`${base}/browse/${encodeURIComponent(sub.issueKey)}`);
    return url
      ? { url, label: `在 Jira 中打开 ${sub.issueKey}` }
      : resolveIssuesTabExternalUrl(queryCtx);
  }
  if (sub?.level === 'L2' && projectKey && sub.versionId) {
    const url = safeUrl(
      `${base}/projects/${encodeURIComponent(projectKey)}/versions/${encodeURIComponent(sub.versionId)}`,
    );
    if (url) {
      return {
        url,
        label: `在 Jira 中打开版本 ${sub.versionName ?? sub.versionId}`,
      };
    }
  }
  if (projectKey) {
    const url = safeUrl(
      `${base}/projects/${encodeURIComponent(projectKey)}?selectedItem=com.atlassian.jira.jira-projects-plugin:release-page`,
    );
    if (url) {
      return { url, label: `在 Jira 中打开 ${projectKey} 的发布版本` };
    }
  }
  return resolveIssuesTabExternalUrl(queryCtx);
}

/** Activity tab external link points to the project summary page, or filtered Jira issues search fallback. */
export function resolveActivityTabExternalUrl(
  queryCtx: Pick<
    PanelQueryContext,
    'connectionBaseUrl' | 'binding' | 'tabSubContext' | 'selectedProjectKeys'
  >,
): TabExternalLink | null {
  const base = normalizeSafeBase(queryCtx.connectionBaseUrl);
  if (!base) return null;
  const selected = queryCtx.selectedProjectKeys ?? [];
  const fallbackProject =
    selected.length === 1
      ? selected[0]
      : selected.length > 1
        ? undefined
        : resolveBindingProjectKey(queryCtx.binding);
  const projectKey = queryCtx.tabSubContext?.projectKey ?? fallbackProject;
  if (projectKey) {
    const url = safeUrl(`${base}/projects/${encodeURIComponent(projectKey)}/summary`);
    if (url) {
      return { url, label: `在 Jira 中打开 ${projectKey} 项目概要` };
    }
  }
  if (selected.length > 1) {
    return resolveIssuesTabExternalUrl(queryCtx);
  }
  return {
    url: `${base}/issues/?jql=`,
    label: '在 Jira 中打开 Issues 搜索',
  };
}

/**
 * Resolves the top-bar "Open in Jira" destination for any active tab.
 * Tabs omitting `resolveExternalUrl` fall back to Jira home.
 */
export function resolveTabExternalLink(
  tab: PanelTabDefinition,
  queryCtx: PanelQueryContext,
): TabExternalLink | null {
  if (tab.resolveExternalUrl) {
    return tab.resolveExternalUrl(queryCtx);
  }
  const base = normalizeSafeBase(queryCtx.connectionBaseUrl);
  return base ? { url: base, label: '在 Jira 中打开' } : null;
}

/** Fixed order: Issues -> 发布版本 -> 活动日志. */
export const PANEL_TABS: readonly PanelTabDefinition[] = [
  {
    id: 'issues',
    label: 'Issues',
    render: (queryCtx) => <IssuesTab queryCtx={queryCtx} />,
    resolveExternalUrl: resolveIssuesTabExternalUrl,
  },
  {
    id: 'releases',
    label: '发布版本',
    render: (queryCtx) => <ReleasesTab queryCtx={queryCtx} />,
    resolveExternalUrl: resolveReleasesTabExternalUrl,
  },
  {
    id: 'activity',
    label: '活动日志',
    render: (queryCtx) => <ActivityTab queryCtx={queryCtx} />,
    resolveExternalUrl: resolveActivityTabExternalUrl,
  },
];
