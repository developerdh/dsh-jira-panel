import { describe, expect, it, vi } from 'vitest';
import { createJiraCore, type FetchLike } from '@jira-bridge/core';
import {
  createShellConfigStore,
  createShellCredentialsProvider,
  createShellLogger,
} from '../src/host/ports.js';
import { createShellStore } from '../src/host/store.js';
import { listAvailableWorkspaces, resolveWorkspaceForSession } from '../src/host/workspace.js';
import { dispatchJiraApi } from '../src/routes.js';
import { buildAllShellTools } from '../src/tools/registerTools.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('host routes, core 14 tools + 3 AI binding tools & workspace resolution (Tasks 1.2, 3.3, 3.4, 4.1, 4.4)', () => {
  function setupHost(fetchImpl?: FetchLike) {
    const store = createShellStore({
      initialConfig: {
        connections: [
          {
            name: 'dc',
            url: 'https://jira.example.com/',
            authRef: 'JIRA_TOKEN_DC',
            timeoutMs: 15000,
          },
        ],
        defaultConnection: 'dc',
      },
    });

    const hostCreds = {
      resolve: vi.fn(async (ref: unknown) => {
        expect(String(ref)).toContain('JIRA_TOKEN_DC');
        return { value: 'pat-secret' };
      }),
    };

    const core = createJiraCore({
      config: createShellConfigStore(store),
      credentials: createShellCredentialsProvider(store, hostCreds as never),
      logger: createShellLogger(),
      fetch: fetchImpl,
    });

    const sessions = {
      get(id: string) {
        if (id === 'sess-1') return { cwd: '/repo/alpha' };
        if (id === 'sess-2') return { cwd: '/repo/unknown' };
        return undefined;
      },
    };

    const workspaceRegistry = {
      async resolveByPath(p: string) {
        if (p === '/repo/alpha') return { id: 'ws-alpha' };
        return undefined;
      },
      list() {
        return [
          {
            id: 'ws-fallback',
            title: 'Fallback WS',
            sessionIds: ['sess-2', 'sess-cold-start'],
          },
        ];
      },
      get(id: string) {
        if (id === 'ws-alpha') return { id, title: 'Alpha WS' };
        if (id === 'ws-fallback') return { id, title: 'Fallback WS' };
        return undefined;
      },
    };

    const resolveWorkspace = (sid: string | undefined) =>
      resolveWorkspaceForSession(sid, { sessions: sessions as never, workspaceRegistry });

    return { store, core, sessions, workspaceRegistry, resolveWorkspace };
  }

  it('maps connections[].url -> baseUrl and allows settings page metadata routes without sessionId', async () => {
    const fetchMock = vi.fn<FetchLike>(async (url) => {
      const u = String(url);
      if (u === 'https://jira.example.com/rest/api/2/project') {
        return jsonResponse([{ id: '1', key: 'PROJ', name: 'Project One' }]);
      }
      if (u === 'https://jira.example.com/rest/api/2/myself') {
        return jsonResponse({ key: 'u1', name: 'alice', displayName: 'Alice' });
      }
      throw new Error(`Unexpected URL: ${u}`);
    });

    const { store, core, sessions, resolveWorkspace } = setupHost(fetchMock);
    const deps = { store, core, sessions: sessions as never, resolveWorkspace };

    // Exempt from sessionId (global settings page calls directly)
    const projects = await dispatchJiraApi('project.list', {}, deps);
    expect(projects).toEqual([{ id: '1', key: 'PROJ', name: 'Project One' }]);

    const me = await dispatchJiraApi('myself', {}, deps);
    expect(me).toMatchObject({ name: 'alice', displayName: 'Alice' });

    // Inline unsaved connection test works even when store has zero saved connections
    const emptyStore = createShellStore({ initialConfig: { connections: [] } });
    const emptyCore = createJiraCore({
      fetch: vi.fn<FetchLike>(async (url, init) => {
        expect(String(url)).toBe('https://jira-unsaved.example.com/rest/api/2/myself');
        expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer unsaved-pat');
        return jsonResponse({ key: 'u2', name: 'tester', displayName: 'Tester' });
      }),
    });
    const inlineMe = await dispatchJiraApi(
      'myself',
      {
        inline: {
          name: 'default',
          url: 'https://jira-unsaved.example.com/',
          timeoutMs: 30000,
          token: 'unsaved-pat',
        },
      },
      { store: emptyStore, core: emptyCore, resolveWorkspace },
    );
    expect(inlineMe).toMatchObject({ name: 'tester', displayName: 'Tester' });
  });

  it('enforces POST top-level sessionId on workspace.current and supports two-level workspace resolution', async () => {
    const { store, core, sessions, workspaceRegistry, resolveWorkspace } = setupHost();
    const deps = {
      store,
      core,
      sessions: sessions as never,
      workspaceRegistry,
      resolveWorkspace,
    };

    // Missing or unknown sessionId -> validation
    await expect(dispatchJiraApi('workspace.current', {}, deps)).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(
      dispatchJiraApi('workspace.current', { sessionId: 'missing-sess' }, deps),
    ).rejects.toMatchObject({ code: 'validation' });

    // Level 1: cwd -> resolveByPath
    const ws1 = await dispatchJiraApi('workspace.current', { sessionId: 'sess-1' }, deps);
    expect(ws1).toMatchObject({ workspaceId: 'ws-alpha', workspaceName: 'Alpha WS', binding: null });

    // Level 2: fallback via workspaceRegistry.list().sessionIds
    const ws2 = await dispatchJiraApi('workspace.current', { sessionId: 'sess-2' }, deps);
    expect(ws2).toMatchObject({
      workspaceId: 'ws-fallback',
      workspaceName: 'Fallback WS',
      binding: null,
    });

    // Cold-start session: absent from in-memory sessions.get(), present in persisted workspaceRegistry.list().sessionIds
    await store.updateBinding('ws-fallback', { projectKey: 'COLD' });
    const wsCold = await dispatchJiraApi(
      'workspace.current',
      { sessionId: 'sess-cold-start' },
      deps,
    );
    expect(wsCold).toMatchObject({
      workspaceId: 'ws-fallback',
      workspaceName: 'Fallback WS',
      binding: { projectKey: 'COLD' },
    });
    await store.updateBinding('ws-fallback', null);

    // bindings.get includes resolved workspaceNames (omits orphan IDs) and available workspaces list
    await store.updateBinding('ws-alpha', { projectKey: 'PROJ' });
    await store.updateBinding('ws-orphan', { projectKey: 'OLD' });
    const bindingsRes = (await dispatchJiraApi('bindings.get', {}, deps)) as {
      bindings: Record<string, unknown>;
      workspaceNames: Record<string, string>;
      workspaces: Array<{ id: string; name: string }>;
    };
    expect(bindingsRes.workspaceNames).toEqual({ 'ws-alpha': 'Alpha WS' });
    expect(bindingsRes.workspaceNames['ws-orphan']).toBeUndefined();
    expect(bindingsRes.workspaces).toEqual([
      { id: 'ws-alpha', name: 'Alpha WS' },
      { id: 'ws-fallback', name: 'Fallback WS' },
    ]);
  });

  it('resolves workspace display names via get(id), path fallback, and async list()', async () => {
    const list = await listAvailableWorkspaces(
      {
        async resolveByPath() {
          return undefined;
        },
        async list() {
          return [
            { id: 'ws-1', sessionIds: ['s1'] },
            { id: 'ws-2', path: 'D:\\repo\\demo-app' },
          ];
        },
        get(id: string) {
          if (id === 'ws-1') return { id, title: 'Workspace One' };
          if (id === 'ws-extra') return { id, name: 'Extra WS' };
          return undefined;
        },
      },
      ['ws-extra', 'ws-missing'],
    );

    expect(list).toEqual([
      { id: 'ws-2', name: 'demo-app' },
      { id: 'ws-extra', name: 'Extra WS' },
      { id: 'ws-1', name: 'Workspace One' },
    ]);
  });

  it('registers 14 core tools + 3 AI binding tools with zero name collisions, bumps refreshToken on writes, and validates unbound workspace', async () => {
    const fetchMock = vi.fn<FetchLike>(async (url, init) => {
      if (String(url).endsWith('/comment') && init?.method === 'POST') {
        return jsonResponse({
          id: 'c-1',
          body: 'Updated',
          created: '2026-01-01T00:00:00Z',
          updated: '2026-01-01T00:00:00Z',
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const { store, core, resolveWorkspace } = setupHost(fetchMock);
    const tools = buildAllShellTools({ core, store, resolveWorkspace });
    expect(tools).toHaveLength(17);

    const byName = new Map(tools.map((t) => [t.name, t]));
    expect(byName.has('jira_search_issues')).toBe(true);
    expect(byName.has('jira_add_comment')).toBe(true);
    expect(byName.has('jira_panel_bind')).toBe(true);
    expect(byName.has('jira_panel_get_binding')).toBe(true);
    expect(byName.has('jira_panel_unbind')).toBe(true);

    // Core write tool bumps refreshToken
    const tokenBefore = store.getRefreshToken();
    const commentRes = await byName
      .get('jira_add_comment')!
      .execute({ key: 'PROJ-1', body: 'Updated' } as never, {} as never);
    expect(commentRes).toMatchObject({ id: 'c-1', body: 'Updated' });
    expect(store.getRefreshToken()).toBe(tokenBefore + 1);

    // AI bind tool without resolvable workspace -> validation error, no write
    const badBind = await byName
      .get('jira_panel_bind')!
      .execute({ projectKey: 'PROJ' } as never, { agent: { id: 'no-ws-session' } } as never);
    expect(badBind).toMatchObject({
      ok: false,
      error: expect.objectContaining({ code: 'validation' }),
    });
    expect(store.getBindings()).toEqual({});

    // AI bind tool with valid session -> writes binding and bumps refreshToken
    const okBind = await byName
      .get('jira_panel_bind')!
      .execute({ projectKey: 'PROJ' } as never, { agent: { id: 'sess-1' } } as never);
    expect(okBind).toEqual({ workspaceId: 'ws-alpha', binding: { projectKey: 'PROJ' } });

    const got = await byName
      .get('jira_panel_get_binding')!
      .execute({} as never, { agent: { id: 'sess-1' } } as never);
    expect(got).toEqual({ workspaceId: 'ws-alpha', binding: { projectKey: 'PROJ' } });

    const unbound = await byName
      .get('jira_panel_unbind')!
      .execute({} as never, { agent: { id: 'sess-1' } } as never);
    expect(unbound).toEqual({ workspaceId: 'ws-alpha', binding: null });
    expect(store.getBinding('ws-alpha')).toBeNull();
  });
});
