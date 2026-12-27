import { describe, expect, it, vi } from 'vitest';
import {
  listAvailableWorkspaces,
  resolveWorkspaceForSession,
  resolveWorkspaceNameMap,
  type SessionsLike,
  type WorkspaceRegistryLike,
} from '../src/host/workspace.js';

describe('DSH 0.4+ multi-directory workspace resolution & display names (compat-dsh-0-4)', () => {
  it('(a) prioritizes sessionIds ownership over cwd when multiple workspaces share a directory', async () => {
    const resolveByPath = vi.fn(async (p: string) => {
      if (p === '/repo/shared') return { id: 'ws-a' };
      return undefined;
    });

    const sessions: SessionsLike = {
      get(id: never) {
        if (String(id) === 'sess-shared') return { cwd: '/repo/shared' };
        return undefined;
      },
    };

    const workspaceRegistry: WorkspaceRegistryLike = {
      resolveByPath,
      async list() {
        return [
          { id: 'ws-a', title: 'Workspace A', sessionIds: ['sess-other'] },
          { id: 'ws-b', title: 'Workspace B', sessionIds: ['sess-shared'] },
        ];
      },
      get(id: string) {
        if (id === 'ws-a') return { id, title: 'Workspace A' };
        if (id === 'ws-b') return { id, title: 'Workspace B' };
        return undefined;
      },
    };

    const resolved = await resolveWorkspaceForSession('sess-shared', {
      sessions,
      workspaceRegistry,
    });

    expect(resolved).toEqual({ id: 'ws-b', name: 'Workspace B' });
    expect(resolveByPath).not.toHaveBeenCalled();
  });

  it('(b) falls back to cwd -> resolveByPath when sessionIds misses or list() throws/is unavailable', async () => {
    const sessions: SessionsLike = {
      get(id: never) {
        if (String(id) === 'sess-direct') return { cwd: '/repo/alpha' };
        if (String(id) === 'sess-header') return { header: { cwd: '/repo/beta' } };
        if (String(id) === 'sess-none') return { cwd: '/repo/unregistered' };
        return undefined;
      },
    };

    const registryWithMiss: WorkspaceRegistryLike = {
      async resolveByPath(p: string) {
        if (p === '/repo/alpha') return { id: 'ws-alpha' };
        if (p === '/repo/beta') return { id: 'ws-beta' };
        return undefined;
      },
      list() {
        return [{ id: 'ws-other', title: 'Other', sessionIds: ['unrelated'] }];
      },
      get(id: string) {
        if (id === 'ws-alpha') return { id, title: 'Alpha WS' };
        if (id === 'ws-beta') return { id, name: 'Beta WS' };
        return undefined;
      },
    };

    expect(
      await resolveWorkspaceForSession('sess-direct', {
        sessions,
        workspaceRegistry: registryWithMiss,
      }),
    ).toEqual({ id: 'ws-alpha', name: 'Alpha WS' });

    expect(
      await resolveWorkspaceForSession('sess-header', {
        sessions,
        workspaceRegistry: registryWithMiss,
      }),
    ).toEqual({ id: 'ws-beta', name: 'Beta WS' });

    expect(
      await resolveWorkspaceForSession('sess-none', {
        sessions,
        workspaceRegistry: registryWithMiss,
      }),
    ).toBeUndefined();

    // Also falls back when list() throws
    const registryThrowingList: WorkspaceRegistryLike = {
      async resolveByPath(p: string) {
        return p === '/repo/alpha' ? { id: 'ws-alpha' } : undefined;
      },
      list() {
        throw new Error('list unavailable');
      },
      get(id: string) {
        return id === 'ws-alpha' ? { id, title: 'Alpha WS' } : undefined;
      },
    };

    expect(
      await resolveWorkspaceForSession('sess-direct', {
        sessions,
        workspaceRegistry: registryThrowingList,
      }),
    ).toEqual({ id: 'ws-alpha', name: 'Alpha WS' });
  });

  it('(c) resolves DSH 0.4+ workspace display names: title -> name -> environments.mainDirectory -> workspaceId', async () => {
    const workspaceRegistry: WorkspaceRegistryLike = {
      async resolveByPath() {
        return undefined;
      },
      list() {
        return [
          {
            id: 'ws-title',
            title: '  My Title  ',
            name: 'Fallback Name',
            defaultEnvironmentId: 'env-1',
            sessionIds: ['s-title'],
          },
          {
            id: 'ws-name',
            name: '  My Name  ',
            defaultEnvironmentId: 'env-1',
            sessionIds: ['s-name'],
          },
          {
            id: 'ws-env-posix',
            defaultEnvironmentId: 'env-posix',
            sessionIds: ['s-posix'],
          },
          {
            id: 'ws-env-win',
            defaultEnvironmentId: 'env-win',
            sessionIds: ['s-win'],
          },
          {
            id: 'ws-env-throw',
            defaultEnvironmentId: 'env-throw',
            sessionIds: ['s-throw'],
          },
          {
            id: 'ws-bare',
            sessionIds: ['s-bare'],
          },
        ];
      },
      get(id: string) {
        if (id === 'ws-title') {
          return { id, title: '  My Title  ', name: 'Fallback Name', defaultEnvironmentId: 'env-1' };
        }
        if (id === 'ws-name') {
          return { id, name: '  My Name  ', defaultEnvironmentId: 'env-1' };
        }
        if (id === 'ws-env-posix') {
          return { id, defaultEnvironmentId: 'env-posix' };
        }
        if (id === 'ws-env-win') {
          return { id, defaultEnvironmentId: 'env-win' };
        }
        if (id === 'ws-env-throw') {
          return { id, defaultEnvironmentId: 'env-throw' };
        }
        if (id === 'ws-bare') {
          return { id };
        }
        return undefined;
      },
      environments: {
        mainDirectory(envId: string) {
          if (envId === 'env-1') return '/work/ignored';
          if (envId === 'env-posix') return '/work/team/app-main/';
          if (envId === 'env-win') return 'D:\\Work\\team\\win-app\\';
          if (envId === 'env-throw') throw new Error('env lookup failed');
          return undefined;
        },
      },
    };

    expect(
      await resolveWorkspaceForSession('s-title', { workspaceRegistry }),
    ).toEqual({ id: 'ws-title', name: 'My Title' });
    expect(
      await resolveWorkspaceForSession('s-name', { workspaceRegistry }),
    ).toEqual({ id: 'ws-name', name: 'My Name' });
    expect(
      await resolveWorkspaceForSession('s-posix', { workspaceRegistry }),
    ).toEqual({ id: 'ws-env-posix', name: 'app-main' });
    expect(
      await resolveWorkspaceForSession('s-win', { workspaceRegistry }),
    ).toEqual({ id: 'ws-env-win', name: 'win-app' });
    expect(
      await resolveWorkspaceForSession('s-throw', { workspaceRegistry }),
    ).toEqual({ id: 'ws-env-throw', name: 'ws-env-throw' });
    expect(
      await resolveWorkspaceForSession('s-bare', { workspaceRegistry }),
    ).toEqual({ id: 'ws-bare', name: 'ws-bare' });

    // resolveWorkspaceNameMap passes workspaceRegistry for 0.4+ mainDirectory fallback and omits unresolved IDs
    const nameMap = resolveWorkspaceNameMap(
      ['ws-title', 'ws-env-posix', 'ws-env-win', 'ws-env-throw', 'ws-bare'],
      workspaceRegistry,
    );
    expect(nameMap).toEqual({
      'ws-title': 'My Title',
      'ws-env-posix': 'app-main',
      'ws-env-win': 'win-app',
    });

    // listAvailableWorkspaces passes workspaceRegistry for 0.4+ mainDirectory fallback
    const available = await listAvailableWorkspaces(workspaceRegistry);
    expect(available).toEqual(
      expect.arrayContaining([
        { id: 'ws-title', name: 'My Title' },
        { id: 'ws-name', name: 'My Name' },
        { id: 'ws-env-posix', name: 'app-main' },
        { id: 'ws-env-win', name: 'win-app' },
        { id: 'ws-env-throw', name: 'ws-env-throw' },
        { id: 'ws-bare', name: 'ws-bare' },
      ]),
    );
  });

  it('(d) preserves legacy 0.2/0.3 single-directory path basename fallback', async () => {
    const workspaceRegistry: WorkspaceRegistryLike = {
      async resolveByPath() {
        return undefined;
      },
      list() {
        return [
          { id: 'ws-legacy-posix', path: '/srv/repos/legacy-service/', sessionIds: ['s-lp'] },
          { id: 'ws-legacy-win', path: 'C:\\Projects\\legacy-win\\', sessionIds: ['s-lw'] },
        ];
      },
      get(id: string) {
        if (id === 'ws-legacy-posix') return { id, path: '/srv/repos/legacy-service/' };
        if (id === 'ws-legacy-win') return { id, path: 'C:\\Projects\\legacy-win\\' };
        return undefined;
      },
    };

    expect(
      await resolveWorkspaceForSession('s-lp', { workspaceRegistry }),
    ).toEqual({ id: 'ws-legacy-posix', name: 'legacy-service' });
    expect(
      await resolveWorkspaceForSession('s-lw', { workspaceRegistry }),
    ).toEqual({ id: 'ws-legacy-win', name: 'legacy-win' });
    expect(
      resolveWorkspaceNameMap(['ws-legacy-posix', 'ws-legacy-win'], workspaceRegistry),
    ).toEqual({
      'ws-legacy-posix': 'legacy-service',
      'ws-legacy-win': 'legacy-win',
    });
  });
});
