import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WORKSPACE_CACHE_SIZE,
  MAX_WORKSPACE_CACHE_SIZE,
  MIN_WORKSPACE_CACHE_SIZE,
  defaultPanelConfig,
  validatePanelConfig,
} from '../src/host/config.js';
import {
  DEFAULT_ISSUE_FILTER,
  ISSUES_TAB_DEFAULT_FILTER,
  composeFilteredScope,
  hasActiveFilter,
} from '../src/client/filterJql.js';
import {
  buildWorkspaceCacheKey,
  clampWorkspaceCacheSize,
  touchWorkspacePool,
  trimWorkspacePool,
  type WorkspacePoolEntry,
  type WorkspacePoolEntryInput,
} from '../src/client/panel/workspaceKeepAlive.js';

describe('panel.workspaceCacheSize config validation', () => {
  it('defaults to 3 when omitted for backward compatibility', () => {
    expect(defaultPanelConfig().workspaceCacheSize).toBe(DEFAULT_WORKSPACE_CACHE_SIZE);
    expect(DEFAULT_WORKSPACE_CACHE_SIZE).toBe(3);
    expect(MIN_WORKSPACE_CACHE_SIZE).toBe(1);
    expect(MAX_WORKSPACE_CACHE_SIZE).toBe(8);
    expect(validatePanelConfig({ defaultWidth: 560, refreshIntervalMs: 15_000 })).toEqual({
      defaultWidth: 560,
      refreshIntervalMs: 15_000,
      workspaceCacheSize: 3,
    });
  });

  it('accepts integers 1..8 and rejects out-of-range or non-integer values', () => {
    expect(validatePanelConfig({ workspaceCacheSize: 1 }).workspaceCacheSize).toBe(1);
    expect(validatePanelConfig({ workspaceCacheSize: 8 }).workspaceCacheSize).toBe(8);
    expect(() => validatePanelConfig({ workspaceCacheSize: 0 })).toThrow(/1~8/);
    expect(() => validatePanelConfig({ workspaceCacheSize: 9 })).toThrow(/1~8/);
    expect(() => validatePanelConfig({ workspaceCacheSize: 2.5 })).toThrow(/1~8/);
  });
});

describe('workspaceKeepAlive LRU pool', () => {
  const mk = (workspaceId: string, projectKey = 'PROJ', conn = 'default'): WorkspacePoolEntryInput => {
    const binding = { projectKey };
    return {
      cacheKey: buildWorkspaceCacheKey(workspaceId, binding, conn)!,
      workspaceId,
      workspaceName: workspaceId,
      binding,
    };
  };

  it('excludes sessionId from cacheKey so same-workspace session switches reuse the entry', () => {
    const k1 = buildWorkspaceCacheKey('ws-a', { projectKey: 'PROJ' }, 'default');
    const k2 = buildWorkspaceCacheKey('ws-a', { projectKey: 'PROJ' }, 'default');
    expect(k1).toBe(k2);
    expect(buildWorkspaceCacheKey(null, null, 'default')).toBeNull();
  });

  it('evicts least-recently-used workspaces while keeping stable DOM render order', () => {
    let pool: WorkspacePoolEntry[] = [];
    pool = touchWorkspacePool(pool, mk('ws-a'), 3);
    pool = touchWorkspacePool(pool, mk('ws-b'), 3);
    pool = touchWorkspacePool(pool, mk('ws-c'), 3);
    // Revisit ws-a -> updates lastUsedSeq in-place without reordering array
    pool = touchWorkspacePool(pool, mk('ws-a'), 3);
    expect(pool.map((e) => e.workspaceId)).toEqual(['ws-a', 'ws-b', 'ws-c']);
    // Visit ws-d -> evicts ws-b (lowest lastUsedSeq), preserving [ws-a, ws-c, ws-d] order
    pool = touchWorkspacePool(pool, mk('ws-d'), 3);
    expect(pool.map((e) => e.workspaceId)).toEqual(['ws-a', 'ws-c', 'ws-d']);
  });

  it('replaces stale entry for the same workspace when binding or connection changes', () => {
    let pool: WorkspacePoolEntry[] = [];
    pool = touchWorkspacePool(pool, mk('ws-a', 'OLD'), 3);
    pool = touchWorkspacePool(pool, mk('ws-b', 'PROJ'), 3);
    pool = touchWorkspacePool(pool, mk('ws-a', 'NEW'), 3);
    expect(pool.map((e) => e.workspaceId)).toEqual(['ws-b', 'ws-a']);
    expect(pool[1].binding?.projectKey).toBe('NEW');
  });

  it('immediately trims excess entries while preserving activeCacheKey when limit decreases', () => {
    let pool: WorkspacePoolEntry[] = [];
    pool = touchWorkspacePool(pool, mk('ws-a'), 3);
    pool = touchWorkspacePool(pool, mk('ws-b'), 3);
    pool = touchWorkspacePool(pool, mk('ws-c'), 3);
    const trimmed = trimWorkspacePool(pool, 1, pool[0].cacheKey);
    expect(trimmed.map((e) => e.workspaceId)).toEqual(['ws-a']);
    expect(clampWorkspaceCacheSize(0)).toBe(1);
    expect(clampWorkspaceCacheSize(99)).toBe(8);
    expect(clampWorkspaceCacheSize(undefined)).toBe(3);
  });
});

describe('Issues tab default assignee filter', () => {
  it('defaults Issues tab to assignee=me while keeping DEFAULT_ISSUE_FILTER unfiltered', () => {
    expect(ISSUES_TAB_DEFAULT_FILTER.assignees).toEqual(['me']);
    expect(hasActiveFilter(ISSUES_TAB_DEFAULT_FILTER)).toBe(true);
    expect(DEFAULT_ISSUE_FILTER.assignees).toEqual([]);
    expect(hasActiveFilter(DEFAULT_ISSUE_FILTER)).toBe(false);

    const scope = composeFilteredScope({ projectKey: 'PROJ' }, ISSUES_TAB_DEFAULT_FILTER);
    expect(scope.jql).toContain('assignee = currentUser()');
  });
});
