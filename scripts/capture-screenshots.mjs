import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';

const execFileAsync = promisify(execFile);

const REPO = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(REPO, 'assets', 'screenshots');
fs.mkdirSync(OUT_DIR, { recursive: true });

const require = createRequire(path.join(REPO, 'package.json'));
const esbuild = require('esbuild');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jira-shots-'));
const cssText = fs.readFileSync(path.join(REPO, 'src', 'client', 'jira.module.css'), 'utf8');

const entryCode = `
import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { PanelBody } from ${JSON.stringify(path.join(REPO, 'src', 'client', 'panel', 'panelHost.tsx'))};
import { SettingsCard } from ${JSON.stringify(path.join(REPO, 'src', 'client', 'settingsCard.tsx'))};
import { IssueBoardIcon } from ${JSON.stringify(path.join(REPO, 'src', 'client', 'ui', 'panelIcon.tsx'))};

const mockRemote = {
  credentials: {
    async describe(refs) {
      const value = {};
      for (const r of refs) {
        value[r] = { configured: true, source: 'dsh-credentials', writable: true };
      }
      return { ok: true, value };
    },
    async set() { return { ok: true }; },
    async unset() { return { ok: true }; },
  },
};

const mockCtx = {
  remote: mockRemote,
  uiConversation: {
    getCurrentSessionId: () => 'sess-demo-1',
    subscribe: () => () => {},
  },
  sessionController: {
    currentSessionId: 'sess-demo-1',
    subscribe: () => () => {},
  },
  sidebarRight: {
    mounted: { getSnapshot: () => 'sess-demo-1', subscribe: () => () => {} },
    toggleExpanded: () => {},
    openTab: () => {},
  },
};

const scene = new URLSearchParams(window.location.search).get('scene') || 'issues';

function DshSidebar({ active }) {
  return (
    <aside className="dsh-rail">
      <div className="dsh-rail-logo">DS</div>
      <div className="dsh-rail-btn" title="对话">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      </div>
      <div className={'dsh-rail-btn' + (active === 'jira' ? ' active' : '')} title="Jira 面板">
        <IssueBoardIcon size={18} />
      </div>
      <div style={{ flex: 1 }} />
      <div className={'dsh-rail-btn' + (active === 'settings' ? ' active' : '')} title="设置">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      </div>
    </aside>
  );
}

function ConversationPane() {
  return (
    <main className="dsh-conv">
      <div className="dsh-conv-head">
        <span className="dsh-conv-title">demo-workspace · 发布前 Issue 巡检</span>
        <span className="dsh-conv-pill">DEMO</span>
      </div>
      <div className="dsh-conv-body">
        <div className="dsh-msg dsh-msg-user">
          帮我看一下 DEMO 项目里当前处于「进行中」的高优 Bug，并把 DEMO-108 补充一条排查备注。
        </div>
        <div className="dsh-tool-card">
          <span className="dsh-tool-dot" />
          <span className="dsh-tool-name">jira_search_issues</span>
          <span className="dsh-tool-meta">project = "DEMO" · 返回 7 条</span>
        </div>
        <div className="dsh-tool-card">
          <span className="dsh-tool-dot" />
          <span className="dsh-tool-name">jira_add_comment</span>
          <span className="dsh-tool-meta">DEMO-108 · 已同步刷新右侧面板</span>
        </div>
        <div className="dsh-msg dsh-msg-ai">
          <p>已完成巡检，当前 <strong>DEMO</strong> 项目中有 2 个高优先级进行中任务：</p>
          <ul>
            <li><strong>DEMO-108</strong>：OAuth 回调超时偶发导致会话失效（指派给 Lin Wei）</li>
            <li><strong>DEMO-107</strong>：支持工作区级 JQL 自定义筛选与持久化（指派给 Chen Yu）</li>
          </ul>
          <p>已为 <strong>DEMO-108</strong> 写入排查备注，右侧 Jira 面板已自动刷新最新评论与详情。</p>
        </div>
      </div>
    </main>
  );
}

function App() {
  useEffect(() => {
    if (scene === 'detail') {
      const timer = setInterval(() => {
        const row = document.querySelector('[data-issue-key="DEMO-108"], .jira_issueRow, .jira_issueItem, .jira_rowBtn');
        if (row) {
          clearInterval(timer);
          row.click();
        }
      }, 80);
      return () => clearInterval(timer);
    }
    if (scene === 'releases') {
      const timer = setInterval(() => {
        const tab = document.querySelector('[data-dsh-jira-panel-tab="releases"]');
        if (tab) {
          clearInterval(timer);
          tab.click();
        }
      }, 80);
      return () => clearInterval(timer);
    }
    if (scene === 'activity') {
      const timer = setInterval(() => {
        const tab = document.querySelector('[data-dsh-jira-panel-tab="activity"]');
        if (tab) {
          clearInterval(timer);
          tab.click();
        }
      }, 80);
      return () => clearInterval(timer);
    }
  }, []);

  if (scene === 'settings-page') {
    return (
      <div className="dsh-shell">
        <DshSidebar active="settings" />
        <div className="dsh-settings-shell">
          <div className="dsh-settings-nav">
            <div className="dsh-settings-nav-title">设置</div>
            <div className="dsh-settings-nav-item">通用</div>
            <div className="dsh-settings-nav-item">模型与工具</div>
            <div className="dsh-settings-nav-item">已安装插件</div>
            <div className="dsh-settings-nav-item active">Jira 面板</div>
            <div className="dsh-settings-nav-item">快捷键</div>
          </div>
          <div className="dsh-settings-main">
            <SettingsCard remote={mockRemote} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="dsh-shell">
      <DshSidebar active="jira" />
      <ConversationPane />
      <section className="dsh-right-panel">
        <PanelBody ctx={mockCtx} visible={true} />
      </section>
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
`;

const entryFile = path.join(tmpDir, 'entry.tsx');
fs.writeFileSync(entryFile, entryCode, 'utf8');

const bundleOut = path.join(tmpDir, 'bundle.js');
await esbuild.build({
  entryPoints: [entryFile],
  bundle: true,
  format: 'iife',
  jsx: 'automatic',
  outfile: bundleOut,
  platform: 'browser',
  target: 'es2022',
  nodePaths: [path.join(REPO, 'node_modules')],
});

const bundleJs = fs.readFileSync(bundleOut, 'utf8');
const demoBase = 'https://jira.example.com';

const DEMO_ISSUES = [
  {
    key: 'DEMO-108',
    id: '10108',
    summary: 'OAuth 回调超时偶发导致会话失效',
    description: 'h3. 问题现象\n在高并发登录场景下，回调接口偶发超过 15s 未返回，导致前端会话态被提前清理。\n\nh3. 复现步骤\n* 使用有效 PAT 并发请求 {{/rest/api/2/myself}}\n* 模拟网关延迟 > 15000ms\n* 观察会话失效与错误码归一化结果\n\n{code:ts}\nconst timeoutMs = config.timeoutMs ?? 30000;\nawait fetchWithAbort(url, { timeoutMs });\n{code}\n\n相关抓包见 [^callback-trace.har]。',
    descriptionFormat: 'wiki',
    status: { id: '3', name: '进行中', statusCategory: 'IN_PROGRESS', statusCategoryKey: 'indeterminate' },
    issueType: { id: '1', name: 'Bug' },
    priority: { id: '2', name: 'High' },
    assignee: { id: 'u1', name: 'linwei', displayName: 'Lin Wei' },
    reporter: { id: 'u4', name: 'wangmin', displayName: 'Wang Min' },
    created: '2026-12-22T09:15:00.000+0800',
    updated: '2026-12-25T18:40:00.000+0800',
    labels: ['auth', 'p1', 'release-2.4'],
    fields: {
      components: { id: 'components', name: '模块', custom: false, schemaType: 'array', value: ['Auth Gateway', 'Session'] },
      fixVersions: { id: 'fixVersions', name: '修复版本', custom: false, schemaType: 'array', value: ['v2.4.0'] },
      environment: { id: 'environment', name: '环境', custom: false, schemaType: 'string', value: 'Jira Data Center 8.21.0 / Node.js 22.14' },
      customfield_10020: { id: 'customfield_10020', name: 'Sprint', custom: true, schemaType: 'array', value: ['Sprint 26 (Active)'] },
      customfield_10016: { id: 'customfield_10016', name: 'Story Points', custom: true, schemaType: 'number', value: 5 },
    },
    attachments: [
      { id: 'att-1', filename: 'callback-trace.har', size: 184320, mimeType: 'application/json', created: '2026-12-24T14:20:00.000+0800', content: `${demoBase}/secure/attachment/10001/callback-trace.har` },
      { id: 'att-2', filename: 'gateway-latency.png', size: 62410, mimeType: 'image/png', created: '2026-12-24T14:22:00.000+0800', content: `${demoBase}/secure/attachment/10002/gateway-latency.png` },
    ],
  },
  {
    key: 'DEMO-107',
    id: '10107',
    summary: '支持工作区级 JQL 自定义筛选与持久化',
    status: { id: '3', name: '进行中', statusCategory: 'IN_PROGRESS' },
    issueType: { id: '2', name: 'Story' },
    priority: { id: '2', name: 'High' },
    assignee: { id: 'u2', name: 'chenyu', displayName: 'Chen Yu' },
    created: '2026-12-21T11:00:00.000+0800',
    updated: '2026-12-25T16:12:00.000+0800',
    labels: ['workspace', 'ux'],
    fields: {
      fixVersions: { id: 'fixVersions', name: '修复版本', custom: false, schemaType: 'array', value: ['v2.4.0'] },
    },
  },
  {
    key: 'DEMO-106',
    id: '10106',
    summary: '为状态流转工具补充必填字段本地预校验',
    status: { id: '1', name: '待处理', statusCategory: 'TODO' },
    issueType: { id: '3', name: 'Task' },
    priority: { id: '3', name: 'Medium' },
    assignee: { id: 'u3', name: 'zhoukai', displayName: 'Zhou Kai' },
    created: '2026-12-20T15:30:00.000+0800',
    updated: '2026-12-25T11:20:00.000+0800',
    labels: ['core'],
    fields: {
      fixVersions: { id: 'fixVersions', name: '修复版本', custom: false, schemaType: 'array', value: ['v2.5.0'] },
    },
  },
  {
    key: 'DEMO-105',
    id: '10105',
    summary: 'MCP Streamable HTTP 会话上限与 503 降级保护',
    status: { id: '4', name: '已完成', statusCategory: 'DONE' },
    issueType: { id: '2', name: 'Story' },
    priority: { id: '2', name: 'High' },
    assignee: { id: 'u1', name: 'linwei', displayName: 'Lin Wei' },
    created: '2026-12-19T10:00:00.000+0800',
    updated: '2026-12-24T19:05:00.000+0800',
    labels: ['mcp', 'security'],
    fields: {
      fixVersions: { id: 'fixVersions', name: '修复版本', custom: false, schemaType: 'array', value: ['v2.3.1'] },
    },
  },
  {
    key: 'DEMO-104',
    id: '10104',
    summary: '详情页 Wiki 白名单渲染禁用外链图片并支持代码块',
    status: { id: '4', name: '已完成', statusCategory: 'DONE' },
    issueType: { id: '3', name: 'Task' },
    priority: { id: '3', name: 'Medium' },
    assignee: { id: 'u4', name: 'wangmin', displayName: 'Wang Min' },
    created: '2026-12-18T09:40:00.000+0800',
    updated: '2026-12-23T17:45:00.000+0800',
    labels: ['security', 'wiki'],
    fields: {
      fixVersions: { id: 'fixVersions', name: '修复版本', custom: false, schemaType: 'array', value: ['v2.3.1'] },
    },
  },
  {
    key: 'DEMO-103',
    id: '10103',
    summary: '多连接 PAT 凭据 boundBaseUrl 跨实例隔离校验',
    status: { id: '4', name: '已完成', statusCategory: 'DONE' },
    issueType: { id: '4', name: 'Epic' },
    priority: { id: '2', name: 'High' },
    assignee: { id: 'u2', name: 'chenyu', displayName: 'Chen Yu' },
    created: '2026-12-17T14:10:00.000+0800',
    updated: '2026-12-22T15:30:00.000+0800',
    labels: ['security'],
    fields: {},
  },
  {
    key: 'DEMO-102',
    id: '10102',
    summary: '优化窄面板下配置卡片两列自动降单列体验',
    status: { id: '1', name: '待处理', statusCategory: 'TODO' },
    issueType: { id: '3', name: 'Task' },
    priority: { id: '4', name: 'Low' },
    assignee: { id: 'u3', name: 'zhoukai', displayName: 'Zhou Kai' },
    created: '2026-12-16T16:20:00.000+0800',
    updated: '2026-12-21T10:05:00.000+0800',
    labels: ['ui'],
    fields: {},
  },
];

const DEMO_COMMENTS = [
  {
    id: 'c-1',
    author: { id: 'u1', name: 'linwei', displayName: 'Lin Wei' },
    body: '已定位到网关上游超时阈值为 15s，建议将默认连接超时统一调整为 *30000ms* 并补充 AbortController 中止保护。',
    bodyFormat: 'wiki',
    created: '2026-12-25T14:15:00.000+0800',
    updated: '2026-12-25T14:15:00.000+0800',
  },
  {
    id: 'c-2',
    author: { id: 'u4', name: 'wangmin', displayName: 'Wang Min' },
    body: '回归测试已覆盖 15s/30s 边界场景，合入 {{v2.4.0}} 后继续观察 24 小时。',
    bodyFormat: 'wiki',
    created: '2026-12-25T18:38:00.000+0800',
    updated: '2026-12-25T18:38:00.000+0800',
  },
];

const DEMO_VERSIONS = [
  {
    id: '20400',
    name: 'v2.4.0',
    released: false,
    archived: false,
    overdue: false,
    description: '认证超时稳定性优化、发布版本与活动日志面板上线。',
    startDate: '2026-12-10',
    releaseDate: '2026-12-30',
  },
  {
    id: '20500',
    name: 'v2.5.0',
    released: false,
    archived: false,
    overdue: false,
    description: '多工作区 JQL 模板与本地预校验增强。',
    startDate: '2026-12-20',
    releaseDate: '2027-01-18',
  },
  {
    id: '20301',
    name: 'v2.3.1',
    released: true,
    archived: false,
    overdue: false,
    description: 'MCP 会话保护与 Wiki 白名单渲染安全加固。',
    startDate: '2026-11-28',
    releaseDate: '2026-12-12',
  },
  {
    id: '20200',
    name: 'v2.2.0',
    released: true,
    archived: true,
    overdue: false,
    description: '历史归档版本。',
    startDate: '2026-10-01',
    releaseDate: '2026-10-31',
  },
];

const DEMO_VERSION_COUNTS = {
  '20400': { issuesFixedCount: 14, issuesUnresolvedCount: 5, issuesResolvedCount: 9, issuesAffectedCount: 2 },
  '20500': { issuesFixedCount: 8, issuesUnresolvedCount: 6, issuesResolvedCount: 2, issuesAffectedCount: 1 },
  '20301': { issuesFixedCount: 19, issuesUnresolvedCount: 0, issuesResolvedCount: 19, issuesAffectedCount: 3 },
  '20200': { issuesFixedCount: 12, issuesUnresolvedCount: 0, issuesResolvedCount: 12, issuesAffectedCount: 0 },
};

const DEMO_ACTIVITY = [
  {
    id: 'act-1',
    type: 'comment',
    issueKey: 'DEMO-108',
    issueSummary: 'OAuth 回调超时偶发导致会话失效',
    timestamp: new Date(Date.now() - 25 * 60 * 1000).toISOString(),
    author: { id: 'u4', name: 'wangmin', displayName: 'Wang Min' },
    body: '回归测试已覆盖 15s/30s 边界场景，合入 v2.4.0 后继续观察 24 小时。',
  },
  {
    id: 'act-2',
    type: 'change',
    issueKey: 'DEMO-108',
    issueSummary: 'OAuth 回调超时偶发导致会话失效',
    timestamp: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    author: { id: 'u1', name: 'linwei', displayName: 'Lin Wei' },
    fields: ['status', 'fixVersions'],
    changes: [
      { field: 'status', from: '待处理', to: '进行中' },
      { field: 'fixVersions', from: '', to: 'v2.4.0' },
    ],
  },
  {
    id: 'act-3',
    type: 'created',
    issueKey: 'DEMO-107',
    issueSummary: '支持工作区级 JQL 自定义筛选与持久化',
    timestamp: new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString(),
    author: { id: 'u2', name: 'chenyu', displayName: 'Chen Yu' },
  },
  {
    id: 'act-4',
    type: 'change',
    issueKey: 'DEMO-106',
    issueSummary: '为状态流转工具补充必填字段本地预校验',
    timestamp: new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString(),
    author: { id: 'u3', name: 'zhoukai', displayName: 'Zhou Kai' },
    fields: ['assignee'],
    changes: [{ field: 'assignee', from: 'Lin Wei', to: 'Zhou Kai' }],
  },
  {
    id: 'act-5',
    type: 'comment',
    issueKey: 'DEMO-105',
    issueSummary: 'MCP Streamable HTTP 会话上限与 503 降级保护',
    timestamp: new Date(Date.now() - 29 * 60 * 60 * 1000).toISOString(),
    author: { id: 'u1', name: 'linwei', displayName: 'Lin Wei' },
    body: '已压测通过并发上限保护与 503 优雅降级逻辑。',
  },
];

const apiResponses = {
  'settings.get': {
    connections: [
      {
        name: 'default',
        url: demoBase,
        authRef: 'JIRA_TOKEN_DEFAULT',
        timeoutMs: 30000,
      },
    ],
    defaultConnection: 'default',
    panel: { defaultWidth: 560, refreshIntervalMs: 15000 },
  },
  'bindings.get': {
    bindings: {
      'ws-demo-1': { projectKey: 'DEMO' },
      'ws-docs-2': { jql: 'project = "DEMO" AND statusCategory != Done ORDER BY updated DESC' },
    },
    workspaceNames: {
      'ws-demo-1': 'demo-workspace',
      'ws-docs-2': 'docs-release',
    },
    workspaces: [
      { id: 'ws-demo-1', name: 'demo-workspace' },
      { id: 'ws-docs-2', name: 'docs-release' },
    ],
  },
  'workspace.current': {
    workspaceId: 'ws-demo-1',
    workspaceName: 'demo-workspace',
    binding: { projectKey: 'DEMO' },
    refreshToken: 1,
  },
  'refresh.status': { refreshToken: 1 },
  'query.search': {
    items: DEMO_ISSUES,
    total: 7,
    startAt: 0,
    maxResults: 30,
    hasMore: false,
  },
  'issue.get': DEMO_ISSUES[0],
  'issue.comment.list': DEMO_COMMENTS,
  'project.list': [
    { id: '10000', key: 'DEMO', name: 'Demo Platform' },
    { id: '10001', key: 'INFRA', name: 'Infrastructure' },
  ],
  'status.list': [
    { id: '1', name: '待处理', statusCategory: 'TODO' },
    { id: '3', name: '进行中', statusCategory: 'IN_PROGRESS' },
    { id: '4', name: '已完成', statusCategory: 'DONE' },
  ],
  'issuetype.list': [
    { id: '1', name: 'Bug' },
    { id: '2', name: 'Story' },
    { id: '3', name: 'Task' },
    { id: '4', name: 'Epic' },
  ],
  'myself': { id: 'u1', name: 'linwei', displayName: 'Lin Wei', emailAddress: 'linwei@example.com' },
  'version.list': {
    items: DEMO_VERSIONS.filter((v) => !v.released && !v.archived),
    total: 2,
    startAt: 0,
    maxResults: 50,
    hasMore: false,
  },
  'activity.list': {
    items: DEMO_ACTIVITY,
    nextStartAt: 5,
    watermark: '2026-12-27T12:00:00.000Z',
    hasMore: false,
  },
};

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>dsh-jira-panel</title>
<style>
  html, body, #root { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; }
  body { background: #111214; color: #e8ebef; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; }
  .dsh-shell { display: flex; width: 100%; height: 100%; }
  .dsh-rail { width: 52px; flex: none; background: #111214; border-right: 1px solid rgba(255,255,255,0.08); display: flex; flex-direction: column; align-items: center; padding: 12px 0; gap: 10px; box-sizing: border-box; }
  .dsh-rail-logo { width: 32px; height: 32px; border-radius: 9px; background: linear-gradient(135deg, #4176e6, #679efe); color: #fff; font-weight: 700; font-size: 13px; display: flex; align-items: center; justify-content: center; margin-bottom: 6px; }
  .dsh-rail-btn { width: 34px; height: 34px; border-radius: 9px; display: flex; align-items: center; justify-content: center; color: #8b95a7; }
  .dsh-rail-btn.active { background: rgba(103,158,254,0.16); color: #679efe; }
  .dsh-conv { flex: 1; min-width: 0; background: #18191b; display: flex; flex-direction: column; }
  .dsh-conv-head { height: 48px; padding: 0 20px; border-bottom: 1px solid rgba(255,255,255,0.08); display: flex; align-items: center; gap: 10px; }
  .dsh-conv-title { font-size: 14px; font-weight: 600; color: #e8ebef; }
  .dsh-conv-pill { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: rgba(103,158,254,0.14); color: #679efe; border: 1px solid rgba(103,158,254,0.35); }
  .dsh-conv-body { flex: 1; padding: 24px 28px; display: flex; flex-direction: column; gap: 14px; overflow: hidden; }
  .dsh-msg { max-width: 600px; font-size: 13.5px; line-height: 1.65; }
  .dsh-msg-user { align-self: flex-end; background: #262932; border: 1px solid rgba(255,255,255,0.08); padding: 10px 14px; border-radius: 12px; color: #e8ebef; }
  .dsh-msg-ai { color: #d9dfe8; }
  .dsh-msg-ai p { margin: 0 0 8px; }
  .dsh-msg-ai ul { margin: 0 0 10px; padding-left: 18px; }
  .dsh-msg-ai li { margin-bottom: 4px; }
  .dsh-tool-card { align-self: flex-start; display: inline-flex; align-items: center; gap: 8px; padding: 6px 12px; border-radius: 8px; background: #202226; border: 1px solid rgba(255,255,255,0.08); font-size: 12px; }
  .dsh-tool-dot { width: 7px; height: 7px; border-radius: 50%; background: #3fb96b; }
  .dsh-tool-name { font-family: ui-monospace, Consolas, monospace; color: #679efe; }
  .dsh-tool-meta { color: #8b95a7; }
  .dsh-right-panel { width: 560px; flex: none; height: 100%; border-left: 1px solid rgba(255,255,255,0.08); background: #151517; display: flex; flex-direction: column; }
  .dsh-settings-shell { flex: 1; display: flex; background: #151517; min-width: 0; }
  .dsh-settings-nav { width: 220px; flex: none; background: #18191b; border-right: 1px solid rgba(255,255,255,0.08); padding: 20px 12px; display: flex; flex-direction: column; gap: 4px; box-sizing: border-box; }
  .dsh-settings-nav-title { font-size: 15px; font-weight: 600; padding: 4px 10px 12px; color: #e8ebef; }
  .dsh-settings-nav-item { padding: 8px 12px; border-radius: 8px; font-size: 13px; color: #9aa3b2; }
  .dsh-settings-nav-item.active { background: rgba(103,158,254,0.14); color: #679efe; font-weight: 500; }
  .dsh-settings-main { flex: 1; overflow: auto; padding: 28px 32px; box-sizing: border-box; }
</style>
<style data-plugin="dsh-jira-panel">${cssText}</style>
</head>
<body data-ds-dark-theme="true">
<div id="root"></div>
<script src="/bundle.js"></script>
</body>
</html>`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, ['http', '://', '127.0.0.1'].join(''));
  if (url.pathname === '/bundle.js') {
    res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
    res.end(bundleJs);
    return;
  }
  if (url.pathname.startsWith('/jira/api/')) {
    const method = url.pathname.slice('/jira/api/'.length);
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let body = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      } catch {
        body = {};
      }
      let val = apiResponses[method];
      if (method === 'version.list') {
        const st = body.status || 'unreleased';
        const items = DEMO_VERSIONS.filter((v) => {
          if (st === 'all') return true;
          if (st === 'archived') return v.archived;
          if (st === 'released') return v.released && !v.archived;
          return !v.released && !v.archived;
        });
        val = { items, total: items.length, startAt: 0, maxResults: 50, hasMore: false };
      } else if (method === 'version.counts') {
        val = DEMO_VERSION_COUNTS[body.versionId] || { issuesFixedCount: 0, issuesUnresolvedCount: 0, issuesResolvedCount: 0, issuesAffectedCount: 0 };
      }
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, value: val ?? {} }));
    });
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(html);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const localOrigin = ['http', '://', '127.0.0.1:', String(port)].join('');

const chromePath = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const shots = [
  ['issues', '01-issues-list.png'],
  ['detail', '02-issue-detail.png'],
  ['releases', '03-releases.png'],
  ['activity', '04-activity.png'],
];

for (const [scene, filename] of shots) {
  const outFile = path.join(OUT_DIR, filename);
  const profileDir = path.join(tmpDir, `profile-${scene}`);
  await execFileAsync(chromePath, [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-extensions',
    '--disable-crash-reporter',
    '--hide-scrollbars',
    `--user-data-dir=${profileDir}`,
    '--window-size=1280,800',
    '--force-device-scale-factor=2',
    '--virtual-time-budget=2500',
    `--screenshot=${outFile}`,
    `${localOrigin}/?scene=${scene}`,
  ], { timeout: 30000 });
  const buf = fs.readFileSync(outFile);
  console.log(filename, buf.readUInt32BE(16) + 'x' + buf.readUInt32BE(20), buf.length, 'bytes');
}

server.close();
fs.rmSync(tmpDir, { recursive: true, force: true });
