import type { ReactNode } from 'react';
import type { WorkspaceBinding } from '../api.js';
import { isSafeHttpUrl } from '../wikiRenderer.js';
import { IssuesTab } from './issuesTab.js';

export interface PanelQueryContext {
  workspaceId: string | null;
  workspaceName: string | null;
  sessionId?: string;
  binding: WorkspaceBinding | null;
  connectionName?: string;
  connectionBaseUrl?: string;
  visible: boolean;
  refreshIntervalMs: number;
  refreshSignal: number;
  onBindingChanged: (nextBinding: WorkspaceBinding | null) => void;
  onLoadingChange?: (loading: boolean) => void;
}

export interface TabExternalLink {
  url: string;
  label: string;
}

export interface PanelTabDefinition {
  readonly id: string;
  readonly label: string;
  readonly render: (queryCtx: PanelQueryContext) => ReactNode;
  readonly resolveExternalUrl?: (queryCtx: PanelQueryContext) => TabExternalLink | null;
}

function normalizeSafeBase(baseUrl: string | undefined): string | null {
  if (!baseUrl) return null;
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  return trimmed && isSafeHttpUrl(trimmed) ? trimmed : null;
}

/**
 * Resolves the Jira web URL for the Issues tab:
 * - projectKey bound -> Project Issues page
 * - custom JQL bound -> Issue Navigator with exact JQL
 * - unbound -> All Issues navigator
 */
export function resolveIssuesTabExternalUrl(
  queryCtx: Pick<PanelQueryContext, 'connectionBaseUrl' | 'binding'>,
): TabExternalLink | null {
  const base = normalizeSafeBase(queryCtx.connectionBaseUrl);
  if (!base) return null;

  const binding = queryCtx.binding;
  if (binding?.projectKey) {
    return {
      url: `${base}/projects/${encodeURIComponent(binding.projectKey)}/issues`,
      label: `在 Jira 中打开 ${binding.projectKey} 的 Issues`,
    };
  }
  if (binding?.jql) {
    return {
      url: `${base}/issues/?jql=${encodeURIComponent(binding.jql)}`,
      label: '在 Jira 中打开当前 JQL 查询',
    };
  }
  return {
    url: `${base}/issues/?jql=`,
    label: '在 Jira 中打开全部 Issues',
  };
}

/**
 * Resolves the top-bar "Open in Jira" destination for any active tab.
 * Future tabs only need to provide `resolveExternalUrl`; tabs omitting it fall back to Jira home.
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

/**
 * Lightweight tab registry; v1 registers only `issues`.
 * Future tabs simply append one entry (with optional `resolveExternalUrl`) without changing panelHost.
 */
export const PANEL_TABS: readonly PanelTabDefinition[] = [
  {
    id: 'issues',
    label: 'Issues',
    render: (queryCtx) => <IssuesTab queryCtx={queryCtx} />,
    resolveExternalUrl: resolveIssuesTabExternalUrl,
  },
];
