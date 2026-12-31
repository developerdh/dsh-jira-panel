import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ProjectDto, WorkspaceBinding } from '../src/client/api.js';
import {
  CONTEXT_NAME_MAX_WIDTH,
  formatContextKeyBadge,
  formatContextKeyTooltip,
  formatProjectFilterTrigger,
  resolveContextDisplayName,
  resolveEffectiveProjectKeys,
  resolvePanelContext,
  resolveSelectableProjects,
  sanitizeSelectedProjectKeys,
} from '../src/client/panel/panelContext.js';
import { PanelHeader, PanelTabBar, shouldShowTabBarRefresh } from '../src/client/panel/panelHeader.js';
import { isScrollAffectingAnchor } from '../src/client/ui/primitives.js';
import {
  applyBindingSave,
  cancelBindingEdit,
  createBindingEditState,
  openBindingEdit,
} from '../src/client/panel/bindingEdit.js';
import {
  bumpActiveTabRefresh,
  createLoadingByTab,
  createRefreshVersions,
  setTabLoading,
  shouldHandleTabRefresh,
} from '../src/client/panel/refreshTokens.js';
import {
  mergeMultiProjectVersions,
  ReleasesTab,
  resolveEffectiveReleaseProjects,
  resolveSelectedReleaseProject,
  sliceVersionPage,
} from '../src/client/panel/releasesTab.js';
import type { PanelQueryContext } from '../src/client/panel/tabs.js';

const root = resolve(process.cwd(), 'src/client');
const readSrc = (rel: string) => readFileSync(resolve(root, rel), 'utf8');
const stripComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

const CATALOG: readonly ProjectDto[] = [
  { id: '1', key: 'EAP', name: '企业应用平台' },
  { id: '2', key: 'OPS', name: '运维中心' },
  { id: '3', key: 'QA', name: '质量保障' },
];

const JQL_SINGLE = 'project = "EAP" AND status != Done ORDER BY updated DESC';
const JQL_MULTI = 'project in (EAP, OPS, QA) AND status != Done ORDER BY updated DESC';

function makeQueryCtx(overrides?: Partial<PanelQueryContext>): PanelQueryContext {
  return {
    ctx: {} as PanelQueryContext['ctx'],
    workspaceId: 'ws-1',
    workspaceName: 'Alpha',
    binding: { projectKey: 'EAP' },
    connectionBaseUrl: 'https://jira.example.com',
    visible: true,
    isActive: true,
    refreshIntervalMs: 15_000,
    refreshSignal: 0,
    tabRefreshSignal: 0,
    probeSignal: 0,
    onBindingChanged: () => {},
    ...overrides,
  };
}

function renderHeader(
  binding: WorkspaceBinding | null,
  catalog = CATALOG,
  selectedProjectKeys: readonly string[] = [],
): string {
  const context = resolvePanelContext(binding, catalog);
  return renderToStaticMarkup(
    createElement(PanelHeader, {
      context,
      hasBinding: binding !== null,
      projectOptions: resolveSelectableProjects(context, binding !== null, catalog),
      selectedProjectKeys,
      onSelectedProjectKeysChange: () => {},
      externalLink: {
        url: 'https://jira.example.com/projects/EAP/issues',
        label: '在 Jira 中打开 EAP 的 Issues',
      },
      sheetId: 'jira-sheet',
      settingsOpen: false,
      onEditBinding: () => {},
      onToggleSettings: () => {},
    }),
  );
}

describe('shared panel context resolver (Task 1.1)', () => {
  it('resolves single / multiple / none states with raw JQL and project list', () => {
    const single = resolvePanelContext({ projectKey: 'EAP' }, CATALOG);
    expect(single).toMatchObject({
      mode: 'single',
      displayName: '企业应用平台',
      jql: '',
      isJql: false,
      projects: [{ key: 'EAP', name: '企业应用平台' }],
      keyBadge: 'EAP',
      keyBadgeTooltip: 'EAP',
    });

    const singleJql = resolvePanelContext({ jql: JQL_SINGLE }, CATALOG);
    expect(singleJql).toMatchObject({
      mode: 'single',
      displayName: '企业应用平台',
      jql: JQL_SINGLE,
      isJql: true,
      keyBadge: 'EAP',
    });

    const multiple = resolvePanelContext({ jql: JQL_MULTI }, CATALOG);
    expect(multiple).toMatchObject({
      mode: 'multiple',
      displayName: '多项目',
      jql: JQL_MULTI,
      isJql: true,
      projects: [
        { key: 'EAP', name: '企业应用平台' },
        { key: 'OPS', name: '运维中心' },
        { key: 'QA', name: '质量保障' },
      ],
      keyBadge: 'EAP +2',
      keyBadgeTooltip: 'EAP、OPS、QA',
    });

    const noneJql = resolvePanelContext({ jql: 'status != Done' }, CATALOG);
    expect(noneJql).toMatchObject({
      mode: 'none',
      displayName: '全部项目',
      jql: 'status != Done',
      isJql: true,
      projects: [],
      keyBadge: undefined,
      keyBadgeTooltip: undefined,
    });

    const unbound = resolvePanelContext(null, CATALOG);
    expect(unbound).toMatchObject({
      mode: 'none',
      displayName: '未绑定',
      jql: '',
      isJql: false,
      projects: [],
      keyBadge: undefined,
    });
  });

  it('prioritizes trimmed customLabel over parsed project name and default placeholders', () => {
    expect(resolveContextDisplayName('single', CATALOG.slice(0, 1), '  本周待回归 Bug  ')).toBe(
      '本周待回归 Bug',
    );
    expect(resolveContextDisplayName('multiple', CATALOG, '  跨项目巡检  ')).toBe('跨项目巡检');
    expect(resolveContextDisplayName('none', [], '  全部待办  ')).toBe('全部待办');
    expect(resolveContextDisplayName('single', CATALOG.slice(0, 1), '   ')).toBe('企业应用平台');
    expect(resolveContextDisplayName('multiple', CATALOG, '  ')).toBe('多项目');
    expect(resolveContextDisplayName('none', [], '  ')).toBe('全部项目');
    expect(resolveContextDisplayName('none', [], undefined, false)).toBe('未绑定');

    expect(
      resolvePanelContext({ jql: JQL_MULTI, label: '  跨项目巡检  ' }, CATALOG).displayName,
    ).toBe('跨项目巡检');
    expect(resolvePanelContext({ jql: 'status != Done', label: '全部待办' }, CATALOG)).toMatchObject({
      mode: 'none',
      displayName: '全部待办',
      keyBadge: undefined,
      isJql: true,
    });
  });

  it('formats aggregated KEY badge and enforces 10em single-line truncation rule in CSS', () => {
    expect(formatContextKeyBadge([])).toBeUndefined();
    expect(formatContextKeyBadge([{ key: 'EAP', name: '企业应用平台' }])).toBe('EAP');
    expect(formatContextKeyBadge(CATALOG)).toBe('EAP +2');
    expect(formatContextKeyTooltip([])).toBeUndefined();
    expect(formatContextKeyTooltip(CATALOG)).toBe('EAP、OPS、QA');
    expect(formatContextKeyTooltip(CATALOG)).not.toContain('运维中心');

    const css = readSrc('jira.module.css');
    expect(CONTEXT_NAME_MAX_WIDTH).toBe('10em');
    const nameRule = css.match(/\.jira_contextName\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(nameRule).toMatch(/max-width:\s*10em/);
    expect(nameRule).toMatch(/overflow:\s*hidden/);
    expect(nameRule).toMatch(/text-overflow:\s*ellipsis/);
    expect(nameRule).toMatch(/white-space:\s*nowrap/);
    // Light & dark tokens for header context, divider, badges, tab bar and refresh button
    for (const token of [
      '--jira-header-divider',
      '--jira-context-name',
      '--jira-context-badge-bg',
      '--jira-tabbar-bg',
      '--jira-refresh-bg',
    ]) {
      expect(css.match(new RegExp(`${token}:`, 'g'))?.length).toBeGreaterThanOrEqual(2);
    }

    // Top bar height aligned to 42px border-box for main session divider alignment
    const topBarRule = css.match(/\.jira_topBar\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(topBarRule).toMatch(/height:\s*42px/);
    expect(topBarRule).toMatch(/min-height:\s*42px/);
    expect(topBarRule).toMatch(/box-sizing:\s*border-box/);
    const contextGroupRule = css.match(/\.jira_contextGroup\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(contextGroupRule).toMatch(/gap:\s*8px/);
  });

  it('resolves selectable projects, sanitizes multi-select keys, and formats dropdown trigger states', () => {
    const singleCtx = resolvePanelContext({ projectKey: 'EAP' }, CATALOG);
    const singleOpts = resolveSelectableProjects(singleCtx, true, CATALOG);
    expect(singleOpts).toEqual([{ key: 'EAP', name: '企业应用平台' }]);
    expect(formatProjectFilterTrigger('single', singleOpts, [])).toEqual({
      label: 'EAP',
      tooltip: 'EAP',
      isFiltered: false,
      isMuted: false,
    });

    const multiCtx = resolvePanelContext({ jql: JQL_MULTI }, CATALOG);
    const multiOpts = resolveSelectableProjects(multiCtx, true, CATALOG);
    expect(multiOpts.map((p) => p.key)).toEqual(['EAP', 'OPS', 'QA']);
    expect(sanitizeSelectedProjectKeys(['ops', 'UNKNOWN', 'eap', 'OPS'], multiOpts)).toEqual([
      'EAP',
      'OPS',
    ]);
    expect(resolveEffectiveProjectKeys(multiCtx, [])).toEqual(['EAP', 'OPS', 'QA']);
    expect(resolveEffectiveProjectKeys(multiCtx, ['OPS'])).toEqual(['OPS']);
    expect(formatProjectFilterTrigger('multiple', multiOpts, [])).toEqual({
      label: 'EAP +2',
      tooltip: 'EAP、OPS、QA',
      isFiltered: false,
      isMuted: false,
    });
    expect(formatProjectFilterTrigger('multiple', multiOpts, ['OPS'])).toEqual({
      label: 'OPS',
      tooltip: 'OPS',
      isFiltered: true,
      isMuted: false,
    });
    expect(formatProjectFilterTrigger('multiple', multiOpts, ['EAP', 'QA'])).toEqual({
      label: 'EAP +1',
      tooltip: 'EAP、QA',
      isFiltered: true,
      isMuted: false,
    });

    const noneCtx = resolvePanelContext({ jql: 'status != Done' }, CATALOG);
    const noneOpts = resolveSelectableProjects(noneCtx, true, CATALOG);
    expect(noneOpts.map((p) => p.key)).toEqual(['EAP', 'OPS', 'QA']);
    expect(resolveSelectableProjects(noneCtx, false, CATALOG)).toEqual([]);
    expect(formatProjectFilterTrigger('none', noneOpts, [])).toEqual({
      label: '筛选项目',
      tooltip: '按项目 KEY 筛选（支持多选）',
      isFiltered: false,
      isMuted: true,
    });
    expect(formatProjectFilterTrigger('none', noneOpts, ['EAP', 'OPS'])).toEqual({
      label: 'EAP +1',
      tooltip: 'EAP、OPS',
      isFiltered: true,
      isMuted: false,
    });
  });
});

describe('two-row header & tab bar rendering (Tasks 1.2, 2.1, 2.3)', () => {
  it('renders shared context, Project KEY combobox dropdown, JQL badge and global actions in row 1', () => {
    const single = renderHeader({ projectKey: 'EAP' });
    expect(single).toContain('data-dsh-jira-panel-header=""');
    expect(single).toContain('Jira 面板');
    expect(single).toContain('<span class="jira_headerDivider" aria-hidden="true"></span>');
    expect(single.indexOf('jira_headerDivider')).toBeGreaterThan(single.indexOf('Jira 面板'));
    expect(single.indexOf('data-dsh-jira-panel-context-name=""')).toBeGreaterThan(
      single.indexOf('jira_headerDivider'),
    );
    expect(single).toContain('data-dsh-jira-panel-context-name=""');
    expect(single).toContain('企业应用平台');
    expect(single).toContain('data-dsh-jira-panel-context-key=""');
    expect(single).toContain('role="combobox"');
    expect(single).toContain('aria-label="按项目 KEY 筛选"');
    expect(single).toContain('>EAP<');
    expect(single).not.toContain('data-dsh-jira-panel-context-jql=""');
    expect(single).toContain('data-dsh-jira-panel-edit-binding=""');
    expect(single).toContain('aria-label="修改绑定"');
    expect(single).not.toContain('>修改绑定<');
    expect(single).toContain('data-dsh-jira-panel-open-jira=""');
    expect(single).toContain('data-dsh-jira-panel-gear=""');
    expect(single).not.toContain('role="tablist"');
    expect(single).not.toContain('<select');
    expect(single).not.toMatch(/<(?:button|a|span|div)\b[^>]*\btitle=/);

    const jql = renderHeader({ jql: JQL_SINGLE });
    expect(jql).toContain('data-dsh-jira-panel-context-key=""');
    expect(jql).toContain('data-dsh-jira-panel-context-jql=""');
    expect(jql).toContain('>JQL<');

    const multi = renderHeader({ jql: JQL_MULTI });
    expect(multi).toContain('data-mode="multiple"');
    expect(multi).toContain('多项目');
    expect(multi).toContain('EAP +2');
    expect(multi).toContain('data-dsh-jira-panel-context-key=""');
    expect(multi).toContain('data-dsh-jira-panel-context-jql=""');

    const multiFiltered = renderHeader({ jql: JQL_MULTI }, CATALOG, ['OPS', 'QA']);
    expect(multiFiltered).toContain('OPS +1');
    expect(multiFiltered).toContain('jira_selectTriggerActive');

    const multiOr = renderHeader({ jql: '(project = EAP OR project = OPS) AND status != Done' });
    expect(multiOr).toContain('data-mode="multiple"');
    expect(multiOr).toContain('EAP +1');
    expect(multiOr).toContain('data-dsh-jira-panel-context-jql=""');

    const multiNamed = renderHeader({ jql: 'project in ("企业应用平台", "运维中心")' });
    expect(multiNamed).toContain('data-mode="multiple"');
    expect(multiNamed).toContain('EAP +1');

    // Bound `none` mode renders Project KEY dropdown with muted placeholder (selectable from catalog)
    const none = renderHeader({ jql: 'status != Done' });
    expect(none).toContain('data-mode="none"');
    expect(none).toContain('全部项目');
    expect(none).toContain('data-dsh-jira-panel-context-key=""');
    expect(none).toContain('筛选项目');
    expect(none).toContain('jira_contextKeySelectMuted');
    expect(none).toContain('data-dsh-jira-panel-context-jql=""');

    const noneFiltered = renderHeader({ jql: 'status != Done' }, CATALOG, ['EAP']);
    expect(noneFiltered).toContain('>EAP<');
    expect(noneFiltered).not.toContain('jira_contextKeySelectMuted');

    // Unbound workspace omits Project KEY dropdown and JQL badge (C-05)
    const unbound = renderHeader(null);
    expect(unbound).toContain('data-mode="none"');
    expect(unbound).toContain('未绑定');
    expect(unbound).toContain('jira_contextNameMuted');
    expect(unbound).not.toContain('data-dsh-jira-panel-context-key=""');
    expect(unbound).not.toContain('data-dsh-jira-panel-context-jql=""');

    const custom = renderHeader({ jql: JQL_MULTI, label: '非常长的跨项目自定义备注名称超过十个汉字' });
    expect(custom).toContain('非常长的跨项目自定义备注名称超过十个汉字');
  });

  it('renders independent second-row TabBar with pure-icon filter (left) and refresh (right)', () => {
    const bar = renderToStaticMarkup(
      createElement(PanelTabBar, {
        activeTabId: 'releases',
        loading: false,
        onActivateTab: () => {},
        onRefresh: () => {},
      }),
    );
    expect(bar).toContain('data-dsh-jira-panel-tab-bar=""');
    expect(bar).toContain('role="tablist"');
    expect(bar).toContain('data-dsh-jira-panel-tabs=""');
    expect([...bar.matchAll(/data-dsh-jira-panel-tab="([^"]+)"/g)].map((m) => m[1])).toEqual([
      'issues',
      'releases',
      'activity',
    ]);
    expect(bar).toContain('aria-selected="true"');
    expect(bar).toContain('data-dsh-jira-panel-refresh=""');
    expect(bar).toContain('aria-label="刷新"');
    expect(bar).not.toContain('>刷新<');
    expect(bar).not.toContain('data-dsh-jira-panel-filter-toggle=""');
    expect(bar).not.toContain('data-dsh-jira-panel-header=""');

    // When Issues tab lifts its filter toggle, filter icon sits left of refresh in the same row
    const withFilter = renderToStaticMarkup(
      createElement(PanelTabBar, {
        activeTabId: 'issues',
        loading: false,
        filterToggle: { collapsed: true, activeCount: 2, onToggle: () => {} },
        onActivateTab: () => {},
        onRefresh: () => {},
      }),
    );
    const filterIdx = withFilter.indexOf('data-dsh-jira-panel-filter-toggle=""');
    const refreshIdx = withFilter.indexOf('data-dsh-jira-panel-refresh=""');
    expect(filterIdx).toBeGreaterThan(-1);
    expect(refreshIdx).toBeGreaterThan(filterIdx);
    expect(withFilter).toContain('jira_filterCountBadge');
    expect(withFilter).toContain('>2<');

    const busy = renderToStaticMarkup(
      createElement(PanelTabBar, {
        activeTabId: 'releases',
        loading: true,
        onActivateTab: () => {},
        onRefresh: () => {},
      }),
    );
    expect(busy).toContain('disabled=""');
    expect(busy).toContain('jira_iconBtnBusy');

    // When drilled into Releases L2 / L3 or Issue detail, hide TabBar refresh button
    expect(shouldShowTabBarRefresh(undefined)).toBe(true);
    expect(shouldShowTabBarRefresh({ projectKey: 'EAP', level: 'L1' })).toBe(true);
    expect(shouldShowTabBarRefresh({ projectKey: 'EAP', versionId: '100', level: 'L2' })).toBe(false);
    expect(shouldShowTabBarRefresh({ issueKey: 'EAP-1', level: 'detail' })).toBe(false);
    expect(shouldShowTabBarRefresh({ projectKey: 'EAP', versionId: '100', issueKey: 'EAP-1', level: 'L3' })).toBe(false);
    const detailBar = renderToStaticMarkup(
      createElement(PanelTabBar, {
        activeTabId: 'issues',
        loading: false,
        showRefresh: false,
        onActivateTab: () => {},
        onRefresh: () => {},
      }),
    );
    expect(detailBar).not.toContain('data-dsh-jira-panel-refresh=""');
    expect(detailBar).not.toContain('jira_tabBarActions');

    // Active tab seamlessly fuses with content surface via -1px strip overlap & matching bottom border
    const css = readSrc('jira.module.css');
    expect(css).toMatch(/\.jira_tabStrip\s*\{[^}]*margin-bottom:\s*-1px/);
    expect(css).toMatch(/border-color:\s*var\(--jira-tabbar-border\)\s+var\(--jira-tabbar-border\)\s+var\(--jira-tabbar-active-bg\)/);
    expect(css).toMatch(/\.jira_tabBtnActive::before[\s\S]*?border-top:\s*2px solid var\(--jira-tabbar-active-bar\)/);
  });

  it('removes duplicated sub-headers and built-in refresh buttons from all three tabs', () => {
    const issuesSrc = stripComments(readSrc('panel/issueListView.tsx'));
    const issuesTabSrc = stripComments(readSrc('panel/issuesTab.tsx'));
    const releasesSrc = stripComments(readSrc('panel/releasesTab.tsx'));
    const activitySrc = stripComments(readSrc('panel/activityTab.tsx'));
    const hostSrc = stripComments(readSrc('panel/panelHost.tsx'));

    expect(issuesSrc).toContain('showRefreshButton = false');
    expect(issuesSrc).not.toContain('jira_bindingHeader"');
    expect(issuesSrc).not.toContain('resolveBindingHeader');
    expect(issuesSrc).not.toContain('InlineBindingForm');
    expect(issuesSrc).not.toContain('JiraModalDialog');
    expect(issuesTabSrc).not.toContain('renderHeader');
    expect(issuesTabSrc).toContain('liftFilterToggleToTabBar');

    expect(releasesSrc).not.toContain('jira_releaseHeader');
    expect(releasesSrc).not.toContain('jira_releaseProgress');
    expect(releasesSrc).not.toContain('正在加载版本计数');
    expect(releasesSrc).not.toContain('正在加载计数');
    expect(releasesSrc).toContain('JiraPanelLoadingOverlay');
    expect(releasesSrc).toContain('<JiraSelect');
    expect(releasesSrc).not.toMatch(/<select\b/);
    expect(releasesSrc).not.toContain('aria-label="刷新版本"');
    expect(releasesSrc).not.toContain('来自 JQL 项目');
    expect(releasesSrc).toContain('jira_releaseSubHeader');

    expect(activitySrc).not.toContain('jira_activityHeader');
    expect(activitySrc).not.toContain('aria-label="刷新活动"');
    expect(activitySrc).not.toContain('jira_projectKeyPill');

    expect(hostSrc).toContain('<PanelHeader');
    expect(hostSrc).toContain('<PanelTabBar');
    expect(hostSrc).toContain('data-dsh-jira-panel-binding-dialog');
  });
});

describe('top-bar binding modal save/cancel path (Task 1.3)', () => {
  it('closes without writing on cancel and immediately updates context on save', () => {
    const initial = createBindingEditState({ projectKey: 'EAP' });
    expect(initial).toEqual({
      open: false,
      binding: { projectKey: 'EAP' },
      refreshSignal: 0,
      contextRevision: 0,
    });

    const opened = openBindingEdit(initial);
    expect(opened).toEqual({ ...initial, open: true });

    const cancelled = cancelBindingEdit(opened);
    expect(cancelled).toEqual(initial);
    expect(cancelled.binding).toEqual({ projectKey: 'EAP' });
    expect(cancelled.refreshSignal).toBe(0);

    const saved = applyBindingSave(opened, { jql: JQL_MULTI, label: '跨项目巡检' });
    expect(saved).toEqual({
      open: false,
      binding: { jql: JQL_MULTI, label: '跨项目巡检' },
      refreshSignal: 1,
      contextRevision: 1,
    });
    expect(resolvePanelContext(saved.binding, CATALOG)).toMatchObject({
      mode: 'multiple',
      displayName: '跨项目巡检',
      keyBadge: 'EAP +2',
    });

    const hostSrc = stripComments(readSrc('panel/panelHost.tsx'));
    expect(hostSrc).toContain('JiraModalDialog');
    expect(hostSrc).toContain('<InlineBindingForm');
    expect(hostSrc).toContain('onSaved={(next) => {');
    expect(hostSrc).toContain('setBinding(next)');
    expect(hostSrc).toContain('bumpActiveRefreshSignal()');
    expect(hostSrc).toContain('onCancel={() => setBindingEditOpen(false)}');
    // C-10: InlineBindingForm writes exclusively through saveBinding -> bindings.update
    expect(stripComments(readSrc('panel/inlineBindingForm.tsx'))).toContain('saveBinding(');
    expect(readSrc('api.ts')).toContain("callApi<{ workspaceId: string; binding: WorkspaceBinding | null }>('bindings.update'");
  });
});

describe('active-tab isolated refresh tokens & loading (Task 2.2)', () => {
  it('drives only the active tab token and reports loading only for that tab', () => {
    let tokens = createRefreshVersions();
    let loading = createLoadingByTab();
    expect(tokens).toEqual({ issues: 0, releases: 0, activity: 0 });

    const prev = tokens;
    tokens = bumpActiveTabRefresh(tokens, 'releases');
    expect(tokens).toEqual({ issues: 0, releases: 1, activity: 0 });
    const fired = (['issues', 'releases', 'activity'] as const).filter((tab) =>
      shouldHandleTabRefresh(tokens[tab], prev[tab]),
    );
    expect(fired).toEqual(['releases']);

    loading = setTabLoading(loading, 'releases', true);
    expect(loading).toEqual({ issues: false, releases: true, activity: false });

    const prev2 = tokens;
    tokens = bumpActiveTabRefresh(tokens, 'activity');
    expect(tokens).toEqual({ issues: 0, releases: 1, activity: 1 });
    expect((['issues', 'releases', 'activity'] as const).filter((tab) =>
      shouldHandleTabRefresh(tokens[tab], prev2[tab]),
    )).toEqual(['activity']);
    expect(setTabLoading(loading, 'releases', true)).toBe(loading);
  });

  it('wires per-tab tokens in host and keeps global refreshSignal isolated from activity', () => {
    const hostSrc = stripComments(readSrc('panel/panelHost.tsx'));
    const activitySrc = stripComments(readSrc('panel/activityTab.tsx'));
    const issuesSrc = stripComments(readSrc('panel/issueListView.tsx'));
    const releasesSrc = stripComments(readSrc('panel/releasesTab.tsx'));

    expect(hostSrc).toContain('tabRefreshSignal: refreshVersionByTab[tabId]');
    expect(hostSrc).toContain('bumpActiveTabRefresh(prev, activeTabRef.current)');
    expect(hostSrc).toContain('onLoadingChange: loadingCallbacks[tabId]');
    expect(hostSrc).toContain('refreshSignal,');

    expect(issuesSrc).toContain('lastTabRefreshSignalRef');
    expect(releasesSrc).toContain('lastTabRefreshSignalRef');
    expect(activitySrc).toContain('lastTabRefreshSignalRef');
    expect(readSrc('panel/activityTab.tsx')).toContain('Deliberately ignores queryCtx.refreshSignal');
    expect(activitySrc).not.toMatch(/\[refreshSignal[,\]]/);
  });
});

describe('releases tab multi-project & no-project adaptation (Task 3.1)', () => {
  it('defaults to first project, resolves top-bar overrides, and merges/slices multi-project versions', () => {
    expect(resolveSelectedReleaseProject(null, ['EAP', 'OPS'])).toBe('EAP');
    expect(resolveSelectedReleaseProject(undefined, ['EAP', 'OPS'])).toBe('EAP');
    expect(resolveSelectedReleaseProject('OPS', ['EAP', 'OPS'])).toBe('OPS');
    expect(resolveSelectedReleaseProject('OPS', ['EAP', 'QA'])).toBe('EAP');
    expect(resolveSelectedReleaseProject('EAP', [])).toBeUndefined();

    // Top-bar selection overrides JQL-parsed projects and lifts degraded `none` mode
    expect(resolveEffectiveReleaseProjects({ jql: 'status != Done' }, CATALOG, ['OPS'])).toEqual({
      kind: 'single-jql',
      projects: ['OPS'],
    });
    expect(
      resolveEffectiveReleaseProjects({ jql: 'status != Done' }, CATALOG, ['EAP', 'OPS']),
    ).toEqual({
      kind: 'multi-jql',
      projects: ['EAP', 'OPS'],
    });
    expect(resolveEffectiveReleaseProjects(null, CATALOG, ['EAP'])).toEqual({
      kind: 'degraded',
      projects: [],
    });

    const merged = mergeMultiProjectVersions([
      {
        projectKey: 'EAP',
        items: [
          { id: '1', name: 'eap-old', released: false, archived: false, overdue: false, releaseDate: '2026-01-01' },
          { id: '2', name: 'eap-nodate', released: false, archived: false, overdue: false },
        ],
      },
      {
        projectKey: 'OPS',
        items: [
          { id: '3', name: 'ops-new', released: false, archived: false, overdue: false, releaseDate: '2026-06-01' },
        ],
      },
    ]);
    expect(merged.map((m) => `${m.projectKey}:${m.version.name}`)).toEqual([
      'OPS:ops-new',
      'EAP:eap-old',
      'EAP:eap-nodate',
    ]);
    expect(sliceVersionPage(merged, 1, 2)).toEqual({
      items: merged.slice(0, 2),
      total: 3,
      hasMore: true,
      page: 1,
    });
    expect(sliceVersionPage(merged, 2, 2)).toEqual({
      items: merged.slice(2, 3),
      total: 3,
      hasMore: false,
      page: 2,
    });
  });

  it('delegates project selection to top-bar dropdown without rendering a duplicate in-tab picker', () => {
    const multi = renderToStaticMarkup(
      createElement(ReleasesTab, {
        queryCtx: makeQueryCtx({ binding: { jql: JQL_MULTI } }),
      }),
    );
    expect(multi).toContain('data-dsh-jira-panel-release-filters=""');
    expect(multi).not.toContain('data-dsh-jira-panel-release-project-select=""');
    expect(multi).not.toContain('<select');
    expect(multi).not.toContain('data-dsh-jira-panel-no-project=""');

    // Selecting project(s) from top bar in `none` JQL immediately exits degraded state
    const lifted = renderToStaticMarkup(
      createElement(ReleasesTab, {
        queryCtx: makeQueryCtx({
          binding: { jql: 'status != Done' },
          selectedProjectKeys: ['EAP', 'OPS'],
        }),
      }),
    );
    expect(lifted).toContain('data-dsh-jira-panel-releases=""');
    expect(lifted).not.toContain('data-dsh-jira-panel-degraded=""');
    expect(lifted).not.toContain('data-dsh-jira-panel-no-project=""');

    const single = renderToStaticMarkup(
      createElement(ReleasesTab, {
        queryCtx: makeQueryCtx({ binding: { projectKey: 'EAP' } }),
      }),
    );
    expect(single).not.toContain('data-dsh-jira-panel-release-project-select=""');
    expect(single).toContain('data-dsh-jira-panel-release-filters=""');
  });

  it('renders binding guidance and direct bindings.update action in none state without querying', () => {
    const degraded = renderToStaticMarkup(
      createElement(ReleasesTab, {
        queryCtx: makeQueryCtx({ binding: { jql: 'status != Done' } }),
      }),
    );
    expect(degraded).toContain('data-dsh-jira-panel-no-project=""');
    expect(degraded).toContain('data-dsh-jira-panel-degraded=""');
    expect(degraded).toContain('修改绑定');
    expect(degraded).toContain('在 JQL 中补充项目');
    expect(degraded).toContain('改为项目绑定');
    expect(degraded).not.toContain('data-dsh-jira-panel-release-project-select=""');
    expect(degraded).not.toContain('data-dsh-jira-panel-version-list=""');

    const unbound = renderToStaticMarkup(
      createElement(ReleasesTab, {
        queryCtx: makeQueryCtx({ binding: null }),
      }),
    );
    expect(unbound).toContain('data-dsh-jira-panel-unbound=""');
    expect(unbound).toContain('data-dsh-jira-panel-no-project=""');
    expect(unbound).toContain('修改绑定');
    expect(unbound).toContain('data-dsh-jira-panel-inline-binding=""');

    const src = stripComments(readSrc('panel/releasesTab.tsx'));
    expect(src).toContain('effectiveProjects.length === 0');
    expect(src).toContain('saveBinding(workspaceId');
    expect(src).toContain('<InlineBindingForm');
    // Read-only (C-14): no issue write operations in panel client
    expect(src).not.toMatch(/issue\.transitions|jira_add_comment|jira_assign_issue/);
  });
});

describe('floating overlay scroll isolation (AI streaming chat auto-scroll guard)', () => {
  it('only treats root or ancestor scroll targets as affecting the anchor', () => {
    const anchor = { nodeName: 'BUTTON' } as unknown as HTMLElement;
    const unrelatedChatPane = {
      contains: () => false,
    } as unknown as EventTarget;
    const ancestorContainer = {
      contains: (node: unknown) => node === anchor,
    } as unknown as EventTarget;

    expect(isScrollAffectingAnchor(unrelatedChatPane, null)).toBe(false);
    expect(isScrollAffectingAnchor(null, anchor)).toBe(false);
    expect(isScrollAffectingAnchor(unrelatedChatPane, anchor)).toBe(false);
    expect(isScrollAffectingAnchor(ancestorContainer, anchor)).toBe(true);

    const prevDoc = (globalThis as { document?: unknown }).document;
    const fakeDoc = { documentElement: {}, body: {} };
    (globalThis as { document?: unknown }).document = fakeDoc;
    try {
      expect(isScrollAffectingAnchor(fakeDoc as unknown as EventTarget, anchor)).toBe(true);
      expect(isScrollAffectingAnchor(fakeDoc.documentElement as unknown as EventTarget, anchor)).toBe(true);
      expect(isScrollAffectingAnchor(fakeDoc.body as unknown as EventTarget, anchor)).toBe(true);
    } finally {
      if (prevDoc === undefined) {
        delete (globalThis as { document?: unknown }).document;
      } else {
        (globalThis as { document?: unknown }).document = prevDoc;
      }
    }

    const primitivesSrc = stripComments(readSrc('ui/primitives.tsx'));
    expect(primitivesSrc.match(/isScrollAffectingAnchor\(/g)?.length).toBeGreaterThanOrEqual(4);
  });
});
