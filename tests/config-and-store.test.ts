import { describe, expect, it } from 'vitest';
import {
  credentialRefOf,
  validateSettingsPayload,
  validateWorkspaceBinding,
} from '../src/host/config.js';
import { createShellStore } from '../src/host/store.js';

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
});
