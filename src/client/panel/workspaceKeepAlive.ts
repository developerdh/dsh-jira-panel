import type { WorkspaceBinding } from '../api.js';

export const DEFAULT_WORKSPACE_CACHE_SIZE = 3;
export const MIN_WORKSPACE_CACHE_SIZE = 1;
export const MAX_WORKSPACE_CACHE_SIZE = 8;

export interface WorkspacePoolEntry {
  readonly cacheKey: string;
  readonly workspaceId: string;
  readonly workspaceName: string | null;
  readonly binding: WorkspaceBinding | null;
  /** Monotonic access sequence used for LRU eviction without reordering DOM nodes. */
  readonly lastUsedSeq: number;
}

export type WorkspacePoolEntryInput = Omit<WorkspacePoolEntry, 'lastUsedSeq'>;

export function clampWorkspaceCacheSize(raw: number | undefined | null): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return DEFAULT_WORKSPACE_CACHE_SIZE;
  }
  const int = Math.floor(raw);
  if (int < MIN_WORKSPACE_CACHE_SIZE) return MIN_WORKSPACE_CACHE_SIZE;
  if (int > MAX_WORKSPACE_CACHE_SIZE) return MAX_WORKSPACE_CACHE_SIZE;
  return int;
}

/**
 * Builds the workspace-scoped keep-alive key.
 * Deliberately excludes `sessionId` so switching sessions within the same workspace
 * never destroys or resets the panel tree.
 */
export function buildWorkspaceCacheKey(
  workspaceId: string | null,
  binding: WorkspaceBinding | null,
  connectionName?: string,
): string | null {
  if (!workspaceId) return null;
  const bindingKey = binding ? JSON.stringify(binding) : '';
  const connKey = connectionName ?? '';
  return `${workspaceId}|${bindingKey}|${connKey}`;
}

function nextSeqOf(pool: readonly WorkspacePoolEntry[]): number {
  let maxSeq = 0;
  for (const item of pool) {
    if (item.lastUsedSeq > maxSeq) maxSeq = item.lastUsedSeq;
  }
  return maxSeq + 1;
}

function evictOldestToLimit(
  pool: readonly WorkspacePoolEntry[],
  max: number,
  protectedCacheKey?: string | null,
): WorkspacePoolEntry[] {
  if (pool.length <= max) return [...pool];
  const candidates = pool
    .filter((item) => item.cacheKey !== protectedCacheKey)
    .sort((a, b) => a.lastUsedSeq - b.lastUsedSeq);
  const removeCount = pool.length - max;
  const toRemove = new Set(candidates.slice(0, removeCount).map((item) => item.cacheKey));
  return pool.filter((item) => !toRemove.has(item.cacheKey));
}

/**
 * Marks `entry` as most-recently-used while preserving stable array/DOM order:
 * - Existing `cacheKey` is updated in-place (zero DOM node movement).
 * - Stale entries for the same `workspaceId` (binding/connection changed) are replaced.
 * - When exceeding `limit`, only the lowest-`lastUsedSeq` (LRU) entries are evicted.
 */
export function touchWorkspacePool(
  pool: readonly WorkspacePoolEntry[],
  entry: WorkspacePoolEntryInput,
  limit: number,
): WorkspacePoolEntry[] {
  const max = clampWorkspaceCacheSize(limit);
  const seq = nextSeqOf(pool);
  const existingIdx = pool.findIndex((item) => item.cacheKey === entry.cacheKey);

  let next: WorkspacePoolEntry[];
  if (existingIdx !== -1) {
    next = pool.map((item, idx) =>
      idx === existingIdx
        ? {
            ...item,
            workspaceName: entry.workspaceName,
            lastUsedSeq: seq,
          }
        : item,
    );
  } else {
    const withoutSameWorkspace = pool.filter((item) => item.workspaceId !== entry.workspaceId);
    next = [...withoutSameWorkspace, { ...entry, lastUsedSeq: seq }];
  }

  return evictOldestToLimit(next, max, entry.cacheKey);
}

/**
 * Trims the LRU pool immediately when the user lowers `workspaceCacheSize` in settings,
 * preserving `activeCacheKey` and keeping remaining entries in their original DOM order.
 */
export function trimWorkspacePool(
  pool: readonly WorkspacePoolEntry[],
  limit: number,
  activeCacheKey?: string | null,
): WorkspacePoolEntry[] {
  const max = clampWorkspaceCacheSize(limit);
  if (pool.length <= max) return pool as WorkspacePoolEntry[];
  return evictOldestToLimit(pool, max, activeCacheKey);
}
