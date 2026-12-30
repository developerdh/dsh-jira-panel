import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Context } from '@deepseek-ai/cordis';
import { credentialRef } from '@deepseek-ai/dsh-credentials';
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver';
import {
  JiraBridgeError,
  normalizeBaseUrl,
  toJiraBridgeError,
  validateConnectionConfig,
  type ActivityEventType,
  type CoreContext,
  type JiraCore,
  type JiraQueryScope,
} from '@jira-bridge/core';
import { credentialRefOf, type WorkspaceBinding } from './host/config.js';
import type { HostCredentialResolver } from './host/ports.js';
import type { ShellStore } from './host/store.js';
import {
  assertSessionExists,
  listAvailableWorkspaces,
  resolveWorkspaceNameMap,
  type ResolvedWorkspace,
  type SessionsLike,
  type WorkspaceRegistryLike,
} from './host/workspace.js';

export interface JiraRoutesDeps {
  core: JiraCore;
  store: ShellStore;
  sessions?: SessionsLike;
  workspaceRegistry?: WorkspaceRegistryLike;
  credentials?: HostCredentialResolver;
  resolveWorkspace: (sessionId: string | undefined) => Promise<ResolvedWorkspace | undefined>;
}

export interface ApiEnvelopeSuccess {
  ok: true;
  value: unknown;
}

export interface ApiEnvelopeError {
  ok: false;
  error: {
    code: string;
    message: string;
    detail?: unknown;
  };
}

export type ApiEnvelope = ApiEnvelopeSuccess | ApiEnvelopeError;

type RouteBody = Record<string, unknown>;

function writeEnvelope(res: ServerResponse, envelope: ApiEnvelope): void {
  res.statusCode = 200;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(envelope));
}

function readJsonBody(req: IncomingMessage): Promise<RouteBody> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer | string) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new JiraBridgeError('validation', 'POST 请求体必须为 JSON 对象'));
          return;
        }
        resolve(parsed as RouteBody);
      } catch {
        reject(new JiraBridgeError('validation', 'POST 请求体不是合法 JSON'));
      }
    });
    req.on('error', reject);
  });
}

function coreCtxFor(store: ShellStore, connection?: unknown): CoreContext {
  const connName =
    typeof connection === 'string' && connection.trim().length > 0
      ? connection.trim()
      : store.getSettings().defaultConnection;
  return connName !== undefined ? { connectionName: connName } : {};
}

export async function dispatchJiraApi(
  method: string,
  body: RouteBody,
  deps: JiraRoutesDeps,
): Promise<unknown> {
  const { core, store } = deps;

  switch (method) {
    // ── Config & Bindings (exempt from sessionId) ──
    case 'settings.get':
      return store.getSettings();

    case 'settings.update':
      // C-10: settings.update atomically updates connections/defaultConnection/panel ONLY
      return store.updateSettings({
        connections: body.connections,
        defaultConnection: body.defaultConnection,
        panel: body.panel,
      });

    case 'bindings.get': {
      const bindings = store.getBindings();
      const workspaceNames = resolveWorkspaceNameMap(
        Object.keys(bindings),
        deps.workspaceRegistry,
      );
      const workspaces = await listAvailableWorkspaces(
        deps.workspaceRegistry,
        Object.keys(bindings),
      );
      return { bindings, workspaceNames, workspaces };
    }

    case 'bindings.update': {
      const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : '';
      const binding =
        body.binding === null ? null : (body.binding as WorkspaceBinding);
      return store.updateBinding(workspaceId, binding);
    }

    // ── Explicit Jira Query & Metadata (all 18 config/metadata/query routes exempt from sessionId) ──
    case 'query.search': {
      const rawScope = (body.scope ?? {}) as WorkspaceBinding;
      const cleanScope: JiraQueryScope = {
        ...(rawScope.projectKey !== undefined ? { projectKey: rawScope.projectKey } : {}),
        ...(rawScope.jql !== undefined ? { jql: rawScope.jql } : {}),
      };
      return core.searchIssues(
        {
          scope: cleanScope,
          startAt: body.startAt as number | undefined,
          maxResults: body.maxResults as number | undefined,
          fields: body.fields as string[] | undefined,
          connection:
            typeof body.connection === 'string' ? body.connection : undefined,
        },
        coreCtxFor(store, body.connection),
      );
    }

    case 'issue.get':
      return core.getIssue(
        String(body.key ?? ''),
        body.fields as string[] | undefined,
        coreCtxFor(store, body.connection),
      );

    case 'issue.comment.list':
      return core.getComments(
        String(body.key ?? ''),
        coreCtxFor(store, body.connection),
      );

    case 'issue.worklog.list': {
      const getWorklogs = (
        core as unknown as {
          getWorklogs?: (key: string, ctx?: unknown) => Promise<unknown>;
        }
      ).getWorklogs;
      if (!getWorklogs) return [];
      return getWorklogs(
        String(body.key ?? ''),
        coreCtxFor(store, body.connection),
      );
    }

    case 'user.search':
      return core.searchUsers(
        String(body.query ?? ''),
        body.maxResults as number | undefined,
        coreCtxFor(store, body.connection),
      );

    case 'myself': {
      const inline = body.inline;
      if (inline && typeof inline === 'object' && !Array.isArray(inline)) {
        const raw = inline as Record<string, unknown>;
        const rawUrl = typeof raw.url === 'string' ? raw.url.trim() : '';
        if (rawUrl) {
          const connName =
            typeof raw.name === 'string' && raw.name.trim().length > 0
              ? raw.name.trim()
              : 'default';
          const timeoutMs =
            raw.timeoutMs === undefined ? 30_000 : Number(raw.timeoutMs);
          const validatedConn = validateConnectionConfig({
            name: connName,
            baseUrl: normalizeBaseUrl(rawUrl),
            timeoutMs,
          });

          let token =
            typeof raw.token === 'string' && raw.token.trim().length > 0
              ? raw.token.trim()
              : undefined;

          if (!token && deps.credentials) {
            const ref = credentialRefOf(validatedConn.name);
            const resolved = await deps.credentials.resolve(credentialRef(ref));
            token = resolved?.value;
          }

          if (!token) {
            throw new JiraBridgeError('validation', '请填写 PAT 凭据后再测试连接');
          }

          return core.getMyself({
            connection: validatedConn,
            credential: { type: 'pat', token },
          });
        }
      }
      return core.getMyself(coreCtxFor(store, body.connection));
    }

    case 'project.list':
      return core.listProjects(coreCtxFor(store, body.connection));

    case 'status.list':
      return core.listStatuses(
        typeof body.projectKey === 'string' ? body.projectKey : undefined,
        coreCtxFor(store, body.connection),
      );

    case 'field.list':
      return core.listFields(coreCtxFor(store, body.connection));

    case 'issuetype.list':
      return core.listIssueTypes(coreCtxFor(store, body.connection));

    case 'createmeta.get':
      return core.getCreateMeta(
        String(body.projectKey ?? ''),
        String(body.issueTypeId ?? ''),
        coreCtxFor(store, body.connection),
      );

    case 'issue.transitions.get':
      return core.getTransitions(
        String(body.key ?? ''),
        coreCtxFor(store, body.connection),
      );

    case 'version.list':
      return core.listVersions(
        String(body.projectKey ?? ''),
        {
          ...(body.status !== undefined
            ? { status: body.status as 'unreleased' | 'released' | 'archived' | 'all' }
            : {}),
          ...(body.startAt !== undefined ? { startAt: body.startAt as number } : {}),
          ...(body.maxResults !== undefined ? { maxResults: body.maxResults as number } : {}),
        },
        coreCtxFor(store, body.connection),
      );

    case 'version.counts':
      return core.getVersionCounts(
        String(body.versionId ?? ''),
        coreCtxFor(store, body.connection),
      );

    case 'activity.list':
      return core.getActivity(
        (body.scope ?? {}) as JiraQueryScope,
        {
          ...(body.startAt !== undefined ? { startAt: body.startAt as number } : {}),
          ...(body.maxIssues !== undefined ? { maxIssues: body.maxIssues as number } : {}),
          ...(body.maxEvents !== undefined ? { maxEvents: body.maxEvents as number } : {}),
          ...(body.types !== undefined ? { types: body.types as ActivityEventType[] } : {}),
        },
        coreCtxFor(store, body.connection),
      );

    // ── Workspace-resolution route (MUST enforce POST top-level sessionId) ──
    case 'workspace.current': {
      const sessionId = await assertSessionExists(
        deps.sessions,
        body.sessionId,
        deps.workspaceRegistry,
      );
      const ws = await deps.resolveWorkspace(sessionId);
      return {
        workspaceId: ws?.id ?? null,
        workspaceName: ws?.name ?? null,
        binding: ws ? store.getBinding(ws.id) : null,
        refreshToken: store.getRefreshToken(),
      };
    }

    // ── Lightweight fallback refresh probe (exempt from sessionId) ──
    case 'refresh.status':
      return { refreshToken: store.getRefreshToken() };

    default:
      throw new JiraBridgeError('not-found', `未知路由方法：${method}`);
  }
}

export async function handleJiraHttpRequest(
  req: IncomingMessage,
  res: ServerResponse,
  deps: JiraRoutesDeps,
): Promise<void> {
  try {
    if ((req.method ?? '').toUpperCase() !== 'POST') {
      throw new JiraBridgeError('validation', `仅支持 POST 请求，收到 ${req.method ?? 'UNKNOWN'}`);
    }
    const url = new URL(req.url ?? '/', 'http://localhost');
    const pathname = url.pathname.replace(/\/+$/, '');
    const prefix = '/jira/api/';
    if (!pathname.startsWith(prefix)) {
      throw new JiraBridgeError('not-found', `无效路由路径：${pathname}`);
    }
    const method = pathname.slice(prefix.length);
    const body = await readJsonBody(req);
    const value = await dispatchJiraApi(method, body, deps);
    writeEnvelope(res, { ok: true, value });
  } catch (err) {
    const jbErr = toJiraBridgeError(err);
    writeEnvelope(res, {
      ok: false,
      error: {
        code: jbErr.code,
        message: jbErr.message,
        ...(jbErr.detail !== undefined ? { detail: jbErr.detail } : {}),
      },
    });
  }
}

export function registerJiraRoutes(ctx: Context, deps: JiraRoutesDeps): void {
  const route: WebRoute = {
    kind: 'prefix',
    path: '/jira/api',
    handler: (req, res) => handleJiraHttpRequest(req, res, deps),
  };
  ctx.effect(() => ctx.webServer.register(route), 'dsh-jira-panel: /jira/api routes');
}
