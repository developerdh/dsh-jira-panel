import type { ProjectDto, WorkspaceBinding } from '../api.js';
import { extractProjectsFromJql } from '../filterJql.js';

export type PanelContextMode = 'single' | 'multiple' | 'none';

export interface PanelContextProject {
  key: string;
  name: string;
}

export interface PanelContext {
  mode: PanelContextMode;
  displayName: string;
  customLabel?: string;
  /** Raw JQL text from the binding (empty when absent). */
  jql: string;
  /** True only when the context is derived from a JQL binding. */
  isJql: boolean;
  projects: PanelContextProject[];
  /** Single project key, or `${firstKey} +${n-1}` for multiple projects; omitted for `none`. */
  keyBadge?: string;
  /** Full project name & KEY list for the badge tooltip. */
  keyBadgeTooltip?: string;
}

/** Fixed 10 CJK character display width for the header context name (10em). */
export const CONTEXT_NAME_MAX_WIDTH = '10em';

/**
 * Derives the header project list from an explicit `projectKey` binding or from
 * positive project conditions in `binding.jql`, resolving display names from the
 * optional project catalog (falling back to the KEY itself).
 */
export function resolveContextProjects(
  binding: WorkspaceBinding | null,
  catalog: readonly ProjectDto[] = [],
): PanelContextProject[] {
  const keys = binding?.projectKey
    ? [binding.projectKey]
    : binding?.jql
      ? extractProjectsFromJql(binding.jql, catalog)
      : [];
  return keys.map((key) => {
    const found = catalog.find((p) => p.key.toLowerCase() === key.toLowerCase());
    return { key: found?.key ?? key, name: found?.name ?? key };
  });
}

/** Single -> `KEY`; multiple -> `${first.key} +${n-1}`; none -> undefined. */
export function formatContextKeyBadge(
  projects: readonly PanelContextProject[],
): string | undefined {
  if (projects.length === 0) return undefined;
  return projects.length === 1 ? projects[0].key : `${projects[0].key} +${projects.length - 1}`;
}

/** Full project KEY list joined for the KEY badge tooltip (keys only, no project names). */
export function formatContextKeyTooltip(
  projects: readonly PanelContextProject[],
): string | undefined {
  if (projects.length === 0) return undefined;
  return projects.map((p) => p.key).join('、');
}

/**
 * Display name priority: unbound -> `未绑定`; otherwise customLabel > parsed project name >
 * default placeholder (`多项目` for multiple, `全部项目` for bound JQL without project filter).
 */
export function resolveContextDisplayName(
  mode: PanelContextMode,
  projects: readonly PanelContextProject[],
  customLabel?: string,
  hasBinding = true,
): string {
  if (!hasBinding) return '未绑定';
  const trimmed = customLabel?.trim();
  if (trimmed) return trimmed;
  if (mode === 'single') return projects[0]?.name ?? projects[0]?.key ?? '';
  return mode === 'multiple' ? '多项目' : '全部项目';
}

/** Pure shared header context resolver for the `single` / `multiple` / `none` states. */
export function resolvePanelContext(
  binding: WorkspaceBinding | null,
  catalog: readonly ProjectDto[] = [],
): PanelContext {
  const projects = resolveContextProjects(binding, catalog);
  const mode: PanelContextMode =
    projects.length === 1 ? 'single' : projects.length > 1 ? 'multiple' : 'none';
  const customLabel = binding?.label?.trim() || undefined;
  const jql = binding?.jql ?? '';
  const isJql = !binding?.projectKey && Boolean(jql);

  return {
    mode,
    displayName: resolveContextDisplayName(mode, projects, customLabel, binding !== null),
    ...(customLabel ? { customLabel } : {}),
    jql,
    isJql,
    projects,
    keyBadge: formatContextKeyBadge(projects),
    keyBadgeTooltip: formatContextKeyTooltip(projects),
  };
}
