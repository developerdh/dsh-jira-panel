import type { WorkspaceBinding } from './api.js';

export type AssigneeFilterOption = 'me' | 'reported' | 'unassigned';

export const STATUS_FILTER_OPEN = '__open__';

export interface IssueListFilter {
  keyword: string;
  statuses: string[];
  issueTypes: string[];
  assignees: AssigneeFilterOption[];
}

export const DEFAULT_ISSUE_FILTER: IssueListFilter = {
  keyword: '',
  statuses: [],
  issueTypes: [],
  assignees: [],
};

const ISSUE_KEY_RE = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;
const NUMERIC_ID_RE = /^\d+$/;
const CONTROL_CHARS_RE = /[\x00-\x1f\x7f]/g;

/**
 * Expands comma-separated ID groups, deduplicates, and formats each item for JQL:
 * pure numeric IDs are emitted unquoted (locale-independent in Jira DC), others are escaped & quoted.
 */
function formatJqlIdentifierList(rawValues: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rawValues) {
    for (const part of raw.split(',')) {
      const trimmed = part.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      if (NUMERIC_ID_RE.test(trimmed)) {
        out.push(trimmed);
      } else {
        const escaped = escapeJqlValue(trimmed);
        if (escaped) out.push(`"${escaped}"`);
      }
    }
  }
  return out;
}

export function hasActiveFilter(filter: IssueListFilter): boolean {
  return (
    filter.keyword.trim().length > 0 ||
    filter.statuses.length > 0 ||
    filter.issueTypes.length > 0 ||
    filter.assignees.length > 0
  );
}

/**
 * Strips ASCII control characters and escapes backslashes & double quotes
 * for safe inclusion inside JQL double-quoted string literals.
 */
export function escapeJqlValue(raw: string): string {
  return raw
    .replace(CONTROL_CHARS_RE, ' ')
    .trim()
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
}

/**
 * Splits a JQL string into `{ condition, orderBy }` by scanning outside
 * single/double-quoted literals for a top-level `ORDER BY` clause.
 */
export function splitTrailingOrderBy(jql: string): { condition: string; orderBy: string } {
  const src = jql.trim();
  if (!src) return { condition: '', orderBy: '' };

  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  let depth = 0;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && (inSingle || inDouble)) {
      escaped = true;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      continue;
    }
    if (inSingle || inDouble) continue;

    if (ch === '(') {
      depth++;
      continue;
    }
    if (ch === ')' && depth > 0) {
      depth--;
      continue;
    }

    if (depth === 0) {
      const prev = i === 0 ? ' ' : src[i - 1];
      if (!/[A-Za-z0-9_]/.test(prev)) {
        const rest = src.slice(i);
        const m = rest.match(/^ORDER\s+BY\b/i);
        if (m) {
          return {
            condition: src.slice(0, i).trim(),
            orderBy: rest.trim(),
          };
        }
      }
    }
  }

  return { condition: src, orderBy: '' };
}

export const DEFAULT_ISSUES_ORDER_BY = 'ORDER BY key DESC';

/**
 * Composes an effective `WorkspaceBinding` for server-side filtered & sorted Jira searches.
 * Defaults to `ORDER BY key DESC` (descending issue number) unless a custom JQL binding
 * already specifies its own trailing `ORDER BY` clause.
 */
export function composeFilteredScope(
  binding: WorkspaceBinding,
  filter: IssueListFilter,
): WorkspaceBinding {
  const active = hasActiveFilter(filter);
  const clauses: string[] = [];
  let orderBy = DEFAULT_ISSUES_ORDER_BY;

  if (binding.projectKey) {
    clauses.push(`project = "${escapeJqlValue(binding.projectKey)}"`);
  } else if (binding.jql) {
    const parts = splitTrailingOrderBy(binding.jql);
    if (parts.condition) {
      clauses.push(active ? `(${parts.condition})` : parts.condition);
    }
    if (parts.orderBy) {
      orderBy = parts.orderBy;
    }
  } else {
    return binding;
  }

  if (active) {
    const kw = escapeJqlValue(filter.keyword);
    if (kw) {
      if (ISSUE_KEY_RE.test(kw)) {
        clauses.push(`(key = "${kw.toUpperCase()}" OR text ~ "${kw}")`);
      } else {
        clauses.push(`text ~ "${kw}"`);
      }
    }

    // Multi-select statuses (prefer numeric IDs to avoid Jira DC i18n name 400 errors)
    const hasOpenShortcut = filter.statuses.includes(STATUS_FILTER_OPEN);
    const concreteStatuses = formatJqlIdentifierList(
      filter.statuses.filter((s) => s !== STATUS_FILTER_OPEN),
    );

    if (hasOpenShortcut && concreteStatuses.length === 0) {
      clauses.push('statusCategory != Done');
    } else if (concreteStatuses.length === 1) {
      clauses.push(`status = ${concreteStatuses[0]}`);
    } else if (concreteStatuses.length > 1) {
      clauses.push(`status in (${concreteStatuses.join(', ')})`);
    }

    // Multi-select issue types (prefer numeric IDs to avoid Jira DC i18n name 400 errors)
    const concreteTypes = formatJqlIdentifierList(filter.issueTypes);
    if (concreteTypes.length === 1) {
      clauses.push(`issuetype = ${concreteTypes[0]}`);
    } else if (concreteTypes.length > 1) {
      clauses.push(`issuetype in (${concreteTypes.join(', ')})`);
    }

    // Multi-select assignee modes (OR-joined when multiple are selected)
    const assigneeClauses: string[] = [];
    for (const mode of filter.assignees) {
      if (mode === 'me') assigneeClauses.push('assignee = currentUser()');
      else if (mode === 'reported') assigneeClauses.push('reporter = currentUser()');
      else if (mode === 'unassigned') assigneeClauses.push('assignee is EMPTY');
    }
    if (assigneeClauses.length === 1) {
      clauses.push(assigneeClauses[0]);
    } else if (assigneeClauses.length > 1) {
      clauses.push(`(${assigneeClauses.join(' OR ')})`);
    }
  }

  const conditionStr = clauses.join(' AND ');
  const finalJql = orderBy
    ? conditionStr
      ? `${conditionStr} ${orderBy}`
      : orderBy
    : conditionStr;

  return { jql: finalJql };
}
