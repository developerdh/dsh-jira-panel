import { describe, expect, it } from 'vitest';
import type { IssueDto } from '../src/client/api.js';
import { buildIssueChatPrompt } from '../src/client/panel/issuePrompt.js';
import { mockEnvironmentText } from '../src/client/redact.js';

describe('client mockEnvironmentText (aligned with @jira-bridge/core)', () => {
  it('masks mixed environment text while preserving safe words', () => {
    const out = mockEnvironmentText('预发环境 Windows Chrome 128 10.12.34.56:8080 admin/P@ssw0rd!');
    expect(out).toContain('预发环境 Windows Chrome 128');
    expect(out).toContain('***');
    expect(out).not.toContain('10.12.34.56');
    expect(out).not.toContain('admin/P@ssw0rd!');
  });

  it('truncates URLs at CJK boundaries and keeps Chinese parentheses', () => {
    const wiki = mockEnvironmentText('详见 [https://jira.example.com/browse/PROJ-1|缺陷单]，请排查');
    expect(wiki).toContain('缺陷单');
    expect(wiki).toContain('请排查');
    expect(wiki).not.toContain('jira.example.com');
    expect(mockEnvironmentText('数据库连接（10.0.0.1:3306）正常')).toContain('（10.*.*.1:***）');
  });

  it('preserves safe slash pairs and masks credential pairs', () => {
    expect(mockEnvironmentText('覆盖 iOS/Android 与 H5/Web 客户端')).toContain('H5/Web');
    expect(mockEnvironmentText('密码 1234')).toBe('密码:***');
    expect(mockEnvironmentText('端口 8080')).toBe('端口:***');
  });

  it('blocks full-width and space-split IP bypasses', () => {
    expect(mockEnvironmentText('mysql：//root：P@ss@10.0.0.1：3306／db')).toBe('mysql:' + '//***@10.*.*.1:***/***');
    expect(mockEnvironmentText('网关 10 . 12 . 34 . 56 : 8080')).not.toContain('10 . 12 . 34 . 56');
  });

  it('masks JDBC URLs with @ in password and environment variable assignments', () => {
    expect(mockEnvironmentText('jdbc:mysql://root:P@ss@10.0.0.1:3306/db')).toBe('jdbc:mysql:' + '//***@10.*.*.1:***/***');
    const out = mockEnvironmentText('DATABASE_URL=postgres://u:DbPass99@host.internal:5432/db');
    expect(out).toContain('=');
    expect(out).not.toContain('DbPass99');
    expect(out).not.toContain('host.internal');
  });

  it('fully redacts high-confidence secrets and short strings', () => {
    expect(mockEnvironmentText('AKIAIOSFODNN7EXAMPLE')).toBe('[REDACTED:AWS_KEY]');
    expect(mockEnvironmentText('abc xy')).toBe('*** ***');
    expect(mockEnvironmentText('password: test')).toBe('password: [REDACTED:PASSWORD]');
  });

  it('stays linear under ReDoS stress input (< 50ms)', () => {
    const stress = `${'a'.repeat(20000)} ${'10.12.34.56:8080 admin/P@ssw0rd! '.repeat(600)}`;
    const started = performance.now();
    const out = mockEnvironmentText(stress);
    expect(performance.now() - started).toBeLessThan(50);
    expect(out).not.toContain('10.12.34.56');
    expect(out).not.toContain('P@ssw0rd');
  });

  it('uses structured mock redaction for environment in detail chat prompt', () => {
    const issue: IssueDto = {
      key: 'PROJ-9',
      id: '9009',
      summary: '环境连接失败',
      status: { name: '处理中', statusCategory: 'IN_PROGRESS', id: '3' },
      issueType: { name: 'Bug', id: '10001' },
      priority: { name: 'High', id: '3' },
      created: '2026-12-20T10:00:00.000+0800',
      updated: '2026-12-27T10:00:00.000+0800',
      labels: [],
      fields: {
        environment: {
          id: 'environment',
          name: '环境',
          custom: false,
          value: '预发 Windows 10.12.34.56:8080 admin/P@ssw0rd!',
        },
      },
    };
    const result = buildIssueChatPrompt({ issue, detail: true });
    expect(result.text).toContain('预发 Windows');
    expect(result.redactedCount).toBeGreaterThan(0);
    expect(result.text).not.toContain('10.12.34.56');
    expect(result.text).not.toContain('admin/P@ssw0rd!');
  });
});
