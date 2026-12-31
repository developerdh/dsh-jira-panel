import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from 'react';
import {
  fetchComments,
  fetchIssue,
  fetchWorklogs,
  formatClientError,
  listIssueTypes,
  listProjects,
  listStatuses,
  searchIssues,
  type CommentDto,
  type IssueDto,
  type IssueTypeDto,
  type PageDto,
  type StatusDto,
  type WorklogDto,
  type WorkspaceBinding,
} from '../api.js';
import {
  composeFilteredScope,
  DEFAULT_ISSUE_FILTER,
  hasActiveFilter,
  STATUS_FILTER_OPEN,
  type AssigneeFilterOption,
  type IssueListFilter,
} from '../filterJql.js';
import {
  extractFixVersions,
  formatFixVersionBadge,
  formatDateTime,
  issueTypeBadgeClass,
  priorityBadgeClass,
  statusBadgeClass,
} from '../formatters.js';
import {
  CopyIconButton,
  JiraMultiSelect,
  JiraPanelLoadingOverlay,
  JiraSelect,
  JiraTooltip,
  type JiraSelectOption,
} from '../ui/primitives.js';
import { buildIssueBrowseUrl, IssueDetailView } from './issueDetailView.js';
import { createRequestChannel } from './requestGuard.js';
import { SendToChatButton } from './sendToChatButton.js';
import type { PanelQueryContext } from './tabs.js';

export const PAGE_SIZE_OPTIONS = [10, 20, 30, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 30;

const ASSIGNEE_OPTIONS: readonly JiraSelectOption[] = [
  { value: 'me', label: '指派给我' },
  { value: 'reported', label: '我报告的' },
  { value: 'unassigned', label: '未指派' },
];

const EXCLUSIVE_STATUS_VALUES: readonly string[] = [STATUS_FILTER_OPEN];

const PAGE_SIZE_SELECT_OPTIONS: readonly JiraSelectOption[] = PAGE_SIZE_OPTIONS.map((size) => ({
  value: String(size),
  label: `${size} 条/页`,
}));

export function countActiveFilters(filter: IssueListFilter): number {
  return (
    (filter.keyword.trim() ? 1 : 0) +
    filter.statuses.length +
    filter.issueTypes.length +
    filter.assignees.length
  );
}

export function parseTargetPage(raw: string, totalPages: number): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const num = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(num)) return null;
  return Math.max(1, Math.min(Math.max(1, totalPages), num));
}

export interface IssueListViewHeaderArgs {
  filterToggle: ReactNode;
  refreshButton: ReactNode;
  activeFilterCount: number;
  listLoading: boolean;
}

export interface IssueListViewProps {
  queryCtx: PanelQueryContext;
  /** Base JQL/project scope for this list; fixed filters are appended server-side. */
  scope: WorkspaceBinding;
  /** Optional custom header (e.g. Releases L2 with icon-only back + version meta). */
  renderHeader?: (args: IssueListViewHeaderArgs) => ReactNode;
  initialFilterCollapsed?: boolean;
  showFilterToggle?: boolean;
  showRefreshButton?: boolean;
  /** Initial filter applied on mount and workspace/binding/scope resets (defaults to all). */
  initialFilter?: IssueListFilter;
  /** When true, lifts the filter toggle button to Row 2 TabBar (left of refresh) instead of rendering inside content. */
  liftFilterToggleToTabBar?: boolean;
  /** When true, changing `scope` within the same workspace/binding keeps local filters intact while resetting to page 1. */
  preserveFilterOnScopeChange?: boolean;
  statusesProjectKey?: string;
  emptyText?: string;
  showFixVersions?: boolean;
  dataAttr?: string;
  onDetailKeyChange?: (issueKey: string | null) => void;
}

/**
 * Shared read-only Issue list view (filter bar, fixVersions badge, pagination, detail drill-down).
 * Used by the Issues tab and by the Releases tab L2 version-scoped list.
 */
export function IssueListView(props: IssueListViewProps) {
  const {
    queryCtx,
    scope,
    renderHeader,
    initialFilter = DEFAULT_ISSUE_FILTER,
    initialFilterCollapsed = false,
    showFilterToggle = true,
    showRefreshButton = false,
    liftFilterToggleToTabBar = false,
    preserveFilterOnScopeChange = false,
    statusesProjectKey,
    emptyText,
    showFixVersions = true,
    dataAttr,
    onDetailKeyChange,
  } = props;

  const {
    ctx,
    workspaceId,
    sessionId,
    binding,
    connectionName,
    connectionBaseUrl,
    visible,
    isActive = visible,
    refreshIntervalMs,
    refreshSignal,
    tabRefreshSignal = 0,
    probeSignal = 0,
    onLoadingChange,
    onFilterToggleStateChange,
  } = queryCtx;

  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [statuses, setStatuses] = useState<StatusDto[]>([]);
  const [issueTypes, setIssueTypes] = useState<IssueTypeDto[]>([]);
  const [keywordInput, setKeywordInput] = useState('');
  const [filter, setFilter] = useState<IssueListFilter>(initialFilter);
  const [filterCollapsed, setFilterCollapsed] = useState(initialFilterCollapsed);

  const [listData, setListData] = useState<PageDto<IssueDto> | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [listDirty, setListDirty] = useState(false);

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [detailIssue, setDetailIssue] = useState<IssueDto | null>(null);
  const [detailComments, setDetailComments] = useState<CommentDto[]>([]);
  const [detailWorklogs, setDetailWorklogs] = useState<WorklogDto[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  const listChannelRef = useRef(createRequestChannel());
  const detailChannelRef = useRef(createRequestChannel());
  const lastRefreshSignalRef = useRef(refreshSignal);
  const lastTabRefreshSignalRef = useRef(tabRefreshSignal);
  const lastProbeSignalRef = useRef(probeSignal);

  // Scroll-aware filter collapse refs (anti-jitter cooldown + focus guard)
  const lastScrollTopRef = useRef(0);
  const scrollAccumRef = useRef(0);
  const ignoreScrollUntilRef = useRef(0);
  const searchFocusedRef = useRef(false);

  const bindingKey = useMemo(() => (binding ? JSON.stringify(binding) : ''), [binding]);
  const scopeKey = useMemo(() => JSON.stringify(scope), [scope]);
  const bindingRef = useRef(binding);
  bindingRef.current = binding;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;

  // Fetch filter dropdown metadata (statuses + issue types) for current scope
  useEffect(() => {
    if (!workspaceId || !binding) {
      setStatuses([]);
      setIssueTypes([]);
      return;
    }
    let active = true;
    const ctrl = new AbortController();
    const projKey = statusesProjectKey ?? binding.projectKey;
    Promise.all([
      listStatuses(projKey, connectionName, ctrl.signal).catch(() => [] as StatusDto[]),
      listIssueTypes(connectionName, ctrl.signal).catch(() => [] as IssueTypeDto[]),
    ]).then(([stList, typeList]) => {
      if (!active) return;
      setStatuses(stList);
      setIssueTypes(typeList);
    });
    return () => {
      active = false;
      ctrl.abort();
    };
  }, [workspaceId, connectionName, bindingKey, statusesProjectKey, Boolean(binding)]);

  // Debounce keyword input into filter.keyword
  useEffect(() => {
    const trimmed = keywordInput.trim();
    if (trimmed === filter.keyword) return;
    const timer = setTimeout(() => {
      setPage(1);
      setFilter((prev) => (prev.keyword === trimmed ? prev : { ...prev, keyword: trimmed }));
    }, 350);
    return () => clearTimeout(timer);
  }, [keywordInput, filter.keyword]);

  // Full reset when workspace or binding changes
  useEffect(() => {
    listChannelRef.current.abort();
    detailChannelRef.current.abort();
    setListLoading(false);
    setDetailLoading(false);
    setPage(1);
    setKeywordInput('');
    setFilter(initialFilter);
    setFilterCollapsed(initialFilterCollapsed);
    lastScrollTopRef.current = 0;
    scrollAccumRef.current = 0;
    setSelectedKey(null);
    onDetailKeyChange?.(null);
    setDetailIssue(null);
    setDetailComments([]);
    setDetailWorklogs([]);
    setDetailError(null);
    setListDirty(false);
    if (!workspaceId || !binding) {
      setListData(null);
      setListError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, bindingKey, initialFilterCollapsed]);

  // Scope-only change (e.g. top-bar project filter or Releases L2 version switch)
  const prevScopeKeyRef = useRef(scopeKey);
  useEffect(() => {
    if (prevScopeKeyRef.current === scopeKey) return;
    prevScopeKeyRef.current = scopeKey;
    listChannelRef.current.abort();
    detailChannelRef.current.abort();
    setListLoading(false);
    setDetailLoading(false);
    setPage(1);
    lastScrollTopRef.current = 0;
    scrollAccumRef.current = 0;
    setSelectedKey(null);
    onDetailKeyChange?.(null);
    setDetailIssue(null);
    setDetailComments([]);
    setDetailWorklogs([]);
    setDetailError(null);
    setListDirty(false);
    if (!preserveFilterOnScopeChange) {
      setKeywordInput('');
      setFilter(initialFilter);
      setFilterCollapsed(initialFilterCollapsed);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey, preserveFilterOnScopeChange]);

  const filterKey = useMemo(() => JSON.stringify(filter), [filter]);
  const filterActive = useMemo(() => hasActiveFilter(filter), [filter]);
  const activeFilterCount = useMemo(() => countActiveFilters(filter), [filter]);

  // Group statuses by display name while collecting all matching IDs (avoids Jira DC i18n name 400s)
  const statusOptions = useMemo<JiraSelectOption[]>(() => {
    const byName = new Map<string, string[]>();
    for (const st of statuses) {
      if (!st.name) continue;
      const list = byName.get(st.name) ?? [];
      const val = st.id?.trim() || st.name;
      if (!list.includes(val)) list.push(val);
      byName.set(st.name, list);
    }
    return [
      { value: STATUS_FILTER_OPEN, label: '未完成' },
      ...Array.from(byName.entries()).map(([name, ids]) => ({
        value: ids.join(','),
        label: name,
      })),
    ];
  }, [statuses]);

  const issueTypeOptions = useMemo<JiraSelectOption[]>(() => {
    const byName = new Map<string, string[]>();
    for (const it of issueTypes) {
      if (!it.name) continue;
      const list = byName.get(it.name) ?? [];
      const val = it.id?.trim() || it.name;
      if (!list.includes(val)) list.push(val);
      byName.set(it.name, list);
    }
    return Array.from(byName.entries()).map(([name, ids]) => ({
      value: ids.join(','),
      label: name,
    }));
  }, [issueTypes]);

  const loadList = useCallback(
    async (
      targetPage: number,
      targetPageSize: number,
      targetFilter: IssueListFilter,
      opts?: { silent?: boolean },
    ) => {
      // C-05: Unbound workspace MUST NOT query Jira
      const curBinding = bindingRef.current;
      const curScope = scopeRef.current;
      if (!workspaceId || !curBinding) {
        setListData(null);
        setListLoading(false);
        setListError(null);
        return;
      }

      const silent = opts?.silent === true;
      const { seq, signal } = listChannelRef.current.begin();
      if (!silent) {
        setListLoading(true);
        setListError(null);
      }
      try {
        const effectiveScope = composeFilteredScope(curScope, targetFilter);
        const res = await searchIssues(
          {
            scope: effectiveScope,
            startAt: (targetPage - 1) * targetPageSize,
            maxResults: targetPageSize,
            ...(showFixVersions ? { fields: ['fixVersions'] } : {}),
            ...(connectionName ? { connection: connectionName } : {}),
          },
          signal,
        );
        if (!listChannelRef.current.isCurrent(seq)) return;
        setListData(res);
        setListDirty(false);
        if (silent) setListError(null);
      } catch (err) {
        if (!listChannelRef.current.isCurrent(seq)) return;
        if (err instanceof Error && err.name === 'AbortError') return;
        if (!silent) {
          setListError(formatClientError(err));
        }
      } finally {
        if (listChannelRef.current.isCurrent(seq)) {
          setListLoading(false);
        }
      }
    },
    [workspaceId, bindingKey, scopeKey, showFixVersions, connectionName],
  );

  const loadDetail = useCallback(
    async (issueKey: string, opts?: { silent?: boolean }) => {
      const silent = opts?.silent === true;
      const { seq, signal } = detailChannelRef.current.begin();
      if (!silent) {
        setDetailLoading(true);
        setDetailError(null);
      }
      try {
        const [issue, comments, worklogs] = await Promise.all([
          fetchIssue(issueKey, connectionName, signal),
          fetchComments(issueKey, connectionName, signal),
          fetchWorklogs(issueKey, connectionName, signal).catch(() => [] as WorklogDto[]),
        ]);
        if (!detailChannelRef.current.isCurrent(seq)) return;
        setDetailIssue(issue);
        setDetailComments(comments);
        setDetailWorklogs(worklogs);
        if (silent) setDetailError(null);
      } catch (err) {
        if (!detailChannelRef.current.isCurrent(seq)) return;
        if (err instanceof Error && err.name === 'AbortError') return;
        if (!silent) {
          setDetailError(formatClientError(err));
        }
      } finally {
        if (detailChannelRef.current.isCurrent(seq)) {
          setDetailLoading(false);
        }
      }
    },
    [connectionName],
  );

  useEffect(() => {
    setPageInput(String(page));
  }, [page]);

  useEffect(() => {
    if (!workspaceId || !bindingKey) return;
    void loadList(page, pageSize, filter);
  }, [workspaceId, bindingKey, page, pageSize, filterKey, loadList]);

  // Periodic auto-polling ONLY when this tab is active, in list view, and no user load is active
  useEffect(() => {
    if (!isActive || !visible || !workspaceId || !binding || selectedKey !== null || listLoading) return;
    const timer = setInterval(() => {
      void loadList(page, pageSize, filter, { silent: true });
    }, refreshIntervalMs);
    return () => clearInterval(timer);
  }, [
    isActive,
    visible,
    workspaceId,
    binding,
    selectedKey,
    listLoading,
    refreshIntervalMs,
    page,
    pageSize,
    filterKey,
    loadList,
  ]);

  // Silent background probe when returning to an inactive tab after >= refreshIntervalMs
  useEffect(() => {
    if (probeSignal === lastProbeSignalRef.current) return;
    lastProbeSignalRef.current = probeSignal;
    if (!workspaceId || !binding) return;
    if (selectedKey !== null) {
      void loadDetail(selectedKey, { silent: true });
      setListDirty(true);
    } else {
      void loadList(page, pageSize, filter, { silent: true });
    }
  }, [probeSignal, selectedKey, workspaceId, binding, page, pageSize, filterKey, loadList, loadDetail]);

  // Automatic refresh on AI write/bind success or settings close (silent when data already visible)
  useEffect(() => {
    if (refreshSignal === lastRefreshSignalRef.current) return;
    lastRefreshSignalRef.current = refreshSignal;

    if (selectedKey !== null) {
      setListDirty(true);
      void loadDetail(selectedKey, { silent: true });
    } else if (workspaceId && binding) {
      void loadList(page, pageSize, filter, { silent: true });
    }
  }, [refreshSignal, selectedKey, workspaceId, binding, page, pageSize, filterKey, loadDetail, loadList]);

  // Active-tab second-row refresh: only this tab's token changes, and loading is shown
  useEffect(() => {
    if (tabRefreshSignal === lastTabRefreshSignalRef.current) return;
    lastTabRefreshSignalRef.current = tabRefreshSignal;

    if (selectedKey !== null) {
      setListDirty(true);
      void loadDetail(selectedKey);
    } else if (workspaceId && binding) {
      void loadList(page, pageSize, filter);
    }
  }, [tabRefreshSignal, selectedKey, workspaceId, binding, page, pageSize, filterKey, loadDetail, loadList]);

  // Report loading state to the panel host's second-row refresh button
  useEffect(() => {
    onLoadingChange?.(listLoading || detailLoading);
  }, [listLoading, detailLoading, onLoadingChange]);

  const handleListScroll = (e: UIEvent<HTMLDivElement>) => {
    const scrollTop = e.currentTarget.scrollTop;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now < ignoreScrollUntilRef.current) {
      lastScrollTopRef.current = scrollTop;
      return;
    }

    const delta = scrollTop - lastScrollTopRef.current;
    lastScrollTopRef.current = scrollTop;

    if (scrollTop <= 16) {
      scrollAccumRef.current = 0;
      if (filterCollapsed) {
        ignoreScrollUntilRef.current = now + 260;
        setFilterCollapsed(false);
      }
      return;
    }

    if ((delta > 0 && scrollAccumRef.current < 0) || (delta < 0 && scrollAccumRef.current > 0)) {
      scrollAccumRef.current = 0;
    }
    scrollAccumRef.current += delta;

    if (
      !filterCollapsed &&
      !searchFocusedRef.current &&
      scrollTop > 48 &&
      scrollAccumRef.current >= 24
    ) {
      scrollAccumRef.current = 0;
      ignoreScrollUntilRef.current = now + 260;
      setFilterCollapsed(true);
      return;
    }

    if (filterCollapsed && scrollAccumRef.current <= -28) {
      scrollAccumRef.current = 0;
      ignoreScrollUntilRef.current = now + 260;
      setFilterCollapsed(false);
    }
  };

  const handleToggleFilterManual = () => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    ignoreScrollUntilRef.current = now + 260;
    scrollAccumRef.current = 0;
    setFilterCollapsed((v) => !v);
  };

  const toggleFilterRef = useRef(handleToggleFilterManual);
  toggleFilterRef.current = handleToggleFilterManual;
  const stableToggleFilter = useCallback(() => {
    toggleFilterRef.current();
  }, []);

  // Publish filter toggle control into Row 2 TabBar (left of refresh) when lifted
  useEffect(() => {
    if (!liftFilterToggleToTabBar || !onFilterToggleStateChange) return;
    if (!workspaceId || !bindingKey || selectedKey !== null) {
      onFilterToggleStateChange(null);
      return;
    }
    onFilterToggleStateChange({
      collapsed: filterCollapsed,
      activeCount: activeFilterCount,
      onToggle: stableToggleFilter,
    });
  }, [
    liftFilterToggleToTabBar,
    onFilterToggleStateChange,
    workspaceId,
    bindingKey,
    selectedKey,
    filterCollapsed,
    activeFilterCount,
    stableToggleFilter,
  ]);

  useEffect(
    () => () => {
      if (liftFilterToggleToTabBar) {
        onFilterToggleStateChange?.(null);
      }
    },
    [liftFilterToggleToTabBar, onFilterToggleStateChange],
  );

  const handleOpenDetail = (key: string) => {
    setSelectedKey(key);
    onDetailKeyChange?.(key);
    void loadDetail(key);
  };

  const handleBackToList = () => {
    detailChannelRef.current.abort();
    setSelectedKey(null);
    onDetailKeyChange?.(null);
    if (listDirty && workspaceId && binding) {
      void loadList(page, pageSize, filter);
    }
  };

  const handleResetFilters = () => {
    setKeywordInput('');
    setFilter(DEFAULT_ISSUE_FILTER);
    setPage(1);
  };

  const filterToggleTip = filterCollapsed
    ? activeFilterCount > 0
      ? `展开筛选（已选 ${activeFilterCount} 项）`
      : '展开筛选'
    : '收起筛选';

  const filterToggleButton = (
    <JiraTooltip content={filterToggleTip} side="bottom">
      <button
        type="button"
        className={
          !filterCollapsed || activeFilterCount > 0
            ? 'jira_iconBtn jira_filterToggleBtn jira_iconBtnActive'
            : 'jira_iconBtn jira_filterToggleBtn'
        }
        aria-label={filterToggleTip}
        aria-expanded={!filterCollapsed}
        onClick={handleToggleFilterManual}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M3 5h18l-7 8v5l-4 2v-7L3 5z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
        </svg>
        {filterCollapsed && activeFilterCount > 0 && (
          <span className="jira_filterCountBadge" aria-hidden="true">
            {activeFilterCount}
          </span>
        )}
      </button>
    </JiraTooltip>
  );

  const refreshButton = (
    <JiraTooltip content={listLoading ? '正在刷新…' : '刷新列表'} side="bottom">
      <button
        type="button"
        className={listLoading ? 'jira_iconBtn jira_iconBtnBusy' : 'jira_iconBtn'}
        aria-label="刷新列表"
        disabled={listLoading}
        onClick={() => void loadList(page, pageSize, filter)}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          className={listLoading ? 'jira_spin' : undefined}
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
  );

  // Detail view
  if (selectedKey !== null) {
    if (detailIssue) {
      return (
        <IssueDetailView
          ctx={ctx}
          connectionName={connectionName}
          issue={detailIssue}
          comments={detailComments}
          worklogs={detailWorklogs}
          loading={detailLoading}
          error={detailError}
          baseUrl={connectionBaseUrl}
          onBack={handleBackToList}
          onRefresh={() => {
            setListDirty(true);
            void loadDetail(selectedKey);
          }}
        />
      );
    }
    return (
      <div className="jira_detail" data-dsh-jira-panel-detail="">
        <div className="jira_detailStickyHead">
          <div className="jira_detailToolbar">
            <div className="jira_detailKeyRow">
              <JiraTooltip content="返回列表" side="bottom">
                <button
                  type="button"
                  className="jira_iconBtn"
                  aria-label="返回列表"
                  onClick={handleBackToList}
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
              <span className="jira_issueKey">{selectedKey}</span>
            </div>
          </div>
        </div>
        <div className="jira_contentStage">
          <div className="jira_detailBody">
            {detailError && (
              <div className="jira_errorBanner">
                <span>{detailError}</span>
                <button
                  type="button"
                  className="jira_pillBtn"
                  onClick={() => void loadDetail(selectedKey)}
                >
                  重试
                </button>
              </div>
            )}
          </div>
          {detailLoading && <JiraPanelLoadingOverlay label={`正在加载 ${selectedKey}…`} />}
        </div>
      </div>
    );
  }

  const items = listData?.items ?? [];
  const total = listData?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const commitPageJump = () => {
    const parsed = parseTargetPage(pageInput, totalPages);
    if (parsed === null) {
      setPageInput(String(page));
      return;
    }
    setPageInput(String(parsed));
    if (parsed !== page) {
      setPage(parsed);
    }
  };

  return (
    <div
      className="jira_issuesTab"
      {...(dataAttr ? { [dataAttr]: '' } : {})}
      data-dsh-jira-panel-issues-list=""
    >
      {renderHeader
        ? renderHeader({
            filterToggle: filterToggleButton,
            refreshButton: showRefreshButton ? refreshButton : null,
            activeFilterCount,
            listLoading,
          })
        : (!liftFilterToggleToTabBar && showFilterToggle) || showRefreshButton
          ? (
            <div className="jira_bindingHeaderActions" data-dsh-jira-panel-list-actions="">
              {!liftFilterToggleToTabBar && showFilterToggle ? filterToggleButton : null}
              {showRefreshButton ? refreshButton : null}
            </div>
          )
          : null}

      {/* Scroll-collapsible filter bar (Issues expanded, Releases L2 collapsed by default) */}
      <div
        className="jira_filterCollapseWrap"
        data-collapsed={filterCollapsed || undefined}
        data-dsh-jira-panel-filters=""
      >
        <div className="jira_filterCollapseInner">
          <div className="jira_filterBar">
            <div className="jira_searchBox">
              <svg
                className="jira_searchIcon"
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="1.8" />
                <path
                  d="M20 20l-3.5-3.5"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
              <input
                type="text"
                className="jira_searchInput"
                placeholder="搜索标题、描述或 Issue Key…"
                aria-label="搜索 Issue"
                value={keywordInput}
                onFocus={() => {
                  searchFocusedRef.current = true;
                }}
                onBlur={() => {
                  searchFocusedRef.current = false;
                }}
                onChange={(e) => setKeywordInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const trimmed = keywordInput.trim();
                    setPage(1);
                    setFilter((prev) =>
                      prev.keyword === trimmed ? prev : { ...prev, keyword: trimmed },
                    );
                  }
                }}
              />
              {keywordInput && (
                <JiraTooltip content="清空搜索" side="bottom">
                  <button
                    type="button"
                    className="jira_searchClearBtn"
                    aria-label="清空搜索"
                    onClick={() => {
                      setKeywordInput('');
                      setPage(1);
                      setFilter((prev) => (prev.keyword ? { ...prev, keyword: '' } : prev));
                    }}
                  >
                    ×
                  </button>
                </JiraTooltip>
              )}
            </div>

            <div className="jira_filterRow">
              <JiraMultiSelect
                ariaLabel="按状态筛选"
                placeholder="全部状态"
                values={filter.statuses}
                options={statusOptions}
                exclusiveValues={EXCLUSIVE_STATUS_VALUES}
                onChange={(next) => {
                  setPage(1);
                  setFilter((prev) => ({ ...prev, statuses: next }));
                }}
              />

              <JiraMultiSelect
                ariaLabel="按类型筛选"
                placeholder="全部类型"
                values={filter.issueTypes}
                options={issueTypeOptions}
                onChange={(next) => {
                  setPage(1);
                  setFilter((prev) => ({ ...prev, issueTypes: next }));
                }}
              />

              <JiraMultiSelect
                ariaLabel="按人员筛选"
                placeholder="全部人员"
                values={filter.assignees}
                options={ASSIGNEE_OPTIONS}
                onChange={(next) => {
                  setPage(1);
                  setFilter((prev) => ({
                    ...prev,
                    assignees: next as AssigneeFilterOption[],
                  }));
                }}
              />

              {filterActive && (
                <JiraTooltip content="重置全部筛选条件" side="bottom">
                  <button
                    type="button"
                    className="jira_filterResetBtn"
                    onClick={handleResetFilters}
                  >
                    重置
                  </button>
                </JiraTooltip>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Scrollable list area wrapped in panel-scoped stage for centered loading overlay */}
      <div className="jira_contentStage">
        <div className="jira_issueListScroll" onScroll={handleListScroll}>
          {listError && (
            <div className="jira_errorBanner">
              <span>{listError}</span>
              <button
                type="button"
                className="jira_pillBtn"
                onClick={() => void loadList(page, pageSize, filter)}
              >
                重试
              </button>
            </div>
          )}

          {!listLoading && items.length === 0 && !listError ? (
            <div className="jira_emptyState">
              <div>
                {emptyText ??
                  (filterActive
                    ? '没有符合当前筛选条件的 Issue。'
                    : '当前绑定范围内没有 Issue 记录。')}
              </div>
              {filterActive && (
                <div>
                  <button type="button" className="jira_pillBtn" onClick={handleResetFilters}>
                    清空筛选
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="jira_issueList">
              {items.map((issue) => {
                const browseUrl = buildIssueBrowseUrl(connectionBaseUrl, issue.key);
                const fixVersionBadge = showFixVersions
                  ? formatFixVersionBadge(extractFixVersions(issue))
                  : null;
                return (
                  <div
                    key={issue.key}
                    role="button"
                    tabIndex={0}
                    className="jira_issueRow"
                    onClick={() => handleOpenDetail(issue.key)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleOpenDetail(issue.key);
                      }
                    }}
                  >
                    <div className="jira_issueRowTop">
                      <span className="jira_issueKey">{issue.key}</span>
                      <JiraTooltip content={issue.summary} className="jira_tooltipAnchorFlex">
                        <span className="jira_issueSummary">{issue.summary}</span>
                      </JiraTooltip>
                      <div className="jira_rowQuickActions">
                        <SendToChatButton
                          ctx={ctx}
                          issue={issue}
                          connectionName={connectionName}
                          size="sm"
                          side="top"
                        />
                        <CopyIconButton
                          text={issue.key}
                          label="复制编号"
                          copiedLabel="已复制编号"
                          variant="key"
                          size="sm"
                          stopPropagation
                        />
                        {browseUrl && (
                          <CopyIconButton
                            text={browseUrl}
                            label="复制 Issue 链接"
                            copiedLabel="已复制链接"
                            variant="link"
                            size="sm"
                            stopPropagation
                          />
                        )}
                      </div>
                    </div>
                    <div className="jira_issueRowBottom">
                      <div className="jira_badgeGroup">
                        <JiraTooltip content={`状态：${issue.status.name}`}>
                          <span className={statusBadgeClass(issue.status.statusCategory)}>
                            {issue.status.name}
                          </span>
                        </JiraTooltip>
                        <JiraTooltip content={`类型：${issue.issueType.name}`}>
                          <span className={issueTypeBadgeClass(issue.issueType.name)}>
                            {issue.issueType.name}
                          </span>
                        </JiraTooltip>
                        {issue.priority && (
                          <JiraTooltip content={`优先级：${issue.priority.name}`}>
                            <span className={priorityBadgeClass(issue.priority.name)}>
                              {issue.priority.name}
                            </span>
                          </JiraTooltip>
                        )}
                        {fixVersionBadge && (
                          <JiraTooltip content={fixVersionBadge.tooltip}>
                            <span className="jira_badge jira_badgeFixVersion">
                              {fixVersionBadge.label}
                            </span>
                          </JiraTooltip>
                        )}
                      </div>
                      <div className="jira_issueRowRight">
                        <JiraTooltip
                          content={`经办人：${issue.assignee?.displayName ?? '未指派'}`}
                          className="jira_tooltipAnchorTrunc"
                        >
                          <span className="jira_assigneeText">
                            {issue.assignee?.displayName ?? '未指派'}
                          </span>
                        </JiraTooltip>
                        <span className="jira_timeText jira_mono">
                          {formatDateTime(issue.updated)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {listLoading && (
          <JiraPanelLoadingOverlay
            label={items.length > 0 ? '正在刷新列表…' : '正在加载列表…'}
            offsetBottom
          />
        )}
      </div>

      {/* Floating bottom pagination bar with First/Prev/Jump/Next/Last controls */}
      <div className="jira_floatingPagination" data-dsh-jira-panel-pagination="">
        <span className="jira_muted jira_pageTotal">共 {total} 条</span>
        <div className="jira_paginationControls">
          <JiraSelect
            ariaLabel="每页显示条数"
            value={String(pageSize)}
            options={PAGE_SIZE_SELECT_OPTIONS}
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
              disabled={page <= 1 || listLoading}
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
              disabled={page <= 1 || listLoading}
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
                disabled={totalPages <= 1 || listLoading}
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
              disabled={!listData?.hasMore || page >= totalPages || listLoading}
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
              disabled={page >= totalPages || listLoading}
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
  );
}
