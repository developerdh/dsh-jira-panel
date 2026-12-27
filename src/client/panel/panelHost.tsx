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
import { IssueBoardIcon } from '../ui/panelIcon.js';
import { JiraTooltip } from '../ui/primitives.js';
import { createRequestChannel } from './requestGuard.js';
import { useSessionId } from './session.js';
import {
  PANEL_TABS,
  resolveTabExternalLink,
  type PanelQueryContext,
  type TabExternalLink,
} from './tabs.js';
import {
  nextMountedTabs,
  shouldProbeOnActivate,
  type PanelTabId,
  type TabSubContext,
} from './tabKeepAlive.js';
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
  const [mountedTabs, setMountedTabs] = useState<PanelTabId[]>([PANEL_TABS[0].id]);
  const [probeSignals, setProbeSignals] = useState<Record<PanelTabId, number>>({
    issues: 0,
    releases: 0,
    activity: 0,
  });
  const [tabSubContexts, setTabSubContexts] = useState<
    Partial<Record<PanelTabId, TabSubContext>>
  >({});
  const [resetKey, setResetKey] = useState(0);
  const [settings, setSettings] = useState<JiraSettingsPayload | null>(null);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [workspaceName, setWorkspaceName] = useState<string | null>(null);
  const [binding, setBinding] = useState<WorkspaceBinding | null>(null);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const wsChannelRef = useRef(createRequestChannel());
  const wsRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastServerTokenRef = useRef<number | null>(null);
  const wasVisibleRef = useRef(visible);
  const hiddenAtRef = useRef<Partial<Record<PanelTabId, number>>>({});
  const contextKeyRef = useRef<string | null>(null);

  const clearWsRetryTimer = useCallback(() => {
    if (wsRetryTimerRef.current !== null) {
      clearTimeout(wsRetryTimerRef.current);
      wsRetryTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearWsRetryTimer(), [clearWsRetryTimer]);

  const loadSettingsSnapshot = useCallback(async () => {
    try {
      const next = await fetchSettings();
      setSettings(next);
    } catch {
      // Surface inside SettingsCard or list calls
    }
  }, []);

  const loadCurrentWorkspace = useCallback(
    async (
      sid: string | undefined,
      opts?: { preserveOnError?: boolean; retryAttemptsLeft?: number },
    ) => {
      clearWsRetryTimer();
      if (!sid) {
        wsChannelRef.current.abort();
        setWorkspaceId(null);
        setWorkspaceName(null);
        setBinding(null);
        return;
      }
      const attemptsLeft = opts?.retryAttemptsLeft ?? 0;
      const scheduleRetry = (seq: number) => {
        if (attemptsLeft <= 0) return;
        const delayMs = attemptsLeft >= 2 ? 500 : 1200;
        wsRetryTimerRef.current = setTimeout(() => {
          wsRetryTimerRef.current = null;
          if (wsChannelRef.current.isCurrent(seq)) {
            void loadCurrentWorkspace(sid, {
              preserveOnError: true,
              retryAttemptsLeft: attemptsLeft - 1,
            });
          }
        }, delayMs);
      };

      const { seq, signal } = wsChannelRef.current.begin();
      try {
        const res = await fetchCurrentWorkspace(sid, signal);
        if (!wsChannelRef.current.isCurrent(seq)) return;
        setWorkspaceId(res.workspaceId);
        setWorkspaceName(res.workspaceName);
        setBinding((prev) =>
          JSON.stringify(prev) === JSON.stringify(res.binding) ? prev : res.binding,
        );
        lastServerTokenRef.current = res.refreshToken;
        if (res.workspaceId === null && attemptsLeft > 0) {
          scheduleRetry(seq);
        }
      } catch (err) {
        if (!wsChannelRef.current.isCurrent(seq)) return;
        if (err instanceof Error && err.name === 'AbortError') return;
        if (!opts?.preserveOnError) {
          setWorkspaceId(null);
          setWorkspaceName(null);
          setBinding(null);
        }
        scheduleRetry(seq);
      }
    },
    [clearWsRetryTimer],
  );

  useEffect(() => {
    void loadSettingsSnapshot();
  }, [loadSettingsSnapshot]);

  useEffect(() => {
    void loadCurrentWorkspace(sessionId, { retryAttemptsLeft: 2 });
  }, [sessionId, loadCurrentWorkspace]);

  // Calibrate workspace binding once when panel becomes visible (e.g. expanded or tab switched back)
  useEffect(() => {
    const becameVisible = visible && !wasVisibleRef.current;
    wasVisibleRef.current = visible;
    if (becameVisible && sessionId) {
      void loadCurrentWorkspace(sessionId, { preserveOnError: true, retryAttemptsLeft: 1 });
    }
  }, [visible, sessionId, loadCurrentWorkspace]);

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

  // Primary push channel via ctx.uiConversation.events; fallback refreshToken probe only when unavailable
  useEffect(() => {
    const watch = registerWriteListener(ctx, (toolName) => {
      if (toolName === 'jira_panel_bind' || toolName === 'jira_panel_unbind') {
        void loadCurrentWorkspace(sessionId, { preserveOnError: true, retryAttemptsLeft: 1 });
        return;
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

  const bindingKey = binding ? JSON.stringify(binding) : '';
  const connKey = activeConn?.name ?? '';
  const contextKey = `${workspaceId ?? ''}|${sessionId ?? ''}|${bindingKey}|${connKey}`;

  // Full reset of all three tabs on workspace / binding / connection change (skip initial mount)
  useEffect(() => {
    if (contextKeyRef.current === null) {
      contextKeyRef.current = contextKey;
      return;
    }
    if (contextKeyRef.current === contextKey) return;
    contextKeyRef.current = contextKey;
    setResetKey((k) => k + 1);
    setMountedTabs([activeTabId]);
    setTabSubContexts({});
    hiddenAtRef.current = {};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contextKey]);

  const refreshIntervalMs = settings?.panel.refreshIntervalMs ?? 15_000;

  // Pause polling while panel is hidden and probe once on return after >= refreshIntervalMs
  useEffect(() => {
    const becameHidden = wasVisibleRef.current && !visible;
    const becameVisible = visible && !wasVisibleRef.current;
    wasVisibleRef.current = visible;
    if (becameHidden) {
      hiddenAtRef.current[activeTabId] = Date.now();
    } else if (becameVisible) {
      const hiddenAt = hiddenAtRef.current[activeTabId];
      hiddenAtRef.current[activeTabId] = undefined;
      if (shouldProbeOnActivate(hiddenAt, Date.now(), refreshIntervalMs)) {
        setProbeSignals((prev) => ({
          ...prev,
          [activeTabId]: prev[activeTabId] + 1,
        }));
      }
    }
  }, [visible, activeTabId, refreshIntervalMs]);

  const activateTab = (tabId: PanelTabId) => {
    if (tabId === activeTabId) return;
    const now = Date.now();
    hiddenAtRef.current[activeTabId] = now;
    const hiddenAt = hiddenAtRef.current[tabId];
    hiddenAtRef.current[tabId] = undefined;
    if (shouldProbeOnActivate(hiddenAt, now, refreshIntervalMs)) {
      setProbeSignals((prev) => ({
        ...prev,
        [tabId]: prev[tabId] + 1,
      }));
    }
    setMountedTabs((prev) => nextMountedTabs(prev, tabId));
    setActiveTabId(tabId);
  };

  const queryCtxFor = (tabId: PanelTabId): PanelQueryContext => ({
    workspaceId,
    workspaceName,
    sessionId,
    binding,
    connectionName: activeConn?.name,
    connectionBaseUrl: activeConn?.url,
    visible: visible && !settingsOpen,
    isActive: visible && !settingsOpen && activeTabId === tabId,
    refreshIntervalMs,
    refreshSignal,
    probeSignal: probeSignals[tabId],
    tabSubContext: tabSubContexts[tabId],
    onBindingChanged: (nextBinding) => {
      setBinding(nextBinding);
    },
    onSubContextChange: (subContext) => {
      setTabSubContexts((prev) => {
        if (JSON.stringify(prev[tabId]) === JSON.stringify(subContext)) return prev;
        return { ...prev, [tabId]: subContext };
      });
    },
  });

  const activeTab = PANEL_TABS.find((t) => t.id === activeTabId) ?? PANEL_TABS[0];
  const externalLink: TabExternalLink | null = resolveTabExternalLink(
    activeTab,
    queryCtxFor(activeTab.id),
  );
  const credApi = (ctx as unknown as { remote?: RemoteFace }).remote?.credentials ?? null;

  return (
    <div className="jira_panelRoot" data-dsh-jira-panel-root="">
      {/* Item 8: Single-row top bar combining title + connected folder tabs + unified refresh/settings icons */}
      <header className="jira_topBar">
        <div className="jira_brandGroup">
          <IssueBoardIcon size={16} className="jira_brandIcon" />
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
              onClick={() => activateTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="jira_headerActions">
          {externalLink && (
            <JiraTooltip content={externalLink.label} side="bottom">
              <a
                className="jira_iconBtn"
                href={externalLink.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={externalLink.label}
                data-dsh-jira-panel-open-jira=""
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M15 3h6v6M10 14L21 3"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </a>
            </JiraTooltip>
          )}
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
        <main className="jira_panelContent">
          {PANEL_TABS.filter((tab) => mountedTabs.includes(tab.id)).map((tab) => (
            <div
              key={`${tab.id}-${resetKey}`}
              className="jira_tabPane"
              data-dsh-jira-panel-tab-pane={tab.id}
              aria-hidden={tab.id !== activeTabId || undefined}
              style={{ display: tab.id === activeTabId ? 'flex' : 'none' }}
            >
              {tab.render(queryCtxFor(tab.id))}
            </div>
          ))}
        </main>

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
