import { JiraBridgeError } from '@jira-bridge/core';

export interface SessionRecordLike {
  cwd?: string;
  header?: { cwd?: string };
}

export interface SessionsLike {
  get(id: never): SessionRecordLike | undefined;
}

export interface WorkspaceRegistryLike {
  resolveByPath(path: string): Promise<{ id: string } | undefined>;
  list?(): Array<{ id: string; title?: string; sessionIds?: readonly string[] }>;
  get?(id: string): { id?: string; title?: string } | undefined;
}

export interface ResolvedWorkspace {
  id: string;
  name: string;
}

export function assertSessionExists(
  sessions: SessionsLike | undefined,
  sessionId: unknown,
): string {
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

  // Level 1: session cwd -> workspaceRegistry.resolveByPath(cwd)
  try {
    const session = deps.sessions?.get(id as never);
    const cwd = session?.cwd ?? session?.header?.cwd;
    if (typeof cwd === 'string' && cwd.length > 0) {
      const ws = await deps.workspaceRegistry.resolveByPath(cwd);
      if (ws?.id) workspaceId = ws.id;
    }
  } catch {
    // Fall through to level 2
  }

  // Level 2: fallback via workspaceRegistry.list() sessionIds index
  if (!workspaceId) {
    try {
      const list = deps.workspaceRegistry.list?.() ?? [];
      const matched = list.find((ws) => ws.sessionIds?.includes(id));
      if (matched?.id) workspaceId = matched.id;
    } catch {
      return undefined;
    }
  }

  if (!workspaceId) return undefined;

  let title = workspaceId;
  try {
    title = deps.workspaceRegistry.get?.(workspaceId)?.title ?? workspaceId;
  } catch {
    // Keep workspaceId as fallback display name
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
      const entries = workspaceRegistry.list?.() ?? [];
      for (const entry of entries) {
        const title = typeof entry.title === 'string' ? entry.title.trim() : '';
        if (entry.id && title) {
          listMap.set(entry.id, title);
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
      const rec = workspaceRegistry.get?.(id);
      if (typeof rec?.title === 'string') {
        title = rec.title.trim();
      }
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
