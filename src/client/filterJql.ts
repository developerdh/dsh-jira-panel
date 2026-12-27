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

function splitTopLevelConjunctions(tokens: JqlToken[]): JqlToken[][] {
  const atoms: JqlToken[][] = [];
  let depth = 0;
  let current: JqlToken[] = [];
  for (const token of tokens) {
    if (token.kind === 'lparen') depth++;
    else if (token.kind === 'rparen') depth = Math.max(0, depth - 1);
    if (depth === 0 && isKeyword(token, 'AND')) {
      atoms.push(current);
      current = [];
      continue;
    }
    current.push(token);
  }
  atoms.push(current);
  return atoms;
}

function hasKeywordAtDepthZero(tokens: JqlToken[], keyword: string): boolean {
  let depth = 0;
  for (const token of tokens) {
    if (token.kind === 'lparen') depth++;
    else if (token.kind === 'rparen') depth = Math.max(0, depth - 1);
    else if (depth === 0 && isKeyword(token, keyword)) return true;
  }
  return false;
}

function readJqlKeyValue(tokens: JqlToken[], start: number): { key: string | null; next: number } {
  const token = tokens[start];
  if (!token) return { key: null, next: start };
  if (token.kind === 'string' || token.kind === 'word') {
    const raw = token.value.trim();
    return { key: PROJECT_KEY_RE.test(raw) ? raw.toUpperCase() : null, next: start + 1 };
  }
  return { key: null, next: start };
}

function analyzeProjectAtoms(tokens: JqlToken[], found: string[]): boolean {
  const atoms = splitTopLevelConjunctions(tokens);
  for (const rawAtom of atoms) {
    const atom = unwrapOuterParens(rawAtom);
    if (atom.length === 0) continue;

    const hasOr = hasKeywordAtDepthZero(atom, 'OR');
    const hasProject = atom.some((t) => isKeyword(t, 'PROJECT'));
    if (hasOr) {
      // OR branches that mention project make the project scope ambiguous
      if (hasProject) return false;
      continue;
    }

    const hasNot = atom.some((t) => isKeyword(t, 'NOT'));
    if (hasProject && hasNot) return false;

    const projectIdx = atom.findIndex((t) => isKeyword(t, 'PROJECT'));
    if (projectIdx === -1) {
      // Nested group without top-level project keyword (e.g. "(project = A AND status = Open)")
      if (atom.some((t) => t.kind === 'lparen')) {
        if (!analyzeProjectAtoms(atom, found)) return false;
      }
      continue;
    }

    const op = atom[projectIdx + 1];
    if (!op || (op.kind !== 'op' && !isKeyword(op, 'IN'))) return false;
    if (op.value === '!=' || op.value === '!~') return false;

    if (op.value === '=') {
      const { key } = readJqlKeyValue(atom, projectIdx + 2);
      if (!key) return false;
      if (!found.includes(key)) found.push(key);
      continue;
    }

    if (op.value.toUpperCase() === 'IN' || (op.kind === 'word' && op.value.toUpperCase() === 'IN')) {
      let cursor = projectIdx + 2;
      if (atom[cursor]?.kind === 'lparen') {
        cursor++;
        let keys = 0;
        while (cursor < atom.length && atom[cursor].kind !== 'rparen') {
          const item = atom[cursor];
          if (item.kind === 'string' || item.kind === 'word') {
            const raw = item.value.trim();
            if (!PROJECT_KEY_RE.test(raw)) return false;
            const key = raw.toUpperCase();
            if (!found.includes(key)) found.push(key);
            keys++;
          } else if (item.kind !== 'comma') {
            return false;
          }
          cursor++;
        }
        if (cursor >= atom.length || atom[cursor].kind !== 'rparen' || keys === 0) return false;
        continue;
      }
    }
    return false;
  }
  return true;
}

/**
 * Conservative lexical extractor for unambiguous positive project conditions in JQL.
 * Skips quoted strings and trailing ORDER BY; returns [] when negation, OR ambiguity,
 * or an unrecognized project expression makes the project scope uncertain.
 */
export function extractProjectsFromJql(jql: string): string[] {
  const { condition } = splitTrailingOrderBy(jql);
  if (!condition) return [];
  const tokens = tokenizeJqlCondition(condition);
  // Top-level OR makes the whole query's project scope ambiguous
  if (hasKeywordAtDepthZero(tokens, 'OR')) return [];
  const found: string[] = [];
  return analyzeProjectAtoms(tokens, found) ? found : [];
}

/**
 * Prepends a positive `project = "<KEY>" AND (...)` clause to an existing JQL,
 * preserving any trailing ORDER BY clause. Returns null for invalid project keys.
 */
export function prependProjectToJql(jql: string, projectKey: string): string | null {
  const key = projectKey.trim();
  if (!PROJECT_KEY_RE.test(key)) return null;
  const prefix = `project = "${escapeJqlValue(key.toUpperCase())}"`;
  const { condition, orderBy } = splitTrailingOrderBy(jql);
  if (!condition) return orderBy ? `${prefix} ${orderBy}` : prefix;
  const combined = `${prefix} AND (${condition})`;
  return orderBy ? `${combined} ${orderBy}` : combined;
}
