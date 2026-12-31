import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchActivity,
  fetchComments,
  fetchIssue,
  fetchMyself,
  fetchWorklogs,
  formatClientError,
  type ActivityEvent,
  type ActivityPage,
  type CommentDto,
  type IssueDto,
  type UserDto,
  type WorklogDto,
} from '../api.js';
import { applyProjectFilterToScope } from '../filterJql.js';
import { formatDateTime } from '../formatters.js';
import {
  JiraPanelLoadingOverlay,
  JiraTooltip,
} from '../ui/primitives.js';
import { IssueDetailView } from './issueDetailView.js';
import {
  ACTIVITY_FILTER_PILLS,
  activityAvatarColor,
  activityChangeTone,
  activityDateGroupLabel,
  activityEventCategory,
  computeUnseenActivityIds,
  countActivityByFilter,
  createActivityBufferState,
  formatActivityActionText,
  formatActivityDateHeader,
  formatActivityRelativeTime,
  matchesActivityFilter,
  mergeActivityBatch,
  mergeActivityTopEvents,
  shouldAutoAdvance,
  translateActivityFieldName,
  type ActivityBufferState,
  type ActivityFilterPill,
} from './activityEngine.js';
import { computeScrollButtonVisibility } from './activityScroll.js';
import { createRequestChannel } from './requestGuard.js';
import { resolveBindingProjectKey, type PanelQueryContext } from './tabs.js';
import type { TabSubContext } from './tabKeepAlive.js';

const ACTIVITY_FETCH_OPTS = { maxIssues: 15 } as const;

export function ActivityTab(props: { queryCtx: PanelQueryContext }) {
  const { queryCtx } = props;
  const {
    ctx,
    workspaceId,
    workspaceName,
    sessionId,
    binding,
    selectedProjectKeys,
    connectionName,
    connectionBaseUrl,
    visible,
    isActive = visible,
    refreshIntervalMs,
    probeSignal = 0,
    onSubContextChange,
    onLoadingChange,
  } = queryCtx;

  const effectiveScope = useMemo(
    () => (binding ? (applyProjectFilterToScope(binding, selectedProjectKeys ?? []) ?? binding) : null),
    [binding, selectedProjectKeys],
  );
  const effectiveScopeKey = useMemo(
    () => (effectiveScope ? JSON.stringify(effectiveScope) : ''),
    [effectiveScope],
  );
  const projectKey = useMemo(() => {
    const selected = selectedProjectKeys ?? [];
    if (selected.length === 1) return selected[0];
    if (selected.length > 1) return undefined;
    return resolveBindingProjectKey(binding);
  }, [binding, selectedProjectKeys]);

  const [buffer, setBuffer] = useState<ActivityBufferState>(createActivityBufferState);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingNewCount, setPendingNewCount] = useState(0);
  const [pill, setPill] = useState<ActivityFilterPill>('all');
  const [expandedQuotes, setExpandedQuotes] = useState<ReadonlySet<string>>(() => new Set());
  const [myself, setMyself] = useState<UserDto | null>(null);
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const [detailIssue, setDetailIssue] = useState<IssueDto | null>(null);
  const [detailComments, setDetailComments] = useState<CommentDto[]>([]);
  const [detailWorklogs, setDetailWorklogs] = useState<WorklogDto[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [scrollButtons, setScrollButtons] = useState({ showTop: false, showBottom: false });

  const visibleEvents = useMemo(
    () => buffer.emittedEvents.filter((ev) => matchesActivityFilter(ev, pill, myself)),
    [buffer.emittedEvents, pill, myself],
  );

  const streamChannelRef = useRef(createRequestChannel());
  const detailChannelRef = useRef(createRequestChannel());
  const scrollRef = useRef<HTMLDivElement>(null);
  const savedScrollTopRef = useRef(0);
  const atTopRef = useRef(true);
  const bufferRef = useRef(buffer);
  bufferRef.current = buffer;
  const lastProbeSignalRef = useRef(probeSignal);
  const lastTabRefreshSignalRef = useRef(queryCtx.tabRefreshSignal ?? 0);

  // Report sub-context for top-bar external link
  useEffect(() => {
    if (!onSubContextChange) return;
    const sub: TabSubContext | undefined = workspaceId
      ? {
          ...(projectKey ? { projectKey } : {}),
          ...(detailKey ? { issueKey: detailKey, level: 'detail' as const } : {}),
        }
      : undefined;
    onSubContextChange(sub);
  }, [projectKey, detailKey, workspaceId, onSubContextChange]);

  // Full in-memory reset on workspace / binding / project filter / connection change (no persistent cache)
  useEffect(() => {
    streamChannelRef.current.abort();
    detailChannelRef.current.abort();
    setBuffer(createActivityBufferState());
    setLoading(false);
    setLoadingMore(false);
    setError(null);
    setPendingNewCount(0);
    setPill('all');
    setExpandedQuotes(new Set());
    setDetailKey(null);
    setDetailIssue(null);
    setDetailComments([]);
    setDetailWorklogs([]);
    setDetailError(null);
    savedScrollTopRef.current = 0;
    atTopRef.current = true;
    lastProbeSignalRef.current = probeSignal;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, effectiveScopeKey, connectionName]);

  // Current-user identity for 「与我相关」 local filter
  useEffect(() => {
    if (!workspaceId || !binding) {
      setMyself(null);
      return;
    }
    const ctrl = new AbortController();
    fetchMyself(connectionName, ctrl.signal)
      .then((u) => setMyself(u))
      .catch(() => setMyself(null));
    return () => ctrl.abort();
  }, [workspaceId, Boolean(binding), connectionName]);

  const fetchPage = useCallback(
    async (
      startAt: number,
      signal: AbortSignal,
      extra?: { maxEvents?: number },
    ): Promise<ActivityPage> =>
      fetchActivity(
        {
          scope: effectiveScope!,
          startAt,
          ...ACTIVITY_FETCH_OPTS,
          ...(extra?.maxEvents ? { maxEvents: extra.maxEvents } : {}),
          ...(connectionName ? { connection: connectionName } : {}),
        },
        signal,
      ),
    [effectiveScope, connectionName, effectiveScopeKey],
  );

  const loadInitial = useCallback(
    async (opts?: { silent?: boolean }) => {
      // C-05: Unbound workspace MUST NOT query Jira
      if (!workspaceId || !binding) {
        setBuffer(createActivityBufferState());
        setLoading(false);
        setError(null);
        setPendingNewCount(0);
        return;
      }
      const silent = opts?.silent === true;
      const { seq, signal } = streamChannelRef.current.begin();

      if (silent) {
        // Non-disruptive silent probe of page 0 only
        try {
          const page = await fetchPage(0, signal);
          if (!streamChannelRef.current.isCurrent(seq)) return;
          const current = bufferRef.current;
          const unseen = computeUnseenActivityIds(current, page.items);
          if (unseen.length === 0) return;
          if (atTopRef.current && !current.loadedMore) {
            setBuffer((prev) => mergeActivityTopEvents(prev, page.items));
          } else {
            setPendingNewCount((prev) => prev + unseen.length);
          }
        } catch {
          // Silent probes never disrupt the reading experience
        }
        return;
      }

      setLoading(true);
      setError(null);
      setPendingNewCount(0);
      try {
        let state = createActivityBufferState();
        let autoSteps = 0;
        let emittedCount = 0;
        let page = await fetchPage(0, signal);
        for (;;) {
          const merged = mergeActivityBatch(state, page);
          state = merged.state;
          emittedCount += merged.emitted.length;
          if (!shouldAutoAdvance(emittedCount, autoSteps, page.hasMore)) break;
          autoSteps++;
          page = await fetchPage(state.nextStartAt, signal);
        }
        if (!streamChannelRef.current.isCurrent(seq)) return;
        setBuffer({ ...state, loadedMore: false, nextStartAt: page.nextStartAt, hasMore: page.hasMore });
        atTopRef.current = true;
        if (scrollRef.current) scrollRef.current.scrollTop = 0;
      } catch (err) {
        if (!streamChannelRef.current.isCurrent(seq)) return;
        if (err instanceof Error && err.name === 'AbortError') return;
        setError(formatClientError(err));
      } finally {
        if (streamChannelRef.current.isCurrent(seq)) setLoading(false);
      }
    },
    [workspaceId, binding, fetchPage],
  );

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  // Manual 「加载更多」: watermark-buffered strictly descending append, auto-advance up to 2 short batches
  const loadMore = useCallback(async () => {
    if (!workspaceId || !binding || loadingMore || !buffer.hasMore) return;
    const { seq, signal } = streamChannelRef.current.begin();
    setLoadingMore(true);
    setError(null);
    try {
      let state = { ...bufferRef.current, loadedMore: true };
      let autoSteps = 0;
      let emittedCount = 0;
      let page = await fetchPage(state.nextStartAt, signal);
      for (;;) {
        const merged = mergeActivityBatch(state, page);
        state = merged.state;
        emittedCount += merged.emitted.length;
        if (!shouldAutoAdvance(emittedCount, autoSteps, page.hasMore)) break;
        autoSteps++;
        page = await fetchPage(state.nextStartAt, signal);
      }
      if (!streamChannelRef.current.isCurrent(seq)) return;
      setBuffer({ ...state, loadedMore: true, nextStartAt: page.nextStartAt, hasMore: page.hasMore });
    } catch (err) {
      if (!streamChannelRef.current.isCurrent(seq)) return;
      if (err instanceof Error && err.name === 'AbortError') return;
      setError(formatClientError(err));
    } finally {
      if (streamChannelRef.current.isCurrent(seq)) setLoadingMore(false);
    }
  }, [workspaceId, binding, loadingMore, buffer.hasMore, fetchPage]);

  // Visible-tab periodic silent probe (never resets list when scrolled / loaded more)
  useEffect(() => {
    if (!isActive || !visible || !workspaceId || !binding || detailKey !== null) return;
    const timer = setInterval(() => {
      void loadInitial({ silent: true });
    }, refreshIntervalMs);
    return () => clearInterval(timer);
  }, [isActive, visible, workspaceId, binding, detailKey, refreshIntervalMs, loadInitial]);

  // Tab-return timeout silent probe ONLY. Deliberately ignores queryCtx.refreshSignal
  // (AI write tools MUST NOT trigger activity log network requests or redraws, C-14).
  useEffect(() => {
    if (probeSignal === lastProbeSignalRef.current) return;
    lastProbeSignalRef.current = probeSignal;
    if (!workspaceId || !binding || detailKey !== null) return;
    void loadInitial({ silent: true });
  }, [probeSignal, workspaceId, binding, detailKey, loadInitial]);

  const loadDetail = useCallback(
    async (issueKey: string) => {
      const { seq, signal } = detailChannelRef.current.begin();
      setDetailLoading(true);
      setDetailError(null);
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
      } catch (err) {
        if (!detailChannelRef.current.isCurrent(seq)) return;
        if (err instanceof Error && err.name === 'AbortError') return;
        setDetailError(formatClientError(err));
      } finally {
        if (detailChannelRef.current.isCurrent(seq)) setDetailLoading(false);
      }
    },
    [connectionName],
  );

  // Active-tab second-row refresh: non-silent reload of the current activity view only
  const tabRefreshSignal = queryCtx.tabRefreshSignal ?? 0;
  useEffect(() => {
    if (tabRefreshSignal === lastTabRefreshSignalRef.current) return;
    lastTabRefreshSignalRef.current = tabRefreshSignal;
    if (detailKey !== null) {
      void loadDetail(detailKey);
    } else {
      void loadInitial();
    }
  }, [tabRefreshSignal, detailKey, loadInitial, loadDetail]);

  useEffect(() => {
    onLoadingChange?.(loading || detailLoading);
  }, [loading, detailLoading, onLoadingChange]);

  // Restore scroll position after returning from read-only detail
  useEffect(() => {
    if (detailKey === null && scrollRef.current) {
      scrollRef.current.scrollTop = savedScrollTopRef.current;
    }
  }, [detailKey]);

  const recalcScrollButtons = useCallback(() => {
    const el = scrollRef.current;
    const next = el
      ? computeScrollButtonVisibility({
          scrollTop: el.scrollTop,
          scrollHeight: el.scrollHeight,
          clientHeight: el.clientHeight,
        })
      : { showTop: false, showBottom: false };
    setScrollButtons((prev) =>
      prev.showTop === next.showTop && prev.showBottom === next.showBottom ? prev : next,
    );
  }, []);

  // Recompute on item/filter changes and container/content resize (initial, load-more, split, theme)
  useEffect(() => {
    if (!visible || !isActive || detailKey !== null) {
      setScrollButtons({ showTop: false, showBottom: false });
      return;
    }
    let rafId = 0;
    const schedule = () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          recalcScrollButtons();
        });
      } else {
        recalcScrollButtons();
      }
    };
    schedule();
    const el = scrollRef.current;
    let observer: ResizeObserver | null = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      try {
        observer = new ResizeObserver(schedule);
        observer.observe(el);
        if (el.firstElementChild) observer.observe(el.firstElementChild);
      } catch {
        observer?.disconnect();
        observer = null;
      }
    }
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      observer?.disconnect();
    };
  }, [visibleEvents.length, visible, isActive, detailKey, recalcScrollButtons]);

  const scrollActivityTo = (top: number) => {
    const el = scrollRef.current;
    if (!el) return;
    if (typeof el.scrollTo === 'function') el.scrollTo({ top, behavior: 'smooth' });
    else el.scrollTop = top;
  };

  const handleOpenDetail = (event: ActivityEvent) => {
    savedScrollTopRef.current = scrollRef.current?.scrollTop ?? 0;
    setDetailKey(event.issueKey);
    setDetailIssue(null);
    setDetailWorklogs([]);
    void loadDetail(event.issueKey);
  };

  const handleBack = () => {
    detailChannelRef.current.abort();
    setDetailKey(null);
  };

  const handleApplyPendingNew = () => {
    setPendingNewCount(0);
    void loadInitial();
  };

  const toggleQuote = (eventId: string) => {
    setExpandedQuotes((prev) => {
      const next = new Set(prev);
      if (next.has(eventId)) next.delete(eventId);
      else next.add(eventId);
      return next;
    });
  };

  if (!workspaceId || !binding) {
    return (
      <div className="jira_emptyState" data-dsh-jira-panel-unbound="">
        <div className="jira_emptyTitle">
          {!workspaceId ? '当前会话未关联工作区' : `工作区「${workspaceName ?? workspaceId}」尚未绑定 Jira`}
        </div>
        <div className="jira_muted">绑定项目 KEY 或自定义 JQL 后即可查看活动日志，未绑定时不发起查询。</div>
      </div>
    );
  }

  if (detailKey !== null) {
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
          onBack={handleBack}
          onRefresh={() => void loadDetail(detailKey)}
        />
      );
    }
    return (
      <div className="jira_detail" data-dsh-jira-panel-detail="">
        <div className="jira_detailStickyHead">
          <div className="jira_detailToolbar">
            <div className="jira_detailKeyRow">
              <JiraTooltip content="返回活动日志" side="bottom">
                <button
                  type="button"
                  className="jira_iconBtn"
                  aria-label="返回活动日志"
                  onClick={handleBack}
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
              <span className="jira_issueKey">{detailKey}</span>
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
                  onClick={() => void loadDetail(detailKey)}
                >
                  重试
                </button>
              </div>
            )}
          </div>
          {detailLoading && <JiraPanelLoadingOverlay label={`正在加载 ${detailKey}…`} />}
        </div>
      </div>
    );
  }

  const pillCounts = countActivityByFilter(buffer.emittedEvents, myself);
  const groups: Array<{ key: string; label: string; events: ActivityEvent[] }> = [];
  for (const ev of visibleEvents) {
    const key = activityDateGroupLabel(ev.timestamp);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.events.push(ev);
    else groups.push({ key, label: formatActivityDateHeader(ev.timestamp), events: [ev] });
  }

  return (
    <div className="jira_activityTab" data-dsh-jira-panel-activity="">
      {/* Subtitle: pill filters with local counts, right side intentionally has NO polling interval text */}
      <div className="jira_activitySubtitle" data-dsh-jira-panel-activity-filters="">
        <div className="jira_activityPills">
          {ACTIVITY_FILTER_PILLS.map((item) => (
            <button
              key={item.value}
              type="button"
              className={
                pill === item.value
                  ? 'jira_activityPill jira_activityPillActive'
                  : 'jira_activityPill'
              }
              aria-pressed={pill === item.value}
              onClick={() => setPill(item.value)}
            >
              <span>{item.label}</span>
              <span className="jira_pillCount">{pillCounts[item.value]}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="jira_contentStage">
        {pendingNewCount > 0 && (
          <div className="jira_newActivityBanner" data-dsh-jira-panel-new-activity="">
            <button type="button" className="jira_newActivityBtn" onClick={handleApplyPendingNew}>
              有 {pendingNewCount} 条新活动，点击刷新
            </button>
          </div>
        )}

        <div
          className="jira_activityScroll"
          ref={scrollRef}
          onScroll={(e) => {
            atTopRef.current = e.currentTarget.scrollTop <= 16;
            recalcScrollButtons();
          }}
        >
          {error && (
            <div className="jira_errorBanner">
              <span>{error}</span>
              <button type="button" className="jira_pillBtn" onClick={() => void loadInitial()}>
                重试
              </button>
            </div>
          )}

          {!loading && visibleEvents.length === 0 && !error ? (
            <div className="jira_emptyState">
              <div>
                {pill === 'all' ? '当前范围内暂无活动记录。' : '没有符合当前筛选条件的活动。'}
              </div>
            </div>
          ) : (
            <div className="jira_activityTimeline" data-dsh-jira-panel-timeline="">
              {groups.map((group) => (
                <section key={group.key} className="jira_activityGroup">
                  <div className="jira_activityDateHeader">{group.label}</div>
                  <div className="jira_activityGroupItems">
                    {group.events.map((ev) => {
                      const cat = activityEventCategory(ev);
                      const authorName = ev.author?.displayName ?? '未知用户';
                      const authorInitial = Array.from(authorName.trim())[0] ?? '?';
                      const actionText = formatActivityActionText(ev);
                      const quoteText = ev.body?.trim() ?? '';
                      const isLongQuote = quoteText.length > 80 || quoteText.includes('\n');
                      const isExpanded = expandedQuotes.has(ev.id);

                      return (
                        <article
                          key={ev.id}
                          className="jira_actCard"
                          data-dsh-jira-panel-activity-event={ev.id}
                          onClick={() => handleOpenDetail(ev)}
                        >
                          <span
                            className={`jira_actNodeDot jira_actNodeDot_${cat}`}
                            aria-hidden="true"
                          />
                          <div className="jira_actTop">
                            <span
                              className="jira_actAvatar"
                              style={{ background: activityAvatarColor(authorName) }}
                              aria-hidden="true"
                            >
                              {authorInitial}
                            </span>
                            <div className="jira_actSummaryLine">
                              <span className="jira_actActor">{authorName}</span>
                              <span>{actionText}</span>
                            </div>
                            <JiraTooltip content={formatDateTime(ev.timestamp)} side="bottom">
                              <span className="jira_actTime">
                                {formatActivityRelativeTime(ev.timestamp)}
                              </span>
                            </JiraTooltip>
                          </div>

                          <button
                            type="button"
                            className="jira_actIssueRef"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenDetail(ev);
                            }}
                          >
                            <span
                              className={`jira_actIssueDot jira_actIssueDot_${cat}`}
                              aria-hidden="true"
                            />
                            <span className="jira_issueKey">{ev.issueKey}</span>
                            <JiraTooltip
                              content={ev.issueSummary}
                              className="jira_tooltipAnchorFlex"
                            >
                              <span className="jira_actIssueTitle">{ev.issueSummary}</span>
                            </JiraTooltip>
                          </button>

                          {ev.type === 'change' && ev.changes && ev.changes.length > 0 && (
                            <div className="jira_changeChips">
                              {ev.changes.map((c, idx) => {
                                const tone = activityChangeTone(c.field, c.to);
                                const toneClass = tone
                                  ? `jira_changeTo jira_changeTo_${tone}`
                                  : 'jira_changeTo';
                                return (
                                  <span key={`${c.field}-${idx}`} className="jira_changeChip">
                                    <span className="jira_changeField">
                                      {translateActivityFieldName(c.field)}
                                    </span>
                                    <span className="jira_changeFrom">{c.from || '无'}</span>
                                    <span className="jira_changeArrow" aria-hidden="true">
                                      →
                                    </span>
                                    <span className={toneClass}>{c.to || '无'}</span>
                                  </span>
                                );
                              })}
                            </div>
                          )}

                          {quoteText && (
                            <>
                              <div
                                className={
                                  isLongQuote && !isExpanded
                                    ? 'jira_quoteBox jira_quoteBoxClamped'
                                    : 'jira_quoteBox'
                                }
                              >
                                {quoteText}
                              </div>
                              {isLongQuote && (
                                <button
                                  type="button"
                                  className="jira_quoteExpandBtn"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleQuote(ev.id);
                                  }}
                                >
                                  {isExpanded ? '收起' : '展开全部'}
                                </button>
                              )}
                            </>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}

          {buffer.hasMore ? (
            <div className="jira_activityLoadMore">
              <button
                type="button"
                className="jira_pillBtn"
                disabled={loadingMore || loading}
                onClick={() => void loadMore()}
              >
                {loadingMore ? '加载中…' : '加载更多'}
              </button>
            </div>
          ) : (
            buffer.emittedEvents.length > 0 && (
              <div className="jira_activityEnd jira_muted">已加载全部活动</div>
            )
          )}
        </div>

        {loading && <JiraPanelLoadingOverlay label="正在加载活动…" />}

        {(scrollButtons.showTop || scrollButtons.showBottom) && (
          <div
            className="jira_activityScrollControls"
            data-dsh-jira-panel-activity-scroll-controls=""
          >
            {scrollButtons.showTop && (
              <JiraTooltip content="回到顶部" side="bottom">
                <button
                  type="button"
                  className="jira_activityScrollBtn"
                  aria-label="回到顶部"
                  onClick={() => scrollActivityTo(0)}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M4 5h16M12 20V9M8 13l4-4 4 4"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              </JiraTooltip>
            )}
            {scrollButtons.showBottom && (
              <JiraTooltip content="跳至底部" side="bottom">
                <button
                  type="button"
                  className="jira_activityScrollBtn"
                  aria-label="跳至底部"
                  onClick={() => scrollActivityTo(scrollRef.current?.scrollHeight ?? 0)}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M12 4v11M8 11l4 4 4-4M4 19h16"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              </JiraTooltip>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
