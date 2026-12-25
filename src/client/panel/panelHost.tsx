import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import {
  fetchCurrentWorkspace,
  fetchRefreshStatus,
  fetchSettings,
  type JiraSettingsPayload,
  type RemoteFace,
  type WorkspaceBinding,
} from '../api.js';
import { SettingsCard } from '../settingsCard.js';
import { JiraTooltip } from '../ui/primitives.js';
import { createRequestChannel } from './requestGuard.js';
import { useSessionId } from './session.js';
import { PANEL_TABS, type PanelQueryContext } from './tabs.js';
import { registerWriteListener } from './writeListener.js';

export interface PanelBodyProps {
  ctx: ClientContext;
  visible: boolean;
}

export function PanelBody(props: PanelBodyProps) {
  const { ctx, visible } = props;
  const sessionId = useSessionId(ctx);
  const sheetId = useId();

  const [activeTabId, setActiveTabId] = useState(PANEL_TABS[0].id);
  const [settings, setSettings] = useState<JiraSettingsPayload | null>(null);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [workspaceName, setWorkspaceName] = useState<string | null>(null);
  const [binding, setBinding] = useState<WorkspaceBinding | null>(null);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const wsChannelRef = useRef(createRequestChannel());
  const lastServerTokenRef = useRef<number | null>(null);

  const loadSettingsSnapshot = useCallback(async () => {
    try {
      const next = await fetchSettings();
      setSettings(next);
    } catch {
      // Surface inside SettingsCard or list calls
    }
  }, []);

  const loadCurrentWorkspace = useCallback(async (sid: string | undefined) => {
    if (!sid) {
      wsChannelRef.current.abort();
      setWorkspaceId(null);
      setWorkspaceName(null);
      setBinding(null);
      return;
    }
    const { seq, signal } = wsChannelRef.current.begin();
    try {
      const res = await fetchCurrentWorkspace(sid, signal);
      if (!wsChannelRef.current.isCurrent(seq)) return;
      setWorkspaceId(res.workspaceId);
      setWorkspaceName(res.workspaceName);
      setBinding(res.binding);
      lastServerTokenRef.current = res.refreshToken;
    } catch {
      if (!wsChannelRef.current.isCurrent(seq)) return;
      setWorkspaceId(null);
      setWorkspaceName(null);
      setBinding(null);
    }
  }, []);

  useEffect(() => {
    void loadSettingsSnapshot();
  }, [loadSettingsSnapshot]);

  useEffect(() => {
    void loadCurrentWorkspace(sessionId);
  }, [sessionId, loadCurrentWorkspace]);

  // Escape closes settings sheet
  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSettingsOpen(false);
        void loadSettingsSnapshot();
        void loadCurrentWorkspace(sessionId);
        setRefreshSignal((s) => s + 1);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen, sessionId, loadSettingsSnapshot, loadCurrentWorkspace]);

  // Primary push channel via ctx.uiConversation.events; fallback refreshToken probe when unavailable
  useEffect(() => {
    const watch = registerWriteListener(ctx, (toolName) => {
      if (toolName === 'jira_panel_bind' || toolName === 'jira_panel_unbind') {
        void loadCurrentWorkspace(sessionId);
      }
      setRefreshSignal((s) => s + 1);
    });

    if (watch.active) {
      return () => watch.dispose();
    }

    if (!visible || settingsOpen) return () => {};
    const probeTimer = setInterval(() => {
      void fetchRefreshStatus()
        .then((status) => {
          if (
            lastServerTokenRef.current !== null &&
            status.refreshToken !== lastServerTokenRef.current
          ) {
            lastServerTokenRef.current = status.refreshToken;
            void loadCurrentWorkspace(sessionId);
            setRefreshSignal((s) => s + 1);
          } else {
            lastServerTokenRef.current = status.refreshToken;
          }
        })
        .catch(() => {});
    }, 3000);

    return () => {
      clearInterval(probeTimer);
      watch.dispose();
    };
  }, [ctx, visible, settingsOpen, sessionId, loadCurrentWorkspace]);

  const toggleSettings = () => {
    if (settingsOpen) {
      setSettingsOpen(false);
      void loadSettingsSnapshot();
      void loadCurrentWorkspace(sessionId);
      setRefreshSignal((s) => s + 1);
      return;
    }
    setSettingsOpen(true);
  };

  const activeConn = settings?.connections.find(
    (c) =>
      settings.defaultConnection &&
      c.name.toLowerCase() === settings.defaultConnection.toLowerCase(),
  );

  const queryCtx: PanelQueryContext = {
    workspaceId,
    workspaceName,
    sessionId,
    binding,
    connectionName: activeConn?.name,
    connectionBaseUrl: activeConn?.url,
    visible: visible && !settingsOpen,
    refreshIntervalMs: settings?.panel.refreshIntervalMs ?? 15_000,
    refreshSignal,
    onBindingChanged: (nextBinding) => {
      setBinding(nextBinding);
      setRefreshSignal((s) => s + 1);
    },
  };

  const activeTab = PANEL_TABS.find((t) => t.id === activeTabId) ?? PANEL_TABS[0];
  const credApi = (ctx as unknown as { remote?: RemoteFace }).remote?.credentials ?? null;

  return (
    <div className="jira_panelRoot" data-dsh-jira-panel-root="">
      {/* Item 8: Single-row top bar combining title + connected folder tabs + unified refresh/settings icons */}
      <header className="jira_topBar">
        <div className="jira_brandGroup">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            className="jira_brandIcon"
            aria-hidden="true"
          >
            <path d="M12.5 3L21 11.5L12.5 20L9 16.5L14 11.5L9 6.5L12.5 3Z" fill="currentColor" />
            <path
              d="M7 8.5L12 13.5L7 18.5L3.5 15L5 13.5L3.5 12L7 8.5Z"
              fill="currentColor"
              opacity="0.72"
            />
          </svg>
          <span className="jira_headerTitle">Jira 面板</span>
        </div>

        <div className="jira_tabStrip" role="tablist" data-dsh-jira-panel-tabs="">
          {PANEL_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={tab.id === activeTab.id}
              className={
                tab.id === activeTab.id ? 'jira_tabBtn jira_tabBtnActive' : 'jira_tabBtn'
              }
              onClick={() => setActiveTabId(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="jira_headerActions">
          <JiraTooltip content="设置" side="bottom">
            <button
              type="button"
              className="jira_iconBtn jira_settingsBtn"
              aria-label="设置"
              aria-expanded={settingsOpen}
              aria-controls={sheetId}
              data-dsh-jira-panel-gear=""
              onClick={toggleSettings}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.7" />
              </svg>
            </button>
          </JiraTooltip>
        </div>
      </header>

      <div className="jira_main">
        <main className="jira_panelContent">{activeTab.render(queryCtx)}</main>

        {settingsOpen && (
          <div
            id={sheetId}
            className="jira_settingsSheet"
            role="region"
            aria-label="Jira 配置"
            data-dsh-jira-panel-overlay=""
          >
            <div className="jira_settingsSheetHead">
              <span>配置</span>
              <JiraTooltip content="关闭配置" side="bottom" className="jira_settingsSheetClose">
                <button
                  type="button"
                  className="jira_iconBtn"
                  aria-label="关闭配置"
                  onClick={toggleSettings}
                >
                  ✕
                </button>
              </JiraTooltip>
            </div>
            <div className="jira_settingsSheetBody">
              <SettingsCard api={credApi} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
