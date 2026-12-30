import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type { SlotMap } from '@deepseek-ai/dsh-client-ui-slots';
import {
  credentialRefOf,
  fetchBindings,
  fetchMyself,
  fetchSettings,
  listProjects,
  saveBinding,
  saveSettings,
  type JiraSettingsPayload,
  type ProjectDto,
  type RemoteFace,
  type WorkspaceBinding,
  type WorkspaceOptionDto,
} from './api.js';
import { resolveBindingHeader } from './formatters.js';
import { InlineBindingForm } from './panel/inlineBindingForm.js';
import type { ConfigPageFormLike } from './types/dsh-host.js';
import {
  JiraModalDialog,
  JiraSelect,
  JiraTooltip,
  type JiraSelectOption,
} from './ui/primitives.js';

const SETTINGS_SECTION_SLOT = 'settings.section' as keyof SlotMap & string;
export const SETTINGS_SECTION_ID = 'dsh-jira-panel';

export function summaryTextOf(value: Record<string, unknown> | undefined): string {
  const conns = Array.isArray(value?.connections) ? value.connections : [];
  if (conns.length === 0) return '尚未配置 Jira 连接';
  const first = conns[0] as { name?: string; url?: string };
  return `已配置 ${conns.length} 个连接（${first.name ?? 'default'} · ${first.url ?? ''}）`;
}

export interface SettingsCardProps {
  api?: RemoteFace['credentials'] | null;
  configForm?: ConfigPageFormLike;
}

type SectionNotice = { text: string; isError?: boolean } | null;

/**
 * Unified SettingsCard aligned with dsh-jenkins-panel UI guidelines:
 * - Centered max-width 760px container, transparent outer wrapper blending into host settings page
 * - Collapsible fold blocks with live summary metadata
 * - 2-column field grid (104px right-aligned labels) collapsing to 1-column in narrow panel overlay
 */
export function SettingsCard(props: SettingsCardProps) {
  const { api, configForm } = props;

  const [connOpen, setConnOpen] = useState(true);
  const [panelOpen, setPanelOpen] = useState(false);
  const [bindingsOpen, setBindingsOpen] = useState(true);

  const [connName, setConnName] = useState('default');
  const [connUrl, setConnUrl] = useState('');
  const [timeoutMs, setTimeoutMs] = useState(30_000);
  const [tokenInput, setTokenInput] = useState('');
  const [tokenConfigured, setTokenConfigured] = useState(false);

  const [defaultWidth, setDefaultWidth] = useState(560);
  const [refreshIntervalMs, setRefreshIntervalMs] = useState(15_000);
  const [workspaceCacheSize, setWorkspaceCacheSize] = useState(3);
  const [savedPanel, setSavedPanel] = useState({
    defaultWidth: 560,
    refreshIntervalMs: 15_000,
    workspaceCacheSize: 3,
  });
  const [bindings, setBindings] = useState<Record<string, WorkspaceBinding>>({});
  const [workspaceNames, setWorkspaceNames] = useState<Record<string, string>>({});
  const [workspaces, setWorkspaces] = useState<WorkspaceOptionDto[]>([]);
  const [workspaceApiSupported, setWorkspaceApiSupported] = useState(true);
  const [loadingWorkspaces, setLoadingWorkspaces] = useState(false);
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [bindingDialog, setBindingDialog] = useState<{
    mode: 'add' | 'edit';
    workspaceId: string;
  } | null>(null);

  const [busy, setBusy] = useState(false);
  const [connNotice, setConnNotice] = useState<SectionNotice>(null);
  const [panelNotice, setPanelNotice] = useState<SectionNotice>(null);
  const [bindingNotice, setBindingNotice] = useState<SectionNotice>(null);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshBindingsData = useCallback(async (opts?: { minDurationMs?: number }) => {
    const startedAt = Date.now();
    setLoadingWorkspaces(true);
    try {
      const b = await fetchBindings();
      const apiSupported = Array.isArray(b.workspaces);
      const nextWorkspaces = apiSupported ? b.workspaces! : [];
      if (mountedRef.current) {
        setBindings(b.bindings);
        setWorkspaceNames(b.workspaceNames ?? {});
        setWorkspaceApiSupported(apiSupported);
        setWorkspaces(nextWorkspaces);
      }
      return {
        bindings: b.bindings,
        workspaces: nextWorkspaces,
        apiSupported,
      };
    } finally {
      const minMs = opts?.minDurationMs ?? 0;
      const remain = minMs > 0 ? Math.max(0, minMs - (Date.now() - startedAt)) : 0;
      if (remain > 0) {
        await new Promise((resolve) => setTimeout(resolve, remain));
      }
      if (mountedRef.current) {
        setLoadingWorkspaces(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    const loadAll = async () => {
      try {
        const [s, b, projs] = await Promise.all([
          fetchSettings(),
          fetchBindings(),
          listProjects().catch(() => [] as ProjectDto[]),
        ]);
        if (!active) return;
        const first = s.connections[0];
        if (first) {
          setConnName(first.name);
          setConnUrl(first.url);
          setTimeoutMs(first.timeoutMs);
          if (api) {
            const ref = first.authRef || credentialRefOf(first.name);
            const desc = await api.describe([ref]);
            if (active && desc?.ok) {
              setTokenConfigured(desc.value?.[ref]?.configured === true);
            }
          }
        }
        const cacheSize = s.panel.workspaceCacheSize ?? 3;
        setDefaultWidth(s.panel.defaultWidth);
        setRefreshIntervalMs(s.panel.refreshIntervalMs);
        setWorkspaceCacheSize(cacheSize);
        setSavedPanel({
          defaultWidth: s.panel.defaultWidth,
          refreshIntervalMs: s.panel.refreshIntervalMs,
          workspaceCacheSize: cacheSize,
        });
        setBindings(b.bindings);
        setWorkspaceNames(b.workspaceNames ?? {});
        const apiSupported = Array.isArray(b.workspaces);
        setWorkspaceApiSupported(apiSupported);
        setWorkspaces(apiSupported ? b.workspaces! : []);
        setProjects(projs);
      } catch (err) {
        if (active) {
          setConnNotice({
            text: err instanceof Error ? err.message : String(err),
            isError: true,
          });
        }
      }
    };
    void loadAll();
    return () => {
      active = false;
    };
  }, [api]);

  const panelDirty =
    Number(defaultWidth) !== savedPanel.defaultWidth ||
    Number(refreshIntervalMs) !== savedPanel.refreshIntervalMs ||
    Number(workspaceCacheSize) !== savedPanel.workspaceCacheSize;

  const handleSaveSettings = async (section: 'conn' | 'panel') => {
    const setNotice = section === 'conn' ? setConnNotice : setPanelNotice;
    setBusy(true);
    setNotice(null);
    try {
      const trimmedUrl = connUrl.trim();
      const trimmedName = connName.trim() || 'default';
      const authRef = credentialRefOf(trimmedName);

      const payload: JiraSettingsPayload = trimmedUrl
        ? {
            connections: [
              {
                name: trimmedName,
                url: trimmedUrl,
                authRef,
                timeoutMs: Number(timeoutMs),
              },
            ],
            defaultConnection: trimmedName,
            panel: {
              defaultWidth: Number(defaultWidth),
              refreshIntervalMs: Number(refreshIntervalMs),
              workspaceCacheSize: Number(workspaceCacheSize),
            },
          }
        : {
            connections: [],
            panel: {
              defaultWidth: Number(defaultWidth),
              refreshIntervalMs: Number(refreshIntervalMs),
              workspaceCacheSize: Number(workspaceCacheSize),
            },
          };

      if (trimmedUrl && tokenInput.trim().length > 0) {
        if (!api) {
          throw new Error('当前环境缺少凭据服务，无法保存 PAT');
        }
        const credRes = await api.set(authRef, tokenInput.trim());
        if (!credRes?.ok) {
          throw new Error(credRes?.error?.message ?? '凭据保存失败');
        }
        setTokenConfigured(true);
        setTokenInput('');
      }

      if (configForm?.state.status === 'ready' && configForm.state.writable) {
        await configForm.mutate([
          {
            op: 'set',
            path: [],
            value: {
              ...(configForm.state.value ?? {}),
              connections: payload.connections,
              defaultConnection: payload.defaultConnection ?? '',
              panel: payload.panel,
            },
          },
        ]);
      } else {
        await saveSettings(payload);
      }
      setSavedPanel({
        defaultWidth: payload.panel.defaultWidth,
        refreshIntervalMs: payload.panel.refreshIntervalMs,
        workspaceCacheSize: payload.panel.workspaceCacheSize ?? 3,
      });
      setNotice({ text: section === 'conn' ? '设置已保存' : '配置已保存' });
    } catch (err) {
      setNotice({
        text: err instanceof Error ? err.message : String(err),
        isError: true,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTestConnection = async () => {
    setBusy(true);
    setConnNotice(null);
    try {
      const trimmedUrl = connUrl.trim();
      const me = trimmedUrl
        ? await fetchMyself(undefined, undefined, {
            name: connName.trim() || 'default',
            url: trimmedUrl,
            timeoutMs: Number(timeoutMs),
            ...(tokenInput.trim() ? { token: tokenInput.trim() } : {}),
          })
        : await fetchMyself();
      setConnNotice({ text: `连接正常：${me.displayName} (${me.name})` });
    } catch (err) {
      setConnNotice({
        text: err instanceof Error ? err.message : String(err),
        isError: true,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveBinding = async (wsId: string) => {
    setBusy(true);
    setBindingNotice(null);
    try {
      await saveBinding(wsId, null);
      setBindings((prev) => {
        const next = { ...prev };
        delete next[wsId];
        return next;
      });
      setBindingNotice({ text: `已解绑工作区 ${workspaceNames[wsId] ?? wsId}` });
    } catch (err) {
      setBindingNotice({
        text: err instanceof Error ? err.message : String(err),
        isError: true,
      });
    } finally {
      setBusy(false);
    }
  };

  const bindingEntries = Object.entries(bindings);

  const workspaceSelectOptions = useMemo<JiraSelectOption[]>(() => {
    const nameCount = new Map<string, number>();
    for (const ws of workspaces) {
      nameCount.set(ws.name, (nameCount.get(ws.name) ?? 0) + 1);
    }
    const formatLabel = (ws: WorkspaceOptionDto, isBound: boolean): string => {
      const duplicated = (nameCount.get(ws.name) ?? 0) > 1 && ws.name !== ws.id;
      const base = duplicated ? `${ws.name} (${ws.id.slice(0, 8)})` : ws.name;
      return isBound ? `${base}（已绑定）` : base;
    };
    const unbound = workspaces.filter((ws) => !(ws.id in bindings));
    const bound = workspaces.filter((ws) => ws.id in bindings);
    return [
      ...unbound.map((ws) => ({ value: ws.id, label: formatLabel(ws, false) })),
      ...bound.map((ws) => ({ value: ws.id, label: formatLabel(ws, true) })),
    ];
  }, [workspaces, bindings]);

  const workspaceNameOf = (wsId: string): string | undefined =>
    workspaceNames[wsId] ?? workspaces.find((w) => w.id === wsId)?.name;

  const syncAddDialogWorkspace = useCallback(
    async (opts?: { manual?: boolean }) => {
      try {
        const fresh = await refreshBindingsData({
          minDurationMs: opts?.manual ? 450 : 0,
        });
        if (!mountedRef.current) return;
        setBindingDialog((prev) => {
          if (!prev || prev.mode !== 'add') return prev;
          const stillValid = fresh.workspaces.some((w) => w.id === prev.workspaceId);
          if (prev.workspaceId && stillValid) return prev;
          const firstUnbound = fresh.workspaces.find((w) => !(w.id in fresh.bindings));
          const nextId = firstUnbound?.id ?? fresh.workspaces[0]?.id ?? '';
          return { mode: 'add', workspaceId: nextId };
        });
      } catch (err) {
        if (mountedRef.current) {
          setBindingNotice({
            text: err instanceof Error ? err.message : String(err),
            isError: true,
          });
        }
      }
    },
    [refreshBindingsData],
  );

  const openAddBindingDialog = () => {
    const firstUnbound = workspaces.find((ws) => !(ws.id in bindings));
    const defaultId = firstUnbound?.id ?? workspaces[0]?.id ?? '';
    setBindingsOpen(true);
    setBindingDialog({ mode: 'add', workspaceId: defaultId });
    void syncAddDialogWorkspace();
  };

  const handleDialogSaved = (wsId: string, next: WorkspaceBinding | null) => {
    setBindings((prev) => {
      const updated = { ...prev };
      if (next === null) {
        delete updated[wsId];
      } else {
        updated[wsId] = next;
      }
      return updated;
    });
    const resolvedName = workspaces.find((w) => w.id === wsId)?.name;
    if (resolvedName) {
      setWorkspaceNames((prev) => ({ ...prev, [wsId]: resolvedName }));
    }
    setBindingDialog(null);
    setBindingNotice({
      text:
        next === null
          ? `已解绑工作区 ${resolvedName ?? workspaceNames[wsId] ?? wsId}`
          : `已保存工作区 ${resolvedName ?? workspaceNames[wsId] ?? wsId} 的绑定`,
    });
  };
  const currentRef = credentialRefOf(connName.trim() || 'default');
  const connSummary = connUrl.trim()
    ? `1 个连接 · 默认 ${connName.trim() || 'default'}`
    : '尚未配置连接';
  const panelSummary = `默认宽 ${savedPanel.defaultWidth}px · 刷新 ${Math.round(savedPanel.refreshIntervalMs / 1000)}s · 缓存 ${savedPanel.workspaceCacheSize} 个工作区`;

  return (
    <div className="jira_settingsCard" data-dsh-jira-panel-settings="">
      {/* 块 1：连接管理 */}
      <section className="jira_fold" data-open={connOpen || undefined}>
        <div className="jira_foldHead">
          <button
            type="button"
            className="jira_foldToggle"
            aria-expanded={connOpen}
            onClick={() => setConnOpen((v) => !v)}
          >
            <span className="jira_twist" aria-hidden="true">
              {connOpen ? '▾' : '▸'}
            </span>
            <span className="jira_foldName">连接管理</span>
            <span className="jira_foldMeta">{connSummary}</span>
          </button>
          <span
            className={
              tokenConfigured
                ? 'jira_testResult jira_testOk'
                : 'jira_testResult jira_testFail'
            }
          >
            <span className="jira_testDot" />
            {tokenConfigured ? 'Token 已设置' : 'Token 未设置'}
          </span>
        </div>

        {connOpen && (
          <div className="jira_foldBody">
            <div className="jira_fields">
              <div className="jira_field">
                <label htmlFor="jira-conn-name">连接名</label>
                <input
                  id="jira-conn-name"
                  value={connName}
                  onChange={(e) => setConnName(e.target.value)}
                  disabled={busy}
                />
              </div>

              <div className="jira_field">
                <label htmlFor="jira-conn-timeout">超时</label>
                <div className="jira_inputRow">
                  <input
                    id="jira-conn-timeout"
                    type="number"
                    value={timeoutMs}
                    onChange={(e) => setTimeoutMs(Number(e.target.value))}
                    disabled={busy}
                  />
                  <span className="jira_unit">ms</span>
                </div>
              </div>

              <div className="jira_field jira_fieldWide">
                <label htmlFor="jira-conn-url">Jira 地址</label>
                <input
                  id="jira-conn-url"
                  placeholder="https://jira.example.com"
                  value={connUrl}
                  onChange={(e) => setConnUrl(e.target.value)}
                  disabled={busy}
                />
              </div>

              <div className="jira_field jira_fieldWide">
                <label htmlFor="jira-conn-pat">PAT 凭据</label>
                <div>
                  <input
                    id="jira-conn-pat"
                    type="password"
                    placeholder={
                      tokenConfigured
                        ? '已保存（留空保持不变）'
                        : '输入 Jira Data Center Personal Access Token'
                    }
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    disabled={busy}
                  />
                  <div className="jira_fieldHint">
                    Token 走宿主凭据引用 <code>{currentRef}</code> 保存，不进入配置文件。
                  </div>
                </div>
              </div>
            </div>

            <div className="jira_formOps">
              {connNotice && !connNotice.isError && (
                <span className="jira_opMessage">{connNotice.text}</span>
              )}
              <button
                type="button"
                className="jira_pillBtn"
                onClick={handleTestConnection}
                disabled={busy}
              >
                测试连接
              </button>
              <button
                type="button"
                className="jira_pillBtn jira_pillBtnPrimary"
                onClick={() => void handleSaveSettings('conn')}
                disabled={busy}
              >
                {busy ? '保存中…' : '保存设置'}
              </button>
            </div>
            {connNotice?.isError && (
              <div className="jira_formErr" role="alert">
                {connNotice.text}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 块 2：更多配置 */}
      <section className="jira_fold" data-open={panelOpen || undefined}>
        <div className="jira_foldHead">
          <button
            type="button"
            className="jira_foldToggle"
            aria-expanded={panelOpen}
            onClick={() => setPanelOpen((v) => !v)}
          >
            <span className="jira_twist" aria-hidden="true">
              {panelOpen ? '▾' : '▸'}
            </span>
            <span className="jira_foldName">更多配置</span>
            <span className="jira_foldMeta">{panelSummary}</span>
            {panelDirty && <span className="jira_badge jira_badgePending">未保存</span>}
          </button>
        </div>

        {panelOpen && (
          <div className="jira_foldBody">
            <div className="jira_fields">
              <div className="jira_field">
                <label htmlFor="jira-panel-width">默认宽度</label>
                <div className="jira_inputRow">
                  <input
                    id="jira-panel-width"
                    type="number"
                    value={defaultWidth}
                    onChange={(e) => setDefaultWidth(Number(e.target.value))}
                    disabled={busy}
                  />
                  <span className="jira_unit">px</span>
                </div>
              </div>
              <div className="jira_field">
                <label htmlFor="jira-panel-refresh">刷新间隔</label>
                <div className="jira_inputRow">
                  <input
                    id="jira-panel-refresh"
                    type="number"
                    value={refreshIntervalMs}
                    onChange={(e) => setRefreshIntervalMs(Number(e.target.value))}
                    disabled={busy}
                  />
                  <span className="jira_unit">ms</span>
                </div>
              </div>
              <div className="jira_field">
                <label
                  htmlFor="jira-panel-cache-size"
                  title="跨工作区切换时最多保留的面板实例数（LRU，1~8，设为 1 仅保留当前工作区）"
                >
                  工作区缓存数
                </label>
                <div className="jira_inputRow">
                  <input
                    id="jira-panel-cache-size"
                    type="number"
                    min={1}
                    max={8}
                    step={1}
                    value={workspaceCacheSize}
                    onChange={(e) => setWorkspaceCacheSize(Number(e.target.value))}
                    disabled={busy}
                  />
                  <span className="jira_unit">个</span>
                </div>
              </div>
            </div>
            <div className="jira_formOps jira_foldOps">
              {panelNotice && !panelNotice.isError && (
                <span className="jira_opMessage">{panelNotice.text}</span>
              )}
              <button
                type="button"
                className="jira_pillBtn jira_pillBtnPrimary"
                onClick={() => void handleSaveSettings('panel')}
                disabled={busy}
              >
                {busy ? '保存中…' : '保存配置'}
              </button>
            </div>
            {panelNotice?.isError && (
              <div className="jira_formErr" role="alert">
                {panelNotice.text}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 块 3：工作区绑定 */}
      <section
        className="jira_fold"
        data-open={bindingsOpen || undefined}
        data-dsh-jira-panel-bindings-list=""
      >
        <div className="jira_foldHead">
          <button
            type="button"
            className="jira_foldToggle"
            aria-expanded={bindingsOpen}
            onClick={() => setBindingsOpen((v) => !v)}
          >
            <span className="jira_twist" aria-hidden="true">
              {bindingsOpen ? '▾' : '▸'}
            </span>
            <span className="jira_foldName">工作区绑定</span>
            <span className="jira_foldMeta">{bindingEntries.length} 个绑定</span>
          </button>
          <button
            type="button"
            className="jira_pillBtn jira_pillBtnPrimary jira_foldAddBtn"
            onClick={openAddBindingDialog}
            disabled={busy}
          >
            + 添加绑定
          </button>
        </div>

        {bindingsOpen && (
          <div className="jira_foldBody">
            {bindingNotice && (
              <div
                className={
                  bindingNotice.isError
                    ? 'jira_formErr jira_bindingNotice'
                    : 'jira_opMessage jira_bindingNotice'
                }
                role={bindingNotice.isError ? 'alert' : 'status'}
              >
                {bindingNotice.text}
              </div>
            )}
            {bindingEntries.length === 0 ? (
              <div className="jira_settingEmpty">
                暂无工作区绑定，可点击右上角「添加绑定」，或在 Jira 面板 / AI 工具中绑定。
              </div>
            ) : (
              <div className="jira_bindingList">
                {bindingEntries.map(([wsId, b]) => {
                  const wsName = workspaceNameOf(wsId);
                  const hasDistinctName = Boolean(wsName && wsName !== wsId);
                  const headerInfo = resolveBindingHeader(b, projects);
                  const showTitleText =
                    headerInfo.isJql ||
                    !headerInfo.projectKeyBadge ||
                    headerInfo.primaryTitle !== headerInfo.projectKeyBadge;
                  return (
                    <div key={wsId} className="jira_bindingItem">
                      <div className="jira_bindingCardHead">
                        <div className="jira_bindingWsRow">
                          <span className="jira_bindingWs">{wsName || wsId}</span>
                          {hasDistinctName && (
                            <JiraTooltip content={`工作区 ID：${wsId}`}>
                              <span className="jira_bindingWsId jira_mono">{wsId}</span>
                            </JiraTooltip>
                          )}
                        </div>
                        <div className="jira_bindingCardOps">
                          <button
                            type="button"
                            className="jira_pillBtn"
                            onClick={() => setBindingDialog({ mode: 'edit', workspaceId: wsId })}
                            disabled={busy}
                          >
                            编辑
                          </button>
                          <button
                            type="button"
                            className="jira_pillBtn jira_pillBtnDanger"
                            onClick={() => handleRemoveBinding(wsId)}
                            disabled={busy}
                          >
                            解绑
                          </button>
                        </div>
                      </div>

                      <div className="jira_bindingTargetRow">
                        {showTitleText && (
                          <span className="jira_bindingTargetName">{headerInfo.primaryTitle}</span>
                        )}
                        {headerInfo.projectKeyBadge && (
                          <span className="jira_projectKeyPill">{headerInfo.projectKeyBadge}</span>
                        )}
                        {headerInfo.isJql && (
                          <span className="jira_badge jira_badgeJql">JQL</span>
                        )}
                      </div>

                      {b.jql && (
                        <div className="jira_jqlBlock jira_mono">{b.jql}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 添加 / 修改工作区绑定弹窗（C-10：与面板共用 InlineBindingForm 与 bindings.update） */}
      <JiraModalDialog
        open={bindingDialog !== null}
        title={bindingDialog?.mode === 'edit' ? '修改工作区绑定' : '添加工作区绑定'}
        onClose={() => setBindingDialog(null)}
        dataAttr="data-dsh-jira-panel-settings-binding-dialog"
      >
        {bindingDialog && (
          <div className="jira_settingsModalContent">
            {bindingDialog.mode === 'add' ? (
              <div className="jira_modalWsRow">
                <div className="jira_modalWsHead">
                  <span className="jira_modalWsLabel">目标工作区</span>
                  {workspaceSelectOptions.length > 0 && (
                    <button
                      type="button"
                      className="jira_modalWsRefreshBtn"
                      data-loading={loadingWorkspaces || undefined}
                      aria-busy={loadingWorkspaces}
                      disabled={loadingWorkspaces}
                      onClick={() => void syncAddDialogWorkspace({ manual: true })}
                    >
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 24 24"
                        fill="none"
                        className={loadingWorkspaces ? 'jira_spin' : undefined}
                        aria-hidden="true"
                      >
                        <path
                          d="M21 12a9 9 0 1 1-2.64-6.36L21 8"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        <path
                          d="M21 3v5h-5"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      <span>刷新</span>
                    </button>
                  )}
                </div>
                {workspaceSelectOptions.length > 0 ? (
                  <>
                    <div className="jira_modalWsSelectWrap">
                      <JiraSelect
                        ariaLabel="选择工作区"
                        value={bindingDialog.workspaceId}
                        options={workspaceSelectOptions}
                        className="jira_modalWsSelect"
                        onChange={(nextWsId) =>
                          setBindingDialog({ mode: 'add', workspaceId: nextWsId })
                        }
                      />
                      {loadingWorkspaces && (
                        <div className="jira_modalWsLoadingBar" aria-hidden="true">
                          <div className="jira_loadingBarThumb" />
                        </div>
                      )}
                    </div>
                    {bindingDialog.workspaceId &&
                      workspaceNameOf(bindingDialog.workspaceId) &&
                      workspaceNameOf(bindingDialog.workspaceId) !==
                        bindingDialog.workspaceId && (
                        <div className="jira_modalWsHintId jira_mono">
                          工作区 ID：{bindingDialog.workspaceId}
                        </div>
                      )}
                  </>
                ) : loadingWorkspaces ? (
                  <div className="jira_settingEmpty">正在读取 DSH 工作区列表…</div>
                ) : (
                  <div className="jira_modalWsEmpty">
                    <span>
                      {!workspaceApiSupported
                        ? '未检测到后端工作区列表接口（更新插件后请重启 DSH 客户端以加载最新后端）。'
                        : '当前 DSH 中未发现可用工作区，请先在 DSH 中打开一个工作区目录后再刷新。'}
                    </span>
                    <button
                      type="button"
                      className="jira_pillBtn"
                      aria-busy={loadingWorkspaces}
                      disabled={loadingWorkspaces}
                      onClick={() => void syncAddDialogWorkspace({ manual: true })}
                    >
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 24 24"
                        fill="none"
                        className={loadingWorkspaces ? 'jira_spin' : undefined}
                        aria-hidden="true"
                      >
                        <path
                          d="M21 12a9 9 0 1 1-2.64-6.36L21 8"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        <path
                          d="M21 3v5h-5"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      <span>{!workspaceApiSupported ? '重试' : '刷新工作区'}</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="jira_modalWsReadonly">
                <span className="jira_bindingWs">
                  {workspaceNameOf(bindingDialog.workspaceId) || bindingDialog.workspaceId}
                </span>
                {workspaceNameOf(bindingDialog.workspaceId) &&
                  workspaceNameOf(bindingDialog.workspaceId) !== bindingDialog.workspaceId && (
                    <span className="jira_bindingWsId jira_mono">
                      {bindingDialog.workspaceId}
                    </span>
                  )}
              </div>
            )}

            {bindingDialog.workspaceId.trim() &&
            (bindingDialog.mode === 'edit' || workspaceSelectOptions.length > 0) ? (
              <InlineBindingForm
                workspaceId={bindingDialog.workspaceId.trim()}
                initialBinding={bindings[bindingDialog.workspaceId.trim()] ?? null}
                embeddedInModal
                onSaved={(next) => handleDialogSaved(bindingDialog.workspaceId.trim(), next)}
                onCancel={() => setBindingDialog(null)}
              />
            ) : null}
          </div>
        )}
      </JiraModalDialog>
    </div>
  );
}

export function registerSettingsCard(ctx: ClientContext): () => void {
  const api = (ctx as unknown as { remote?: RemoteFace }).remote?.credentials ?? null;
  try {
    return ctx.slots.inject(SETTINGS_SECTION_SLOT, () =>
      ctx.slots.register(
        {
          name: SETTINGS_SECTION_SLOT,
          id: SETTINGS_SECTION_ID,
          order: 210,
          label: () => 'Jira 连接',
          inject: () => ({ api }),
        } as never,
        SettingsCard as never,
      ),
    );
  } catch (err) {
    console.warn('[dsh-jira-panel] settings.section 槽位不可用，跳过设置页入口注册', err);
    return () => {};
  }
}
