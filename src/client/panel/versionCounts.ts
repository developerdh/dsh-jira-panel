import type { VersionIssueCounts } from '../api.js';
import { escapeJqlValue } from '../filterJql.js';

export const VERSION_COUNTS_CONCURRENCY = 4;

/** Builds the L2 version-scoped JQL: `project = "<KEY>" AND fixVersion = <versionId>`. */
export function buildVersionIssueJql(projectKey: string, versionId: string): string {
  const versionExpr = /^\d+$/.test(versionId)
    ? versionId
    : `"${escapeJqlValue(versionId)}"`;
  return `project = "${escapeJqlValue(projectKey)}" AND fixVersion = ${versionExpr}`;
}

export interface BoundedCountsResult {
  counts: Record<string, VersionIssueCounts>;
  failed: string[];
}

/**
 * Bounded-concurrency version count fetcher with request-sequence-safe abort support.
 * Never launches more than `concurrency` simultaneous requests (default 4).
 */
export async function fetchVersionCountsBounded(
  versionIds: readonly string[],
  fetcher: (versionId: string, signal: AbortSignal) => Promise<VersionIssueCounts>,
  opts?: {
    concurrency?: number;
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
    onItem?: (versionId: string, count: VersionIssueCounts) => void;
  },
): Promise<BoundedCountsResult> {
  const limit = Math.max(1, Math.min(16, opts?.concurrency ?? VERSION_COUNTS_CONCURRENCY));
  const counts: Record<string, VersionIssueCounts> = {};
  const failed: string[] = [];
  let cursor = 0;
  let done = 0;
  const total = versionIds.length;

  const worker = async () => {
    while (cursor < total) {
      const versionId = versionIds[cursor++];
      try {
        counts[versionId] = await fetcher(versionId, opts?.signal ?? new AbortController().signal);
        opts?.onItem?.(versionId, counts[versionId]);
      } catch (err) {
        if (opts?.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
          return;
        }
        failed.push(versionId);
      }
      done++;
      opts?.onProgress?.(done, total);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(limit, total) }, () => worker()),
  );
  return { counts, failed };
}
