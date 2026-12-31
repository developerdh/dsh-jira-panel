import type { ProjectDto, WorkspaceBinding } from './api.js';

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

/** Default filter for the top-level Issues tab: show issues assigned to the current user. */
export const ISSUES_TAB_DEFAULT_FILTER: IssueListFilter = {
  keyword: '',
  statuses: [],
  issueTypes: [],
  assignees: ['me'],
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

const PROJECT_KEY_RE = /^[A-Za-z][A-Za-z0-9_]*$/;

interface JqlToken {
  kind: 'word' | 'string' | 'op' | 'lparen' | 'rparen' | 'comma';
  value: string;
}

const JQL_DELIMITER_RE = /[\s()<>!=~,"']/;

function tokenizeJqlCondition(condition: string): JqlToken[] {
  const tokens: JqlToken[] = [];
  let i = 0;
  while (i < condition.length) {
    const ch = condition[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      let value = '';
      while (i < condition.length) {
        const c = condition[i];
        if (c === '\\' && i + 1 < condition.length) {
          value += condition[i + 1];
          i += 2;
          continue;
        }
        if (c === quote) {
          i++;
          break;
        }
        value += c;
        i++;
      }
      tokens.push({ kind: 'string', value });
      continue;
    }
    if (ch === '(') {
      tokens.push({ kind: 'lparen', value: '(' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen', value: ')' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma', value: ',' });
      i++;
      continue;
    }
    const two = condition.slice(i, i + 2);
    if (two === '!=' || two === '!~' || two === '<=' || two === '>=') {
      tokens.push({ kind: 'op', value: two });
      i += 2;
      continue;
    }
    if (ch === '=' || ch === '~' || ch === '<' || ch === '>') {
      tokens.push({ kind: 'op', value: ch });
      i++;
      continue;
    }
    let start = i;
    while (i < condition.length && !JQL_DELIMITER_RE.test(condition[i])) {
      i++;
    }
    if (i === start) {
      // Defensive: never loop on unexpected characters
      i++;
      continue;
    }
    tokens.push({ kind: 'word', value: condition.slice(start, i) });
  }
  return tokens;
}

function isKeyword(token: JqlToken, keyword: string): boolean {
  return token.kind === 'word' && token.value.toUpperCase() === keyword;
}

function unwrapOuterParens(tokens: JqlToken[]): JqlToken[] {
  let arr = tokens;
  while (arr.length >= 2 && arr[0].kind === 'lparen' && arr[arr.length - 1].kind === 'rparen') {
    let depth = 0;
    let wrapsAll = true;
    for (let i = 0; i < arr.length; i++) {
      if (arr[i].kind === 'lparen') depth++;
      else if (arr[i].kind === 'rparen') {
        depth--;
        if (depth === 0 && i < arr.length - 1) {
          wrapsAll = false;
          break;
        }
      }
    }
    if (!wrapsAll || depth !== 0) break;
    arr = arr.slice(1, -1);
  }
  return arr;
}

function splitTopLevelByKeyword(tokens: JqlToken[], keyword: string): JqlToken[][] {
  const parts: JqlToken[][] = [];
  let depth = 0;
  let current: JqlToken[] = [];
  for (const token of tokens) {
    if (token.kind === 'lparen') depth++;
    else if (token.kind === 'rparen') depth = Math.max(0, depth - 1);
    if (depth === 0 && isKeyword(token, keyword)) {
      parts.push(current);
      current = [];
      continue;
    }
    current.push(token);
  }
  parts.push(current);
  return parts;
}

function resolveProjectIdentifier(
  token: JqlToken | undefined,
  catalog?: readonly ProjectDto[],
): string | null {
  if (!token || (token.kind !== 'string' && token.kind !== 'word')) return null;
  const raw = token.value.trim();
  if (!raw) return null;

  if (catalog && catalog.length > 0) {
    const lower = raw.toLowerCase();
    const byKey = catalog.find((p) => p.key.toLowerCase() === lower);
    if (byKey) return byKey.key.toUpperCase();
    if (NUMERIC_ID_RE.test(raw)) {
      const byId = catalog.find((p) => p.id === raw);
      if (byId) return byId.key.toUpperCase();
    }
    const byName = catalog.find((p) => p.name.trim().toLowerCase() === lower);
    if (byName) return byName.key.toUpperCase();
  }

  return PROJECT_KEY_RE.test(raw) ? raw.toUpperCase() : null;
}

interface ProjectEvalResult {
  valid: boolean;
  projects: string[];
}

function evaluateProjectExpr(
  rawTokens: JqlToken[],
  catalog?: readonly ProjectDto[],
): ProjectEvalResult {
  const tokens = unwrapOuterParens(rawTokens);
  if (tokens.length === 0) return { valid: true, projects: [] };

  // 1. Depth-0 OR disjunction (lowest precedence in JQL)
  const orBranches = splitTopLevelByKeyword(tokens, 'OR');
  if (orBranches.length > 1) {
    const union: string[] = [];
    let allConstrained = true;
    for (const branch of orBranches) {
      const res = evaluateProjectExpr(branch, catalog);
      if (!res.valid) return { valid: false, projects: [] };
      if (res.projects.length === 0) {
        allConstrained = false;
      } else {
        for (const k of res.projects) {
          if (!union.includes(k)) union.push(k);
        }
      }
    }
    // Every OR branch constrains project -> unambiguous union; any unconstrained branch -> ambiguous OR
    return { valid: true, projects: allConstrained ? union : [] };
  }

  // 2. Depth-0 AND conjunction
  const andAtoms = splitTopLevelByKeyword(tokens, 'AND');
  if (andAtoms.length > 1) {
    const constrainedSets: string[][] = [];
    for (const atom of andAtoms) {
      const res = evaluateProjectExpr(atom, catalog);
      if (!res.valid) return { valid: false, projects: [] };
      if (res.projects.length > 0) constrainedSets.push(res.projects);
    }
    if (constrainedSets.length === 0) return { valid: true, projects: [] };
    if (constrainedSets.length === 1) return { valid: true, projects: constrainedSets[0] };
    // Intersection of multiple constrained AND atoms
    const intersected = constrainedSets[0].filter((k) =>
      constrainedSets.slice(1).every((set) => set.includes(k)),
    );
    return { valid: true, projects: intersected };
  }

  // 3. Prefix NOT negation
  if (isKeyword(tokens[0], 'NOT')) {
    const hasProject = tokens.slice(1).some((t) => isKeyword(t, 'PROJECT'));
    return hasProject ? { valid: false, projects: [] } : { valid: true, projects: [] };
  }

  // 4. Atomic predicate
  if (!tokens.some((t) => isKeyword(t, 'PROJECT'))) {
    return { valid: true, projects: [] };
  }
  if (!isKeyword(tokens[0], 'PROJECT')) {
    return { valid: false, projects: [] };
  }

  const op = tokens[1];
  if (!op) return { valid: false, projects: [] };

  if (op.kind === 'op' && op.value === '=') {
    if (tokens.length !== 3) return { valid: false, projects: [] };
    const key = resolveProjectIdentifier(tokens[2], catalog);
    return key ? { valid: true, projects: [key] } : { valid: false, projects: [] };
  }

  if (isKeyword(op, 'IN')) {
    if (tokens[2]?.kind !== 'lparen' || tokens[tokens.length - 1]?.kind !== 'rparen') {
      return { valid: false, projects: [] };
    }
    const keys: string[] = [];
    for (let i = 3; i < tokens.length - 1; i++) {
      const item = tokens[i];
      if (item.kind === 'comma') continue;
      const key = resolveProjectIdentifier(item, catalog);
      if (!key) return { valid: false, projects: [] };
      if (!keys.includes(key)) keys.push(key);
    }
    return keys.length > 0 ? { valid: true, projects: keys } : { valid: false, projects: [] };
  }

  return { valid: false, projects: [] };
}

/**
 * Lexical extractor for unambiguous positive project conditions in JQL.
 * Skips quoted strings and trailing ORDER BY; supports `project = X`, `project in (A, B)`,
 * pure multi-project `OR` disjunctions (`project = A OR project = B`), parenthesized groups,
 * and optional catalog-backed project name / numeric ID resolution; returns [] when negation,
 * ambiguous `OR` branches, or unrecognized project expressions make the scope uncertain.
 */
export function extractProjectsFromJql(
  jql: string,
  catalog?: readonly ProjectDto[],
): string[] {
  const { condition } = splitTrailingOrderBy(jql);
  if (!condition) return [];
  const tokens = tokenizeJqlCondition(condition);
  const res = evaluateProjectExpr(tokens, catalog);
  return res.valid ? res.projects : [];
}

/**
 * Prepends a positive `project = "<KEY>" AND (...)` clause to an existing JQL,
 * preserving any trailing ORDER BY clause. Returns null for invalid project keys.
 */
export function prependProjectToJql(jql: string, projectKey: string): string | null {
  return prependProjectsToJql(jql, [projectKey]);
}

/**
 * Prepends positive project constraint(s) (`project = "A"` or `project in ("A", "B")`)
 * to an existing JQL while preserving any trailing ORDER BY clause.
 * Returns null if `projectKeys` is empty or contains any invalid project key.
 */
export function prependProjectsToJql(
  jql: string,
  projectKeys: readonly string[],
): string | null {
  const keys: string[] = [];
  for (const raw of projectKeys) {
    const trimmed = raw.trim();
    if (!PROJECT_KEY_RE.test(trimmed)) return null;
    const upper = trimmed.toUpperCase();
    if (!keys.includes(upper)) keys.push(upper);
  }
  if (keys.length === 0) return null;

  const prefix =
    keys.length === 1
      ? `project = "${escapeJqlValue(keys[0])}"`
      : `project in (${keys.map((k) => `"${escapeJqlValue(k)}"`).join(', ')})`;

  const { condition, orderBy } = splitTrailingOrderBy(jql);
  if (!condition) return orderBy ? `${prefix} ${orderBy}` : prefix;
  const combined = `${prefix} AND (${condition})`;
  return orderBy ? `${combined} ${orderBy}` : combined;
}

/**
 * Applies top-bar multi-selected project KEY filters to a workspace binding without
 * mutating the persisted binding. Empty selection or explicit single-project bindings
 * return the original binding unchanged.
 */
export function applyProjectFilterToScope(
  binding: WorkspaceBinding | null,
  selectedProjectKeys: readonly string[],
): WorkspaceBinding | null {
  if (!binding) return null;
  const keys: string[] = [];
  for (const raw of selectedProjectKeys) {
    const trimmed = raw.trim();
    if (!PROJECT_KEY_RE.test(trimmed)) continue;
    const upper = trimmed.toUpperCase();
    if (!keys.includes(upper)) keys.push(upper);
  }
  if (keys.length === 0) return binding;
  if (binding.projectKey) return binding;
  if (!binding.jql) return binding;

  const filteredJql = prependProjectsToJql(binding.jql, keys);
  if (!filteredJql) return binding;
  return {
    jql: filteredJql,
    ...(binding.label ? { label: binding.label } : {}),
  };
}
