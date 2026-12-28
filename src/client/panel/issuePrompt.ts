import type { IssueDto, IssueFieldValueDto } from '../api.js';
import { formatDateTime } from '../formatters.js';
import {
  isSensitiveFieldName,
  mockEnvironmentText,
  redactSensitiveTextWithCount,
  stripSensitiveIdentifiers,
} from '../redact.js';

const DETAIL_BUDGET = 800;
const DESCRIPTION_MAX = 300;
const ENVIRONMENT_MAX = 120;
const MAX_RELATIONS = 4;

export interface IssuePromptOptions {
  readonly issue: IssueDto;
  /** Detail view adds relations, labels/environment, description digest, comment/attachment summaries. */
  readonly detail?: boolean;
  readonly commentCount?: number;
  readonly connectionName?: string;
}

export interface IssuePromptResult {
  readonly text: string;
  readonly redactedCount: number;
}

function cleanText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim();
}

function sanitize(raw: string, counter: { count: number }): string {
  const identifiers = stripSensitiveIdentifiers(raw);
  const secrets = redactSensitiveTextWithCount(identifiers.text);
  counter.count += identifiers.count + secrets.count;
  return secrets.text;
}

function truncate(raw: string, max: number): string {
  return raw.length <= max ? raw : `${raw.slice(0, max)}…`;
}

function sanitizeEnvironment(raw: string, counter: { count: number }): string {
  const mocked = mockEnvironmentText(raw);
  counter.count +=
    (mocked.match(/\[REDACTED:[A-Z_]+\]/g)?.length ?? 0) +
    (mocked.match(/\*{3}/g)?.length ?? 0);
  return mocked;
}

function fieldValue(issue: IssueDto, id: string): unknown {
  return issue.fields?.[id]?.value;
}

function namedList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.trim()) out.push(item.trim());
    else if (item && typeof item === 'object' && 'name' in item) {
      const name = cleanText((item as { name?: unknown }).name);
      if (name) out.push(name);
    }
  }
  return out;
}

interface RelationRef {
  readonly key: string;
  readonly summary: string;
  readonly type: string;
}

function relationList(value: unknown): RelationRef[] {
  if (!Array.isArray(value)) return [];
  const out: RelationRef[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const type = cleanText(obj.type?.toString());
    const linked =
      (obj.inwardIssue as Record<string, unknown> | undefined) ??
      (obj.outwardIssue as Record<string, unknown> | undefined) ??
      obj;
    const key = cleanText(linked.key);
    if (!key) continue;
    const fields = linked.fields as Record<string, unknown> | undefined;
    const summary = cleanText(linked.summary ?? fields?.summary);
    out.push({ key, summary, type });
  }
  return out;
}

function toolHint(issue: IssueDto, connectionName?: string): string {
  const conn = connectionName?.trim();
  const suffix = conn ? `, connection="${conn.replace(/["\r\n]/g, '')}"` : '';
  return `- 提示: 如需完整描述、自定义字段或评论，请调用 jira_get_issue(key="${issue.key}"${suffix}) / jira_get_comments(key="${issue.key}"${suffix})。`;
}

/**
 * Builds a compact, fully redacted Issue context block for the active DSH chat composer.
 * All free text is sanitized before assembly and the assembled block is sanitized again
 * to catch cross-field leaks; attachment `content` URLs and user emails are never emitted.
 */
export function buildIssueChatPrompt(options: IssuePromptOptions): IssuePromptResult {
  const { issue, detail = false, commentCount = 0, connectionName } = options;
  const counter = { count: 0 };
  const lines: string[] = [
    `[Jira Issue] ${issue.key}: ${sanitize(cleanText(issue.summary), counter) || '（无标题）'}`,
  ];

  const meta: string[] = [];
  const pushMeta = (label: string, value: unknown): void => {
    const text = sanitize(cleanText(value), counter);
    if (text) meta.push(`${label}: ${text}`);
  };
  pushMeta('类型', issue.issueType?.name);
  pushMeta('状态', issue.status?.name);
  pushMeta('优先级', issue.priority?.name);
  const fixVersions = namedList(fieldValue(issue, 'fixVersions'));
  if (fixVersions.length > 0) pushMeta('修复版本', fixVersions.join('、'));
  pushMeta('指派人', issue.assignee?.displayName);
  pushMeta('更新', formatDateTime(issue.updated));
  if (meta.length > 0) lines.push(`- ${meta.join(' | ')}`);

  if (detail) {
    const parent = relationList([fieldValue(issue, 'parent')]).filter((r) => r.key);
    const links = relationList(fieldValue(issue, 'issuelinks'));
    const relations = [...parent.map((r) => ({ ...r, type: r.type || '父任务' })), ...links];
    if (relations.length > 0) {
      const shown = relations.slice(0, MAX_RELATIONS);
      const items = shown.map((r) =>
        `${r.key}${r.type ? `(${sanitize(r.type, counter)})` : ''}${r.summary ? ` ${sanitize(truncate(r.summary, 60), counter)}` : ''}`,
      );
      const extra = relations.length - shown.length;
      lines.push(`- 关联: ${items.join('；')}${extra > 0 ? `（+${extra}）` : ''}`);
    }

    const components = namedList(fieldValue(issue, 'components'));
    if (components.length > 0) pushMeta('模块', components.join('、'));
    if (issue.labels.length > 0) pushMeta('标签', issue.labels.join('、'));
    const environment = sanitizeEnvironment(
      truncate(cleanText(fieldValue(issue, 'environment')), ENVIRONMENT_MAX),
      counter,
    );
    if (environment) pushMeta('环境', environment);
    if (meta.length > 0) lines[1] = `- ${meta.join(' | ')}`;

    const description = sanitize(truncate(cleanText(issue.description), DESCRIPTION_MAX), counter);
    if (description) lines.push(`- 描述摘要: ${description}`);

    if (commentCount > 0) lines.push(`- 评论: 共 ${commentCount} 条`);
    const attachments = issue.attachments ?? [];
    if (attachments.length > 0) {
      const names = attachments
        .slice(0, 3)
        .map((a) => sanitize(truncate(cleanText(a.filename), 60), counter))
        .filter(Boolean);
      const extra = attachments.length - Math.min(3, attachments.length);
      lines.push(`- 附件: ${attachments.length} 个${names.length > 0 ? `（${names.join('、')}${extra > 0 ? ` 等` : ''}）` : ''}`);
    }

    // Sensitive custom fields are emitted as placeholders only, never with their values.
    const sensitiveFields: string[] = [];
    for (const field of Object.values(issue.fields ?? {}) as IssueFieldValueDto[]) {
      if (!field || !isSensitiveFieldName(`${field.name ?? ''} ${field.id ?? ''}`)) continue;
      const label = sanitize(cleanText(field.name ?? field.id), counter) || '敏感字段';
      sensitiveFields.push(`${label}=[REDACTED:SENSITIVE_FIELD]`);
      counter.count += 1;
      if (sensitiveFields.length >= 3) break;
    }
    if (sensitiveFields.length > 0) {
      lines.push(`- 敏感字段: ${sensitiveFields.join('、')}`);
    }
  }

  const hint = toolHint(issue, connectionName);
  let assembled = `${lines.join('\n')}\n${hint}`;

  if (detail && assembled.length > DETAIL_BUDGET) {
    const head = lines.join('\n');
    const maxHead = Math.max(0, DETAIL_BUDGET - hint.length - 2);
    assembled = `${truncate(head, maxHead)}\n${hint}`;
  }

  const final = sanitize(assembled, counter);
  return { text: final, redactedCount: counter.count };
}
