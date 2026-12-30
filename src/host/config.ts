import {
  BASE_URL_REGEX,
  CONNECTION_NAME_REGEX,
  DEFAULT_TIMEOUT_MS,
  JiraBridgeError,
  MAX_TIMEOUT_MS,
  MIN_TIMEOUT_MS,
  normalizeBaseUrl,
  normalizeScope,
  type JiraQueryScope,
} from '@jira-bridge/core';

export const DEFAULT_PANEL_WIDTH = 560;
export const MIN_PANEL_WIDTH = 360;
export const MAX_PANEL_WIDTH = 960;

export const DEFAULT_REFRESH_INTERVAL_MS = 15_000;
export const MIN_REFRESH_INTERVAL_MS = 5_000;
export const MAX_REFRESH_INTERVAL_MS = 120_000;

export const DEFAULT_WORKSPACE_CACHE_SIZE = 3;
export const MIN_WORKSPACE_CACHE_SIZE = 1;
export const MAX_WORKSPACE_CACHE_SIZE = 8;

export interface JiraShellConnection {
  name: string;
  url: string;
  authRef: string;
  timeoutMs: number;
  deploymentMode?: 'dc' | 'cloud' | (string & {});
  apiVersion?: 'dc-v8.21' | (string & {});
}

export type WorkspaceBinding = { projectKey?: string; jql?: string; label?: string };
export type WorkspaceBindingMap = Record<string, WorkspaceBinding>;

export interface PanelDisplayConfig {
  defaultWidth: number;
  refreshIntervalMs: number;
  workspaceCacheSize: number;
}

export interface JiraSettingsPayload {
  connections: JiraShellConnection[];
  defaultConnection?: string;
  panel: PanelDisplayConfig;
}

export interface JiraStoredConfig extends JiraSettingsPayload {
  workspaceBindings: WorkspaceBindingMap;
}

export function credentialRefOf(name: string): string {
  return `JIRA_TOKEN_${name.toUpperCase().replace(/-/g, '_')}`;
}

export function defaultPanelConfig(): PanelDisplayConfig {
  return {
    defaultWidth: DEFAULT_PANEL_WIDTH,
    refreshIntervalMs: DEFAULT_REFRESH_INTERVAL_MS,
    workspaceCacheSize: DEFAULT_WORKSPACE_CACHE_SIZE,
  };
}

export function validatePanelConfig(raw: unknown): PanelDisplayConfig {
  if (raw === undefined || raw === null) {
    return defaultPanelConfig();
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new JiraBridgeError('validation', 'panel 配置必须为对象');
  }
  const obj = raw as Record<string, unknown>;
  const defaultWidth =
    obj.defaultWidth === undefined ? DEFAULT_PANEL_WIDTH : Number(obj.defaultWidth);
  const refreshIntervalMs =
    obj.refreshIntervalMs === undefined
      ? DEFAULT_REFRESH_INTERVAL_MS
      : Number(obj.refreshIntervalMs);
  const workspaceCacheSize =
    obj.workspaceCacheSize === undefined
      ? DEFAULT_WORKSPACE_CACHE_SIZE
      : Number(obj.workspaceCacheSize);

  if (
    !Number.isInteger(defaultWidth) ||
    defaultWidth < MIN_PANEL_WIDTH ||
    defaultWidth > MAX_PANEL_WIDTH
  ) {
    throw new JiraBridgeError(
      'validation',
      `panel.defaultWidth 必须为 ${MIN_PANEL_WIDTH}~${MAX_PANEL_WIDTH} 的整数`,
    );
  }
  if (
    !Number.isInteger(refreshIntervalMs) ||
    refreshIntervalMs < MIN_REFRESH_INTERVAL_MS ||
    refreshIntervalMs > MAX_REFRESH_INTERVAL_MS
  ) {
    throw new JiraBridgeError(
      'validation',
      `panel.refreshIntervalMs 必须为 ${MIN_REFRESH_INTERVAL_MS}~${MAX_REFRESH_INTERVAL_MS} 的整数`,
    );
  }
  if (
    !Number.isInteger(workspaceCacheSize) ||
    workspaceCacheSize < MIN_WORKSPACE_CACHE_SIZE ||
    workspaceCacheSize > MAX_WORKSPACE_CACHE_SIZE
  ) {
    throw new JiraBridgeError(
      'validation',
      `panel.workspaceCacheSize 必须为 ${MIN_WORKSPACE_CACHE_SIZE}~${MAX_WORKSPACE_CACHE_SIZE} 的整数`,
    );
  }

  return { defaultWidth, refreshIntervalMs, workspaceCacheSize };
}

export function validateConnections(raw: unknown): JiraShellConnection[] {
  if (raw === undefined || raw === null) {
    return [];
  }
  if (!Array.isArray(raw)) {
    throw new JiraBridgeError('validation', 'connections 必须为数组');
  }

  const seenLower = new Set<string>();
  const normalized: JiraShellConnection[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new JiraBridgeError('validation', '连接项必须为对象');
    }
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!CONNECTION_NAME_REGEX.test(name)) {
      throw new JiraBridgeError(
        'validation',
        `连接名 "${name}" 非法：须匹配 ^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$`,
      );
    }
    const lower = name.toLowerCase();
    if (seenLower.has(lower)) {
      throw new JiraBridgeError('validation', `连接名大小写不敏感重复：${name}`);
    }
    seenLower.add(lower);

    const rawUrl = typeof obj.url === 'string' ? obj.url.trim() : '';
    if (!BASE_URL_REGEX.test(rawUrl)) {
      throw new JiraBridgeError('validation', `连接 "${name}" 的 URL 必须以 http:// 或 https:// 开头`);
    }

    const timeoutMs =
      obj.timeoutMs === undefined ? DEFAULT_TIMEOUT_MS : Number(obj.timeoutMs);
    if (
      !Number.isFinite(timeoutMs) ||
      timeoutMs < MIN_TIMEOUT_MS ||
      timeoutMs > MAX_TIMEOUT_MS
    ) {
      throw new JiraBridgeError(
        'validation',
        `连接 "${name}" 的 timeoutMs 必须在 ${MIN_TIMEOUT_MS}~${MAX_TIMEOUT_MS} 之间`,
      );
    }

    const expectedAuthRef = credentialRefOf(name);
    if (obj.authRef !== undefined && obj.authRef !== null && typeof obj.authRef !== 'string') {
      throw new JiraBridgeError(
        'validation',
        `连接 "${name}" 的 authRef 必须为字符串 "${expectedAuthRef}"（或留空自动派生）`,
      );
    }
    const rawAuthRef = typeof obj.authRef === 'string' ? obj.authRef.trim() : '';
    if (rawAuthRef.length > 0 && rawAuthRef !== expectedAuthRef) {
      throw new JiraBridgeError(
        'validation',
        `连接 "${name}" 的 authRef 必须为 "${expectedAuthRef}"，不允许引用其它凭据 "${rawAuthRef}"`,
      );
    }
    const authRef = expectedAuthRef;

    normalized.push({
      name,
      url: normalizeBaseUrl(rawUrl),
      authRef,
      timeoutMs: Math.round(timeoutMs),
      ...(typeof obj.deploymentMode === 'string'
        ? { deploymentMode: obj.deploymentMode }
        : {}),
      ...(typeof obj.apiVersion === 'string' ? { apiVersion: obj.apiVersion } : {}),
    });
  }

  return normalized;
}

export function validateSettingsPayload(raw: unknown): JiraSettingsPayload {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new JiraBridgeError('validation', 'settings 配置必须为对象');
  }
  const obj = raw as Record<string, unknown>;
  const connections = validateConnections(obj.connections);
  const panel = validatePanelConfig(obj.panel);

  const rawDefault =
    typeof obj.defaultConnection === 'string' ? obj.defaultConnection.trim() : undefined;

  let defaultConnection: string | undefined;
  if (connections.length === 0) {
    if (rawDefault && rawDefault.length > 0) {
      throw new JiraBridgeError(
        'validation',
        `connections 为空时 defaultConnection 必须为空，当前为 "${rawDefault}"`,
      );
    }
    defaultConnection = undefined;
  } else if (!rawDefault) {
    defaultConnection = connections[0].name;
  } else {
    const matched = connections.find((c) => c.name.toLowerCase() === rawDefault.toLowerCase());
    if (!matched) {
      throw new JiraBridgeError(
        'validation',
        `defaultConnection "${rawDefault}" 不存在于 connections 列表中`,
      );
    }
    defaultConnection = matched.name;
  }

  return {
    connections,
    ...(defaultConnection !== undefined ? { defaultConnection } : {}),
    panel,
  };
}

const MAX_BINDING_LABEL_LEN = 64;
const LABEL_CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

export function validateWorkspaceBinding(binding: WorkspaceBinding): WorkspaceBinding {
  const scopeOnly: JiraQueryScope = {
    ...(binding.projectKey !== undefined ? { projectKey: binding.projectKey } : {}),
    ...(binding.jql !== undefined ? { jql: binding.jql } : {}),
  };
  const normalized = normalizeScope(scopeOnly);

  let cleanLabel: string | undefined;
  if (binding.label !== undefined) {
    if (typeof binding.label !== 'string') {
      throw new JiraBridgeError('validation', '绑定显示名称必须为字符串');
    }
    const trimmed = binding.label.trim();
    if (trimmed.length > MAX_BINDING_LABEL_LEN) {
      throw new JiraBridgeError(
        'validation',
        `绑定显示名称不能超过 ${MAX_BINDING_LABEL_LEN} 个字符`,
      );
    }
    if (LABEL_CONTROL_CHAR_RE.test(trimmed)) {
      throw new JiraBridgeError('validation', '绑定显示名称不能包含控制字符');
    }
    if (trimmed.length > 0) {
      cleanLabel = trimmed;
    }
  }

  if (normalized.projectKey !== undefined) {
    return {
      projectKey: normalized.projectKey,
      ...(cleanLabel !== undefined ? { label: cleanLabel } : {}),
    };
  }
  return {
    jql: normalized.jql,
    ...(cleanLabel !== undefined ? { label: cleanLabel } : {}),
  };
}
