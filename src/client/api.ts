export interface JiraApiErrorShape {
  code: string;
  message: string;
  detail?: unknown;
}

export class JiraApiClientError extends Error implements JiraApiErrorShape {
  readonly code: string;
  readonly detail?: unknown;

  constructor(code: string, message: string, detail?: unknown) {
    super(message);
    this.name = 'JiraApiClientError';
    this.code = code;
    this.detail = detail;
  }
}

/**
 * Extracts Jira's detailed validation messages (if present in `detail.jiraErrors`)
 * so users see actionable reasons instead of only `Jira rejected the request (400)`.
 */
export function formatClientError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  if (err instanceof JiraApiClientError && err.detail && typeof err.detail === 'object') {
    const jiraErrors = (err.detail as Record<string, unknown>).jiraErrors;
    if (jiraErrors && typeof jiraErrors === 'object') {
      const je = jiraErrors as { errorMessages?: unknown; errors?: Record<string, unknown> };
      const msgs: string[] = [];
      if (Array.isArray(je.errorMessages)) {
        for (const m of je.errorMessages) {
          if (typeof m === 'string' && m.trim()) msgs.push(m.trim());
        }
      }
      if (je.errors && typeof je.errors === 'object') {
        for (const [k, v] of Object.entries(je.errors)) {
          if (typeof v === 'string' && v.trim()) msgs.push(`${k}: ${v.trim()}`);
        }
      }
      if (msgs.length > 0) {
        return `${err.message}：${msgs.join('；')}`;
      }
    } else if (typeof jiraErrors === 'string' && jiraErrors.trim()) {
      return `${err.message}：${jiraErrors.trim()}`;
    }
  }
  return err.message;
}

export interface ApiEnvelope<T> {
  ok: boolean;
  value?: T;
  error?: JiraApiErrorShape;
}

export interface JiraShellConnection {
  name: string;
  url: string;
  authRef: string;
  timeoutMs: number;
  deploymentMode?: string;
  apiVersion?: string;
}

export interface WorkspaceBinding {
  projectKey?: string;
  jql?: string;
  label?: string;
}

export interface PanelDisplayConfig {
  defaultWidth: number;
  refreshIntervalMs: number;
  workspaceCacheSize?: number;
}

export interface JiraSettingsPayload {
  connections: JiraShellConnection[];
  defaultConnection?: string;
  panel: PanelDisplayConfig;
}

export interface StatusDto {
  id: string;
  name: string;
  statusCategory: 'TODO' | 'IN_PROGRESS' | 'DONE' | 'UNKNOWN';
  statusCategoryKey?: string;
}

export interface UserDto {
  id: string;
  name: string;
  displayName: string;
  emailAddress?: string;
}

export interface PriorityDto {
  id: string;
  name: string;
}

export interface IssueTypeDto {
  id: string;
  name: string;
}

export interface AttachmentDto {
  id: string;
  filename: string;
  size: number;
  mimeType: string;
  created: string;
  content: string;
}

export interface IssueFieldValueDto {
  id: string;
  name: string;
  custom: boolean;
  schemaType?: string;
  value: unknown;
}

export interface TimeTrackingDto {
  originalEstimate?: string;
  remainingEstimate?: string;
  timeSpent?: string;
  originalEstimateSeconds?: number;
  remainingEstimateSeconds?: number;
  timeSpentSeconds?: number;
}

export interface WorklogVisibilityDto {
  type: 'group' | 'role';
  value: string;
}

export interface WorklogDto {
  id: string;
  author?: UserDto;
  updateAuthor?: UserDto;
  comment: string;
  commentFormat?: 'plain' | 'wiki' | 'adf';
  created: string;
  updated: string;
  started: string;
  timeSpent: string;
  timeSpentSeconds: number;
  visibility?: WorklogVisibilityDto;
}

export interface IssueDto {
  key: string;
  id: string;
  summary: string;
  description?: string;
  descriptionFormat?: 'plain' | 'wiki' | 'adf';
  status: StatusDto;
  issueType: IssueTypeDto;
  priority?: PriorityDto;
  assignee?: UserDto;
  reporter?: UserDto;
  created: string;
  updated: string;
  labels: string[];
  fields: Record<string, IssueFieldValueDto>;
  attachments?: AttachmentDto[];
  timeTracking?: TimeTrackingDto;
}

export interface CommentDto {
  id: string;
  author?: UserDto;
  body: string;
  bodyFormat?: 'plain' | 'wiki' | 'adf';
  created: string;
  updated: string;
}

export interface WorkspaceOptionDto {
  id: string;
  name: string;
}

export interface ProjectDto {
  id: string;
  key: string;
  name: string;
}

export interface PageDto<T> {
  items: T[];
  total: number;
  startAt: number;
  maxResults: number;
  hasMore: boolean;
}

export type VersionStatusFilter = 'unreleased' | 'released' | 'archived' | 'all';

export interface ProjectVersion {
  id: string;
  name: string;
  released: boolean;
  archived: boolean;
  overdue: boolean;
  description?: string;
  startDate?: string;
  releaseDate?: string;
}

export interface VersionIssueCounts {
  issuesFixedCount: number;
  issuesUnresolvedCount: number;
  issuesResolvedCount: number;
  issuesAffectedCount: number;
}

export type ActivityEventType = 'created' | 'change' | 'comment';

export interface ActivityEvent {
  id: string;
  type: ActivityEventType;
  issueKey: string;
  issueSummary: string;
  timestamp: string;
  author?: UserDto;
  fields?: string[];
  changes?: Array<{ field: string; from?: string; to?: string }>;
  body?: string;
}

export interface ActivityPage {
  items: ActivityEvent[];
  nextStartAt: number;
  watermark?: string;
  hasMore: boolean;
}

export interface CurrentWorkspaceResult {
  workspaceId: string | null;
  workspaceName: string | null;
  binding: WorkspaceBinding | null;
  refreshToken: number;
}

export interface CredentialInfo {
  configured: boolean;
  source?: string;
  writable: boolean;
}

export interface RemoteResultLike<T> {
  ok: boolean;
  value?: T;
  error?: { name?: string; code?: string; message?: string };
}

export interface RemoteFace {
  credentials: {
    describe: (refs: string[]) => Promise<RemoteResultLike<Record<string, CredentialInfo>>>;
    set: (ref: string, value: string) => Promise<RemoteResultLike<void>>;
    unset: (ref: string) => Promise<RemoteResultLike<void>>;
  };
}

export function credentialRefOf(name: string): string {
  return `JIRA_TOKEN_${name.toUpperCase().replace(/-/g, '_')}`;
}

function errorCodeForHttpStatus(status: number): string {
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 503) return 'network';
  return 'internal';
}

export async function callApi<T>(
  method: string,
  payload: Record<string, unknown> = {},
  options?: { signal?: AbortSignal },
): Promise<T> {
  const res = await fetch(`/jira/api/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: options?.signal,
  });

  const contentType = res.headers?.get?.('content-type') ?? '';
  const rawText = await res.text();

  if (contentType.toLowerCase().includes('application/json') && rawText.trim().length > 0) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = undefined;
    }
    if (parsed && typeof parsed === 'object' && 'ok' in parsed) {
      const envelope = parsed as ApiEnvelope<T>;
      if (!envelope.ok) {
        throw new JiraApiClientError(
          envelope.error?.code ?? errorCodeForHttpStatus(res.status),
          envelope.error?.message ?? `/jira/api/${method} 请求失败`,
          envelope.error?.detail,
        );
      }
      if (res.ok) {
        return envelope.value as T;
      }
    }
  }

  const trimmed = rawText.trim();
  throw new JiraApiClientError(
    errorCodeForHttpStatus(res.status),
    trimmed
      ? `/jira/api/${method} 请求失败（HTTP ${res.status}）：${trimmed}`
      : `/jira/api/${method} 请求失败（HTTP ${res.status}）`,
    { status: res.status },
  );
}

export const fetchSettings = () => callApi<JiraSettingsPayload>('settings.get');
export const saveSettings = (payload: JiraSettingsPayload) =>
  callApi<JiraSettingsPayload>('settings.update', payload as unknown as Record<string, unknown>);
export const fetchBindings = () =>
  callApi<{
    bindings: Record<string, WorkspaceBinding>;
    workspaceNames?: Record<string, string>;
    workspaces?: WorkspaceOptionDto[];
  }>('bindings.get');
export const saveBinding = (workspaceId: string, binding: WorkspaceBinding | null) =>
  callApi<{ workspaceId: string; binding: WorkspaceBinding | null }>('bindings.update', {
    workspaceId,
    binding,
  });
export const fetchCurrentWorkspace = (sessionId: string, signal?: AbortSignal) =>
  callApi<CurrentWorkspaceResult>('workspace.current', { sessionId }, { signal });
export const fetchRefreshStatus = (signal?: AbortSignal) =>
  callApi<{ refreshToken: number }>('refresh.status', {}, { signal });
export const searchIssues = (
  params: {
    scope: WorkspaceBinding;
    startAt?: number;
    maxResults?: number;
    fields?: string[];
    connection?: string;
  },
  signal?: AbortSignal,
) => {
  const { label: _ignoredLabel, ...cleanScope } = params.scope;
  return callApi<PageDto<IssueDto>>(
    'query.search',
    { ...params, scope: cleanScope } as Record<string, unknown>,
    { signal },
  );
};
export const fetchIssue = (key: string, connection?: string, signal?: AbortSignal) =>
  callApi<IssueDto>(
    'issue.get',
    { key, ...(connection ? { connection } : {}) },
    { signal },
  );
export const fetchComments = (key: string, connection?: string, signal?: AbortSignal) =>
  callApi<CommentDto[]>(
    'issue.comment.list',
    { key, ...(connection ? { connection } : {}) },
    { signal },
  );
export const fetchWorklogs = (key: string, connection?: string, signal?: AbortSignal) =>
  callApi<WorklogDto[]>(
    'issue.worklog.list',
    { key, ...(connection ? { connection } : {}) },
    { signal },
  );
export const listProjects = (connection?: string, signal?: AbortSignal) =>
  callApi<ProjectDto[]>('project.list', connection ? { connection } : {}, { signal });
export const listStatuses = (
  projectKey?: string,
  connection?: string,
  signal?: AbortSignal,
) =>
  callApi<StatusDto[]>(
    'status.list',
    {
      ...(projectKey ? { projectKey } : {}),
      ...(connection ? { connection } : {}),
    },
    { signal },
  );
export const listIssueTypes = (connection?: string, signal?: AbortSignal) =>
  callApi<IssueTypeDto[]>('issuetype.list', connection ? { connection } : {}, { signal });
export const listVersions = (
  params: {
    projectKey: string;
    status?: VersionStatusFilter;
    startAt?: number;
    maxResults?: number;
    connection?: string;
  },
  signal?: AbortSignal,
) =>
  callApi<PageDto<ProjectVersion>>(
    'version.list',
    {
      projectKey: params.projectKey,
      ...(params.status !== undefined ? { status: params.status } : {}),
      ...(params.startAt !== undefined ? { startAt: params.startAt } : {}),
      ...(params.maxResults !== undefined ? { maxResults: params.maxResults } : {}),
      ...(params.connection ? { connection: params.connection } : {}),
    },
    { signal },
  );
export const fetchVersionCounts = (
  versionId: string,
  connection?: string,
  signal?: AbortSignal,
) =>
  callApi<VersionIssueCounts>(
    'version.counts',
    { versionId, ...(connection ? { connection } : {}) },
    { signal },
  );
export const fetchActivity = (
  params: {
    scope: WorkspaceBinding;
    startAt?: number;
    maxIssues?: number;
    maxEvents?: number;
    types?: ActivityEventType[];
    connection?: string;
  },
  signal?: AbortSignal,
) => {
  const { label: _ignoredLabel, ...cleanScope } = params.scope;
  return callApi<ActivityPage>(
    'activity.list',
    {
      ...params,
      scope: cleanScope,
    } as Record<string, unknown>,
    { signal },
  );
};
export interface InlineConnectionTestParams {
  name?: string;
  url: string;
  timeoutMs?: number;
  token?: string;
}

export const fetchMyself = (
  connection?: string,
  signal?: AbortSignal,
  inline?: InlineConnectionTestParams,
) =>
  callApi<UserDto>(
    'myself',
    {
      ...(connection ? { connection } : {}),
      ...(inline ? { inline } : {}),
    },
    { signal },
  );
