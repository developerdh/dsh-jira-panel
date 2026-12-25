import type { ReactNode } from 'react';
import type { WorkspaceBinding } from '../api.js';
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

export interface PanelTabDefinition {
  readonly id: string;
  readonly label: string;
  readonly render: (queryCtx: PanelQueryContext) => ReactNode;
}

/**
 * Lightweight tab registry; v1 registers only `issues`.
 * Future tabs simply append one entry without changing panelHost.
 */
export const PANEL_TABS: readonly PanelTabDefinition[] = [
  {
    id: 'issues',
    label: 'Issues',
    render: (queryCtx) => <IssuesTab queryCtx={queryCtx} />,
  },
];
