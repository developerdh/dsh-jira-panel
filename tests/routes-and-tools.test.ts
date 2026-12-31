import { describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { createJiraCore, JiraBridgeError, type FetchLike, type JiraCore } from '@jira-bridge/core';
import {
  createShellConfigStore,
  createShellCredentialsProvider,
  createShellLogger,
} from '../src/host/ports.js';
import { createShellStore } from '../src/host/store.js';
import { listAvailableWorkspaces, resolveWorkspaceForSession } from '../src/host/workspace.js';
import { dispatchJiraApi, handleJiraHttpRequest, registerJiraRoutes } from '../src/routes.js';
import { buildAllShellTools, registerJiraTools } from '../src/tools/registerTools.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('host routes, core 19 tools + 3 AI binding tools & workspace resolution (Tasks 1.2, 1.3)', () => {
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

  it('registers 20 core tools + 3 AI binding tools with zero name collisions, preserves object-array attachments schema, bumps refreshToken on writes, and validates unbound workspace', async () => {
    const fetchMock = vi.fn<FetchLike>(async (url, init) => {
      if (String(url).endsWith('/attachments') && init?.method === 'POST') {
        return jsonResponse([
          {
            id: 'att-1',
            filename: 'proof.txt',
            size: 4,
            mimeType: 'text/plain',
            created: '2026-01-01T00:00:00Z',
            content: 'https://jira.example.com/secure/attachment/att-1/proof.txt',
          },
        ]);
      }
      if (String(url).includes('/issue/PROJ-1?fields=attachment') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({
          fields: {
            attachment: [
              {
                id: 'att-1',
                filename: 'proof.txt',
                size: 4,
                mimeType: 'text/plain',
                created: '2026-01-01T00:00:00Z',
                content: 'https://jira.example.com/secure/attachment/att-1/proof.txt',
              },
            ],
          },
        });
      }
      if (String(url).endsWith('/attachment/att-1') && init?.method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      if (String(url).endsWith('/comment') && init?.method === 'POST') {
        return jsonResponse({
          id: 'c-1',
          body: JSON.parse(String(init.body)).body,
          created: '2026-01-01T00:00:00Z',
          updated: '2026-01-01T00:00:00Z',
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const { store, core, resolveWorkspace } = setupHost(fetchMock);
    const tools = buildAllShellTools({ core, store, resolveWorkspace });
    expect(tools).toHaveLength(23);

    const byName = new Map(tools.map((t) => [t.name, t]));
    expect(byName.has('jira_search_issues')).toBe(true);
    expect(byName.has('jira_add_comment')).toBe(true);
    expect(byName.has('jira_issue_attachment')).toBe(true);
    expect(byName.has('jira_get_worklogs')).toBe(true);
    expect(byName.has('jira_add_worklog')).toBe(true);
    expect(byName.has('jira_list_versions')).toBe(true);
    expect(byName.has('jira_get_version_counts')).toBe(true);
    expect(byName.has('jira_get_activity')).toBe(true);
    expect(byName.has('jira_panel_bind')).toBe(true);
    expect(byName.has('jira_panel_get_binding')).toBe(true);
    expect(byName.has('jira_panel_unbind')).toBe(true);

    // Object-array attachments schema preserved for dsh-tools
    for (const name of ['jira_issue_attachment', 'jira_add_comment', 'jira_transition_issue']) {
      const schema = byName.get(name)!.parameters as {
        properties?: Record<string, { type?: string; items?: { type?: string } }>;
      };
      expect(schema.properties?.attachments?.type).toBe('array');
      expect(schema.properties?.attachments?.items?.type).toBe('object');
    }

    // Core write tools (attachment add/delete & comment) bump refreshToken, while attachment list does not
    const tokenBefore = store.getRefreshToken();
    const attAddRes = await byName
      .get('jira_issue_attachment')!
      .execute(
        {
          key: 'PROJ-1',
          attachments: [{ contentBase64: Buffer.from('test').toString('base64'), filename: 'proof.txt' }],
        } as never,
        {} as never,
      );
    expect(attAddRes).toEqual([expect.objectContaining({ id: 'att-1', filename: 'proof.txt' })]);
    expect(store.getRefreshToken()).toBe(tokenBefore + 1);

    const attListRes = await byName
      .get('jira_issue_attachment')!
      .execute({ action: 'list', key: 'PROJ-1' } as never, {} as never);
    expect(attListRes).toEqual([expect.objectContaining({ id: 'att-1', filename: 'proof.txt' })]);
    expect(store.getRefreshToken()).toBe(tokenBefore + 1);

    const attDeleteRes = await byName
      .get('jira_issue_attachment')!
      .execute({ action: 'delete', attachmentId: 'att-1' } as never, {} as never);
    expect(attDeleteRes).toEqual({ deleted: true, attachmentId: 'att-1' });
    expect(store.getRefreshToken()).toBe(tokenBefore + 2);

    const commentRes = await byName
      .get('jira_add_comment')!
      .execute(
        {
          key: 'PROJ-1',
          body: 'Updated',
          attachments: [{ contentBase64: Buffer.from('test').toString('base64'), filename: 'proof.txt' }],
        } as never,
        {} as never,
      );
    expect(commentRes).toMatchObject({
      id: 'c-1',
      body: 'Updated\n\n[^proof.txt]',
      uploadedAttachments: [expect.objectContaining({ id: 'att-1', filename: 'proof.txt' })],
    });
    expect(store.getRefreshToken()).toBe(tokenBefore + 3);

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

  it('forwards version.list / version.counts / activity.list without sessionId and preserves unified HTTP-200 envelope and error codes', async () => {
    const { store, resolveWorkspace } = setupHost();
    const versions = {
      items: [
        { id: '10010', name: 'v1.1', released: false, archived: false, overdue: false },
      ],
      total: 1,
      startAt: 0,
      maxResults: 20,
      hasMore: false,
    };
    const counts = {
      issuesFixedCount: 12,
      issuesUnresolvedCount: 3,
      issuesResolvedCount: 9,
      issuesAffectedCount: 1,
    };
    const activity = {
      items: [
        {
          id: 'created:PROJ-1',
          type: 'created',
          issueKey: 'PROJ-1',
          issueSummary: 'Sample',
          timestamp: '2026-12-27T10:00:00.000+0800',
        },
      ],
      nextStartAt: 15,
      watermark: '2026-12-27T10:00:00.000+0800',
      hasMore: false,
    };

    const listVersions = vi.fn(async (projectKey: string, opts?: unknown) => {
      expect(projectKey).toBe('PROJ');
      expect(opts).toEqual({ status: 'unreleased', startAt: 0, maxResults: 20 });
      return versions;
    });
    const getVersionCounts = vi.fn(async (versionId: string) => {
      expect(versionId).toBe('10010');
      return counts;
    });
    const getActivity = vi.fn(async (scope: unknown, opts?: unknown) => {
      expect(scope).toEqual({ projectKey: 'PROJ' });
      expect(opts).toEqual({ startAt: 0, maxIssues: 15, types: ['created'] });
      return activity;
    });
    const stubCore = {
      listVersions,
      getVersionCounts,
      getActivity,
    } as unknown as JiraCore;
    const deps = { core: stubCore, store, resolveWorkspace };

    expect(
      await dispatchJiraApi(
        'version.list',
        { projectKey: 'PROJ', status: 'unreleased', startAt: 0, maxResults: 20 },
        deps,
      ),
    ).toEqual(versions);
    expect(await dispatchJiraApi('version.counts', { versionId: '10010' }, deps)).toEqual(counts);
    expect(
      await dispatchJiraApi(
        'activity.list',
        { scope: { projectKey: 'PROJ' }, startAt: 0, maxIssues: 15, types: ['created'] },
        deps,
      ),
    ).toEqual(activity);

    // Unified HTTP-200 envelope via real request handler (no sessionId anywhere)
    const callHttp = async (
      method: string,
      body: unknown,
      options?: {
        coreOverride?: JiraCore;
        headers?: Record<string, string>;
        peer?: { principal?: { kind?: string } };
      },
    ) => {
      const req = new EventEmitter() as EventEmitter & {
        method: string;
        url: string;
        headers: Record<string, string>;
      };
      req.method = 'POST';
      req.url = `/jira/api/${method}`;
      req.headers = options?.headers ?? {
        host: '127.0.0.1:3080',
        origin: 'http://127.0.0.1:3080',
        'content-type': 'application/json; charset=utf-8',
      };
      const chunks: string[] = [];
      const resHeaders: Record<string, string> = {};
      const res = {
        statusCode: 0,
        setHeader: (k: string, v: string) => {
          resHeaders[k.toLowerCase()] = v;
        },
        end: (payload: string) => chunks.push(payload),
      };
      const done = handleJiraHttpRequest(
        req as never,
        res as never,
        {
          ...deps,
          ...(options?.coreOverride ? { core: options.coreOverride } : {}),
        },
        options?.peer,
      );
      req.emit('data', Buffer.from(JSON.stringify(body)));
      req.emit('end');
      await done;
      return {
        statusCode: res.statusCode,
        headers: resHeaders,
        json: JSON.parse(chunks[0]) as {
          ok: boolean;
          value?: unknown;
          error?: { code: string; message: string };
        },
      };
    };

    const okRes = await callHttp('version.counts', { versionId: '10010' });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json).toEqual({ ok: true, value: counts });

    const failingCore = {
      listVersions: vi.fn(async () => {
        throw new JiraBridgeError('unauthorized', 'token expired');
      }),
    } as unknown as JiraCore;
    const errRes = await callHttp('version.list', { projectKey: 'PROJ' }, { coreOverride: failingCore });
    expect(errRes.statusCode).toBe(200);
    expect(errRes.json).toEqual({
      ok: false,
      error: { code: 'unauthorized', message: 'token expired' },
    });
  });

  it('forwards the three new routes through real @jira-bridge/core with expected REST endpoints', async () => {
    const urls: string[] = [];
    const fetchMock = vi.fn<FetchLike>(async (url, init) => {
      const u = String(url);
      urls.push(u);
      if (u.includes('/rest/api/2/project/PROJ/version?')) {
        return jsonResponse({
          startAt: 0,
          maxResults: 50,
          total: 1,
          isLast: true,
          values: [{ id: '10010', name: 'v1.0', released: false, archived: false, overdue: false }],
        });
      }
      if (u.endsWith('/rest/api/2/version/10010/relatedIssueCounts')) {
        return jsonResponse({ issuesFixedCount: 10, issuesAffectedCount: 1 });
      }
      if (u.endsWith('/rest/api/2/version/10010/unresolvedIssueCount')) {
        return jsonResponse(3);
      }
      if (u.endsWith('/rest/api/2/search')) {
        expect((init?.body as string)).toContain('ORDER BY updated DESC');
        return jsonResponse({
          startAt: 0,
          maxResults: 15,
          total: 1,
          issues: [],
        });
      }
      throw new Error(`Unexpected URL: ${u}`);
    });
    const { store, core, resolveWorkspace } = setupHost(fetchMock);
    const realDeps = { store, core, resolveWorkspace };

    const versions = (await dispatchJiraApi(
      'version.list',
      { projectKey: 'PROJ', status: 'unreleased', startAt: 0, maxResults: 20 },
      realDeps,
    )) as { items: Array<{ id: string; name: string }>; total: number; startAt: number; maxResults: number; hasMore: boolean };
    expect(versions).toMatchObject({
      items: [{ id: '10010', name: 'v1.0' }],
      total: 1,
      startAt: 0,
      maxResults: 20,
      hasMore: false,
    });

    const counts = await dispatchJiraApi('version.counts', { versionId: '10010' }, realDeps);
    expect(counts).toEqual({
      issuesFixedCount: 10,
      issuesUnresolvedCount: 3,
      issuesResolvedCount: 7,
      issuesAffectedCount: 1,
    });

    const activity = await dispatchJiraApi(
      'activity.list',
      { scope: { projectKey: 'PROJ' }, startAt: 0 },
      realDeps,
    );
    expect(activity).toMatchObject({ items: [], nextStartAt: 0, hasMore: false });
    expect(urls.some((u) => u.includes('/rest/api/2/project/PROJ/version?'))).toBe(true);
    expect(urls.some((u) => u.endsWith('/rest/api/2/version/10010/relatedIssueCounts'))).toBe(true);
    expect(urls.some((u) => u.endsWith('/rest/api/2/version/10010/unresolvedIssueCount'))).toBe(true);
  });

  it('registers and fully disposes all 23 tools on context teardown (C-04)', () => {
    const { store, core, resolveWorkspace } = setupHost();
    const registered = new Set<string>();
    const disposers: Array<() => void> = [];
    let disposeEffect: (() => void) | undefined;
    const fakeCtx = {
      tools: {
        register: (tool: { name: string }) => {
          registered.add(tool.name);
          const dispose = () => registered.delete(tool.name);
          disposers.push(dispose);
          return dispose;
        },
      },
      effect: (fn: () => () => void) => {
        disposeEffect = fn();
      },
    };
    registerJiraTools(fakeCtx as never, { core, store, resolveWorkspace });
    expect(registered.size).toBe(23);
    expect(disposers).toHaveLength(23);
    expect(disposeEffect).toBeTypeOf('function');
    disposeEffect!();
    expect(registered.size).toBe(0);
  });

  it('registers /jira/api prefix route with auth: required and forwards peer (Task 3.1)', async () => {
    const { store, core, resolveWorkspace } = setupHost();
    const registeredRoutes: Array<Record<string, unknown>> = [];
    let disposeEffect: (() => void) | undefined;
    const fakeCtx = {
      webServer: {
        register: (route: Record<string, unknown>) => {
          registeredRoutes.push(route);
          return () => {};
        },
      },
      effect: (fn: () => () => void) => {
        disposeEffect = fn();
      },
    };

    registerJiraRoutes(fakeCtx as never, { core, store, resolveWorkspace });
    expect(registeredRoutes).toHaveLength(1);
    expect(registeredRoutes[0]).toMatchObject({
      kind: 'prefix',
      path: '/jira/api',
      auth: 'required',
    });

    // Verify handler forwards peer to handleJiraHttpRequest
    const handler = registeredRoutes[0].handler as (
      req: unknown,
      res: unknown,
      peer?: unknown,
    ) => Promise<void>;
    const req = new EventEmitter() as EventEmitter & {
      method: string;
      url: string;
      headers: Record<string, string>;
    };
    req.method = 'POST';
    req.url = '/jira/api/settings.get';
    req.headers = {
      host: '127.0.0.1:3080',
      origin: 'http://127.0.0.1:3080',
      'content-type': 'application/json',
    };
    const chunks: string[] = [];
    const resHeaders: Record<string, string> = {};
    const res = {
      statusCode: 0,
      setHeader: (k: string, v: string) => {
        resHeaders[k.toLowerCase()] = v;
      },
      end: (payload: string) => chunks.push(payload),
    };
    await handler(req, res, { principal: { kind: 'guest' } });
    expect(res.statusCode).toBe(403);
    expect(resHeaders['cache-control']).toBe('no-store');
    expect(JSON.parse(chunks[0])).toMatchObject({
      ok: false,
      error: { code: 'forbidden' },
    });
    disposeEffect?.();
  });

  it('enforces owner peer, same-origin defense-in-depth, and JSON Content-Type across all /jira/api/* routes (Task 3.2)', async () => {
    const { store, core, resolveWorkspace } = setupHost();
    const deps = { core, store, resolveWorkspace };

    const sendReq = async (
      headers: Record<string, string>,
      peer?: { principal?: { kind?: string } },
      path = '/jira/api/settings.get',
    ) => {
      const req = new EventEmitter() as EventEmitter & {
        method: string;
        url: string;
        headers: Record<string, string>;
      };
      req.method = 'POST';
      req.url = path;
      req.headers = headers;
      const chunks: string[] = [];
      const resHeaders: Record<string, string> = {};
      const res = {
        statusCode: 0,
        setHeader: (k: string, v: string) => {
          resHeaders[k.toLowerCase()] = v;
        },
        end: (payload: string) => chunks.push(payload),
      };
      const done = handleJiraHttpRequest(req as never, res as never, deps, peer);
      req.emit('data', Buffer.from('{}'));
      req.emit('end');
      await done;
      return {
        statusCode: res.statusCode,
        headers: resHeaders,
        json: JSON.parse(chunks[0]) as { ok: boolean; error?: { code: string } },
      };
    };

    // Non-owner peer -> 403 no-store
    const nonOwner = await sendReq(
      { host: '127.0.0.1:3080', origin: 'http://127.0.0.1:3080', 'content-type': 'application/json' },
      { principal: { kind: 'member' } },
    );
    expect(nonOwner.statusCode).toBe(403);
    expect(nonOwner.headers['cache-control']).toBe('no-store');
    expect(nonOwner.json).toMatchObject({ ok: false, error: { code: 'forbidden' } });

    // Owner peer -> allowed (200)
    const ownerOk = await sendReq(
      { host: '127.0.0.1:3080', origin: 'http://127.0.0.1:3080', 'content-type': 'application/json' },
      { principal: { kind: 'owner' } },
    );
    expect(ownerOk.statusCode).toBe(200);
    expect(ownerOk.json.ok).toBe(true);

    // Sec-Fetch-Site: cross-site -> 403 no-store
    const crossSite = await sendReq({
      host: '127.0.0.1:3080',
      'sec-fetch-site': 'cross-site',
      'content-type': 'application/json',
    });
    expect(crossSite.statusCode).toBe(403);
    expect(crossSite.headers['cache-control']).toBe('no-store');
    expect(crossSite.json).toMatchObject({ ok: false, error: { code: 'forbidden' } });

    // Cross-authority Origin -> 403 no-store
    const crossOrigin = await sendReq({
      host: '127.0.0.1:3080',
      origin: 'https://evil.example',
      'content-type': 'application/json',
    });
    expect(crossOrigin.statusCode).toBe(403);
    expect(crossOrigin.headers['cache-control']).toBe('no-store');
    expect(crossOrigin.json).toMatchObject({ ok: false, error: { code: 'forbidden' } });

    // Origin: null -> 403 no-store
    const nullOrigin = await sendReq({
      host: '127.0.0.1:3080',
      origin: 'null',
      'content-type': 'application/json',
    });
    expect(nullOrigin.statusCode).toBe(403);
    expect(nullOrigin.headers['cache-control']).toBe('no-store');
    expect(nullOrigin.json).toMatchObject({ ok: false, error: { code: 'forbidden' } });

    // Missing Origin + cross-authority Referer -> 403 no-store
    const crossReferer = await sendReq({
      host: '127.0.0.1:3080',
      referer: 'https://evil.example/phish.html',
      'content-type': 'application/json',
    });
    expect(crossReferer.statusCode).toBe(403);
    expect(crossReferer.headers['cache-control']).toBe('no-store');
    expect(crossReferer.json).toMatchObject({ ok: false, error: { code: 'forbidden' } });

    // HTTPS reverse proxy same-authority Origin + Host -> allowed (200)
    const httpsProxyOk = await sendReq({
      host: 'dsh.example',
      origin: 'https://dsh.example',
      'sec-fetch-site': 'same-origin',
      'content-type': 'APPLICATION/JSON; charset=utf-8',
    });
    expect(httpsProxyOk.statusCode).toBe(200);
    expect(httpsProxyOk.json.ok).toBe(true);

    // Non-JSON Content-Type -> 415 no-store validation
    const textPlain = await sendReq({
      host: '127.0.0.1:3080',
      origin: 'http://127.0.0.1:3080',
      'content-type': 'text/plain',
    });
    expect(textPlain.statusCode).toBe(415);
    expect(textPlain.headers['cache-control']).toBe('no-store');
    expect(textPlain.json).toMatchObject({ ok: false, error: { code: 'validation' } });

    const formEncoded = await sendReq({
      host: '127.0.0.1:3080',
      origin: 'http://127.0.0.1:3080',
      'content-type': 'application/x-www-form-urlencoded',
    });
    expect(formEncoded.statusCode).toBe(415);
    expect(formEncoded.headers['cache-control']).toBe('no-store');
    expect(formEncoded.json).toMatchObject({ ok: false, error: { code: 'validation' } });
  });

  it('blocks myself inline PAT exfiltration when inline.url differs from saved connection URL and token is omitted (Task 3.3)', async () => {
    const { store, resolveWorkspace } = setupHost();
    const resolveCredSpy = vi.fn(async () => ({ value: 'saved-pat-secret' }));
    const getMyselfSpy = vi.fn(async () => ({
      id: 'u1',
      name: 'alice',
      displayName: 'Alice',
    }));
    const deps = {
      store,
      core: { getMyself: getMyselfSpy } as unknown as JiraCore,
      credentials: { resolve: resolveCredSpy as never },
      resolveWorkspace,
    };

    // Tampered URL without inline.token -> validation error, neither credentials.resolve nor core.getMyself called
    await expect(
      dispatchJiraApi(
        'myself',
        {
          inline: {
            name: 'dc',
            url: 'https://attacker.example.com/',
            timeoutMs: 15000,
          },
        },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'validation' });
    expect(resolveCredSpy).not.toHaveBeenCalled();
    expect(getMyselfSpy).not.toHaveBeenCalled();

    // Unsaved connection name without inline.token -> validation error
    await expect(
      dispatchJiraApi(
        'myself',
        {
          inline: {
            name: 'unsaved',
            url: 'https://jira.example.com',
            timeoutMs: 15000,
          },
        },
        deps,
      ),
    ).rejects.toMatchObject({ code: 'validation' });
    expect(resolveCredSpy).not.toHaveBeenCalled();
    expect(getMyselfSpy).not.toHaveBeenCalled();

    // Matching saved connection (case-insensitive name & normalized URL) without inline.token -> allowed with boundBaseUrl
    const okRes = await dispatchJiraApi(
      'myself',
      {
        inline: {
          name: 'DC',
          url: 'https://jira.example.com',
          timeoutMs: 15000,
        },
      },
      deps,
    );
    expect(okRes).toMatchObject({ name: 'alice', displayName: 'Alice' });
    expect(resolveCredSpy).toHaveBeenCalledTimes(1);
    expect(getMyselfSpy).toHaveBeenCalledWith({
      connection: expect.objectContaining({
        name: 'DC',
        baseUrl: 'https://jira.example.com',
      }),
      credential: {
        type: 'pat',
        token: 'saved-pat-secret',
        boundBaseUrl: 'https://jira.example.com',
      },
    });
  });
});
