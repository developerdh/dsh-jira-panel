import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Context } from '@deepseek-ai/cordis';
import Schema from '@deepseek-ai/schemastery';
import { createJiraCore } from '@jira-bridge/core';
import {
  DEFAULT_PANEL_WIDTH,
  DEFAULT_REFRESH_INTERVAL_MS,
  DEFAULT_WORKSPACE_CACHE_SIZE,
  type JiraShellConnection,
  type PanelDisplayConfig,
  type WorkspaceBindingMap,
} from './host/config.js';
import {
  createShellConfigStore,
  createShellCredentialsProvider,
  createShellLogger,
} from './host/ports.js';
import {
  createShellStore,
  loadPersistedConfig,
  settingsFileOf,
  type ConfigEditorFace,
} from './host/store.js';
import {
  resolveWorkspaceForSession,
  type SessionsLike,
  type WorkspaceRegistryLike,
} from './host/workspace.js';
import { registerJiraRoutes } from './routes.js';
import { registerJiraTools } from './tools/registerTools.js';

export const name = 'dsh-jira-panel';

export const inject = [
  'tools',
  'credentials',
  'webServer',
  'sessions',
  'workspaceRegistry',
];

export interface ConfigShape {
  defaultConnection?: string;
  connections: JiraShellConnection[];
  workspaceBindings: WorkspaceBindingMap;
  panel: PanelDisplayConfig;
}

export const Config: Schema<ConfigShape> = Schema.object({
  defaultConnection: Schema.string().default(''),
  connections: Schema.array(
    Schema.object({
      name: Schema.string()
        .pattern(/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/)
        .required(),
      url: Schema.string().required(),
      authRef: Schema.string().default(''),
      timeoutMs: Schema.number().default(30_000),
      deploymentMode: Schema.string(),
      apiVersion: Schema.string(),
    }),
  ).default([]),
  workspaceBindings: Schema.dict(
    Schema.object({
      projectKey: Schema.string(),
      jql: Schema.string(),
      label: Schema.string(),
    }),
  ).default({}),
  panel: Schema.object({
    defaultWidth: Schema.number().default(DEFAULT_PANEL_WIDTH),
    refreshIntervalMs: Schema.number().default(DEFAULT_REFRESH_INTERVAL_MS),
    workspaceCacheSize: Schema.number().default(DEFAULT_WORKSPACE_CACHE_SIZE),
  }),
});

function profileDataDir(): string {
  return process.env.DSH_HOME ?? join(homedir(), '.dsh');
}

function configEditorOf(ctx: Context): ConfigEditorFace | undefined {
  try {
    return (ctx as unknown as { configEditor?: ConfigEditorFace }).configEditor;
  } catch {
    return undefined;
  }
}

export async function apply(ctx: Context, config: ConfigShape): Promise<void> {
  const persistFile = settingsFileOf(profileDataDir());
  const editor = configEditorOf(ctx);
  const fileFallback = editor ? null : await loadPersistedConfig(persistFile);

  const initialConfig = fileFallback
    ? {
        connections: fileFallback.connections ?? config.connections,
        defaultConnection: fileFallback.defaultConnection ?? config.defaultConnection,
        panel: fileFallback.panel ?? config.panel,
        workspaceBindings: {
          ...(config.workspaceBindings ?? {}),
          ...(fileFallback.workspaceBindings ?? {}),
        },
      }
    : {
        connections: config.connections,
        defaultConnection: config.defaultConnection,
        panel: config.panel,
        workspaceBindings: config.workspaceBindings,
      };

  const logger = createShellLogger();
  const store = createShellStore({
    initialConfig,
    persistFile,
    configEditor: editor,
    ownPackageName: name,
    logger: (msg) => logger.warn(msg),
  });

  const core = createJiraCore({
    config: createShellConfigStore(store),
    credentials: createShellCredentialsProvider(store, ctx.credentials),
    logger,
  });

  const sessions = ctx.sessions as unknown as SessionsLike | undefined;
  const workspaceRegistry = (
    ctx as unknown as { workspaceRegistry?: WorkspaceRegistryLike }
  ).workspaceRegistry;

  const resolveWorkspace = (sessionId: string | undefined) =>
    resolveWorkspaceForSession(sessionId, { sessions, workspaceRegistry });

  registerJiraTools(ctx, { core, store, resolveWorkspace });
  registerJiraRoutes(ctx, {
    core,
    store,
    sessions,
    workspaceRegistry,
    credentials: ctx.credentials,
    resolveWorkspace,
  });
}
