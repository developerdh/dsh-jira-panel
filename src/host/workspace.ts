import { JiraBridgeError } from '@jira-bridge/core';

export interface SessionRecordLike {
  cwd?: string;
  header?: { cwd?: string };
}

export interface SessionsLike {
  get(id: never): SessionRecordLike | undefined;
}

export interface WorkspaceRecordLike {
  id?: string;
  title?: string;
  name?: string;
  path?: string;
  defaultEnvironmentId?: string;
}

export interface WorkspaceEnvironmentsLike {
  mainDirectory?(envId: string): string | undefined;
}

export interface WorkspaceEntryLike {
  id: string;
  title?: string;
  name?: string;
  path?: string;
  defaultEnvironmentId?: string;
  sessionIds?: readonly string[];
}

export interface WorkspaceRegistryLike {
  resolveByPath(path: string): Promise<{ id: string } | undefined>;
  list?(): Iterable<WorkspaceEntryLike> | Promise<Iterable<WorkspaceEntryLike>>;
  get?(id: string): WorkspaceRecordLike | undefined;
  environments?: WorkspaceEnvironmentsLike;
}

export interface ResolvedWorkspace {
  id: string;
  name: string;
}

function extractDirectoryBasename(dirPath: string | undefined): string {
  if (typeof dirPath !== 'string' || !dirPath.trim()) return '';
  const segments = dirPath
    .trim()
    .split(/[\\/]+/)
    .filter((s) => s.length > 0);
  return segments.length > 0 ? segments[segments.length - 1]! : '';
}

function extractWorkspaceDisplayName(
  entry: WorkspaceRecordLike | undefined,
  workspaceRegistry?: WorkspaceRegistryLike,
): string {
  if (!entry) return '';
  if (typeof entry.title === 'string' && entry.title.trim()) {
    return entry.title.trim();
  }
  if (typeof entry.name === 'string' && entry.name.trim()) {
    return entry.name.trim();
  }
  const pathBase = extractDirectoryBasename(entry.path);
  if (pathBase) {
    return pathBase;
  }
  if (typeof entry.defaultEnvironmentId === 'string' && entry.defaultEnvironmentId.trim()) {
    try {
      const mainDir = workspaceRegistry?.environments?.mainDirectory?.(
        entry.defaultEnvironmentId.trim(),
      );
      const mainBase = extractDirectoryBasename(mainDir);
      if (mainBase) {
        return mainBase;
      }
    } catch {
      // Defensive fallback: ignore unavailable or throwing environments.mainDirectory
    }
  }
  return '';
}

export async function assertSessionExists(
  sessions: SessionsLike | undefined,
  sessionId: unknown,
  workspaceRegistry?: WorkspaceRegistryLike,
): Promise<string> {
  if (typeof sessionId !== 'string' || sessionId.trim().length === 0) {
    throw new JiraBridgeError('validation', '缺少有效的 sessionId');
  }
  const trimmed = sessionId.trim();
  let found: SessionRecordLike | undefined;
  try {
    found = sessions?.get(trimmed as never);
  } catch {
    found = undefined;
  }
  if (!found && workspaceRegistry) {
    try {
      const list = (await workspaceRegistry.list?.()) ?? [];
      for (const ws of list) {
        if (ws?.sessionIds?.includes(trimmed)) {
          return trimmed;
        }
      }
    } catch {
      // Fall through to validation error
    }
  }
  if (!found) {
    throw new JiraBridgeError('validation', `会话 "${trimmed}" 不存在`);
  }
  return trimmed;
}

export async function resolveWorkspaceForSession(
  sessionId: string | undefined,
  deps: {
    sessions?: SessionsLike;
    workspaceRegistry?: WorkspaceRegistryLike;
  },
): Promise<ResolvedWorkspace | undefined> {
  const id = sessionId?.trim();
  if (!id || !deps.workspaceRegistry) return undefined;

  let workspaceId: string | undefined;
  let matchedEntry: WorkspaceEntryLike | undefined;

  // Level 1: workspaceRegistry.list() sessionIds ownership index (primary for DSH 0.4+ multi-dir workspaces)
  try {
    const list = (await deps.workspaceRegistry.list?.()) ?? [];
    for (const ws of list) {
      if (ws?.sessionIds?.includes(id) && ws.id) {
        workspaceId = ws.id;
        matchedEntry = ws;
        break;
      }
    }
  } catch {
    // Fall through to level 2
  }

  // Level 2: fallback via session cwd -> workspaceRegistry.resolveByPath(cwd)
  if (!workspaceId) {
    try {
      const session = deps.sessions?.get(id as never);
      const cwd = session?.cwd ?? session?.header?.cwd;
      if (typeof cwd === 'string' && cwd.length > 0) {
        const ws = await deps.workspaceRegistry.resolveByPath(cwd);
        if (ws?.id) workspaceId = ws.id;
      }
    } catch {
      // Leave workspaceId undefined
    }
  }

  if (!workspaceId) return undefined;

  let title = workspaceId;
  try {
    const resolved =
      extractWorkspaceDisplayName(
        deps.workspaceRegistry.get?.(workspaceId),
        deps.workspaceRegistry,
      ) || extractWorkspaceDisplayName(matchedEntry, deps.workspaceRegistry);
    if (resolved) title = resolved;
  } catch {
    const fallback = extractWorkspaceDisplayName(matchedEntry, deps.workspaceRegistry);
    if (fallback) title = fallback;
  }

  return { id: workspaceId, name: title };
}

/**
 * Resolves human-readable workspace titles for a list of workspace IDs.
 * Missing or orphan IDs are omitted so the caller can fall back cleanly.
 */
export function resolveWorkspaceNameMap(
  workspaceIds: Iterable<string>,
  workspaceRegistry?: WorkspaceRegistryLike,
): Record<string, string> {
  const result: Record<string, string> = {};
  if (!workspaceRegistry) return result;

  let listMap: Map<string, string> | undefined;
  const getListMap = (): Map<string, string> => {
    if (listMap) return listMap;
    listMap = new Map();
    try {
      const entries = workspaceRegistry.list?.();
      if (entries && typeof (entries as Iterable<WorkspaceEntryLike>)[Symbol.iterator] === 'function') {
        for (const entry of entries as Iterable<WorkspaceEntryLike>) {
          const title = extractWorkspaceDisplayName(entry, workspaceRegistry);
          if (entry.id && title) {
            listMap.set(entry.id, title);
          }
        }
      }
    } catch {
      // Ignore unavailable list()
    }
    return listMap;
  };

  for (const id of workspaceIds) {
    if (!id) continue;
    let title = '';
    try {
      title = extractWorkspaceDisplayName(workspaceRegistry.get?.(id), workspaceRegistry);
    } catch {
      // Fall through to list()
    }
    if (!title) {
      title = getListMap().get(id) ?? '';
    }
    if (title) {
      result[id] = title;
    }
  }

  return result;
}

/**
 * Lists all workspaces currently registered in DSH for settings-page binding selection.
 * Resolves display names from list() entries with workspaceRegistry.get(id) fallback,
 * and unions any extraWorkspaceIds that are still live in workspaceRegistry.get(id).
 */
export async function listAvailableWorkspaces(
  workspaceRegistry?: WorkspaceRegistryLike,
  extraWorkspaceIds?: Iterable<string>,
): Promise<ResolvedWorkspace[]> {
  if (!workspaceRegistry) return [];
  const byId = new Map<string, string>();

  try {
    const raw = await workspaceRegistry.list?.();
    if (raw && typeof raw[Symbol.iterator] === 'function') {
      for (const entry of raw) {
        const id = typeof entry?.id === 'string' ? entry.id.trim() : '';
        if (!id) continue;
        let displayName = extractWorkspaceDisplayName(entry, workspaceRegistry);
        if (!displayName) {
          try {
            displayName = extractWorkspaceDisplayName(
              workspaceRegistry.get?.(id),
              workspaceRegistry,
            );
          } catch {
            // Keep id as fallback
          }
        }
        byId.set(id, displayName || id);
      }
    }
  } catch {
    // Ignore unavailable list()
  }

  if (extraWorkspaceIds) {
    for (const rawId of extraWorkspaceIds) {
      const id = typeof rawId === 'string' ? rawId.trim() : '';
      if (!id || byId.has(id)) continue;
      try {
        const rec = workspaceRegistry.get?.(id);
        if (rec) {
          byId.set(id, extractWorkspaceDisplayName(rec, workspaceRegistry) || id);
        }
      } catch {
        // Ignore unavailable get()
      }
    }
  }

  return Array.from(byId.entries())
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
