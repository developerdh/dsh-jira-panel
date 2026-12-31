import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { ActivityEvent, ActivityPage, IssueDto, VersionIssueCounts } from '../src/client/api.js';
import {
  extractProjectsFromJql,
  prependProjectToJql,
} from '../src/client/filterJql.js';
import {
  extractFixVersions,
  formatFixVersionBadge,
} from '../src/client/formatters.js';
import {
  PANEL_TABS,
  resolveActivityTabExternalUrl,
  resolveReleasesTabExternalUrl,
  type PanelQueryContext,
} from '../src/client/panel/tabs.js';
import { nextMountedTabs, shouldProbeOnActivate } from '../src/client/panel/tabKeepAlive.js';
import {
  activityAvatarColor,
  activityChangeTone,
  activityDateGroupLabel,
  activityEventCategory,
  computeUnseenActivityIds,
  countActivityByFilter,
  createActivityBufferState,
  formatActivityActionText,
  formatActivityDateHeader,
  formatActivityRelativeTime,
  matchesActivityFilter,
  mergeActivityBatch,
  mergeActivityTopEvents,
  shouldAutoAdvance,
  translateActivityFieldName,
} from '../src/client/panel/activityEngine.js';
import { ActivityTab } from '../src/client/panel/activityTab.js';
import {
  buildVersionIssueJql,
  fetchVersionCountsBounded,
} from '../src/client/panel/versionCounts.js';
import {
  resolveReleaseProjects,
  versionStatusBadgeClass,
  versionStatusLabel,
} from '../src/client/panel/releasesTab.js';

function makeContext(overrides?: Partial<PanelQueryContext>): PanelQueryContext {
  return {
    ctx: {} as PanelQueryContext['ctx'],
    workspaceId: 'ws-1',
    workspaceName: 'Alpha',
    binding: { projectKey: 'EAP' },
    connectionBaseUrl: 'https://jira.example.com/',
    visible: true,
    isActive: true,
    refreshIntervalMs: 15_000,
    refreshSignal: 0,
    probeSignal: 0,
    onBindingChanged: () => {},
    ...overrides,
  };
}

function ev(id: string, timestamp: string, extra?: Partial<ActivityEvent>): ActivityEvent {
  return {
    id,
    type: 'created',
    issueKey: 'EAP-1',
    issueSummary: 'Sample',
    timestamp,
    ...extra,
  };
}

describe('JQL lexical project extraction and prepending (Task 3.1)', () => {
  it('extracts single and multiple positive projects (IN, OR disjunctions, parens, catalog names/IDs) while ignoring quotes and ORDER BY', () => {
    expect(extractProjectsFromJql('project = "EAP" AND status != Done ORDER BY updated DESC')).toEqual(['EAP']);
    expect(extractProjectsFromJql('project = EAP')).toEqual(['EAP']);
    expect(extractProjectsFromJql('project in (EAP, OPS) ORDER BY key DESC')).toEqual(['EAP', 'OPS']);
    expect(extractProjectsFromJql('project = EAP OR project = OPS')).toEqual(['EAP', 'OPS']);
    expect(extractProjectsFromJql('(project = EAP OR project = OPS) AND status = Open')).toEqual(['EAP', 'OPS']);
    expect(
      extractProjectsFromJql('(project = EAP AND status = Open) OR (project = OPS AND priority = High)'),
    ).toEqual(['EAP', 'OPS']);
    expect(
      extractProjectsFromJql('(project in (EAP, OPS) AND status not in (Closed, Done))'),
    ).toEqual(['EAP', 'OPS']);
    expect(
      extractProjectsFromJql('summary ~ "project = FAKE AND project in (X, Y)" AND project = "EAP"'),
    ).toEqual(['EAP']);
    expect(
      extractProjectsFromJql('project = "EAP" AND (status = Open OR status = "In Progress")'),
    ).toEqual(['EAP']);

    const catalog = [
      { id: '10001', key: 'EAP', name: '企业应用平台' },
      { id: '10002', key: 'OPS', name: '运维中心' },
    ];
    expect(extractProjectsFromJql('project in ("企业应用平台", "运维中心")', catalog)).toEqual([
      'EAP',
      'OPS',
    ]);
    expect(extractProjectsFromJql('project in (10001, 10002)', catalog)).toEqual(['EAP', 'OPS']);
  });

  it('rejects negation, ambiguous OR branches and unrecognized project expressions', () => {
    expect(extractProjectsFromJql('project != EAP')).toEqual([]);
    expect(extractProjectsFromJql('NOT project = EAP')).toEqual([]);
    expect(extractProjectsFromJql('NOT (project = EAP OR project = OPS)')).toEqual([]);
    expect(extractProjectsFromJql('project not in (EAP, OPS)')).toEqual([]);
    expect(extractProjectsFromJql('project = EAP OR assignee = currentUser()')).toEqual([]);
    expect(extractProjectsFromJql('project = EAP AND status = Open OR assignee = currentUser()')).toEqual([]);
    expect(extractProjectsFromJql('text ~ "urgent"')).toEqual([]);
    expect(extractProjectsFromJql('')).toEqual([]);
  });

  it('prepends a positive project clause preserving trailing ORDER BY', () => {
    expect(prependProjectToJql('status != Done', 'eap')).toBe('project = "EAP" AND (status != Done)');
    expect(prependProjectToJql('status != Done ORDER BY updated DESC', 'EAP')).toBe(
      'project = "EAP" AND (status != Done) ORDER BY updated DESC',
    );
    expect(prependProjectToJql('', 'EAP')).toBe('project = "EAP"');
    expect(prependProjectToJql('status = Open', 'BAD KEY')).toBeNull();
  });
});

describe('fixVersions system-field badge (Task 2.2)', () => {
  const issue = (value: unknown): IssueDto =>
    ({
      key: 'EAP-1',
      id: '1',
      summary: 'x',
      status: { id: '1', name: 'Open', statusCategory: 'TODO' },
      issueType: { id: '1', name: 'Task' },
      created: '2026-01-01',
      updated: '2026-01-01',
      labels: [],
      fields: value === undefined ? {} : { fixVersions: { id: 'fixVersions', name: '修复版本', custom: false, value } },
    }) as IssueDto;

  it('returns no badge for empty fixVersions, single badge for one, collapsed +N with full tooltip for many', () => {
    expect(extractFixVersions(issue(undefined))).toEqual([]);
    expect(formatFixVersionBadge(extractFixVersions(issue(undefined)))).toBeNull();
    expect(extractFixVersions(issue([]))).toEqual([]);

    expect(extractFixVersions(issue([{ name: 'v1.0' }]))).toEqual(['v1.0']);
    expect(formatFixVersionBadge(extractFixVersions(issue(['v1.0'])))).toEqual({
      label: 'v1.0',
      tooltip: '修复版本：v1.0',
    });

    expect(extractFixVersions(issue(['v1.0', 'v1.1', 'v2.0']))).toEqual(['v1.0', 'v1.1', 'v2.0']);
    expect(formatFixVersionBadge(extractFixVersions(issue(['v1.0', 'v1.1', 'v2.0'])))).toEqual({
      label: 'v1.0 +2',
      tooltip: '修复版本：v1.0、v1.1、v2.0',
    });
  });
});

describe('three-tab keep-alive skeleton and dynamic external URLs (Tasks 2.1, 3.3, 4.3)', () => {
  it('registers tabs in fixed order and computes probe/mount conditions', () => {
    expect(PANEL_TABS.map((t) => [t.id, t.label])).toEqual([
      ['issues', 'Issues'],
      ['releases', '发布版本'],
      ['activity', '活动日志'],
    ]);
    expect(nextMountedTabs(['issues'], 'releases')).toEqual(['issues', 'releases']);
    expect(nextMountedTabs(['issues', 'releases'], 'issues')).toEqual(['issues', 'releases']);
    expect(shouldProbeOnActivate(undefined, 100_000, 15_000)).toBe(false);
    expect(shouldProbeOnActivate(80_000, 94_999, 15_000)).toBe(false);
    expect(shouldProbeOnActivate(80_000, 95_000, 15_000)).toBe(true);
  });

  it('resolves Releases L1/L2/L3 and Activity external links', () => {
    const base = 'https://jira.example.com/';
    const ctx = makeContext({ connectionBaseUrl: base });
    const releasesTab = PANEL_TABS[1];
    const activityTab = PANEL_TABS[2];

    expect(resolveReleasesTabExternalUrl({ ...ctx, tabSubContext: { projectKey: 'EAP', level: 'L1' } })).toEqual({
      url: 'https://jira.example.com/projects/EAP?selectedItem=com.atlassian.jira.jira-projects-plugin:release-page',
      label: '在 Jira 中打开 EAP 的发布版本',
    });
    expect(
      resolveReleasesTabExternalUrl({
        ...ctx,
        tabSubContext: { projectKey: 'EAP', versionId: '10010', versionName: 'v1.0', level: 'L2' },
      }),
    ).toEqual({
      url: 'https://jira.example.com/projects/EAP/versions/10010',
      label: '在 Jira 中打开版本 v1.0',
    });
    expect(
      resolveReleasesTabExternalUrl({
        ...ctx,
        tabSubContext: { projectKey: 'EAP', versionId: '10010', issueKey: 'EAP-42', level: 'L3' },
      }),
    ).toEqual({
      url: 'https://jira.example.com/browse/EAP-42',
      label: '在 Jira 中打开 EAP-42',
    });

    expect(resolveActivityTabExternalUrl(ctx)).toEqual({
      url: 'https://jira.example.com/projects/EAP/summary',
      label: '在 Jira 中打开 EAP 项目概要',
    });
    expect(
      resolveActivityTabExternalUrl(makeContext({ binding: { jql: 'status != Done' }, connectionBaseUrl: base })),
    ).toEqual({
      url: 'https://jira.example.com/issues/?jql=',
      label: '在 Jira 中打开 Issues 搜索',
    });
    expect(
      resolveActivityTabExternalUrl(
        makeContext({
          binding: { jql: 'status != Done' },
          selectedProjectKeys: ['OPS'],
          connectionBaseUrl: base,
        }),
      ),
    ).toEqual({
      url: 'https://jira.example.com/projects/OPS/summary',
      label: '在 Jira 中打开 OPS 项目概要',
    });
    expect(
      resolveActivityTabExternalUrl(
        makeContext({
          binding: { jql: 'status != Done' },
          selectedProjectKeys: ['EAP', 'OPS'],
          connectionBaseUrl: base,
        }),
      ),
    ).toEqual({
      url: `https://jira.example.com/issues/?jql=${encodeURIComponent('project in ("EAP", "OPS") AND (status != Done)')}`,
      label: '在 Jira 中打开当前 JQL 查询',
    });
    expect(
      resolveReleasesTabExternalUrl({
        ...ctx,
        binding: { jql: 'status != Done' },
        selectedProjectKeys: ['OPS'],
        tabSubContext: { level: 'L1' },
      }),
    ).toEqual({
      url: 'https://jira.example.com/projects/OPS?selectedItem=com.atlassian.jira.jira-projects-plugin:release-page',
      label: '在 Jira 中打开 OPS 的发布版本',
    });
    expect(
      resolveReleasesTabExternalUrl({
        ...ctx,
        binding: { jql: 'status != Done' },
        selectedProjectKeys: ['EAP', 'OPS'],
        tabSubContext: { level: 'L1' },
      }),
    ).toEqual({
      url: `https://jira.example.com/issues/?jql=${encodeURIComponent('project in ("EAP", "OPS") AND (status != Done)')}`,
      label: '在 Jira 中打开当前 JQL 查询',
    });
  });
});

describe('JQL project tri-state and bounded version counts (Tasks 3.2, 3.3)', () => {
  it('resolves project / single-jql / multi-jql / degraded bindings', () => {
    expect(resolveReleaseProjects({ projectKey: 'EAP' })).toEqual({ kind: 'project', projects: ['EAP'] });
    expect(resolveReleaseProjects({ jql: 'project = "EAP" AND status != Done' })).toEqual({
      kind: 'single-jql',
      projects: ['EAP'],
    });
    expect(resolveReleaseProjects({ jql: 'project in (EAP, OPS)' })).toEqual({
      kind: 'multi-jql',
      projects: ['EAP', 'OPS'],
    });
    expect(resolveReleaseProjects({ jql: 'status != Done' })).toEqual({ kind: 'degraded', projects: [] });
    expect(resolveReleaseProjects(null)).toEqual({ kind: 'degraded', projects: [] });
  });

  it('builds L2 version JQL and respects bounded concurrency', async () => {
    expect(buildVersionIssueJql('EAP', '10010')).toBe('project = "EAP" AND fixVersion = 10010');
    expect(buildVersionIssueJql('EAP', 'v1.0')).toBe('project = "EAP" AND fixVersion = "v1.0"');

    let active = 0;
    let maxActive = 0;
    const progress: number[] = [];
    const seenItems: string[] = [];
    const fetcher = vi.fn(async (id: string): Promise<VersionIssueCounts> => {
      active++;
      maxActive = Math.max(active, maxActive);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return {
        issuesFixedCount: 2,
        issuesUnresolvedCount: 1,
        issuesResolvedCount: 1,
        issuesAffectedCount: 0,
      };
    });
    const res = await fetchVersionCountsBounded(['1', '2', '3', '4', '5', '6'], fetcher, {
      concurrency: 4,
      onProgress: (done) => progress.push(done),
      onItem: (id) => seenItems.push(id),
    });
    expect(maxActive).toBeLessThanOrEqual(4);
    expect(fetcher).toHaveBeenCalledTimes(6);
    expect(Object.keys(res.counts)).toHaveLength(6);
    expect(seenItems).toHaveLength(6);
    expect(res.failed).toEqual([]);
    expect(progress).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('labels version status including overdue', () => {
    expect(versionStatusLabel({ id: '1', name: 'v1', released: false, archived: false, overdue: false })).toBe('未发布');
    expect(versionStatusLabel({ id: '1', name: 'v1', released: false, archived: false, overdue: true })).toBe('已逾期');
    expect(versionStatusLabel({ id: '1', name: 'v1', released: true, archived: false, overdue: false })).toBe('已发布');
    expect(versionStatusLabel({ id: '1', name: 'v1', released: true, archived: true, overdue: false })).toBe('已归档');
    expect(versionStatusBadgeClass({ id: '1', name: 'v1', released: true, archived: true, overdue: false })).toContain('jira_badgeVersionArchived');
  });
});

describe('activity watermark buffer and non-disruptive refresh engine (Tasks 4.2, 4.3)', () => {
  it('emits events >= watermark, buffers older events and flushes on hasMore=false', () => {
    const page1: ActivityPage = {
      items: [
        ev('e3', '2026-12-27T12:00:00Z'),
        ev('e2', '2026-12-27T11:00:00Z'),
        ev('e1', '2026-12-27T09:00:00Z'),
      ],
      nextStartAt: 3,
      watermark: '2026-12-27T10:00:00Z',
      hasMore: true,
    };
    const first = mergeActivityBatch(createActivityBufferState(), page1);
    expect(first.emitted.map((e) => e.id)).toEqual(['e3', 'e2']);
    expect(first.state.bufferEvents.map((e) => e.id)).toEqual(['e1']);
    expect(first.state.hasMore).toBe(true);

    // Out-of-order later batch: newer-looking watermark would previously reorder e1 after older events
    const page2: ActivityPage = {
      items: [ev('e0', '2026-12-27T08:00:00Z'), ev('e2', '2026-12-27T11:00:00Z')],
      nextStartAt: 6,
      watermark: '2026-12-27T07:00:00Z',
      hasMore: false,
    };
    const second = mergeActivityBatch(first.state, page2);
    expect(second.emitted.map((e) => e.id)).toEqual(['e1', 'e0']);
    expect(second.state.bufferEvents).toEqual([]);
    expect(second.state.emittedEvents.map((e) => e.id)).toEqual(['e3', 'e2', 'e1', 'e0']);
    expect(second.state.emittedIds).toEqual(['e3', 'e2', 'e1', 'e0']);
  });

  it('auto-advances up to 2 batches when emitted count is short', () => {
    expect(shouldAutoAdvance(3, 0, true)).toBe(true);
    expect(shouldAutoAdvance(3, 1, true)).toBe(true);
    expect(shouldAutoAdvance(3, 2, true)).toBe(false);
    expect(shouldAutoAdvance(15, 0, true)).toBe(false);
    expect(shouldAutoAdvance(3, 0, false)).toBe(false);
  });

  it('computes unseen ids and top-merges without duplicated events', () => {
    const state = mergeActivityBatch(createActivityBufferState(), {
      items: [ev('e2', '2026-12-27T12:00:00Z'), ev('e1', '2026-12-27T11:00:00Z')],
      nextStartAt: 2,
      hasMore: false,
    }).state;
    expect(computeUnseenActivityIds(state, [ev('e2', '2026-12-27T12:00:00Z'), ev('e3', '2026-12-27T13:00:00Z')])).toEqual(['e3']);
    const merged = mergeActivityTopEvents(state, [ev('e3', '2026-12-27T13:00:00Z'), ev('e2', '2026-12-27T12:00:00Z')]);
    expect(merged.emittedEvents.map((e) => e.id)).toEqual(['e3', 'e2', 'e1']);
    expect(computeUnseenActivityIds(merged, [ev('e3', '2026-12-27T13:00:00Z')])).toEqual([]);
  });

  it('groups by today/yesterday/date and applies local filter pills without network calls', () => {
    const now = new Date(2026, 11, 27, 15, 0, 0);
    const today = activityDateGroupLabel('2026-12-27T10:00:00+0800', now);
    expect(today).toBe('今天');
    expect(activityDateGroupLabel('2026-12-26T10:00:00+0800', now)).toBe('昨天');
    expect(activityDateGroupLabel('2026-12-20T10:00:00+0800', now)).toBe('2026-12-20');

    const statusChange = ev('h1', '2026-12-27T10:00:00+0800', {
      type: 'change',
      fields: ['status'],
      changes: [{ field: 'status', from: 'Open', to: 'Done' }],
    });
    const comment = ev('c1', '2026-12-27T09:00:00+0800', {
      type: 'comment',
      body: 'hi',
      author: { id: 'u1', name: 'alice', displayName: 'Alice' },
    });
    const created = ev('cr1', '2026-12-27T08:00:00+0800', { type: 'created' });
    expect(matchesActivityFilter(statusChange, 'status')).toBe(true);
    expect(matchesActivityFilter(comment, 'status')).toBe(false);
    expect(matchesActivityFilter(comment, 'comment')).toBe(true);
    expect(matchesActivityFilter(created, 'create-edit')).toBe(true);
    expect(matchesActivityFilter(statusChange, 'create-edit')).toBe(true);
    expect(matchesActivityFilter(comment, 'mine', { id: 'u1', name: 'alice', displayName: 'Alice' })).toBe(true);
    expect(matchesActivityFilter(comment, 'mine', { id: 'u2', name: 'bob', displayName: 'Bob' })).toBe(false);
  });

  it('formats prototype-aligned activity metadata, diff tones, pill counts and narrow-screen card styles', () => {
    const now = new Date(2026, 11, 27, 15, 0, 0);
    expect(formatActivityDateHeader('2026-12-27T10:00:00+0800', now)).toBe('今天 · 12月27日');
    expect(formatActivityDateHeader('2026-12-26T10:00:00+0800', now)).toBe('昨天 · 12月26日');
    expect(formatActivityDateHeader('2026-12-20T10:00:00+0800', now)).toBe('2026-12-20');

    expect(formatActivityRelativeTime('2026-12-27T14:59:30+0800', now)).toBe('刚刚');
    expect(formatActivityRelativeTime('2026-12-27T14:44:00+0800', now)).toBe('16分钟前');
    expect(formatActivityRelativeTime('2026-12-27T13:00:00+0800', now)).toBe('2小时前');
    expect(formatActivityRelativeTime('2026-12-26T18:05:00+0800', now)).toBe('昨天 18:05');

    expect(translateActivityFieldName('status')).toBe('状态');
    expect(translateActivityFieldName('resolution')).toBe('解决结果');
    expect(translateActivityFieldName('Fix Version')).toBe('修复版本');
    expect(translateActivityFieldName('assignee')).toBe('经办人');

    expect(activityChangeTone('status', '完成')).toBe('done');
    expect(activityChangeTone('status', '进行中')).toBe('prog');
    expect(activityChangeTone('Fix Version', 'v2.4.0')).toBe('ver');
    expect(activityChangeTone('assignee', '林晨')).toBe('');

    const evComment = ev('c1', '2026-12-27T14:44:00+0800', {
      type: 'comment',
      body: '已完成代码定位',
      author: { id: 'u1', name: 'linchen', displayName: '林晨' },
    });
    const evStatus = ev('h1', '2026-12-26T18:05:00+0800', {
      type: 'change',
      changes: [
        { field: 'status', from: '进行中', to: '完成' },
        { field: 'resolution', from: '未解决', to: '已完成' },
      ],
      author: { id: 'u2', name: 'dinghuan', displayName: '丁欢' },
    });
    const evCreate = ev('cr1', '2026-12-27T13:00:00+0800', {
      type: 'created',
      author: { id: 'u3', name: 'zhouning', displayName: '周宁' },
    });

    expect(activityEventCategory(evComment)).toBe('comment');
    expect(activityEventCategory(evStatus)).toBe('status');
    expect(activityEventCategory(evCreate)).toBe('create');
    expect(formatActivityActionText(evComment)).toBe('添加了评论');
    expect(formatActivityActionText(evStatus)).toBe('更新了状态与解决结果');
    expect(formatActivityActionText(evCreate)).toBe('创建了 Issue');
    expect(activityAvatarColor('林晨')).toMatch(/^#[0-9a-f]{6}$/i);

    const counts = countActivityByFilter(
      [evComment, evStatus, evCreate],
      { id: 'u2', name: 'dinghuan', displayName: '丁欢' },
    );
    expect(counts).toEqual({
      all: 3,
      status: 1,
      comment: 1,
      'create-edit': 2,
      mine: 1,
    });

    // ActivityTab SSR includes pill count spans and omits polling interval copy
    const html = renderToStaticMarkup(createElement(ActivityTab, { queryCtx: makeContext() }));
    expect(html).toContain('jira_pillCount');
    expect(html).not.toContain('静默探测');

    // CSS uses prototype hollow timeline dot + vertical rail without thick card left color bar
    const css = readFileSync(resolve(process.cwd(), 'src/client/jira.module.css'), 'utf8');
    const actCardRule = css.match(/\.jira_actCard\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(actCardRule).not.toMatch(/border-left:\s*3px/);
    expect(css).toContain('.jira_activityGroupItems::before');
    expect(css).toContain('.jira_actNodeDot');
    expect(css).toContain('.jira_actCard');
    expect(css).toContain('.jira_actIssueRef');
    expect(css).toContain('.jira_changeChip');
    expect(css).toContain('.jira_quoteBox');
  });
});
