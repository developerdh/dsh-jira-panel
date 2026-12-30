import { describe, expect, it, vi } from 'vitest';
import { createJiraCore, type FetchLike } from '@jira-bridge/core';
import {
  credentialRefOf,
  validateConnections,
  validateSettingsPayload,
  validateWorkspaceBinding,
} from '../src/host/config.js';
import { createShellConfigStore, createShellCredentialsProvider } from '../src/host/ports.js';
import { createShellStore, type ShellStore } from '../src/host/store.js';

describe('dsh-jira-panel config & serialized store (Tasks 3.1 ~ 3.2)', () => {
  it('allows empty connections with empty/undefined defaultConnection', () => {
    const empty1 = validateSettingsPayload({ connections: [] });
    expect(empty1.connections).toEqual([]);
    expect(empty1.defaultConnection).toBeUndefined();
    expect(empty1.panel).toEqual({ defaultWidth: 560, refreshIntervalMs: 15000, workspaceCacheSize: 3 });

    const empty2 = validateSettingsPayload({ connections: [], defaultConnection: '' });
    expect(empty2.defaultConnection).toBeUndefined();
  });

  it('rejects case-insensitive duplicate connection names and out-of-range panel settings', () => {
    expect(() =>
      validateSettingsPayload({
        connections: [
          { name: 'Prod', url: 'https://jira-a.example.com', timeoutMs: 10000 },
          { name: 'prod', url: 'https://jira-b.example.com', timeoutMs: 10000 },
        ],
      }),
    ).toThrow(/重复/);

    expect(() =>
      validateSettingsPayload({
        connections: [],
        panel: { defaultWidth: 200, refreshIntervalMs: 15000 },
      }),
    ).toThrow(/defaultWidth/);

    expect(() =>
      validateSettingsPayload({
        connections: [],
        panel: { defaultWidth: 560, refreshIntervalMs: 1000 },
      }),
    ).toThrow(/refreshIntervalMs/);
  });

  it('keeps settings.update isolated from workspaceBindings and serializes concurrent binding writes (C-10)', async () => {
    const persistedSnapshots: Array<Record<string, unknown>> = [];
    const store = createShellStore({
      initialConfig: {
        connections: [
          {
            name: 'main',
            url: 'https://jira.example.com',
            authRef: credentialRefOf('main'),
            timeoutMs: 30000,
          },
        ],
        defaultConnection: 'main',
        workspaceBindings: { 'ws-existing': { projectKey: 'EXIST' } },
      },
      onPersist: async (snap) => {
        // Simulate async I/O latency to prove serial queue prevents lost updates
        await new Promise((r) => setTimeout(r, 15));
        persistedSnapshots.push(structuredClone(snap) as unknown as Record<string, unknown>);
      },
    });

    // settings.update MUST NOT overwrite workspaceBindings
    await store.updateSettings({
      connections: [
        { name: 'main', url: 'https://jira2.example.com', timeoutMs: 20000 },
      ],
      defaultConnection: 'main',
      panel: { defaultWidth: 640, refreshIntervalMs: 20000 },
    });
    expect(store.getBinding('ws-existing')).toEqual({ projectKey: 'EXIST' });
    expect('workspaceBindings' in store.getSettings()).toBe(false);

    // Concurrent writes to different workspaceIds must both survive
    await Promise.all([
      store.updateBinding('ws-a', { projectKey: 'ALPHA' }),
      store.updateBinding('ws-b', { jql: 'project = "BETA" ORDER BY updated DESC' }),
    ]);

    expect(store.getBindings()).toEqual({
      'ws-existing': { projectKey: 'EXIST' },
      'ws-a': { projectKey: 'ALPHA' },
      'ws-b': { jql: 'project = "BETA" ORDER BY updated DESC' },
    });

    // Unbind ws-a via null -> others untouched
    await store.updateBinding('ws-a', null);
    expect(store.getBindings()).toEqual({
      'ws-existing': { projectKey: 'EXIST' },
      'ws-b': { jql: 'project = "BETA" ORDER BY updated DESC' },
    });
    expect(persistedSnapshots.length).toBeGreaterThanOrEqual(4);
  });

  it('validates bindings through @jira-bridge/core normalizeScope and optional shell label (5B)', () => {
    expect(validateWorkspaceBinding({ projectKey: 'PROJ' })).toEqual({ projectKey: 'PROJ' });
    expect(
      validateWorkspaceBinding({ jql: 'project = "PROJ" AND status != Done', label: '  我的待办  ' }),
    ).toEqual({
      jql: 'project = "PROJ" AND status != Done',
      label: '我的待办',
    });
    // Empty/whitespace label is omitted
    expect(validateWorkspaceBinding({ jql: 'project = "PROJ"', label: '   ' })).toEqual({
      jql: 'project = "PROJ"',
    });
    expect(() =>
      validateWorkspaceBinding({ jql: 'project = "PROJ"', label: 'a'.repeat(65) }),
    ).toThrow(/64/);
    expect(() =>
      validateWorkspaceBinding({ jql: 'project = "PROJ"', label: 'bad\nlabel' }),
    ).toThrow(/控制字符/);
    expect(() => validateWorkspaceBinding({ projectKey: 'BAD"KEY' })).toThrow();
    expect(() =>
      validateWorkspaceBinding({ projectKey: 'PROJ', jql: 'status = Open' }),
    ).toThrow();
    expect(() => validateWorkspaceBinding({ jql: 'a\nb' })).toThrow();
  });

  it('enforces authRef === credentialRefOf(name) in validateConnections (Task 2.1)', () => {
    // Omitted or blank authRef -> auto-derived
    const derived = validateConnections([
      { name: 'prod-dc', url: 'https://jira.example.com/', timeoutMs: 15000 },
      { name: 'staging', url: 'https://jira-stage.example.com', authRef: '   ', timeoutMs: 15000 },
    ]);
    expect(derived[0].authRef).toBe('JIRA_TOKEN_PROD_DC');
    expect(derived[1].authRef).toBe('JIRA_TOKEN_STAGING');

    // Explicit matching authRef -> accepted
    const matched = validateConnections([
      {
        name: 'prod-dc',
        url: 'https://jira.example.com',
        authRef: 'JIRA_TOKEN_PROD_DC',
        timeoutMs: 15000,
      },
    ]);
    expect(matched[0].authRef).toBe('JIRA_TOKEN_PROD_DC');

    // Arbitrary third-party credential ref -> rejected with validation error
    expect(() =>
      validateConnections([
        {
          name: 'prod',
          url: 'https://jira.example.com',
          authRef: 'OPENAI_API_KEY',
          timeoutMs: 15000,
        },
      ]),
    ).toThrow(/JIRA_TOKEN_PROD/);

    // Cross-connection JIRA_TOKEN_* ref -> rejected with validation error
    try {
      validateConnections([
        {
          name: 'prod',
          url: 'https://jira.example.com',
          authRef: 'JIRA_TOKEN_OTHER',
          timeoutMs: 15000,
        },
      ]);
      expect.unreachable('should reject cross-connection authRef');
    } catch (err) {
      expect(err).toMatchObject({ code: 'validation' });
    }
  });

  it('re-validates authRef namespace and attaches boundBaseUrl in createShellCredentialsProvider (Task 2.2)', async () => {
    // Forged store bypassing config validation with illegal authRef -> rejects without calling hostCredentials.resolve
    const resolveSpy = vi.fn(async () => ({ value: 'secret-pat' }));
    const tamperedStore = {
      getSettings: () => ({
        connections: [
          {
            name: 'prod',
            url: 'https://jira.example.com',
            authRef: 'OPENAI_API_KEY',
            timeoutMs: 15000,
          },
        ],
        defaultConnection: 'prod',
        panel: { defaultWidth: 560, refreshIntervalMs: 15000, workspaceCacheSize: 3 },
      }),
    } as unknown as ShellStore;

    const tamperedProvider = createShellCredentialsProvider(tamperedStore, {
      resolve: resolveSpy as never,
    });
    await expect(tamperedProvider.resolve('prod')).rejects.toMatchObject({ code: 'validation' });
    expect(resolveSpy).not.toHaveBeenCalled();

    // Valid store -> resolves with boundBaseUrl and passes @jira-bridge/core validation
    const validStore = createShellStore({
      initialConfig: {
        connections: [
          {
            name: 'prod',
            url: 'https://jira.example.com/',
            authRef: 'JIRA_TOKEN_PROD',
            timeoutMs: 15000,
          },
        ],
        defaultConnection: 'prod',
      },
    });
    const provider = createShellCredentialsProvider(validStore, {
      resolve: resolveSpy as never,
    });
    const cred = await provider.resolve('prod');
    expect(cred).toEqual({
      type: 'pat',
      token: 'secret-pat',
      boundBaseUrl: 'https://jira.example.com',
    });
    expect(resolveSpy).toHaveBeenCalledTimes(1);

    // End-to-end check with @jira-bridge/core (boundBaseUrl matches connection baseUrl)
    const fetchMock = vi.fn<FetchLike>(async () =>
      new Response(JSON.stringify({ key: 'u1', name: 'alice', displayName: 'Alice' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const core = createJiraCore({
      config: createShellConfigStore(validStore),
      credentials: provider,
      fetch: fetchMock,
    });
    const me = await core.getMyself({ connectionName: 'prod' });
    expect(me).toMatchObject({ name: 'alice', displayName: 'Alice' });
  });
});
