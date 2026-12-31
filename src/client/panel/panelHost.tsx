import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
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
import {
  resolvePanelContext,
  resolveSelectableProjects,
  sanitizeSelectedProjectKeys,
} from './panelContext.js';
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
import {
  buildWorkspaceCacheKey,
  clampWorkspaceCacheSize,
  touchWorkspacePool,
  trimWorkspacePool,
  type WorkspacePoolEntry,
} from './workspaceKeepAlive.js';
import { registerWriteListener } from './writeListener.js';

const EMPTY_PROJECT_KEYS: readonly string[] = [];

export interface PanelBodyProps {
  ctx: ClientContext;
  visible: boolean;
}

interface WorkspaceChromeState {
  activeTabId: PanelTabId;
  loading: boolean;
  filterToggle: TabFilterToggleState | null;
  subContext?: TabSubContext;
  externalLink: TabExternalLink | null;
}

interface WorkspaceControls {
  activateTab: (tabId: PanelTabId) => void;
  refreshActiveTab: () => void;
}

interface WorkspacePanelContainerProps {
  ctx: ClientContext;
  entry: WorkspacePoolEntry;
  sessionId?: string;
  projectCatalog: readonly ProjectDto[];
  selectedProjectKeys: readonly string[];
  connectionName?: string;
  connectionBaseUrl?: string;
  panelVisible: boolean;
  settingsOpen: boolean;
  isCurrent: boolean;
  refreshIntervalMs: number;
  refreshSignal: number;
  onBindingChanged: (nextBinding: WorkspaceBinding | null) => void;
  onChromeChange: (cacheKey: string, chrome: WorkspaceChromeState) => void;
  onRegisterControls: (cacheKey: string, controls: WorkspaceControls | null) => void;
}

const WorkspacePanelContainer = memo(function WorkspacePanelContainer(
  props: WorkspacePanelContainerProps,
) {
  const {
    ctx,
    entry,
    sessionId,
    projectCatalog,
    selectedProjectKeys,
    connectionName,
    connectionBaseUrl,
    panelVisible,
    settingsOpen,
    isCurrent,
    refreshIntervalMs,
    refreshSignal,
    onBindingChanged,
    onChromeChange,
    onRegisterControls,
  } = props;

  const effectiveVisible = panelVisible && !settingsOpen && isCurrent;

  const [activeTabId, setActiveTabId] = useState<PanelTabId>(PANEL_TABS[0].id);
  const [mountedTabs, setMountedTabs] = useState<PanelTabId[]>([PANEL_TABS[0].id]);
  const [probeSignals, setProbeSignals] = useState<Record<PanelTabId, number>>({
    issues: 0,
    releases: 0,
    activity: 0,
  });
  const [tabSubContexts, setTabSubContexts] = useState<
    Partial<Record<PanelTabId, TabSubContext>>
  >({});
  const [refreshVersionByTab, setRefreshVersionByTab] = useState(createRefreshVersions);
  const [loadingByTab, setLoadingByTab] = useState(createLoadingByTab);
  const [filterToggleByTab, setFilterToggleByTab] = useState<
    Partial<Record<PanelTabId, TabFilterToggleState | null>>
  >({});

  const wasVisibleRef = useRef(effectiveVisible);
  const hiddenAtRef = useRef<Partial<Record<PanelTabId, number>>>({});
  const activeTabRef = useRef(activeTabId);
  activeTabRef.current = activeTabId;

  // Pause polling while panel/workspace is hidden and probe once on return after >= refreshIntervalMs
  useEffect(() => {
    const becameHidden = wasVisibleRef.current && !effectiveVisible;
    const becameVisible = effectiveVisible && !wasVisibleRef.current;
    wasVisibleRef.current = effectiveVisible;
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
  }, [effectiveVisible, activeTabId, refreshIntervalMs]);

  const activateTab = useCallback(
    (tabId: PanelTabId) => {
      if (tabId === activeTabRef.current) return;
      const now = Date.now();
      hiddenAtRef.current[activeTabRef.current] = now;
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
    },
    [refreshIntervalMs],
  );

  const refreshActiveTab = useCallback(() => {
    setRefreshVersionByTab((prev) => bumpActiveTabRefresh(prev, activeTabRef.current));
  }, []);

  useEffect(() => {
    onRegisterControls(entry.cacheKey, { activateTab, refreshActiveTab });
    return () => onRegisterControls(entry.cacheKey, null);
  }, [entry.cacheKey, activateTab, refreshActiveTab, onRegisterControls]);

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
    workspaceId: entry.workspaceId,
    workspaceName: entry.workspaceName,
    sessionId,
    binding: entry.binding,
    projectCatalog,
    selectedProjectKeys,
    connectionName,
    connectionBaseUrl,
    visible: effectiveVisible,
    isActive: effectiveVisible && activeTabId === tabId,
    refreshIntervalMs,
    refreshSignal,
    tabRefreshSignal: refreshVersionByTab[tabId],
    probeSignal: probeSignals[tabId],
    tabSubContext: tabSubContexts[tabId],
    onBindingChanged,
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
  const externalLink = resolveTabExternalLink(activeTab, queryCtxFor(activeTab.id));
  const activeLoading = loadingByTab[activeTabId];
  const activeFilterToggle = filterToggleByTab[activeTabId] ?? null;
  const activeSubContext = tabSubContexts[activeTabId];

  useEffect(() => {
    onChromeChange(entry.cacheKey, {
      activeTabId,
      loading: activeLoading,
      filterToggle: activeFilterToggle,
      subContext: activeSubContext,
      externalLink,
    });
  }, [
    entry.cacheKey,
    activeTabId,
    activeLoading,
    activeFilterToggle,
    activeSubContext,
    externalLink,
    onChromeChange,
  ]);

  return (
    <div
      className="jira_tabPane"
      data-dsh-jira-panel-workspace={entry.workspaceId}
      aria-hidden={!isCurrent || undefined}
      style={{ display: isCurrent ? 'flex' : 'none' }}
    >
      {PANEL_TABS.filter((tab) => mountedTabs.includes(tab.id)).map((tab) => (
        <div
          key={tab.id}
          className="jira_tabPane"
          data-dsh-jira-panel-tab-pane={tab.id}
          aria-hidden={tab.id !== activeTabId || undefined}
          style={{ display: tab.id === activeTabId ? 'flex' : 'none' }}
        >
          {tab.render(queryCtxFor(tab.id))}
        </div>
      ))}
    </div>
  );
}, (prev, next) => {
  // Freeze hidden background workspaces completely so they perform zero re-renders
  if (!prev.isCurrent && !next.isCurrent && prev.entry.cacheKey === next.entry.cacheKey) {
    return true;
  }
  return (
    prev.isCurrent === next.isCurrent &&
    prev.entry.cacheKey === next.entry.cacheKey &&
    prev.entry.workspaceName === next.entry.workspaceName &&
    prev.sessionId === next.sessionId &&
    prev.projectCatalog === next.projectCatalog &&
    prev.selectedProjectKeys === next.selectedProjectKeys &&
    prev.connectionName === next.connectionName &&
    prev.connectionBaseUrl === next.connectionBaseUrl &&
    prev.panelVisible === next.panelVisible &&
    prev.settingsOpen === next.settingsOpen &&
    prev.refreshIntervalMs === next.refreshIntervalMs &&
    prev.refreshSignal === next.refreshSignal &&
    prev.onBindingChanged === next.onBindingChanged &&
    prev.onChromeChange === next.onChromeChange &&
    prev.onRegisterControls === next.onRegisterControls
  );
});

export function PanelBody(props: PanelBodyProps) {
  const { ctx, visible } = props;
  const sessionId = useSessionId(ctx);
  const sheetId = useId();

  const [settings, setSettings] = useState<JiraSettingsPayload | null>(null);
  const [resolvedSessionId, setResolvedSessionId] = useState<string | null>(null);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [workspaceName, setWorkspaceName] = useState<string | null>(null);
  const [binding, setBinding] = useState<WorkspaceBinding | null>(null);
  const [projectCatalog, setProjectCatalog] = useState<ProjectDto[]>([]);
  const [workspacePool, setWorkspacePool] = useState<WorkspacePoolEntry[]>([]);
  const [selectedProjectKeysByKey, setSelectedProjectKeysByKey] = useState<
    Record<string, string[]>
  >({});
  const [chromeByKey, setChromeByKey] = useState<Record<string, WorkspaceChromeState>>({});
  const [refreshSignalByKey, setRefreshSignalByKey] = useState<Record<string, number>>({});
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [bindingEditOpen, setBindingEditOpen] = useState(false);

  const wsChannelRef = useRef(createRequestChannel());
  const wsRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastServerTokenRef = useRef<number | null>(null);
  const wasVisibleRef = useRef(visible);
  const controlsByKeyRef = useRef<Map<string, WorkspaceControls>>(new Map());
  const activeCacheKeyRef = useRef<string | null>(null);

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
        setResolvedSessionId(null);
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
        setResolvedSessionId(sid);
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
          setResolvedSessionId(null);
          setWorkspaceId(null);
          setWorkspaceName(null);
          setBinding(null);
        }
        scheduleRetry(seq);
      }
    },
    [clearWsRetryTimer],
  );

  const bumpActiveRefreshSignal = useCallback(() => {
    const key = activeCacheKeyRef.current;
    if (!key) return;
    setRefreshSignalByKey((prev) => ({ ...prev, [key]: (prev[key] ?? 0) + 1 }));
  }, []);

  useEffect(() => {
    void loadSettingsSnapshot();
  }, [loadSettingsSnapshot]);

  // Only resolve workspace when the Jira panel is actually visible (closed/hidden panel never consumes LRU)
  useEffect(() => {
    wasVisibleRef.current = visible;
    if (!visible) {
      wsChannelRef.current.abort();
      clearWsRetryTimer();
      return;
    }
    void loadCurrentWorkspace(sessionId, { preserveOnError: true, retryAttemptsLeft: 2 });
    return () => {
      wsChannelRef.current.abort();
      clearWsRetryTimer();
    };
  }, [visible, sessionId, loadCurrentWorkspace, clearWsRetryTimer]);

  // Escape closes settings sheet
  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSettingsOpen(false);
        void loadSettingsSnapshot();
        void loadCurrentWorkspace(sessionId, { preserveOnError: true });
        bumpActiveRefreshSignal();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen, sessionId, loadSettingsSnapshot, loadCurrentWorkspace, bumpActiveRefreshSignal]);

  // Primary push channel via ctx.uiConversation.events; fallback refreshToken probe only when unavailable
  useEffect(() => {
    const watch = registerWriteListener(ctx, (toolName) => {
      if (toolName === 'jira_panel_bind' || toolName === 'jira_panel_unbind') {
        void loadCurrentWorkspace(sessionId, { preserveOnError: true, retryAttemptsLeft: 1 });
        return;
      }
      bumpActiveRefreshSignal();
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
            void loadCurrentWorkspace(sessionId, { preserveOnError: true });
            bumpActiveRefreshSignal();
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
  }, [ctx, visible, settingsOpen, sessionId, loadCurrentWorkspace, bumpActiveRefreshSignal]);

  const toggleSettings = () => {
    if (settingsOpen) {
      setSettingsOpen(false);
      void loadSettingsSnapshot();
      void loadCurrentWorkspace(sessionId, { preserveOnError: true });
      bumpActiveRefreshSignal();
      return;
    }
    setSettingsOpen(true);
  };

  const activeConn = settings?.connections.find(
    (c) =>
      settings.defaultConnection &&
      c.name.toLowerCase() === settings.defaultConnection.toLowerCase(),
  );

  // Project catalog supplies full project names and options for `none`-mode project filtering
  useEffect(() => {
    if (!binding) {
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
  }, [Boolean(binding), activeConn?.name]);

  const headerContext = useMemo(
    () => resolvePanelContext(binding, projectCatalog),
    [binding, projectCatalog],
  );
  const selectableProjects = useMemo(
    () => resolveSelectableProjects(headerContext, binding !== null, projectCatalog),
    [headerContext, binding, projectCatalog],
  );

  const refreshIntervalMs = settings?.panel.refreshIntervalMs ?? 15_000;
  const workspaceCacheSize = clampWorkspaceCacheSize(settings?.panel.workspaceCacheSize);
  const activeCacheKey = buildWorkspaceCacheKey(workspaceId, binding, activeConn?.name);
  activeCacheKeyRef.current = activeCacheKey;

  const activeSelectedProjectKeys = useMemo<readonly string[]>(() => {
    if (!activeCacheKey) return EMPTY_PROJECT_KEYS;
    const raw = selectedProjectKeysByKey[activeCacheKey];
    if (!raw || raw.length === 0) return EMPTY_PROJECT_KEYS;
    // Preserve raw selection in `none` mode while projectCatalog is still loading
    if (headerContext.mode === 'none' && projectCatalog.length === 0) {
      return raw;
    }
    const sanitized = sanitizeSelectedProjectKeys(raw, selectableProjects);
    return sanitized.length > 0 ? sanitized : EMPTY_PROJECT_KEYS;
  }, [activeCacheKey, selectedProjectKeysByKey, headerContext.mode, projectCatalog.length, selectableProjects]);

  const handleSelectedProjectKeysChange = useCallback(
    (nextKeys: string[]) => {
      const key = activeCacheKeyRef.current;
      if (!key) return;
      setSelectedProjectKeysByKey((prev) => {
        const cur = prev[key] ?? [];
        if (cur.length === nextKeys.length && cur.every((v, i) => v === nextKeys[i])) {
          return prev;
        }
        return { ...prev, [key]: nextKeys };
      });
    },
    [],
  );

  // Touch LRU pool ONLY while panel is visible AND workspace resolution matches the current session
  useEffect(() => {
    if (!visible || !activeCacheKey || !workspaceId) return;
    if (!sessionId || resolvedSessionId !== sessionId) return;
    setWorkspacePool((prev) =>
      touchWorkspacePool(
        prev,
        { cacheKey: activeCacheKey, workspaceId, workspaceName, binding },
        workspaceCacheSize,
      ),
    );
  }, [
    visible,
    sessionId,
    resolvedSessionId,
    activeCacheKey,
    workspaceId,
    workspaceName,
    binding,
    workspaceCacheSize,
  ]);

  // Immediately trim LRU pool when workspaceCacheSize is lowered in settings
  useEffect(() => {
    setWorkspacePool((prev) => trimWorkspacePool(prev, workspaceCacheSize, activeCacheKey));
  }, [workspaceCacheSize, activeCacheKey]);

  const handleChromeChange = useCallback((cacheKey: string, chrome: WorkspaceChromeState) => {
    setChromeByKey((prev) => {
      const cur = prev[cacheKey];
      if (
        cur &&
        cur.activeTabId === chrome.activeTabId &&
        cur.loading === chrome.loading &&
        cur.filterToggle === chrome.filterToggle &&
        JSON.stringify(cur.subContext) === JSON.stringify(chrome.subContext) &&
        cur.externalLink?.url === chrome.externalLink?.url &&
        cur.externalLink?.label === chrome.externalLink?.label
      ) {
        return prev;
      }
      return { ...prev, [cacheKey]: chrome };
    });
  }, []);

  const handleRegisterControls = useCallback(
    (cacheKey: string, controls: WorkspaceControls | null) => {
      if (controls) {
        controlsByKeyRef.current.set(cacheKey, controls);
      } else {
        controlsByKeyRef.current.delete(cacheKey);
      }
    },
    [],
  );

  const activeChrome: WorkspaceChromeState =
    (activeCacheKey ? chromeByKey[activeCacheKey] : undefined) ?? {
      activeTabId: PANEL_TABS[0].id,
      loading: false,
      filterToggle: null,
      subContext: undefined,
      externalLink: resolveTabExternalLink(PANEL_TABS[0], {
        ctx,
        workspaceId,
        workspaceName,
        sessionId,
        binding,
        projectCatalog,
        selectedProjectKeys: activeSelectedProjectKeys,
        connectionName: activeConn?.name,
        connectionBaseUrl: activeConn?.url,
        visible: visible && !settingsOpen,
        isActive: false,
        refreshIntervalMs,
        refreshSignal: 0,
        onBindingChanged: setBinding,
      }),
    };

  const handleActivateTab = (tabId: PanelTabId) => {
    if (!activeCacheKey) return;
    controlsByKeyRef.current.get(activeCacheKey)?.activateTab(tabId);
  };

  const handleRefreshActiveTab = () => {
    if (!activeCacheKey) return;
    controlsByKeyRef.current.get(activeCacheKey)?.refreshActiveTab();
  };

  const credApi = (ctx as unknown as { remote?: RemoteFace }).remote?.credentials ?? null;

  return (
    <div className="jira_panelRoot" data-dsh-jira-panel-root="">
      <PanelHeader
        context={headerContext}
        hasBinding={binding !== null}
        projectOptions={selectableProjects}
        selectedProjectKeys={activeSelectedProjectKeys}
        onSelectedProjectKeysChange={handleSelectedProjectKeysChange}
        externalLink={activeChrome.externalLink}
        sheetId={sheetId}
        settingsOpen={settingsOpen}
        bindingEditOpen={bindingEditOpen}
        onEditBinding={() => setBindingEditOpen(true)}
        onToggleSettings={toggleSettings}
      />

      <PanelTabBar
        activeTabId={activeChrome.activeTabId}
        loading={activeChrome.loading}
        filterToggle={activeChrome.filterToggle}
        showRefresh={shouldShowTabBarRefresh(activeChrome.subContext)}
        onActivateTab={handleActivateTab}
        onRefresh={handleRefreshActiveTab}
      />

      <div className="jira_main">
        <main className="jira_panelContent">
          {workspacePool.map((entry) => (
            <WorkspacePanelContainer
              key={entry.cacheKey}
              ctx={ctx}
              entry={entry}
              sessionId={sessionId}
              projectCatalog={entry.cacheKey === activeCacheKey ? projectCatalog : []}
              selectedProjectKeys={
                entry.cacheKey === activeCacheKey
                  ? activeSelectedProjectKeys
                  : (selectedProjectKeysByKey[entry.cacheKey] ?? EMPTY_PROJECT_KEYS)
              }
              connectionName={activeConn?.name}
              connectionBaseUrl={activeConn?.url}
              panelVisible={visible}
              settingsOpen={settingsOpen}
              isCurrent={entry.cacheKey === activeCacheKey}
              refreshIntervalMs={refreshIntervalMs}
              refreshSignal={refreshSignalByKey[entry.cacheKey] ?? 0}
              onBindingChanged={setBinding}
              onChromeChange={handleChromeChange}
              onRegisterControls={handleRegisterControls}
            />
          ))}

          {!activeCacheKey && (
            <div className="jira_tabPane" data-dsh-jira-panel-tab-pane="issues">
              <div className="jira_emptyState" data-dsh-jira-panel-unbound="">
                <div>当前会话未关联工作区，无法展示 Jira Issue。</div>
                <div className="jira_muted">请切换到已打开的工作区会话后再绑定 Jira 项目或 JQL。</div>
              </div>
            </div>
          )}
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
            setBindingEditOpen(false);
            setBinding(next);
            bumpActiveRefreshSignal();
            void loadCurrentWorkspace(sessionId, { preserveOnError: true });
          }}
          onCancel={() => setBindingEditOpen(false)}
        />
      </JiraModalDialog>
    </div>
  );
}
