import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { JiraBridgeError } from '@jira-bridge/core';
import {
  defaultPanelConfig,
  validateSettingsPayload,
  validateWorkspaceBinding,
  type JiraSettingsPayload,
  type JiraStoredConfig,
  type WorkspaceBinding,
  type WorkspaceBindingMap,
} from './config.js';

export interface ConfigEditorFace {
  entries(): Array<{ options: { name: string } }>;
  edit(
    entry: unknown,
    change: (
      current: Record<string, unknown>,
      inherited: Record<string, unknown>,
    ) => Record<string, unknown>,
  ): Promise<void>;
}

export interface ShellStoreOptions {
  initialConfig?: Partial<JiraStoredConfig>;
  persistFile?: string;
  configEditor?: ConfigEditorFace;
  ownPackageName?: string;
  onPersist?: (snapshot: JiraStoredConfig) => Promise<void>;
  logger?: (msg: string) => void;
}

export interface ShellStore {
  getSettings(): JiraSettingsPayload;
  updateSettings(next: unknown): Promise<JiraSettingsPayload>;
  getBindings(): WorkspaceBindingMap;
  getBinding(workspaceId: string): WorkspaceBinding | null;
  updateBinding(
    workspaceId: string,
    binding: WorkspaceBinding | null,
  ): Promise<{ workspaceId: string; binding: WorkspaceBinding | null }>;
  getRefreshToken(): number;
  bumpRefreshToken(): number;
}

export function settingsFileOf(dataDir: string): string {
  return join(dataDir, 'dsh-jira-panel', 'settings.json');
}

export async function loadPersistedConfig(file: string): Promise<Partial<JiraStoredConfig> | null> {
  try {
    const raw = await readFile(file, 'utf8');
    const parsed = JSON.parse(raw) as Partial<JiraStoredConfig>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    return null;
  }
}

async function atomicWriteJson(file: string, data: unknown): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  await writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
  await rename(tmp, file);
}

function cloneSettings(state: JiraStoredConfig): JiraSettingsPayload {
  return {
    connections: state.connections.map((c) => ({ ...c })),
    ...(state.defaultConnection !== undefined
      ? { defaultConnection: state.defaultConnection }
      : {}),
    panel: { ...state.panel },
  };
}

function cloneBindings(bindings: WorkspaceBindingMap): WorkspaceBindingMap {
  const out: WorkspaceBindingMap = {};
  for (const [k, v] of Object.entries(bindings)) {
    out[k] = { ...v };
  }
  return out;
}

function sanitizeInitialBindings(raw: unknown): WorkspaceBindingMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: WorkspaceBindingMap = {};
  for (const [wsId, binding] of Object.entries(raw as Record<string, unknown>)) {
    if (!wsId || !binding || typeof binding !== 'object') continue;
    try {
      out[wsId] = validateWorkspaceBinding(binding as WorkspaceBinding);
    } catch {
      // Ignore corrupt initial binding entries
    }
  }
  return out;
}

export function createShellStore(options: ShellStoreOptions = {}): ShellStore {
  const validatedSettings = validateSettingsPayload({
    connections: options.initialConfig?.connections ?? [],
    defaultConnection: options.initialConfig?.defaultConnection,
    panel: options.initialConfig?.panel ?? defaultPanelConfig(),
  });

  const state: JiraStoredConfig = {
    ...validatedSettings,
    workspaceBindings: sanitizeInitialBindings(options.initialConfig?.workspaceBindings),
  };

  let refreshToken = 0;
  // In-process serial write queue (C-10: prevents concurrent read-merge-write lost updates)
  let writeQueue: Promise<unknown> = Promise.resolve();

  function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
    const next = writeQueue.then(task, task);
    writeQueue = next.catch(() => {});
    return next;
  }

  async function persistSnapshot(): Promise<void> {
    const snapshot: JiraStoredConfig = {
      ...cloneSettings(state),
      workspaceBindings: cloneBindings(state.workspaceBindings),
    };

    if (options.onPersist) {
      await options.onPersist(snapshot);
      return;
    }

    if (options.configEditor && options.ownPackageName) {
      const entry = options.configEditor
        .entries()
        .find((e) => e.options.name === options.ownPackageName);
      if (entry) {
        // Do not await configEditor.edit inside HTTP handlers: edit triggers Cordis Loader
        // reconcile which unloads routes mid-response; fall back to JSON file on failure.
        void options.configEditor
          .edit(entry, (current) => ({
            ...current,
            connections: snapshot.connections,
            defaultConnection: snapshot.defaultConnection ?? '',
            panel: snapshot.panel,
            workspaceBindings: snapshot.workspaceBindings,
          }))
          .catch(async (err) => {
            options.logger?.(
              `configEditor persist failed (${err instanceof Error ? err.message : String(err)}); falling back to JSON file`,
            );
            if (options.persistFile) {
              await atomicWriteJson(options.persistFile, snapshot).catch(() => {});
            }
          });
        return;
      }
    }

    if (options.persistFile) {
      await atomicWriteJson(options.persistFile, snapshot);
    }
  }

  return {
    getSettings(): JiraSettingsPayload {
      return cloneSettings(state);
    },

    async updateSettings(next: unknown): Promise<JiraSettingsPayload> {
      const validated = validateSettingsPayload(next);
      return enqueueWrite(async () => {
        // C-10: settings.update atomically updates connections/defaultConnection/panel ONLY;
        // workspaceBindings is preserved untouched.
        state.connections = validated.connections.map((c) => ({ ...c }));
        state.defaultConnection = validated.defaultConnection;
        state.panel = { ...validated.panel };
        await persistSnapshot();
        refreshToken++;
        return cloneSettings(state);
      });
    },

    getBindings(): WorkspaceBindingMap {
      return cloneBindings(state.workspaceBindings);
    },

    getBinding(workspaceId: string): WorkspaceBinding | null {
      const found = state.workspaceBindings[workspaceId];
      return found ? { ...found } : null;
    },

    async updateBinding(
      workspaceId: string,
      binding: WorkspaceBinding | null,
    ): Promise<{ workspaceId: string; binding: WorkspaceBinding | null }> {
      const trimmedId = typeof workspaceId === 'string' ? workspaceId.trim() : '';
      if (!trimmedId) {
        throw new JiraBridgeError('validation', 'workspaceId 必须为非空字符串');
      }

      const normalizedBinding =
        binding === null ? null : validateWorkspaceBinding(binding);

      return enqueueWrite(async () => {
        if (normalizedBinding === null) {
          delete state.workspaceBindings[trimmedId];
        } else {
          state.workspaceBindings[trimmedId] = { ...normalizedBinding };
        }
        await persistSnapshot();
        refreshToken++;
        return {
          workspaceId: trimmedId,
          binding: normalizedBinding ? { ...normalizedBinding } : null,
        };
      });
    },

    getRefreshToken(): number {
      return refreshToken;
    },

    bumpRefreshToken(): number {
      refreshToken++;
      return refreshToken;
    },
  };
}
