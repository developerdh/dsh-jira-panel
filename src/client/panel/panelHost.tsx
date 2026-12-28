import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import {
  fetchCurrentWorkspace,
  fetchRefreshStatus,
  fetchSettings,
  listProjects,
  type JiraSettingsPayload,
  type ProjectDto,
  type RemoteFace,
  type WorkspaceBinding,
} from '../api.js';
import { SettingsCard } from '../settingsCard.js';
import { JiraModalDialog, JiraTooltip } from '../ui/primitives.js';
import { InlineBindingForm } from './inlineBindingForm.js';
import { resolvePanelContext } from './panelContext.js';
import { PanelHeader, PanelTabBar, shouldShowTabBarRefresh } from './panelHeader.js';
import { createRequestChannel } from './requestGuard.js';
import { useSessionId } from './session.js';
import {
  PANEL_TABS,
  resolveTabExternalLink,
  type PanelQueryContext,
  type TabExternalLink,
  type TabFilterToggleState,
} from './tabs.js';
import {
  nextMountedTabs,
  shouldProbeOnActivate,
  type PanelTabId,
  type TabSubContext,
} from './tabKeepAlive.js';
import {
  bumpActiveTabRefresh,
  createLoadingByTab,
  createRefreshVersions,
  setTabLoading,
} from './refreshTokens.js';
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
  const [projectCatalog, setProjectCatalog] = useState<ProjectDto[]>([]);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [refreshVersionByTab, setRefreshVersionByTab] = useState(createRefreshVersions);
  const [loadingByTab, setLoadingByTab] = useState(createLoadingByTab);
  const [filterToggleByTab, setFilterToggleByTab] = useState<
    Partial<Record<PanelTabId, TabFilterToggleState | null>>
  >({});
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [bindingEditOpen, setBindingEditOpen] = useState(false);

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

  // Project catalog supplies full project names for top-bar shared context badges
  useEffect(() => {
    if (!workspaceId || !binding) {
      setProjectCatalog([]);
      return;
    }
    let active = true;
    const ctrl = new AbortController();
    listProjects(activeConn?.name, ctrl.signal)
      .then((list) => {
        if (active) setProjectCatalog(list);
      })
      .catch(() => {});
    return () => {
      active = false;
      ctrl.abort();
    };
  }, [workspaceId, Boolean(binding), activeConn?.name]);

  const headerContext = useMemo(
    () => resolvePanelContext(binding, projectCatalog),
    [binding, projectCatalog],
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
    setFilterToggleByTab({});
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

  const refreshActiveTab = () => {
    setRefreshVersionByTab((prev) => bumpActiveTabRefresh(prev, activeTabId));
  };

  const handleLoadingChange = useCallback((tabId: PanelTabId, loading: boolean) => {
    setLoadingByTab((prev) => setTabLoading(prev, tabId, loading));
  }, []);

  const loadingCallbacks = useMemo(() => {
    const out = {} as Record<PanelTabId, (loading: boolean) => void>;
    for (const tab of PANEL_TABS) {
      out[tab.id] = (loading: boolean) => handleLoadingChange(tab.id, loading);
    }
    return out;
  }, [handleLoadingChange]);

  const handleFilterToggleChange = useCallback(
    (tabId: PanelTabId, next: TabFilterToggleState | null) => {
      setFilterToggleByTab((prev) => {
        const cur = prev[tabId] ?? null;
        if (cur === next) return prev;
        if (
          cur &&
          next &&
          cur.collapsed === next.collapsed &&
          cur.activeCount === next.activeCount &&
          cur.onToggle === next.onToggle
        ) {
          return prev;
        }
        return { ...prev, [tabId]: next };
      });
    },
    [],
  );

  const filterToggleCallbacks = useMemo(() => {
    const out = {} as Record<PanelTabId, (state: TabFilterToggleState | null) => void>;
    for (const tab of PANEL_TABS) {
      out[tab.id] = (state: TabFilterToggleState | null) => handleFilterToggleChange(tab.id, state);
    }
    return out;
  }, [handleFilterToggleChange]);

  const queryCtxFor = (tabId: PanelTabId): PanelQueryContext => ({
    ctx,
    workspaceId,
    workspaceName,
    sessionId,
    binding,
    projectCatalog,
    connectionName: activeConn?.name,
    connectionBaseUrl: activeConn?.url,
    visible: visible && !settingsOpen,
    isActive: visible && !settingsOpen && activeTabId === tabId,
    refreshIntervalMs,
    refreshSignal,
    tabRefreshSignal: refreshVersionByTab[tabId],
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
    onLoadingChange: loadingCallbacks[tabId],
    onFilterToggleStateChange: filterToggleCallbacks[tabId],
  });

  const activeTab = PANEL_TABS.find((t) => t.id === activeTabId) ?? PANEL_TABS[0];
  const externalLink: TabExternalLink | null = resolveTabExternalLink(
    activeTab,
    queryCtxFor(activeTab.id),
  );
  const credApi = (ctx as unknown as { remote?: RemoteFace }).remote?.credentials ?? null;

  return (
    <div className="jira_panelRoot" data-dsh-jira-panel-root="">
      <PanelHeader
        context={headerContext}
        externalLink={externalLink}
        sheetId={sheetId}
        settingsOpen={settingsOpen}
        bindingEditOpen={bindingEditOpen}
        onEditBinding={() => setBindingEditOpen(true)}
        onToggleSettings={toggleSettings}
      />

      <PanelTabBar
        activeTabId={activeTabId}
        loading={loadingByTab[activeTabId]}
        filterToggle={filterToggleByTab[activeTabId] ?? null}
        showRefresh={shouldShowTabBarRefresh(tabSubContexts[activeTabId])}
        onActivateTab={activateTab}
        onRefresh={refreshActiveTab}
      />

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

      <JiraModalDialog
        open={bindingEditOpen}
        title="修改绑定"
        onClose={() => setBindingEditOpen(false)}
        dataAttr="data-dsh-jira-panel-binding-dialog"
      >
        <InlineBindingForm
          workspaceId={workspaceId ?? ''}
          sessionId={sessionId}
          initialBinding={binding}
          embeddedInModal
          onSaved={(next) => {
            // C-10: InlineBindingForm already wrote via bindings.update; update local
            // binding immediately so contextKey resets all views and refreshSignal notifies them.
            setBindingEditOpen(false);
            setBinding(next);
            setRefreshSignal((s) => s + 1);
            void loadCurrentWorkspace(sessionId);
          }}
          onCancel={() => setBindingEditOpen(false)}
        />
      </JiraModalDialog>
    </div>
  );
}
