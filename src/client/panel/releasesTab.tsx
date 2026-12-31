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
import {
  JiraPanelLoadingOverlay,
  JiraSelect,
  JiraTooltip,
  type JiraSelectOption,
} from '../ui/primitives.js';
import { InlineBindingForm } from './inlineBindingForm.js';
import { IssueListView, parseTargetPage } from './issueListView.js';
import { createRequestChannel } from './requestGuard.js';
import type { PanelQueryContext } from './tabs.js';
import type { TabSubContext } from './tabKeepAlive.js';
import { buildVersionIssueJql, fetchVersionCountsBounded } from './versionCounts.js';

type ReleaseStatus = Exclude<VersionStatusFilter, 'all'>;

export const VERSION_PAGE_SIZE_OPTIONS = [10, 20, 30, 50, 100] as const;
export const DEFAULT_VERSION_PAGE_SIZE = 20;

const VERSION_PAGE_SIZE_SELECT_OPTIONS: readonly JiraSelectOption[] = VERSION_PAGE_SIZE_OPTIONS.map(
  (size) => ({
    value: String(size),
    label: `${size} 条/页`,
  }),
);

const STATUS_FILTERS: ReadonlyArray<{ value: ReleaseStatus; label: string }> = [
  { value: 'unreleased', label: '未发布' },
  { value: 'released', label: '已发布' },
  { value: 'archived', label: '已归档' },
];

export interface ReleaseProjectResolution {
  kind: 'project' | 'single-jql' | 'multi-jql' | 'degraded';
  projects: string[];
}

export interface VersionWithProject {
  projectKey: string;
  version: ProjectVersion;
}

const MULTI_PROJECT_VERSIONS_CONCURRENCY = 4;
const MULTI_PROJECT_VERSIONS_MAX_PER_PROJECT = 100;

/** Resolves candidate project keys from the workspace binding (C-05/C-10). */
export function resolveReleaseProjects(
  binding: WorkspaceBinding | null,
  catalog: readonly ProjectDto[] = [],
): ReleaseProjectResolution {
  if (!binding) return { kind: 'degraded', projects: [] };
  if (binding.projectKey) {
    return { kind: 'project', projects: [binding.projectKey] };
  }
  const projects = binding.jql ? extractProjectsFromJql(binding.jql, catalog) : [];
  if (projects.length === 1) return { kind: 'single-jql', projects };
  if (projects.length > 1) return { kind: 'multi-jql', projects };
  return { kind: 'degraded', projects: [] };
}

/**
 * Resolves effective project keys for Releases by overlaying top-bar multi-selected project keys
 * on top of the workspace binding. Unbound workspaces always return degraded (C-05).
 */
export function resolveEffectiveReleaseProjects(
  binding: WorkspaceBinding | null,
  catalog: readonly ProjectDto[] = [],
  selectedProjectKeys: readonly string[] = [],
): ReleaseProjectResolution {
  if (!binding) return { kind: 'degraded', projects: [] };
  const cleaned: string[] = [];
  for (const raw of selectedProjectKeys) {
    const key = raw.trim();
    if (key && !cleaned.some((k) => k.toUpperCase() === key.toUpperCase())) {
      cleaned.push(key);
    }
  }
  if (cleaned.length > 0) {
    if (binding.projectKey) {
      return { kind: 'project', projects: [binding.projectKey] };
    }
    return {
      kind: cleaned.length === 1 ? 'single-jql' : 'multi-jql',
      projects: cleaned,
    };
  }
  return resolveReleaseProjects(binding, catalog);
}

function releaseDateSortMs(raw: string | undefined): number {
  if (!raw) return -Infinity;
  const ms = Date.parse(raw);
  return Number.isNaN(ms) ? -Infinity : ms;
}

/**
 * Merges version batches from multiple projects sorted by releaseDate descending
 * (undated versions last, deterministic tie-break by project batch order then item index).
 */
export function mergeMultiProjectVersions(
  batches: ReadonlyArray<{ projectKey: string; items: readonly ProjectVersion[] }>,
): VersionWithProject[] {
  const flat: Array<VersionWithProject & { batchIdx: number; itemIdx: number }> = [];
  for (let b = 0; b < batches.length; b++) {
    const batch = batches[b];
    for (let i = 0; i < batch.items.length; i++) {
      flat.push({
        projectKey: batch.projectKey,
        version: batch.items[i],
        batchIdx: b,
        itemIdx: i,
      });
    }
  }
  flat.sort((a, b) => {
    const da = releaseDateSortMs(a.version.releaseDate);
    const db = releaseDateSortMs(b.version.releaseDate);
    if (da !== db) return db - da;
    if (a.batchIdx !== b.batchIdx) return a.batchIdx - b.batchIdx;
    return a.itemIdx - b.itemIdx;
  });
  return flat.map(({ projectKey, version }) => ({ projectKey, version }));
}

/** Slices merged multi-project versions for client-side pagination. */
export function sliceVersionPage(
  items: readonly VersionWithProject[],
  page: number,
  pageSize: number,
): { items: VersionWithProject[]; total: number; hasMore: boolean; page: number } {
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const clampedPage = Math.max(1, Math.min(page, totalPages));
  const start = (clampedPage - 1) * pageSize;
  const sliced = items.slice(start, start + pageSize);
  return {
    items: sliced,
    total,
    hasMore: start + sliced.length < total,
    page: clampedPage,
  };
}

/**
 * Resolves the target project for the strict single-project releases view.
 * Defaults to the first parsed project and auto-resets when a previous key disappears.
 */
export function resolveSelectedReleaseProject(
  selected: string | null | undefined,
  projects: readonly string[],
): string | undefined {
  if (projects.length === 0) return undefined;
  return selected && projects.includes(selected) ? selected : projects[0];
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
    projectCatalog,
    selectedProjectKeys,
    connectionName,
    connectionBaseUrl,
    visible,
    isActive = visible,
    refreshIntervalMs,
    probeSignal = 0,
    tabRefreshSignal = 0,
    onBindingChanged,
    onSubContextChange,
    onLoadingChange,
  } = queryCtx;

  const resolution = useMemo(
    () => resolveEffectiveReleaseProjects(binding, projectCatalog, selectedProjectKeys),
    [binding, projectCatalog, selectedProjectKeys],
  );
  const effectiveProjects = resolution.projects;
  const effectiveProjectsKey = effectiveProjects.join(',');
  const isMultiProject = effectiveProjects.length > 1;
  const bindingKey = useMemo(() => (binding ? JSON.stringify(binding) : ''), [binding]);

  const [statusFilter, setStatusFilter] = useState<ReleaseStatus>('unreleased');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_VERSION_PAGE_SIZE);
  const [pageInput, setPageInput] = useState('1');
  const [versions, setVersions] = useState<VersionWithProject[]>([]);
  const [totalVersions, setTotalVersions] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [counts, setCounts] = useState<Record<string, VersionIssueCounts>>({});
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
  const lastTabRefreshSignalRef = useRef(tabRefreshSignal);
  const bindingRef = useRef(binding);
  bindingRef.current = binding;

  const singleProjectKey = effectiveProjects.length === 1 ? effectiveProjects[0] : undefined;
  const totalPages = Math.max(1, Math.ceil(totalVersions / pageSize));

  useEffect(() => {
    setPageInput(String(page));
  }, [page]);

  const commitPageJump = () => {
    const target = parseTargetPage(pageInput, totalPages);
    if (target === null) {
      setPageInput(String(page));
      return;
    }
    setPage(target);
    setPageInput(String(target));
  };

  // Reset pagination, counts & drill on binding/workspace change
  useEffect(() => {
    setPage(1);
    setTotalVersions(0);
    setHasMore(false);
    setCounts({});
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
  }, [workspaceId, bindingKey, connectionName]);

  // Clear counts, reset page, and exit drill if the drilled project is deselected
  useEffect(() => {
    setCounts({});
    setPage(1);
    setDrill((prev) =>
      prev && !effectiveProjects.includes(prev.projectKey) ? null : prev,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveProjectsKey]);

  // Scroll version list back to top when page, pageSize, statusFilter or effective projects change
  useEffect(() => {
    if (l1ScrollRef.current) {
      l1ScrollRef.current.scrollTop = 0;
    }
    l1ScrollTopRef.current = 0;
  }, [page, pageSize, statusFilter, effectiveProjectsKey]);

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
    } else if (singleProjectKey) {
      sub = { projectKey: singleProjectKey, level: 'L1' };
    } else if (effectiveProjects.length > 1) {
      sub = { level: 'L1' };
    }
    onSubContextChange(sub);
  }, [singleProjectKey, effectiveProjects.length, drill, onSubContextChange]);

  // Restore L1 scroll position when returning from L2/L3
  useEffect(() => {
    if (drill === null && l1ScrollRef.current) {
      l1ScrollRef.current.scrollTop = l1ScrollTopRef.current;
    }
  }, [drill]);

  const loadVersions = useCallback(
    async (opts?: { silent?: boolean }) => {
      // C-05: no workspace / no binding / no resolved project -> no query
      const curBinding = bindingRef.current;
      if (
        !workspaceId ||
        !curBinding ||
        effectiveProjects.length === 0 ||
        resolution.kind === 'degraded'
      ) {
        setVersions([]);
        setTotalVersions(0);
        setHasMore(false);
        setCounts({});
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
        let visibleItems: VersionWithProject[] = [];
        let nextTotal = 0;
        let nextHasMore = false;

        if (effectiveProjects.length === 1) {
          const projKey = effectiveProjects[0];
          const res = await listVersions(
            {
              projectKey: projKey,
              status: statusFilter,
              startAt: (page - 1) * pageSize,
              maxResults: pageSize,
              connection: connectionName,
            },
            signal,
          );
          if (!versionsChannelRef.current.isCurrent(seq)) return;
          const nextTotalPages = Math.max(1, Math.ceil(res.total / pageSize));
          if (res.total > 0 && page > nextTotalPages) {
            setTotalVersions(res.total);
            setPage(nextTotalPages);
            return;
          }
          visibleItems = res.items.map((version) => ({ projectKey: projKey, version }));
          nextTotal = res.total;
          nextHasMore = res.hasMore;
        } else {
          // Bounded-concurrency aggregation across multiple selected/bound projects
          const batches: Array<{ projectKey: string; items: ProjectVersion[] }> = new Array(
            effectiveProjects.length,
          );
          let cursor = 0;
          let successCount = 0;
          let firstError: unknown = null;

          const worker = async () => {
            while (cursor < effectiveProjects.length) {
              const idx = cursor++;
              const projKey = effectiveProjects[idx];
              try {
                const res = await listVersions(
                  {
                    projectKey: projKey,
                    status: statusFilter,
                    startAt: 0,
                    maxResults: MULTI_PROJECT_VERSIONS_MAX_PER_PROJECT,
                    connection: connectionName,
                  },
                  signal,
                );
                batches[idx] = { projectKey: projKey, items: res.items };
                successCount++;
              } catch (err) {
                if (err instanceof Error && err.name === 'AbortError') throw err;
                if (firstError === null) firstError = err;
                batches[idx] = { projectKey: projKey, items: [] };
              }
            }
          };

          const workerCount = Math.min(MULTI_PROJECT_VERSIONS_CONCURRENCY, effectiveProjects.length);
          await Promise.all(Array.from({ length: workerCount }, () => worker()));
          if (!versionsChannelRef.current.isCurrent(seq)) return;
          if (successCount === 0 && firstError !== null) {
            throw firstError;
          }

          const merged = mergeMultiProjectVersions(batches.filter(Boolean));
          const sliced = sliceVersionPage(merged, page, pageSize);
          if (sliced.page !== page) {
            setTotalVersions(sliced.total);
            setPage(sliced.page);
            return;
          }
          visibleItems = sliced.items;
          nextTotal = sliced.total;
          nextHasMore = sliced.hasMore;
        }

        setVersions(visibleItems);
        setTotalVersions(nextTotal);
        setHasMore(nextHasMore);
        if (silent) setError(null);
        if (visibleItems.length === 0) {
          return;
        }

        const { seq: countSeq, signal: countSignal } = countsChannelRef.current.begin();
        const result = await fetchVersionCountsBounded(
          visibleItems.map((item) => item.version.id),
          (versionId, sig) => fetchVersionCounts(versionId, connectionName, sig),
          {
            signal: countSignal,
            onItem: (versionId, count) => {
              if (
                versionsChannelRef.current.isCurrent(seq) &&
                countsChannelRef.current.isCurrent(countSeq)
              ) {
                setCounts((prev) => ({ ...prev, [versionId]: count }));
              }
            },
          },
        );
        if (!versionsChannelRef.current.isCurrent(seq) || !countsChannelRef.current.isCurrent(countSeq)) {
          return;
        }
        if (Object.keys(result.counts).length > 0) {
          setCounts((prev) => ({ ...prev, ...result.counts }));
        }
      } catch (err) {
        if (!versionsChannelRef.current.isCurrent(seq)) return;
        if (err instanceof Error && err.name === 'AbortError') return;
        if (!silent) setError(formatClientError(err));
      } finally {
        if (versionsChannelRef.current.isCurrent(seq)) setLoading(false);
      }
    },
    [
      workspaceId,
      bindingKey,
      effectiveProjectsKey,
      resolution.kind,
      statusFilter,
      page,
      pageSize,
      connectionName,
    ],
  );

  useEffect(() => {
    void loadVersions();
  }, [loadVersions]);

  // Silent polling only while L1 is active and visible; paused on L2/L3 or inactive tab
  useEffect(() => {
    if (!isActive || !visible || drill !== null || effectiveProjects.length === 0) return;
    const timer = setInterval(() => {
      void loadVersions({ silent: true });
    }, refreshIntervalMs);
    return () => clearInterval(timer);
  }, [isActive, visible, drill, effectiveProjectsKey, refreshIntervalMs, loadVersions]);

  // Silent background probe when returning to this tab after >= refreshIntervalMs
  useEffect(() => {
    if (probeSignal === lastProbeSignalRef.current) return;
    lastProbeSignalRef.current = probeSignal;
    if (drill === null && effectiveProjects.length > 0) {
      void loadVersions({ silent: true });
    }
  }, [probeSignal, drill, effectiveProjectsKey, loadVersions]);

  // Active-tab second-row refresh: only the active tab's token increments
  useEffect(() => {
    if (tabRefreshSignal === lastTabRefreshSignalRef.current) return;
    lastTabRefreshSignalRef.current = tabRefreshSignal;
    if (drill === null) void loadVersions();
  }, [tabRefreshSignal, drill, loadVersions]);

  // Report L1 loading state (L2 reports its own through IssueListView)
  useEffect(() => {
    onLoadingChange?.(drill === null ? loading : false);
  }, [loading, drill, onLoadingChange]);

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

  // Memoize L2 version scope so parent re-renders never trigger spurious non-silent IssueListView reloads
  const drillScope = useMemo<WorkspaceBinding | null>(
    () => (drill ? { jql: buildVersionIssueJql(drill.projectKey, drill.version.id) } : null),
    [drill?.projectKey, drill?.version.id],
  );

  // Unbound / no workspace (C-05)
  if (!workspaceId || !binding) {
    return (
      <div
        className="jira_emptyState jira_releaseNoProject"
        data-dsh-jira-panel-unbound=""
        data-dsh-jira-panel-no-project=""
      >
        <div className="jira_emptyTitle">
          {!workspaceId ? '当前会话未关联工作区' : `工作区「${workspaceName ?? workspaceId}」尚未绑定 Jira`}
        </div>
        <div className="jira_muted">
          请通过顶栏「修改绑定」指定项目 KEY，或直接在下方完成绑定后查看发布版本。
        </div>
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
      <div
        className="jira_releasesTab jira_releaseDegraded"
        data-dsh-jira-panel-degraded=""
        data-dsh-jira-panel-no-project=""
      >
        <div className="jira_contentStage">
          <div className="jira_releaseScroll">
            <div className="jira_emptyState">
              <div className="jira_emptyTitle">无法从当前 JQL 确定项目</div>
              <div className="jira_muted">
                版本列表需要明确的项目范围，未指定项目时不发起查询。可在顶栏项目下拉框直接选择项目，或通过「修改绑定」/ 下方入口指定项目。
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

  return (
    <div className="jira_releasesTab" data-dsh-jira-panel-releases="">
      {/* L1: version list */}
      <div
        className="jira_releaseL1"
        style={{ display: drill === null ? 'flex' : 'none' }}
        aria-hidden={drill !== null || undefined}
      >
        <div className="jira_releaseFilterBar" data-dsh-jira-panel-release-filters="">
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
                onClick={() => {
                  setStatusFilter(item.value);
                  setPage(1);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="jira_contentStage">
          <div
            className="jira_releaseScroll"
            ref={l1ScrollRef}
            onScroll={(e) => {
              l1ScrollTopRef.current = e.currentTarget.scrollTop;
            }}
          >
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
                {versions.map((item) => {
                  const { projectKey: itemProjectKey, version } = item;
                  const c = counts[version.id];
                  const resolved = c?.issuesResolvedCount ?? 0;
                  const unresolved = c?.issuesUnresolvedCount ?? 0;
                  const total = resolved + unresolved;
                  const pct = total > 0 ? Math.round((resolved / total) * 100) : 0;
                  return (
                    <div
                      key={`${itemProjectKey}-${version.id}`}
                      role="button"
                      tabIndex={0}
                      className="jira_versionCard"
                      onClick={() => {
                        l1ScrollTopRef.current = l1ScrollRef.current?.scrollTop ?? 0;
                        setDrill({ projectKey: itemProjectKey, version, detailKey: null });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          l1ScrollTopRef.current = l1ScrollRef.current?.scrollTop ?? 0;
                          setDrill({ projectKey: itemProjectKey, version, detailKey: null });
                        }
                      }}
                    >
                      <div className="jira_versionCardTop">
                        {isMultiProject && (
                          <span
                            className="jira_badge jira_badgeProjectKey"
                            data-dsh-jira-panel-version-project=""
                          >
                            {itemProjectKey}
                          </span>
                        )}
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
                      {c && (
                        <div className="jira_versionCounts">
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
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {loading && (
            <JiraPanelLoadingOverlay
              label={versions.length > 0 ? '正在刷新版本…' : '正在加载版本…'}
              offsetBottom
            />
          )}
        </div>

        {/* Floating bottom pagination bar matching IssueListView */}
        <div className="jira_floatingPagination" data-dsh-jira-panel-release-pagination="">
          <span className="jira_muted jira_pageTotal">共 {totalVersions} 条</span>
          <div className="jira_paginationControls">
            <JiraSelect
              ariaLabel="每页显示条数"
              value={String(pageSize)}
              options={VERSION_PAGE_SIZE_SELECT_OPTIONS}
              compact
              placement="top"
              onChange={(val) => {
                setPageSize(Number(val));
                setPage(1);
              }}
            />
            <JiraTooltip content="首页" side="top">
              <button
                type="button"
                className="jira_iconBtn"
                aria-label="首页"
                disabled={page <= 1 || loading}
                onClick={() => setPage(1)}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M6 6v12M18 18l-6-6 6-6"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </JiraTooltip>
            <JiraTooltip content="上一页" side="top">
              <button
                type="button"
                className="jira_iconBtn"
                aria-label="上一页"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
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
            <div className="jira_pageJumpGroup">
              <JiraTooltip
                content={totalPages > 1 ? '输入页码按回车跳转' : null}
                side="top"
              >
                <input
                  type="text"
                  inputMode="numeric"
                  className="jira_pageJumpInput jira_mono"
                  aria-label="跳转页码"
                  value={pageInput}
                  disabled={totalPages <= 1 || loading}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setPageInput(e.target.value.replace(/[^\d]/g, ''))}
                  onBlur={commitPageJump}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      commitPageJump();
                      e.currentTarget.blur();
                    } else if (e.key === 'Escape') {
                      setPageInput(String(page));
                      e.currentTarget.blur();
                    }
                  }}
                />
              </JiraTooltip>
              <span className="jira_muted jira_mono jira_pageTotalSep">/ {totalPages}</span>
            </div>
            <JiraTooltip content="下一页" side="top">
              <button
                type="button"
                className="jira_iconBtn"
                aria-label="下一页"
                disabled={!hasMore || page >= totalPages || loading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M9 18l6-6-6-6"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </JiraTooltip>
            <JiraTooltip content="尾页" side="top">
              <button
                type="button"
                className="jira_iconBtn"
                aria-label="尾页"
                disabled={page >= totalPages || loading}
                onClick={() => setPage(totalPages)}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M18 6v12M6 18l6-6-6-6"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </JiraTooltip>
          </div>
        </div>
      </div>

      {/* L2: version-scoped Issue list (keeps IssueListView mounted for L3 detail + return state) */}
      {drill !== null && drillScope !== null && (
        <div className="jira_releaseL2" data-dsh-jira-panel-version-detail="">
          <IssueListView
            queryCtx={queryCtx}
            scope={drillScope}
            initialFilterCollapsed
            showRefreshButton
            statusesProjectKey={drill.projectKey}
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
