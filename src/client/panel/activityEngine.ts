import type { ActivityEvent, ActivityPage, UserDto } from '../api.js';

export const ACTIVITY_MIN_BATCH_EMIT = 15;
export const ACTIVITY_MAX_AUTO_ADVANCE = 2;

export type ActivityFilterPill = 'all' | 'status' | 'comment' | 'create-edit' | 'mine';

export const ACTIVITY_FILTER_PILLS: ReadonlyArray<{ value: ActivityFilterPill; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'status', label: '状态流转' },
  { value: 'comment', label: '评论' },
  { value: 'create-edit', label: '创建与编辑' },
  { value: 'mine', label: '与我相关' },
];

export interface ActivityBufferState {
  emittedIds: string[];
  emittedEvents: ActivityEvent[];
  bufferEvents: ActivityEvent[];
  watermark: string | number | undefined;
  nextStartAt: number;
  hasMore: boolean;
  loadedMore: boolean;
}

export function createActivityBufferState(): ActivityBufferState {
  return {
    emittedIds: [],
    emittedEvents: [],
    bufferEvents: [],
    watermark: undefined,
    nextStartAt: 0,
    hasMore: true,
    loadedMore: false,
  };
}

export function timestampMs(raw: string | number | undefined | null): number {
  if (raw === undefined || raw === null) return 0;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const normalized = raw.trim().replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  const parsed = new Date(normalized).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

function compareEventsDesc(a: ActivityEvent, b: ActivityEvent): number {
  const diff = timestampMs(b.timestamp) - timestampMs(a.timestamp);
  return diff !== 0 ? diff : a.id.localeCompare(b.id);
}

function sortDesc(events: readonly ActivityEvent[]): ActivityEvent[] {
  return [...events].sort(compareEventsDesc);
}

/**
 * Merges one ActivityPage into the in-memory watermark buffer:
 * dedupe by event.id, sort strictly descending, emit only timestamp >= watermark
 * while hasMore is true, and flush the entire buffer when hasMore === false.
 */
export function mergeActivityBatch(
  state: ActivityBufferState,
  page: ActivityPage,
): { state: ActivityBufferState; emitted: ActivityEvent[] } {
  const seen = new Set(state.emittedIds);
  const pending = new Map<string, ActivityEvent>();
  for (const ev of state.bufferEvents) {
    if (!seen.has(ev.id) && !pending.has(ev.id)) pending.set(ev.id, ev);
  }
  for (const ev of page.items) {
    if (!seen.has(ev.id) && !pending.has(ev.id)) pending.set(ev.id, ev);
  }

  const sorted = sortDesc(Array.from(pending.values()));
  const watermark = page.watermark ?? state.watermark;
  const wmMs = timestampMs(watermark);

  let emitted: ActivityEvent[];
  let buffer: ActivityEvent[];
  if (page.hasMore && wmMs > 0) {
    emitted = sorted.filter((ev) => timestampMs(ev.timestamp) >= wmMs);
    buffer = sorted.filter((ev) => timestampMs(ev.timestamp) < wmMs);
  } else {
    // Last page: flush all buffered remaining events
    emitted = sorted;
    buffer = [];
  }

  return {
    emitted,
    state: {
      ...state,
      emittedIds: [...state.emittedIds, ...emitted.map((ev) => ev.id)],
      emittedEvents: [...state.emittedEvents, ...emitted],
      bufferEvents: buffer,
      watermark,
      nextStartAt: page.nextStartAt,
      hasMore: page.hasMore,
    },
  };
}

/** Auto-advance up to 2 extra batches when the current batch emitted fewer than 15 events. */
export function shouldAutoAdvance(
  emittedCount: number,
  autoSteps: number,
  hasMore: boolean,
  minEmit = ACTIVITY_MIN_BATCH_EMIT,
): boolean {
  return hasMore && autoSteps < ACTIVITY_MAX_AUTO_ADVANCE && emittedCount < minEmit;
}

/** Computes unseen event IDs from a silent probe page. */
export function computeUnseenActivityIds(
  state: ActivityBufferState,
  items: readonly ActivityEvent[],
): string[] {
  const known = new Set(state.emittedIds);
  for (const ev of state.bufferEvents) known.add(ev.id);
  const unseen: string[] = [];
  for (const ev of items) {
    if (!known.has(ev.id) && !unseen.includes(ev.id)) unseen.push(ev.id);
  }
  return unseen;
}

/** Smoothly merges freshly probed events at the top when the user is at the top first batch. */
export function mergeActivityTopEvents(
  state: ActivityBufferState,
  items: readonly ActivityEvent[],
): ActivityBufferState {
  const known = new Set(state.emittedIds);
  const fresh: ActivityEvent[] = [];
  for (const ev of items) {
    if (known.has(ev.id)) continue;
    known.add(ev.id);
    fresh.push(ev);
  }
  if (fresh.length === 0) return state;
  return {
    ...state,
    emittedIds: [...fresh.map((ev) => ev.id), ...state.emittedIds],
    emittedEvents: [...sortDesc(fresh), ...state.emittedEvents],
  };
}

function localDateKey(raw: string): string {
  const ms = timestampMs(raw);
  if (ms === 0) return '';
  const d = new Date(ms);
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Returns the timeline group label: 今天 / 昨天 / concrete local date. */
export function activityDateGroupLabel(raw: string, now = new Date()): string {
  const key = localDateKey(raw);
  if (!key) return '未知日期';
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  if (key === today) return '今天';
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const yKey = `${yesterday.getFullYear()}-${pad(yesterday.getMonth() + 1)}-${pad(yesterday.getDate())}`;
  if (key === yKey) return '昨天';
  return key;
}

function isStatusChange(event: ActivityEvent): boolean {
  if (event.fields?.some((f) => /status|状态/i.test(f))) return true;
  return event.changes?.some((c) => /status|状态/i.test(c.field)) ?? false;
}

export function matchesActivityFilter(
  event: ActivityEvent,
  pill: ActivityFilterPill,
  myself?: UserDto | null,
): boolean {
  switch (pill) {
    case 'status':
      return event.type === 'change' && isStatusChange(event);
    case 'comment':
      return event.type === 'comment';
    case 'create-edit':
      return event.type === 'created' || event.type === 'change';
    case 'mine': {
      if (!myself) return false;
      const author = event.author;
      if (!author) return false;
      return (
        (author.name !== undefined && author.name === myself.name) ||
        (author.displayName !== undefined && author.displayName === myself.displayName)
      );
    }
    default:
      return true;
  }
}

/** Human-readable summary of a single activity event. */
export function formatActivitySummary(event: ActivityEvent): string {
  const author = event.author?.displayName ?? '未知用户';
  if (event.type === 'created') return `${author} 创建了此 Issue`;
  if (event.type === 'comment') {
    const snippet = (event.body ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);
    return snippet ? `${author} 评论：${snippet}` : `${author} 添加了评论`;
  }
  const fields = event.changes?.map((c) => c.field).filter(Boolean) ?? [];
  const list = fields.length > 0 ? fields.join('、') : (event.fields ?? []).join('、');
  return list ? `${author} 更新了 ${list}` : `${author} 更新了 Issue`;
}
