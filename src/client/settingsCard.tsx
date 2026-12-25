import { useEffect, useState } from 'react';
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type { SlotMap } from '@deepseek-ai/dsh-client-ui-slots';
import {
  credentialRefOf,
  fetchBindings,
  fetchMyself,
  fetchSettings,
  saveBinding,
  saveSettings,
  type JiraSettingsPayload,
  type RemoteFace,
  type WorkspaceBinding,
} from './api.js';
import type { ConfigPageFormLike } from './types/dsh-host.js';
import { JiraTooltip } from './ui/primitives.js';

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
  const [savedPanel, setSavedPanel] = useState({ defaultWidth: 560, refreshIntervalMs: 15_000 });
  const [bindings, setBindings] = useState<Record<string, WorkspaceBinding>>({});
  const [workspaceNames, setWorkspaceNames] = useState<Record<string, string>>({});

  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadAll = async () => {
      try {
        const [s, b] = await Promise.all([fetchSettings(), fetchBindings()]);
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
        setDefaultWidth(s.panel.defaultWidth);
        setRefreshIntervalMs(s.panel.refreshIntervalMs);
        setSavedPanel({ ...s.panel });
        setBindings(b.bindings);
        setWorkspaceNames(b.workspaceNames ?? {});
      } catch (err) {
        if (active) setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    };
    void loadAll();
    return () => {
      active = false;
    };
  }, [api]);

  const panelDirty =
    Number(defaultWidth) !== savedPanel.defaultWidth ||
    Number(refreshIntervalMs) !== savedPanel.refreshIntervalMs;

  const handleSaveSettings = async () => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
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
            },
          }
        : {
            connections: [],
            panel: {
              defaultWidth: Number(defaultWidth),
              refreshIntervalMs: Number(refreshIntervalMs),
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
      setSavedPanel({ ...payload.panel });
      setStatusMsg('设置已保存');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleTestConnection = async () => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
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
      setStatusMsg(`连接正常：${me.displayName} (${me.name})`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveBinding = async (wsId: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await saveBinding(wsId, null);
      setBindings((prev) => {
        const next = { ...prev };
        delete next[wsId];
        return next;
      });
      setStatusMsg(`已解绑工作区 ${workspaceNames[wsId] ?? wsId}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const bindingEntries = Object.entries(bindings);
  const currentRef = credentialRefOf(connName.trim() || 'default');
  const connSummary = connUrl.trim()
    ? `1 个连接 · 默认 ${connName.trim() || 'default'}`
    : '尚未配置连接';
  const panelSummary = `默认宽 ${savedPanel.defaultWidth}px · 刷新 ${Math.round(savedPanel.refreshIntervalMs / 1000)}s`;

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
              {statusMsg && <span className="jira_opMessage">{statusMsg}</span>}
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
                onClick={handleSaveSettings}
                disabled={busy}
              >
                {busy ? '保存中…' : '保存设置'}
              </button>
            </div>
            {errorMsg && (
              <div className="jira_formErr" role="alert">
                {errorMsg}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 块 2：更新配置 */}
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
            <span className="jira_foldName">更新配置</span>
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
            </div>
            <div className="jira_formOps jira_foldOps">
              {statusMsg && <span className="jira_opMessage">{statusMsg}</span>}
              <button
                type="button"
                className="jira_pillBtn jira_pillBtnPrimary"
                onClick={handleSaveSettings}
                disabled={busy}
              >
                {busy ? '保存中…' : '保存更新配置'}
              </button>
            </div>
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
        </div>

        {bindingsOpen && (
          <div className="jira_foldBody">
            {bindingEntries.length === 0 ? (
              <div className="jira_settingEmpty">
                暂无工作区绑定，可在 Jira 面板内联绑定或通过 AI 工具绑定。
              </div>
            ) : (
              <div className="jira_bindingList">
                {bindingEntries.map(([wsId, b]) => {
                  const wsName = workspaceNames[wsId];
                  const hasDistinctName = Boolean(wsName && wsName !== wsId);
                  return (
                    <div key={wsId} className="jira_bindingItem">
                      <div className="jira_bindingItemInfo">
                        <div className="jira_bindingWsRow">
                          <span className="jira_bindingWs">{wsName || wsId}</span>
                          {hasDistinctName && (
                            <JiraTooltip content={`工作区 ID：${wsId}`}>
                              <span className="jira_bindingWsId jira_mono">{wsId}</span>
                            </JiraTooltip>
                          )}
                        </div>
                        <span className="jira_foldMeta">
                          {b.projectKey
                            ? `项目 ${b.projectKey}`
                            : b.label
                              ? `${b.label} · JQL: ${b.jql ?? ''}`
                              : `JQL: ${b.jql ?? ''}`}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="jira_pillBtn jira_pillBtnDanger"
                        onClick={() => handleRemoveBinding(wsId)}
                        disabled={busy}
                      >
                        解绑
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>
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
