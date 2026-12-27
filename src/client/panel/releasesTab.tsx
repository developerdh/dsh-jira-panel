import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchVersionCounts,
  formatClientError,
  listProjects,
  listVersions,
  saveBinding,
  searchIssues,
  type ProjectDto,
  type ProjectVersion,
  type VersionIssueCounts,
  type VersionStatusFilter,
  type WorkspaceBinding,
} from '../api.js';
import { extractProjectsFromJql, prependProjectToJql } from '../filterJql.js';
import { formatDateTime } from '../formatters.js';
import { JiraSelect, JiraTooltip, type JiraSelectOption } from '../ui/primitives.js';
import { InlineBindingForm } from './inlineBindingForm.js';
import { IssueListView } from './issueListView.js';
import { createRequestChannel } from './requestGuard.js';
import type { PanelQueryContext } from './tabs.js';
import type { TabSubContext } from './tabKeepAlive.js';
import { buildVersionIssueJql, fetchVersionCountsBounded } from './versionCounts.js';

type ReleaseStatus = Exclude<VersionStatusFilter, 'all'>;

const STATUS_FILTERS: ReadonlyArray<{ value: ReleaseStatus; label: string }> = [
  { value: 'unreleased', label: '未发布' },
  { value: 'released', label: '已发布' },
  { value: 'archived', label: '已归档' },
];

export interface ReleaseProjectResolution {
  kind: 'project' | 'single-jql' | 'multi-jql' | 'degraded';
  projects: string[];
}

/** Resolves candidate project keys from the workspace binding (C-05/C-10). */
export function resolveReleaseProjects(binding: WorkspaceBinding | null): ReleaseProjectResolution {
  if (!binding) return { kind: 'degraded', projects: [] };
  if (binding.projectKey) {
    return { kind: 'project', projects: [binding.projectKey] };
  }
  const projects = binding.jql ? extractProjectsFromJql(binding.jql) : [];
  if (projects.length === 1) return { kind: 'single-jql', projects };
  if (projects.length > 1) return { kind: 'multi-jql', projects };
  return { kind: 'degraded', projects: [] };
}

export function versionStatusLabel(version: ProjectVersion): string {
  if (version.archived) return '已归档';
  if (version.released) return '已发布';
  return version.overdue ? '已逾期' : '未发布';
}

export function versionStatusBadgeClass(version: ProjectVersion): string {
  if (version.archived) return 'jira_badge jira_badgeVersionArchived';
  if (version.released) return 'jira_badge jira_badgeVersionReleased';
  if (version.overdue) return 'jira_badge jira_badgeVersionOverdue';
  return 'jira_badge jira_badgeVersionUnreleased';
}

interface DrillState {
  projectKey: string;
  version: ProjectVersion;
  detailKey: string | null;
}

export function ReleasesTab(props: { queryCtx: PanelQueryContext }) {
  const { queryCtx } = props;
  const {
    workspaceId,
    workspaceName,
    sessionId,
    binding,
    connectionName,
    connectionBaseUrl,
    visible,
    isActive = visible,
    refreshIntervalMs,
    probeSignal = 0,
    onBindingChanged,
    onSubContextChange,
  } = queryCtx;

  const resolution = useMemo(() => resolveReleaseProjects(binding), [binding]);
  const bindingKey = useMemo(() => (binding ? JSON.stringify(binding) : ''), [binding]);

  const [statusFilter, setStatusFilter] = useState<ReleaseStatus>('unreleased');
  const [selectedProject, setSelectedProject] = useState<string | null>(
    resolution.projects[0] ?? null,
  );
  const [versions, setVersions] = useState<ProjectVersion[]>([]);
  const [counts, setCounts] = useState<Record<string, VersionIssueCounts>>({});
  const [countsDone, setCountsDone] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drill, setDrill] = useState<DrillState | null>(null);

  // Degraded JQL guidance
  const [supplementOpen, setSupplementOpen] = useState(false);
  const [switchToProjectOpen, setSwitchToProjectOpen] = useState(false);
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [supplementKey, setSupplementKey] = useState('');
  const [previewJql, setPreviewJql] = useState<string | null>(null);
  const [previewCount, setPreviewCount] = useState<number | null>(null);
  const [supplementBusy, setSupplementBusy] = useState(false);
  const [supplementError, setSupplementError] = useState<string | null>(null);

  const versionsChannelRef = useRef(createRequestChannel());
  const countsChannelRef = useRef(createRequestChannel());
  const l1ScrollRef = useRef<HTMLDivElement>(null);
  const l1ScrollTopRef = useRef(0);
  const lastProbeSignalRef = useRef(probeSignal);

  const activeProjectKey = resolution.kind === 'multi-jql'
    ? (selectedProject && resolution.projects.includes(selectedProject)
        ? selectedProject
        : resolution.projects[0])
    : resolution.projects[0];

  // Reset project selection & drill on binding/workspace change
  useEffect(() => {
    setSelectedProject(resolution.projects[0] ?? null);
    setDrill(null);
    setSupplementOpen(false);
    setSwitchToProjectOpen(false);
    setSupplementKey('');
    setPreviewJql(null);
    setPreviewCount(null);
    setSupplementError(null);
    versionsChannelRef.current.abort();
    countsChannelRef.current.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, sessionId, bindingKey, connectionName]);

  // Report sub-context to panelHost for dynamic top-bar external link
  useEffect(() => {
    if (!onSubContextChange) return;
    let sub: TabSubContext | undefined;
    if (drill) {
      sub = {
        projectKey: drill.projectKey,
        versionId: drill.version.id,
        versionName: drill.version.name,
        ...(drill.detailKey
          ? { level: 'L3', issueKey: drill.detailKey }
          : { level: 'L2' }),
      };
    } else if (activeProjectKey) {
      sub = { projectKey: activeProjectKey, level: 'L1' };
    }
    onSubContextChange(sub);
  }, [activeProjectKey, drill, onSubContextChange]);

  // Restore L1 scroll position when returning from L2/L3
  useEffect(() => {
    if (drill === null && l1ScrollRef.current) {
      l1ScrollRef.current.scrollTop = l1ScrollTopRef.current;
    }
  }, [drill]);

  const loadVersions = useCallback(
    async (opts?: { silent?: boolean }) => {
      // C-05: no workspace / no binding / no resolved project -> no query
      if (!workspaceId || !binding || !activeProjectKey || resolution.kind === 'degraded') {
        setVersions([]);
        setCounts({});
        setCountsDone(0);
        setLoading(false);
        setError(null);
        return;
      }
      const silent = opts?.silent === true;
      const { seq, signal } = versionsChannelRef.current.begin();
      countsChannelRef.current.abort();
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const list = await listVersions(activeProjectKey, statusFilter, connectionName, signal);
        if (!versionsChannelRef.current.isCurrent(seq)) return;
        setVersions(list);
        setCounts({});
        setCountsDone(0);
        if (silent) setError(null);
        if (list.length === 0) {
          setLoading(false);
          return;
        }

        const { seq: countSeq, signal: countSignal } = countsChannelRef.current.begin();
        const result = await fetchVersionCountsBounded(
          list.map((v) => v.id),
          (versionId, sig) => fetchVersionCounts(versionId, connectionName, sig),
          {
            signal: countSignal,
            onProgress: (done) => {
              if (versionsChannelRef.current.isCurrent(seq)) setCountsDone(done);
            },
          },
        );
        if (!versionsChannelRef.current.isCurrent(seq) || !countsChannelRef.current.isCurrent(countSeq)) {
          return;
        }
        setCounts(result.counts);
        setCountsDone(list.length);
      } catch (err) {
        if (!versionsChannelRef.current.isCurrent(seq)) return;
        if (err instanceof Error && err.name === 'AbortError') return;
        if (!silent) setError(formatClientError(err));
      } finally {
        if (versionsChannelRef.current.isCurrent(seq)) setLoading(false);
      }
    },
    [workspaceId, binding, activeProjectKey, resolution.kind, statusFilter, connectionName, bindingKey],
  );

  useEffect(() => {
    void loadVersions();
  }, [loadVersions]);

  // Silent polling only while L1 is active and visible; paused on L2/L3 or inactive tab
  useEffect(() => {
    if (!isActive || !visible || drill !== null || !activeProjectKey) return;
    const timer = setInterval(() => {
      void loadVersions({ silent: true });
    }, refreshIntervalMs);
    return () => clearInterval(timer);
  }, [isActive, visible, drill, activeProjectKey, refreshIntervalMs, loadVersions]);

  // Silent background probe when returning to this tab after >= refreshIntervalMs
  useEffect(() => {
    if (probeSignal === lastProbeSignalRef.current) return;
    lastProbeSignalRef.current = probeSignal;
    if (drill === null && activeProjectKey) {
      void loadVersions({ silent: true });
    }
  }, [probeSignal, drill, activeProjectKey, loadVersions]);

  // Load project catalog for degraded JQL guidance
  useEffect(() => {
    if (!workspaceId || !binding || resolution.kind !== 'degraded') return;
    let active = true;
    const ctrl = new AbortController();
    listProjects(connectionName, ctrl.signal)
      .then((list) => {
        if (active) setProjects(list);
      })
      .catch(() => {});
    return () => {
      active = false;
      ctrl.abort();
    };
  }, [workspaceId, binding, resolution.kind, connectionName, bindingKey]);

  const handlePreviewSupplement = async () => {
    if (!workspaceId || !binding?.jql) return;
    const jql = prependProjectToJql(binding.jql, supplementKey);
    if (!jql) {
      setSupplementError('请选择有效的项目 KEY');
      return;
    }
    setSupplementBusy(true);
    setSupplementError(null);
    try {
      const previewCtrl = new AbortController();
      const res = await searchIssues(
        { scope: { jql }, maxResults: 5, ...(connectionName ? { connection: connectionName } : {}) },
        previewCtrl.signal,
      );
      setPreviewJql(jql);
      setPreviewCount(res.total);
    } catch (err) {
      setSupplementError(formatClientError(err));
    } finally {
      setSupplementBusy(false);
    }
  };

  const handleSaveSupplement = async () => {
    if (!workspaceId || !previewJql) return;
    setSupplementBusy(true);
    setSupplementError(null);
    try {
      const res = await saveBinding(workspaceId, {
        jql: previewJql,
        ...(binding?.label ? { label: binding.label } : {}),
      });
      onBindingChanged(res.binding);
      setSupplementOpen(false);
      setPreviewJql(null);
      setPreviewCount(null);
    } catch (err) {
      setSupplementError(formatClientError(err));
    } finally {
      setSupplementBusy(false);
    }
  };

  // Unbound / no workspace (C-05)
  if (!workspaceId || !binding) {
    return (
      <div className="jira_emptyState" data-dsh-jira-panel-unbound="">
        <div className="jira_emptyTitle">
          {!workspaceId ? '当前会话未关联工作区' : `工作区「${workspaceName ?? workspaceId}」尚未绑定 Jira`}
        </div>
        <div className="jira_muted">绑定项目 KEY 或自定义 JQL 后即可查看发布版本。</div>
        {workspaceId && (
          <InlineBindingForm
            workspaceId={workspaceId}
            sessionId={sessionId}
            initialBinding={null}
            onSaved={(next) => onBindingChanged(next)}
          />
        )}
      </div>
    );
  }

  // Degraded JQL guidance (no unambiguous project)
  if (resolution.kind === 'degraded') {
    const projectOptions: JiraSelectOption[] = projects.map((p) => ({
      value: p.key,
      label: `${p.key} · ${p.name}`,
    }));
    return (
      <div className="jira_releasesTab jira_releaseDegraded" data-dsh-jira-panel-degraded="">
        <div className="jira_releaseHeader">
          <div className="jira_bindingTitleRow">
            <span className="jira_bindingTitle">发布版本</span>
            <JiraTooltip content={binding.jql} side="bottom">
              <span className="jira_badge jira_badgeJql">JQL</span>
            </JiraTooltip>
          </div>
        </div>
        <div className="jira_contentStage">
          <div className="jira_releaseScroll">
            <div className="jira_emptyState">
              <div className="jira_emptyTitle">无法从当前 JQL 确定项目</div>
              <div className="jira_muted">
                版本列表需要明确的项目范围。请选择在 JQL 中补充项目条件，或改为项目绑定。
              </div>
              <div className="jira_releaseDegradedActions">
                <button
                  type="button"
                  className="jira_pillBtn jira_pillBtnActive"
                  onClick={() => setSupplementOpen((v) => !v)}
                >
                  在 JQL 中补充项目
                </button>
                <button
                  type="button"
                  className="jira_pillBtn"
                  onClick={() => setSwitchToProjectOpen((v) => !v)}
                >
                  改为项目绑定
                </button>
              </div>

              {supplementOpen && (
                <div className="jira_releaseSupplement" data-dsh-jira-panel-supplement="">
                  <div className="jira_releaseSupplementLabel">选择项目并预览前置条件</div>
                  <JiraSelect
                    ariaLabel="选择要补充的项目"
                    value={supplementKey}
                    options={projectOptions}
                    onChange={(val) => {
                      setSupplementKey(val);
                      setPreviewJql(null);
                      setPreviewCount(null);
                      setSupplementError(null);
                    }}
                  />
                  <div className="jira_releaseSupplementActions">
                    <button
                      type="button"
                      className="jira_pillBtn"
                      disabled={supplementBusy || !supplementKey}
                      onClick={() => void handlePreviewSupplement()}
                    >
                      {supplementBusy ? '预览中…' : '预览'}
                    </button>
                    <button
                      type="button"
                      className="jira_primaryBtn"
                      disabled={supplementBusy || !previewJql}
                      onClick={() => void handleSaveSupplement()}
                    >
                      保存绑定
                    </button>
                  </div>
                  {previewJql && (
                    <div className="jira_releasePreview">
                      <div className="jira_jqlBlock">{previewJql}</div>
                      <div className="jira_muted">
                        预览命中 {previewCount ?? 0} 条 Issue，保存后将更新当前工作区绑定。
                      </div>
                    </div>
                  )}
                  {supplementError && <div className="jira_errorText" role="alert">{supplementError}</div>}
                </div>
              )}

              {switchToProjectOpen && (
                <div className="jira_releaseSwitchForm" data-dsh-jira-panel-switch-project="">
                  <InlineBindingForm
                    workspaceId={workspaceId}
                    sessionId={sessionId}
                    initialBinding={null}
                    initialMode="projectKey"
                    onSaved={(next) => {
                      setSwitchToProjectOpen(false);
                      onBindingChanged(next);
                    }}
                    onCancel={() => setSwitchToProjectOpen(false)}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  const projectOptions: JiraSelectOption[] = resolution.projects.map((key) => ({
    value: key,
    label: key,
  }));

  return (
    <div className="jira_releasesTab" data-dsh-jira-panel-releases="">
      {/* L1: version list */}
      <div
        className="jira_releaseL1"
        style={{ display: drill === null ? 'flex' : 'none' }}
        aria-hidden={drill !== null || undefined}
      >
        <div className="jira_releaseHeader">
          <div className="jira_bindingTitleRow">
            <span className="jira_bindingTitle">发布版本</span>
            {activeProjectKey && (
              <span className="jira_projectKeyPill">{activeProjectKey}</span>
            )}
            {resolution.kind === 'single-jql' && (
              <JiraTooltip content={binding.jql} side="bottom">
                <span className="jira_badge jira_badgeJql">来自 JQL 项目：{activeProjectKey}</span>
              </JiraTooltip>
            )}
          </div>
          <div className="jira_bindingHeaderActions">
            <JiraTooltip content={loading ? '正在刷新…' : '刷新版本'} side="bottom">
              <button
                type="button"
                className={loading ? 'jira_iconBtn jira_iconBtnBusy' : 'jira_iconBtn'}
                aria-label="刷新版本"
                disabled={loading}
                onClick={() => void loadVersions()}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  className={loading ? 'jira_spin' : undefined}
                  aria-hidden="true"
                >
                  <path
                    d="M21 12a9 9 0 1 1-2.64-6.36L21 8"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M21 3v5h-5"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </JiraTooltip>
          </div>
        </div>

        {resolution.kind === 'multi-jql' && (
          <div className="jira_releaseProjectBar">
            <span className="jira_muted">JQL 项目</span>
            <JiraSelect
              ariaLabel="切换发布版本项目"
              value={activeProjectKey ?? ''}
              options={projectOptions}
              compact
              onChange={(val) => setSelectedProject(val)}
            />
          </div>
        )}

        <div className="jira_releaseStatusPills" role="tablist" aria-label="版本状态筛选">
          {STATUS_FILTERS.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={statusFilter === item.value}
              className={
                statusFilter === item.value
                  ? 'jira_pillBtn jira_pillBtnActive'
                  : 'jira_pillBtn'
              }
              onClick={() => setStatusFilter(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {loading && countsDone < versions.length && versions.length > 0 && (
          <div className="jira_releaseProgress" role="status">
            正在加载版本计数（{countsDone}/{versions.length}）
          </div>
        )}

        <div
          className="jira_contentStage"
          ref={l1ScrollRef}
          onScroll={(e) => {
            l1ScrollTopRef.current = e.currentTarget.scrollTop;
          }}
        >
          <div className="jira_releaseScroll">
            {error && (
              <div className="jira_errorBanner">
                <span>{error}</span>
                <button type="button" className="jira_pillBtn" onClick={() => void loadVersions()}>
                  重试
                </button>
              </div>
            )}

            {!loading && versions.length === 0 && !error ? (
              <div className="jira_emptyState">
                <div>当前筛选状态下没有{STATUS_FILTERS.find((s) => s.value === statusFilter)?.label}版本。</div>
              </div>
            ) : (
              <div className="jira_versionList" data-dsh-jira-panel-version-list="">
                {versions.map((version) => {
                  const c = counts[version.id];
                  const resolved = c?.issuesResolvedCount ?? 0;
                  const unresolved = c?.issuesUnresolvedCount ?? 0;
                  const total = resolved + unresolved;
                  const pct = total > 0 ? Math.round((resolved / total) * 100) : 0;
                  return (
                    <div
                      key={version.id}
                      role="button"
                      tabIndex={0}
                      className="jira_versionCard"
                      onClick={() => {
                        l1ScrollTopRef.current = l1ScrollRef.current?.scrollTop ?? 0;
                        setDrill({ projectKey: activeProjectKey!, version, detailKey: null });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          l1ScrollTopRef.current = l1ScrollRef.current?.scrollTop ?? 0;
                          setDrill({ projectKey: activeProjectKey!, version, detailKey: null });
                        }
                      }}
                    >
                      <div className="jira_versionCardTop">
                        <span className="jira_versionName">{version.name}</span>
                        <span className={versionStatusBadgeClass(version)}>
                          {versionStatusLabel(version)}
                        </span>
                      </div>
                      {version.releaseDate && (
                        <div className="jira_versionDate jira_mono">
                          发布日期：{formatDateTime(version.releaseDate)}
                        </div>
                      )}
                      {version.description && (
                        <JiraTooltip content={version.description} side="bottom">
                          <div className="jira_versionDesc">{version.description}</div>
                        </JiraTooltip>
                      )}
                      <div className="jira_versionCounts">
                        {c ? (
                          <>
                            <div className="jira_versionProgress" aria-hidden="true">
                              <div
                                className="jira_versionProgressFill"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <div className="jira_versionCountRow">
                              <span className="jira_st-ok">已解决 {resolved}</span>
                              <span className="jira_muted">未解决 {unresolved}</span>
                              <span className="jira_muted">共 {c.issuesFixedCount} 条</span>
                            </div>
                          </>
                        ) : (
                          <span className="jira_muted">正在加载计数…</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* L2: version-scoped Issue list (keeps IssueListView mounted for L3 detail + return state) */}
      {drill !== null && (
        <div className="jira_releaseL2" data-dsh-jira-panel-version-detail="">
          <IssueListView
            queryCtx={queryCtx}
            scope={{ jql: buildVersionIssueJql(drill.projectKey, drill.version.id) }}
            initialFilterCollapsed
            statusesProjectKey={drill.projectKey}
            showBindingEdit={false}
            emptyText="该版本下暂无符合筛选条件的 Issue。"
            onDetailKeyChange={(issueKey) => {
              setDrill((prev) =>
                prev ? { ...prev, detailKey: issueKey } : prev,
              );
            }}
            renderHeader={({ filterToggle, refreshButton }) => (
              <div className="jira_releaseSubHeader">
                <div className="jira_releaseSubTitleRow">
                  <JiraTooltip content="返回版本列表" side="bottom">
                    <button
                      type="button"
                      className="jira_iconBtn"
                      aria-label="返回版本列表"
                      onClick={() => setDrill(null)}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path
                          d="M15 18l-6-6 6-6"
                          stroke="currentColor"
                          strokeWidth="1.9"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                  </JiraTooltip>
                  <div className="jira_releaseSubMeta">
                    <span className="jira_bindingTitle">{drill.version.name}</span>
                    <span className={versionStatusBadgeClass(drill.version)}>
                      {versionStatusLabel(drill.version)}
                    </span>
                  </div>
                  <div className="jira_bindingHeaderActions">
                    {filterToggle}
                    {refreshButton}
                  </div>
                </div>
              </div>
            )}
          />
        </div>
      )}
    </div>
  );
}
