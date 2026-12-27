import type { IssueDto, ProjectDto, StatusDto, WorkspaceBinding } from './api.js';

const PURE_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/**
 * Formats ISO date/time strings (including Jira DC +0800 offsets) into local
 * `yyyy-MM-dd HH:mm:ss`. Pure date values (`YYYY-MM-DD`) are preserved as `YYYY-MM-DD`.
 */
export function formatDateTime(raw: string | undefined | null): string {
  if (!raw || typeof raw !== 'string') return '—';
  const trimmed = raw.trim();
  if (!trimmed) return '—';
  if (PURE_DATE_RE.test(trimmed)) return trimmed;

  // Normalize Jira DC offset `+0800` -> `+08:00` for universal Date.parse compatibility
  const normalized = trimmed.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return trimmed;

  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/** Status badge class by Jira system statusCategory */
export function statusBadgeClass(category: StatusDto['statusCategory']): string {
  switch (category) {
    case 'TODO':
      return 'jira_badge jira_badgeStatusTodo';
    case 'IN_PROGRESS':
      return 'jira_badge jira_badgeStatusProgress';
    case 'DONE':
      return 'jira_badge jira_badgeStatusDone';
    default:
      return 'jira_badge jira_badgeStatusUnknown';
  }
}

const FALLBACK_TYPE_CLASSES = [
  'jira_badgeTypeTask',
  'jira_badgeTypeTest',
  'jira_badgeTypeStory',
  'jira_badgeTypeEpic',
  'jira_badgeTypeNeutral',
] as const;

function stableHash(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) {
    h = (h * 31 + text.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

/** Issue type badge class with semantic mapping + deterministic hash fallback */
export function issueTypeBadgeClass(typeName: string | undefined): string {
  const name = (typeName ?? '').trim().toLowerCase();
  if (!name) return 'jira_badge jira_badgeTypeNeutral';
  if (/bug|故障|缺陷|问题|incident|defect|fault/.test(name)) {
    return 'jira_badge jira_badgeTypeBug';
  }
  if (/test|测试|qa|用例|回归/.test(name)) {
    return 'jira_badge jira_badgeTypeTest';
  }
  if (/story|故事|需求|feature|新功能|改进|improvement/.test(name)) {
    return 'jira_badge jira_badgeTypeStory';
  }
  if (/epic|史诗|专项|主题/.test(name)) {
    return 'jira_badge jira_badgeTypeEpic';
  }
  if (/task|任务|sub-task|子任务/.test(name)) {
    return 'jira_badge jira_badgeTypeTask';
  }
  const bucket = FALLBACK_TYPE_CLASSES[stableHash(name) % FALLBACK_TYPE_CLASSES.length];
  return `jira_badge ${bucket}`;
}

/** Priority badge class */
export function priorityBadgeClass(priorityName: string | undefined): string {
  const name = (priorityName ?? '').trim().toLowerCase();
  if (!name) return 'jira_badge jira_badgePrioLow';
  if (/highest|high|blocker|critical|urgent|最高|高|紧急|严重|p0|p1/.test(name)) {
    return 'jira_badge jira_badgePrioHigh';
  }
  if (/medium|normal|中|普通|一般|p2/.test(name)) {
    return 'jira_badge jira_badgePrioMed';
  }
  return 'jira_badge jira_badgePrioLow';
}

export const FIX_VERSIONS_FIELD = 'fixVersions';
export const ISSUE_LIST_EXTRA_FIELDS = [FIX_VERSIONS_FIELD];

/**
 * Reads only the Jira system field `fixVersions` from Issue.fields (C-07).
 * Never guesses custom version fields; tolerates string[] and `{ name }` object arrays.
 */
export function extractFixVersions(issue: IssueDto): string[] {
  const field = issue.fields?.[FIX_VERSIONS_FIELD];
  if (!field || field.value === null || field.value === undefined) return [];
  const raw = Array.isArray(field.value) ? field.value : [field.value];
  const names: string[] = [];
  for (const item of raw) {
    let name: string | undefined;
    if (typeof item === 'string') name = item;
    else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      if (typeof obj.name === 'string') name = obj.name;
    }
    if (name && name.trim() && !names.includes(name.trim())) {
      names.push(name.trim());
    }
  }
  return names;
}

export interface FixVersionBadgeModel {
  label: string;
  tooltip: string;
}

/** Single version -> full name; multiple -> first version + `+N` with full list in tooltip. */
export function formatFixVersionBadge(versions: readonly string[]): FixVersionBadgeModel | null {
  if (versions.length === 0) return null;
  if (versions.length === 1) {
    return { label: versions[0], tooltip: `修复版本：${versions[0]}` };
  }
  return {
    label: `${versions[0]} +${versions.length - 1}`,
    tooltip: `修复版本：${versions.join('、')}`,
  };
}

export interface ResolvedBindingHeader {
  primaryTitle: string;
  projectKeyBadge?: string;
  isJql: boolean;
  jqlTooltip?: string;
}

function extractSingleProjectKeyFromJql(jql: string): string | undefined {
  // Reject multi-project queries containing IN (...) or OR clauses
  if (/\bproject\s+in\s*\(/i.test(jql) || /\bor\b/i.test(jql)) {
    return undefined;
  }
  const matches = [...jql.matchAll(/\bproject\s*=\s*(?:"([A-Za-z][A-Za-z0-9_]*)"|'([A-Za-z][A-Za-z0-9_]*)'|([A-Za-z][A-Za-z0-9_]*))/gi)];
  if (matches.length !== 1) return undefined;
  return matches[0][1] ?? matches[0][2] ?? matches[0][3];
}

function extractUniqueProjectKeyFromItems(items: readonly IssueDto[]): string | undefined {
  if (items.length === 0) return undefined;
  let uniqueKey: string | undefined;
  for (const item of items) {
    const dashIdx = item.key.indexOf('-');
    if (dashIdx <= 0) continue;
    const prefix = item.key.slice(0, dashIdx).toUpperCase();
    if (uniqueKey === undefined) {
      uniqueKey = prefix;
    } else if (uniqueKey !== prefix) {
      return undefined;
    }
  }
  return uniqueKey;
}

/**
 * 5B Header Resolver:
 * - projectKey binding -> Project Name (from /project) + Project Key badge
 * - jql binding -> custom label if provided; else smart single-project detection; else "自定义查询"
 */
export function resolveBindingHeader(
  binding: WorkspaceBinding | null,
  projects: readonly ProjectDto[],
  items: readonly IssueDto[] = [],
): ResolvedBindingHeader {
  if (!binding) {
    return { primaryTitle: '未绑定', isJql: false };
  }

  const findProject = (key: string | undefined) =>
    key ? projects.find((p) => p.key.toLowerCase() === key.toLowerCase()) : undefined;

  if (binding.projectKey) {
    const proj = findProject(binding.projectKey);
    return {
      primaryTitle: proj?.name ?? binding.projectKey,
      projectKeyBadge: proj?.key ?? binding.projectKey,
      isJql: false,
    };
  }

  const jql = binding.jql ?? '';
  const detectedKey =
    extractSingleProjectKeyFromJql(jql) ?? extractUniqueProjectKeyFromItems(items);
  const detectedProject = findProject(detectedKey);
  const customLabel = binding.label?.trim();

  if (customLabel) {
    return {
      primaryTitle: customLabel,
      ...(detectedProject || detectedKey
        ? { projectKeyBadge: detectedProject?.key ?? detectedKey }
        : {}),
      isJql: true,
      jqlTooltip: jql,
    };
  }

  if (detectedProject) {
    return {
      primaryTitle: detectedProject.name,
      projectKeyBadge: detectedProject.key,
      isJql: true,
      jqlTooltip: jql,
    };
  }

  if (detectedKey) {
    return {
      primaryTitle: detectedKey,
      projectKeyBadge: detectedKey,
      isJql: true,
      jqlTooltip: jql,
    };
  }

  return {
    primaryTitle: '自定义查询',
    isJql: true,
    jqlTooltip: jql,
  };
}
