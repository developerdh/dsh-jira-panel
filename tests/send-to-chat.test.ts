import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type { IssueDto } from '../src/client/api.js';
import {
  appendPromptToActiveChat,
  clearComposerHandles,
  registerComposerHandle,
} from '../src/client/panel/composerBridge.js';
import { buildIssueChatPrompt } from '../src/client/panel/issuePrompt.js';
import { resetRememberedSessionId } from '../src/client/panel/session.js';
import {
  isSensitiveFieldName,
  redactSensitiveText,
  redactSensitiveTextWithCount,
  stripSensitiveIdentifiers,
} from '../src/client/redact.js';

function makeIssue(overrides: Partial<IssueDto> = {}): IssueDto {
  return {
    key: 'PROJ-123',
    id: '10001',
    summary: '登录超时',
    status: { name: '处理中', statusCategory: 'IN_PROGRESS', id: '3', key: 'inprogress' },
    issueType: { name: 'Bug', id: '10001' },
    priority: { name: 'High', id: '3' },
    assignee: { id: 'u1', name: 'zsan', displayName: '张三', emailAddress: 'zhangsan@example.com' },
    created: '2026-12-20T10:00:00.000+0800',
    updated: '2026-12-27T10:00:00.000+0800',
    labels: [],
    fields: {
      fixVersions: { id: 'fixVersions', name: '修复版本', custom: false, value: [{ name: 'v1.2.0' }] },
    },
    ...overrides,
  } as IssueDto;
}

describe('client redaction (aligned with @jira-bridge/core redactor)', () => {
  it('redacts high-confidence credential patterns and counts hits', () => {
    const input = [
      '-----BEGIN RSA PRIVATE KEY-----\nAAAAAAAAAAAAAAAA\n-----END RSA PRIVATE KEY-----',
      'Authorization: Bearer abcdef123456',
      'token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4',
      'jdbc:mysql://db:3306/app?password=SuperSecret123',
      'postgres://admin:hunter2@db.internal:5432/app',
      'AKIAIOSFODNN7EXAMPLE LTAI5t9k8s7v6u5t4r3e2w1 ghp_abcdefghijklmnopqrstuvwxyz0123456789',
      'glpat-abcdefghijklmnopqrst sk-proj-abcdefghijklmnopqrstuv xoxb-123456789012',
      'password="P@ssw0rd" 密码: 123456 access_token=abcdefghij 令牌：TOKEN123456',
    ].join('\n');
    const result = redactSensitiveTextWithCount(input);
    expect(result.count).toBeGreaterThan(8);
    expect(result.text).not.toContain('SuperSecret123');
    expect(result.text).not.toContain('hunter2');
    expect(result.text).not.toContain('AKIAIOSFODNN7EXAMPLE');
    expect(result.text).not.toContain('P@ssw0rd');
    expect(result.text).not.toContain('123456');
    expect(result.text).toContain('[REDACTED:PRIVATE_KEY]');
    expect(result.text).toContain('[REDACTED:JWT]');
    expect(result.text).toContain('[REDACTED:PASSWORD]');
    expect(result.text).toContain('[REDACTED:AWS_KEY]');
  });

  it('preserves placeholders and non-sensitive text', () => {
    const safe = 'password: 未设置; token: your_token; 状态: 处理中; api_key: ${API_KEY}';
    expect(redactSensitiveText(safe)).toBe(safe);
    expect(redactSensitiveTextWithCount(safe).count).toBe(0);
  });

  it('detects sensitive field names and strips emails / attachment URLs', () => {
    expect(isSensitiveFieldName('DB Password')).toBe(true);
    expect(isSensitiveFieldName('访问令牌')).toBe(true);
    expect(isSensitiveFieldName('修复版本')).toBe(false);
    const stripped = stripSensitiveIdentifiers(
      '联系 alice@example.com，附件 https://jira.example.com/secure/attachment/123/log.txt',
    );
    expect(stripped.count).toBe(2);
    expect(stripped.text).not.toContain('alice@example.com');
    expect(stripped.text).not.toContain('/secure/attachment/');
    expect(stripped.text).toContain('[REDACTED:EMAIL]');
    expect(stripped.text).toContain('[REDACTED:ATTACHMENT_URL]');
  });
});

describe('buildIssueChatPrompt', () => {
  it('builds a compact list-mode block with metadata and tool guidance', () => {
    const result = buildIssueChatPrompt({ issue: makeIssue() });
    expect(result.text).toContain('[Jira Issue] PROJ-123: 登录超时');
    expect(result.text).toContain('类型: Bug');
    expect(result.text).toContain('状态: 处理中');
    expect(result.text).toContain('修复版本: v1.2.0');
    expect(result.text).toContain('指派人: 张三');
    expect(result.text).toContain('jira_get_issue(key="PROJ-123")');
    expect(result.text).toContain('jira_get_comments(key="PROJ-123")');
    expect(result.text).not.toContain('zhangsan@example.com');
    expect(result.text.length).toBeLessThan(500);
  });

  it('builds a detail-mode block within budget and redacts all sensitive content', () => {
    const issue = makeIssue({
      description: `环境密码: password=MySecret123\n${'长'.repeat(400)}`,
      fields: {
        fixVersions: { id: 'fixVersions', name: '修复版本', custom: false, value: [{ name: 'v1.2.0' }] },
        components: { id: 'components', name: '模块', custom: false, value: [{ name: '认证中心' }] },
        environment: { id: 'environment', name: '环境', custom: false, value: 'token=abcd1234efgh' },
        parent: {
          id: 'parent',
          name: '父任务',
          custom: false,
          value: { key: 'PROJ-100', fields: { summary: '重构登录' } },
        },
        issuelinks: {
          id: 'issuelinks',
          name: '关联',
          custom: false,
          value: [
            { type: 'blocks', outwardIssue: { key: 'PROJ-101', fields: { summary: '升级依赖' } } },
          ],
        },
        customfield_10001: {
          id: 'customfield_10001',
          name: '部署口令',
          custom: true,
          value: 'NeverLeakMe123',
        },
      },
      attachments: [
        {
          id: 'a1',
          filename: 'trace.log',
          size: 100,
          mimeType: 'text/plain',
          created: '2026-12-27T10:00:00.000+0800',
          content: 'https://jira.example.com/secure/attachment/999/trace.log',
        },
      ],
    });
    const result = buildIssueChatPrompt({
      issue,
      detail: true,
      commentCount: 8,
      connectionName: 'prod',
    });
    expect(result.redactedCount).toBeGreaterThan(0);
    expect(result.text).toContain('PROJ-100');
    expect(result.text).toContain('PROJ-101');
    expect(result.text).toContain('模块: 认证中心');
    expect(result.text).toContain('评论: 共 8 条');
    expect(result.text).toContain('附件: 1 个（trace.log）');
    expect(result.text).toContain('部署口令=[REDACTED:SENSITIVE_FIELD]');
    expect(result.text).toContain('jira_get_issue(key="PROJ-123", connection="prod")');
    expect(result.text).not.toContain('MySecret123');
    expect(result.text).not.toContain('NeverLeakMe123');
    expect(result.text).not.toContain('abcd1234efgh');
    expect(result.text).not.toContain('/secure/attachment/');
    expect(result.text.length).toBeLessThanOrEqual(800);
  });
});

describe('appendPromptToActiveChat', () => {
  afterEach(() => {
    clearComposerHandles();
    resetRememberedSessionId();
    vi.unstubAllGlobals();
  });

  function ctxWithSession(sid: string | undefined): ClientContext {
    return {
      sidebarRight: {
        mounted: {
          getSnapshot: () => sid,
          subscribe: () => () => {},
        },
      },
    } as unknown as ClientContext;
  }

  it('appends with a blank-line separator without overwriting the existing draft', async () => {
    const inserted: string[] = [];
    const dispose = registerComposerHandle(
      's1',
      {
        captureInsertion: () => ({ start: 4, end: 4, draftRev: 7 }),
        insertText: (text) => {
          inserted.push(text);
          return true;
        },
        setDraft: () => {},
        submit: () => {},
      },
      { draft: '已有草稿', phase: 'plain', draftRev: 7 },
    );
    const result = await appendPromptToActiveChat(ctxWithSession('s1'), '[Jira Issue] PROJ-1', 2);
    expect(result).toEqual({ mode: 'composer', redactedCount: 2 });
    expect(inserted).toEqual(['\n\n[Jira Issue] PROJ-1']);
    dispose();
  });

  it('falls back to clipboard when no active composer is available', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    const result = await appendPromptToActiveChat(ctxWithSession(undefined), '[Jira Issue] PROJ-1', 0);
    expect(result).toEqual({ mode: 'clipboard', redactedCount: 0 });
    expect(writeText).toHaveBeenCalledWith('[Jira Issue] PROJ-1');
  });

  it('falls back to clipboard when insertText rejects a stale revision', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    registerComposerHandle(
      's2',
      {
        captureInsertion: () => ({ start: 0, end: 0, draftRev: 1 }),
        insertText: () => false,
        setDraft: () => {},
        submit: () => {},
      },
      { draft: '', phase: 'plain', draftRev: 1 },
    );
    const result = await appendPromptToActiveChat(ctxWithSession('s2'), '[Jira Issue] PROJ-2', 1);
    expect(result).toEqual({ mode: 'clipboard', redactedCount: 1 });
    expect(writeText).toHaveBeenCalledWith('[Jira Issue] PROJ-2');
  });
});
