import type { Context } from '@deepseek-ai/cordis';
import { defineTool, type ToolDefinition as DshToolDefinition, type ToolRunContext } from '@deepseek-ai/dsh-tools';
import type { JsonValue } from '@deepseek-ai/dsh-util-values';
import {
  JiraBridgeError,
  toToolResultError,
  type JiraCore,
  type JsonSchema,
  type ToolDefinition as CoreToolDefinition,
} from '@jira-bridge/core';
import type { WorkspaceBinding } from '../host/config.js';
import type { ShellStore } from '../host/store.js';
import type { ResolvedWorkspace } from '../host/workspace.js';

export const CORE_WRITE_TOOL_NAMES = new Set([
  'jira_add_comment',
  'jira_issue_attachment',
  'jira_add_worklog',
  'jira_transition_issue',
  'jira_assign_issue',
]);

export const SHELL_BINDING_TOOL_NAMES = [
  'jira_panel_get_binding',
  'jira_panel_bind',
  'jira_panel_unbind',
] as const;

export function textContent(value: unknown): Array<{ type: 'text'; text: string }> {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return [{ type: 'text', text }];
}

function dropUndefined(value: unknown): unknown {
  if (value === undefined) return null;
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => dropUndefined(item));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v === undefined) continue;
    out[k] = dropUndefined(v);
  }
  return out;
}

/** Lossless-JSON sanitizer required by @deepseek-ai/dsh-tools snapshotJsonValue */
export function asJson(value: unknown): JsonValue {
  return dropUndefined(value) as JsonValue;
}

function toDshParameters(inputSchema: JsonSchema): Record<string, unknown> {
  const props = (inputSchema.properties ?? {}) as Record<string, JsonSchema>;
  const requiredSet = new Set(
    Array.isArray(inputSchema.required) ? (inputSchema.required as string[]) : [],
  );
  const out: Record<string, unknown> = {};

  for (const [key, propSchema] of Object.entries(props)) {
    const isRequired = requiredSet.has(key);
    const propType = typeof propSchema.type === 'string' ? propSchema.type : undefined;

    if (propType === 'string' || propType === 'integer' || propType === 'number' || propType === 'boolean') {
      out[key] = {
        type: propType,
        ...(isRequired ? { required: true } : {}),
        ...(typeof propSchema.description === 'string'
          ? { description: propSchema.description }
          : {}),
      };
    } else if (propType === 'array') {
      const itemsSchema =
        propSchema.items && typeof propSchema.items === 'object'
          ? (propSchema.items as JsonSchema)
          : undefined;
      const itemsType = typeof itemsSchema?.type === 'string' ? itemsSchema.type : 'string';
      out[key] = {
        type: 'array',
        items:
          itemsType === 'object'
            ? { type: 'object', additionalProperties: true }
            : { type: itemsType },
        ...(isRequired ? { required: true } : {}),
        ...(typeof propSchema.description === 'string'
          ? { description: propSchema.description }
          : {}),
      };
    } else {
      // object or oneOf (e.g. scope, fields) -> accept object; exact schema enforced by core execute
      out[key] = {
        type: 'object',
        additionalProperties: true,
        ...(isRequired ? { required: true } : {}),
        ...(typeof propSchema.description === 'string'
          ? { description: propSchema.description }
          : {}),
      };
    }
  }

  return out;
}

export interface RegisterJiraToolsDeps {
  core: JiraCore;
  store: ShellStore;
  resolveWorkspace: (sessionId: string | undefined) => Promise<ResolvedWorkspace | undefined>;
  sessionIdOf?: (exec: ToolRunContext) => string | undefined;
}

export function buildCoreDshTools(
  core: JiraCore,
  store: ShellStore,
): DshToolDefinition[] {
  const definitions: CoreToolDefinition[] = core.tools.select({ mode: 'all' });

  return definitions.map((def) =>
    defineTool({
      name: def.name,
      description: def.description,
      parameters: toDshParameters(def.inputSchema) as never,
      output: {
        schema: { type: 'json', description: `ToolResult for ${def.name}` },
        render: (_args, value) => textContent(value),
      },
      async execute(args: Record<string, unknown>) {
        const defaultConnection = store.getSettings().defaultConnection;
        const result = await def.execute(args, {
          ...(defaultConnection !== undefined ? { connectionName: defaultConnection } : {}),
        });
        if (result.ok) {
          const isReadOnlyAttachmentList =
            def.name === 'jira_issue_attachment' && args.action === 'list';
          if (CORE_WRITE_TOOL_NAMES.has(def.name) && !isReadOnlyAttachmentList) {
            store.bumpRefreshToken();
          }
          return asJson(result.value === undefined ? { ok: true } : result.value);
        }
        return asJson({ ok: false, error: result.error });
      },
    }),
  );
}

export function buildBindingDshTools(deps: RegisterJiraToolsDeps): DshToolDefinition[] {
  const getSessionId = (exec: ToolRunContext): string | undefined =>
    deps.sessionIdOf ? deps.sessionIdOf(exec) : exec.agent?.id;

  return [
    defineTool({
      name: 'jira_panel_get_binding',
      description: '读取当前工作区的 Jira 面板绑定配置（projectKey 或 jql）。',
      parameters: {},
      output: {
        schema: { type: 'json', description: '{ workspaceId, binding }' },
        render: (_args, value) => textContent(value),
      },
      async execute(_args, exec) {
        const ws = await deps.resolveWorkspace(getSessionId(exec));
        if (!ws) {
          return asJson({ workspaceId: null, binding: null });
        }
        return asJson({
          workspaceId: ws.id,
          binding: deps.store.getBinding(ws.id),
        });
      },
    }),

    defineTool({
      name: 'jira_panel_bind',
      description:
        '为当前工作区设置 Jira 面板绑定范围（projectKey 与 jql 互斥且至少提供一个），写入后触发面板刷新。',
      parameters: {
        projectKey: { type: 'string', description: 'Jira 项目 KEY（如 PROJ，与 jql 互斥）' },
        jql: { type: 'string', description: '自定义 JQL 查询（与 projectKey 互斥）' },
        label: { type: 'string', description: '可选：自定义 JQL 的显示名称（≤64 字符）' },
      },
      output: {
        schema: { type: 'json', description: '{ workspaceId, binding }' },
        render: (_args, value) => textContent(value),
      },
      async execute(args, exec) {
        try {
          const ws = await deps.resolveWorkspace(getSessionId(exec));
          if (!ws) {
            throw new JiraBridgeError(
              'validation',
              '当前会话无法解析工作区，无法写入 Jira 面板绑定',
            );
          }
          const scope: WorkspaceBinding = {
            ...(args.projectKey !== undefined ? { projectKey: args.projectKey } : {}),
            ...(args.jql !== undefined ? { jql: args.jql } : {}),
            ...(args.label !== undefined ? { label: args.label } : {}),
          };
          const saved = await deps.store.updateBinding(ws.id, scope);
          return asJson(saved);
        } catch (err) {
          return asJson(toToolResultError(err));
        }
      },
    }),

    defineTool({
      name: 'jira_panel_unbind',
      description: '解除当前工作区的 Jira 面板绑定并刷新面板为空态。',
      parameters: {},
      output: {
        schema: { type: 'json', description: '{ workspaceId, binding: null }' },
        render: (_args, value) => textContent(value),
      },
      async execute(_args, exec) {
        try {
          const ws = await deps.resolveWorkspace(getSessionId(exec));
          if (!ws) {
            throw new JiraBridgeError(
              'validation',
              '当前会话无法解析工作区，无法解除 Jira 面板绑定',
            );
          }
          const saved = await deps.store.updateBinding(ws.id, null);
          return asJson(saved);
        } catch (err) {
          return asJson(toToolResultError(err));
        }
      },
    }),
  ];
}

export function buildAllShellTools(deps: RegisterJiraToolsDeps): DshToolDefinition[] {
  const coreTools = buildCoreDshTools(deps.core, deps.store);
  const bindingTools = buildBindingDshTools(deps);
  const all = [...coreTools, ...bindingTools];

  const seen = new Set<string>();
  for (const tool of all) {
    if (seen.has(tool.name)) {
      throw new Error(`Duplicate Jira tool registration name: ${tool.name}`);
    }
    seen.add(tool.name);
  }
  return all;
}

/**
 * Registers 20 core tools + 3 shell binding tools inside ctx.effect for guaranteed
 * reverse-order disposal on plugin unload/reload (C-04).
 */
export function registerJiraTools(ctx: Context, deps: RegisterJiraToolsDeps): void {
  const allTools = buildAllShellTools(deps);
  ctx.effect(() => {
    const disposers = allTools.map((tool) => ctx.tools.register(tool));
    return () => {
      for (const dispose of [...disposers].reverse()) {
        dispose();
      }
    };
  }, 'dsh-jira-panel: core 20 + binding 3 tools');
}
