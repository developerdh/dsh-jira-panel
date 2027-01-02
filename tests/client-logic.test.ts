import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { checkShellBoundary } from '../scripts/check-boundary.mjs';
import { checkCoreContractSync } from '../scripts/check-contract.mjs';
import { callApi, JiraApiClientError } from '../src/client/api.js';
import { createRequestChannel } from '../src/client/panel/requestGuard.js';
import type { PanelQueryContext } from '../src/client/panel/tabs.js';
import {
  registerWriteListener,
  stepWriteWatch,
  type ConversationEventLike,
} from '../src/client/panel/writeListener.js';
import { pageModeOf } from '../src/client/pluginPageConfig.js';
import { registerPanel } from '../src/client/panel/mount.js';
import { registerPanelEntry } from '../src/client/entryIcon.js';
import {
  lastRememberedSessionId,
  resetRememberedSessionId,
  trackCurrentSession,
} from '../src/client/panel/session.js';
import { panelOpenFor, registerPanelShortcut, SHORTCUT_DEFAULTS } from '../src/client/shortcut.js';
import {
  formatDateTime,
  issueTypeBadgeClass,
  priorityBadgeClass,
  resolveBindingHeader,
  statusBadgeClass,
} from '../src/client/formatters.js';
import {
  applyProjectFilterToScope,
  composeFilteredScope,
  DEFAULT_ISSUE_FILTER,
  escapeJqlValue,
  hasActiveFilter,
  prependProjectsToJql,
  splitTrailingOrderBy,
  STATUS_FILTER_OPEN,
} from '../src/client/filterJql.js';
import { parseTargetPage } from '../src/client/panel/issuesTab.js';
import {
  resolveIssuesTabExternalUrl,
  resolveTabExternalLink,
} from '../src/client/panel/tabs.js';

describe('client race protection, write watcher, slots & boundary checks (Tasks 2.1 ~ 2.3, 5.5)', () => {
  it('aborts prior in-flight request and drops stale requestSeq responses', () => {
    const ch = createRequestChannel();
    const r1 = ch.begin();
    expect(r1.signal.aborted).toBe(false);
    expect(ch.isCurrent(r1.seq)).toBe(true);

    const r2 = ch.begin();
    expect(r1.signal.aborted).toBe(true);
    expect(ch.isCurrent(r1.seq)).toBe(false);
    expect(ch.isCurrent(r2.seq)).toBe(true);

    ch.abort();
    expect(r2.signal.aborted).toBe(true);
    expect(ch.isCurrent(r2.seq)).toBe(false);
  });

  it('fires write watcher only on armed, successful, append-mode Jira write/bind tools', () => {
    const seen = new Set<string>();

    // Historical (unarmed) -> does not fire
    const s0 = stepWriteWatch(
      null,
      { type: 'tool/call', data: { callId: 'c1', name: 'jira_add_comment' } },
      seen,
      false,
    );
    const s1 = stepWriteWatch(
      s0.next,
      {
        type: 'tool/result',
        surfaceOp: 'append',
        data: { message: { toolCallId: 'c1', isError: false } },
      },
      seen,
      false,
    );
    expect(s1.fire).toBe(false);

    // Armed + failed -> does not fire
    const s2 = stepWriteWatch(
      null,
      { type: 'tool/call', data: { callId: 'c2', name: 'jira_transition_issue' } },
      seen,
      true,
    );
    const s3 = stepWriteWatch(
      s2.next,
      {
        type: 'tool/result',
        surfaceOp: 'append',
        data: { message: { toolCallId: 'c2', isError: true } },
      },
      seen,
      true,
    );
    expect(s3.fire).toBe(false);

    // Armed + read tool -> does not fire
    const s4 = stepWriteWatch(
      null,
      { type: 'tool/call', data: { callId: 'c3', name: 'jira_get_issue' } },
      seen,
      true,
    );
    const s5 = stepWriteWatch(
      s4.next,
      {
        type: 'tool/result',
        surfaceOp: 'append',
        data: { message: { toolCallId: 'c3', isError: false } },
      },
      seen,
      true,
    );
    expect(s5.fire).toBe(false);

    // Armed + successful write tool -> fires once
    const s6 = stepWriteWatch(
      null,
      { type: 'tool/call', data: { callId: 'c4', name: 'jira_assign_issue' } },
      seen,
      true,
    );
    const s7 = stepWriteWatch(
      s6.next,
      {
        type: 'tool/result',
        surfaceOp: 'append',
        data: { message: { toolCallId: 'c4', isError: false } },
      },
      seen,
      true,
    );
    expect(s7.fire).toBe(true);
    expect(s7.toolName).toBe('jira_assign_issue');

    // Armed + successful jira_issue_attachment -> fires once
    const s8 = stepWriteWatch(
      null,
      { type: 'tool/call', data: { callId: 'c5', name: 'jira_issue_attachment' } },
      seen,
      true,
    );
    const s9 = stepWriteWatch(
      s8.next,
      {
        type: 'tool/result',
        surfaceOp: 'append',
        data: { message: { toolCallId: 'c5', isError: false } },
      },
      seen,
      true,
    );
    expect(s9.fire).toBe(true);
    expect(s9.toolName).toBe('jira_issue_attachment');
  });

  it('registerWriteListener consumes tool/call in start() and fires onMutated in update() (DSH runtime contract)', async () => {
    let registeredDef:
      | {
          match: (e: ConversationEventLike) => { id: string; role: 'start' | 'update' } | null;
          start: (ctx: unknown, match: { event: ConversationEventLike }) => unknown;
          update: (ctx: { state: unknown }, match: { event: ConversationEventLike }) => unknown;
        }
      | undefined;

    const fakeCtx = {
      uiConversation: {
        events: {
          register: (def: typeof registeredDef) => {
            registeredDef = def;
            return () => {};
          },
        },
      },
    };

    const fired: string[] = [];
    const watch = registerWriteListener(fakeCtx as never, (toolName) => fired.push(toolName));
    expect(watch.active).toBe(true);
    expect(registeredDef).toBeDefined();

    const states = new Map<string, unknown>();
    const dispatch = (event: ConversationEventLike) => {
      const m = registeredDef!.match(event);
      if (!m) return;
      if (m.role === 'start') {
        // Real DSH runtime calls ONLY start() for role='start', never update()
        states.set(m.id, registeredDef!.start({}, { event }));
      } else {
        const next = registeredDef!.update({ state: states.get(m.id) }, { event });
        states.set(m.id, next);
      }
    };

    // Historical replay before microtask arming -> must not fire
    dispatch({ type: 'tool/call', data: { callId: 'hist-1', name: 'jira_panel_bind' } });
    dispatch({
      type: 'tool/result',
      surfaceOp: 'append',
      data: { message: { toolCallId: 'hist-1', isError: false } },
    });
    expect(fired).toEqual([]);

    // Wait for queueMicrotask arming
    await Promise.resolve();

    // Armed successful jira_panel_bind -> fires once
    dispatch({ type: 'tool/call', data: { callId: 'live-1', name: 'jira_panel_bind' } });
    dispatch({
      type: 'tool/result',
      surfaceOp: 'append',
      data: { message: { toolCallId: 'live-1', isError: false } },
    });
    expect(fired).toEqual(['jira_panel_bind']);

    // Armed failed jira_panel_unbind -> does not fire
    dispatch({ type: 'tool/call', data: { callId: 'live-2', name: 'jira_panel_unbind' } });
    dispatch({
      type: 'tool/result',
      surfaceOp: 'append',
      data: { message: { toolCallId: 'live-2', isError: true } },
    });
    expect(fired).toEqual(['jira_panel_bind']);

    watch.dispose();
  });

  it('skips unavailable slots with warn and degrades gracefully without throwing', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const disposePanel = registerPanel({} as never);
      expect(typeof disposePanel).toBe('function');
      disposePanel();

      const disposeShortcut = registerPanelShortcut({} as never, 'dsh-jira-panel');
      expect(typeof disposeShortcut).toBe('function');
      disposeShortcut();

      expect(warnSpy).toHaveBeenCalledTimes(2);
    } finally {
      warnSpy.mockRestore();
    }

    expect(SHORTCUT_DEFAULTS['desktop:macos']).toEqual({ code: 'KeyK', modifiers: ['primary', 'alt'] });
    expect(SHORTCUT_DEFAULTS['desktop:windows']).toEqual({ code: 'KeyK', modifiers: ['primary', 'alt'] });
    expect(SHORTCUT_DEFAULTS['desktop:linux']).toEqual({ code: 'KeyK', modifiers: ['primary', 'alt'] });
    expect(SHORTCUT_DEFAULTS['web:windows']).toBeUndefined();
    expect(SHORTCUT_DEFAULTS['web:macos']).toBeUndefined();
    expect(SHORTCUT_DEFAULTS['web:linux']).toBeUndefined();
    expect(pageModeOf({ view: 'summary' })).toBe('summary');
    expect(pageModeOf({ view: 'page', form: { state: { status: 'ready' } } })).toBe('native');
    expect(pageModeOf({ view: 'page', form: { state: { status: 'unavailable' } } })).toBe(
      'fallback',
    );
  });

  it('retries shortcut registration with empty defaults when default bindings conflict', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const receivedDefaults: Array<Record<string, unknown>> = [];
      let disposed = false;
      const fakeCtx = {
        shortcuts: {
          register: (cmd: { defaults: Record<string, unknown> }) => {
            receivedDefaults.push(cmd.defaults);
            if (Object.keys(cmd.defaults).length > 0) {
              throw new Error('Conflicting shortcut defaults: jira.panel and session.search');
            }
            return () => {
              disposed = true;
            };
          },
        },
      };

      const dispose = registerPanelShortcut(fakeCtx as never, 'dsh-jira-panel');
      expect(receivedDefaults).toHaveLength(2);
      expect(receivedDefaults[0]).toBe(SHORTCUT_DEFAULTS);
      expect(receivedDefaults[1]).toEqual({});
      expect(warnSpy).toHaveBeenCalledTimes(1);

      dispose();
      expect(disposed).toBe(true);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('toggles right sidebar closed only when expanded and Jira tab is active', () => {
    const calls: string[] = [];
    let expanded = false;
    let activeKind: string | undefined;
    const fakeSidebar = {
      commandTarget: () => ({ id: 'target-1' }),
      isExpanded: () => expanded,
      active: () => (activeKind ? { id: 'tab-1', kind: activeKind } : undefined),
      toggleExpanded: () => {
        calls.push('toggleExpanded');
        expanded = !expanded;
      },
      openTabFromTarget: (kind: string) => {
        calls.push(`open:${kind}`);
        expanded = true;
        activeKind = kind;
      },
    };

    const runShortcut = () => {
      const res = panelOpenFor(fakeSidebar as never, 'dsh-jira-panel', null);
      expect(res.status).toBe('handled');
      if (res.status === 'handled') res.run();
    };

    // Collapsed -> open Jira
    runShortcut();
    expect(calls).toEqual(['open:dsh-jira-panel']);

    // Expanded with another tab active -> switch to Jira without collapsing
    activeKind = 'other-panel';
    runShortcut();
    expect(calls).toEqual(['open:dsh-jira-panel', 'open:dsh-jira-panel']);

    // Expanded with Jira active -> collapse right sidebar
    runShortcut();
    expect(calls).toEqual(['open:dsh-jira-panel', 'open:dsh-jira-panel', 'toggleExpanded']);
    expect(expanded).toBe(false);
  });

  it('registers main + sidebar.panellist only when both slots are ready and tracks fallback session id', () => {
    const registered: Array<Record<string, unknown>> = [];
    const injectCallbacks = new Map<string, () => () => void>();
    const fakeCtx = {
      slots: {
        inject: (name: string, cb: () => () => void) => {
          injectCallbacks.set(name, cb);
          return () => {};
        },
        register: (opts: Record<string, unknown>) => {
          registered.push(opts);
          return () => {};
        },
      },
    };

    const dispose = registerPanelEntry(fakeCtx as never);
    expect(registered).toHaveLength(0);

    // Only main ready -> sidebar.panellist not registered yet
    const disposeMainCb = injectCallbacks.get('main')!();
    expect(registered).toHaveLength(1);
    expect(registered[0].name).toBe('main');

    // Both main and sidebar.panellist ready -> registers sidebar.panellist
    const disposeSideCb = injectCallbacks.get('sidebar.panellist')!();
    expect(registered).toHaveLength(2);
    expect(registered[1]).toMatchObject({ name: 'sidebar.panellist', id: 'dsh-jira-panel', order: 55 });

    disposeSideCb();
    disposeMainCb();
    dispose();

    // Session tracker remembers last valid session when mounted temporarily clears
    resetRememberedSessionId();
    let current: string | undefined = 'sess-live';
    let listener: (() => void) | undefined;
    const stopTrack = trackCurrentSession({
      sidebarRight: {
        mounted: {
          getSnapshot: () => current,
          subscribe: (fn: () => void) => {
            listener = fn;
            return () => {};
          },
        },
      },
    } as never);
    expect(lastRememberedSessionId()).toBe('sess-live');
    current = undefined;
    listener?.();
    expect(lastRememberedSessionId()).toBe('sess-live');
    stopTrack();
  });

  it('formats dates, badges, and 5B binding headers cleanly', () => {
    // Pure date preserved; ISO with +0800 formatted as yyyy-MM-dd HH:mm:ss; empty -> em dash
    expect(formatDateTime('2026-12-24')).toBe('2026-12-24');
    expect(formatDateTime('2026-12-24T18:39:03.547+0800')).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(formatDateTime('')).toBe('—');
    expect(formatDateTime(undefined)).toBe('—');
    expect(formatDateTime('not-a-date')).toBe('not-a-date');

    // Semantic badges
    expect(statusBadgeClass('DONE')).toContain('jira_badgeStatusDone');
    expect(statusBadgeClass('IN_PROGRESS')).toContain('jira_badgeStatusProgress');
    expect(statusBadgeClass('TODO')).toContain('jira_badgeStatusTodo');
    expect(issueTypeBadgeClass('故障')).toContain('jira_badgeTypeBug');
    expect(issueTypeBadgeClass('测试任务')).toContain('jira_badgeTypeTest');
    expect(issueTypeBadgeClass('需求')).toContain('jira_badgeTypeStory');
    expect(priorityBadgeClass('高')).toContain('jira_badgePrioHigh');
    expect(priorityBadgeClass('中')).toContain('jira_badgePrioMed');
    expect(priorityBadgeClass('低')).toContain('jira_badgePrioLow');

    // 5B binding header resolution
    const projects = [
      { id: '1', key: 'EAP', name: '企业应用平台' },
      { id: '2', key: 'OPS', name: '运维中心' },
    ];
    expect(resolveBindingHeader({ projectKey: 'EAP' }, projects)).toEqual({
      primaryTitle: '企业应用平台',
      projectKeyBadge: 'EAP',
      isJql: false,
    });
    expect(
      resolveBindingHeader({ jql: 'project = "EAP" AND assignee = currentUser()', label: '我的任务' }, projects),
    ).toEqual({
      primaryTitle: '我的任务',
      projectKeyBadge: 'EAP',
      isJql: true,
      jqlTooltip: 'project = "EAP" AND assignee = currentUser()',
    });
    expect(
      resolveBindingHeader({ jql: 'project = EAP ORDER BY updated DESC' }, projects),
    ).toEqual({
      primaryTitle: '企业应用平台',
      projectKeyBadge: 'EAP',
      isJql: true,
      jqlTooltip: 'project = EAP ORDER BY updated DESC',
    });
    expect(
      resolveBindingHeader({ jql: 'project in (EAP, OPS) ORDER BY updated DESC' }, projects),
    ).toEqual({
      primaryTitle: '自定义查询',
      isJql: true,
      jqlTooltip: 'project in (EAP, OPS) ORDER BY updated DESC',
    });
  });

  it('composes server-side multi-select filter JQL safely while preserving trailing ORDER BY', () => {
    expect(hasActiveFilter(DEFAULT_ISSUE_FILTER)).toBe(false);
    expect(escapeJqlValue('foo "bar"\\baz\n')).toBe('foo \\"bar\\"\\\\baz');

    // Default ordering is ORDER BY key DESC for projectKey & JQL without explicit ORDER BY
    const projBinding = { projectKey: 'EAP' };
    expect(composeFilteredScope(projBinding, DEFAULT_ISSUE_FILTER)).toEqual({
      jql: 'project = "EAP" ORDER BY key DESC',
    });
    expect(
      composeFilteredScope({ jql: 'project = "EAP" AND status != Done' }, DEFAULT_ISSUE_FILTER),
    ).toEqual({
      jql: 'project = "EAP" AND status != Done ORDER BY key DESC',
    });

    // Project binding + key search + open status + numeric issueType ID + single assignee
    expect(
      composeFilteredScope(projBinding, {
        keyword: 'eap-1485',
        statuses: [STATUS_FILTER_OPEN],
        issueTypes: ['10004'],
        assignees: ['me'],
      }),
    ).toEqual({
      jql: 'project = "EAP" AND (key = "EAP-1485" OR text ~ "eap-1485") AND statusCategory != Done AND issuetype = 10004 AND assignee = currentUser() ORDER BY key DESC',
    });

    // Multi-select numeric status IDs (including comma-grouped duplicate names), issueTypes, and assignees
    expect(
      splitTrailingOrderBy('summary ~ "order by date" AND project = "EAP" ORDER BY priority DESC'),
    ).toEqual({
      condition: 'summary ~ "order by date" AND project = "EAP"',
      orderBy: 'ORDER BY priority DESC',
    });

    expect(
      composeFilteredScope(
        { jql: 'project = "EAP" OR project = "OPS" ORDER BY created ASC' },
        {
          keyword: '金仓',
          statuses: ['10000,10005', '3'],
          issueTypes: ['10001', '自定义类型'],
          assignees: ['me', 'unassigned'],
        },
      ),
    ).toEqual({
      jql: '(project = "EAP" OR project = "OPS") AND text ~ "金仓" AND status in (10000, 10005, 3) AND issuetype in (10001, "自定义类型") AND (assignee = currentUser() OR assignee is EMPTY) ORDER BY created ASC',
    });

    // Multi-project JQL prepending and top-bar scope filtering
    expect(prependProjectsToJql('status != Done ORDER BY updated DESC', ['eap'])).toBe(
      'project = "EAP" AND (status != Done) ORDER BY updated DESC',
    );
    expect(prependProjectsToJql('status != Done ORDER BY updated DESC', ['eap', 'ops', 'EAP'])).toBe(
      'project in ("EAP", "OPS") AND (status != Done) ORDER BY updated DESC',
    );
    expect(prependProjectsToJql('status != Done', [])).toBeNull();
    expect(prependProjectsToJql('status != Done', ['EAP', 'BAD KEY'])).toBeNull();

    expect(applyProjectFilterToScope(null, ['EAP'])).toBeNull();
    expect(applyProjectFilterToScope({ projectKey: 'EAP' }, ['EAP'])).toEqual({ projectKey: 'EAP' });
    expect(applyProjectFilterToScope({ jql: 'status != Done' }, [])).toEqual({
      jql: 'status != Done',
    });
    expect(
      applyProjectFilterToScope(
        { jql: 'project in (EAP, OPS) AND status != Done ORDER BY key DESC', label: '跨项目' },
        ['OPS'],
      ),
    ).toEqual({
      jql: 'project = "OPS" AND (project in (EAP, OPS) AND status != Done) ORDER BY key DESC',
      label: '跨项目',
    });
    expect(
      applyProjectFilterToScope({ jql: 'status != Done' }, ['EAP', 'OPS']),
    ).toEqual({
      jql: 'project in ("EAP", "OPS") AND (status != Done)',
    });
  });

  it('uses custom dropdowns/tooltips instead of native select/datalist/title and labels update config cleanly', () => {
    const stripComments = (src: string) =>
      src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const root = resolve(process.cwd(), 'src/client');
    const issuesSrc = stripComments(readFileSync(resolve(root, 'panel/issuesTab.tsx'), 'utf8'));
    const issueListSrc = stripComments(readFileSync(resolve(root, 'panel/issueListView.tsx'), 'utf8'));
    const releasesSrc = stripComments(readFileSync(resolve(root, 'panel/releasesTab.tsx'), 'utf8'));
    const activitySrc = stripComments(readFileSync(resolve(root, 'panel/activityTab.tsx'), 'utf8'));
    const headerSrc = stripComments(readFileSync(resolve(root, 'panel/panelHeader.tsx'), 'utf8'));
    const formSrc = stripComments(readFileSync(resolve(root, 'panel/inlineBindingForm.tsx'), 'utf8'));
    const detailSrc = stripComments(readFileSync(resolve(root, 'panel/issueDetailView.tsx'), 'utf8'));
    const hostSrc = stripComments(readFileSync(resolve(root, 'panel/panelHost.tsx'), 'utf8'));
    const settingsSrc = stripComments(readFileSync(resolve(root, 'settingsCard.tsx'), 'utf8'));

    const nativeTitleAttrRe = /<(?:button|a|span|div|input|label)\b[^>]*\btitle=/;
    for (const src of [issuesSrc, issueListSrc, releasesSrc, activitySrc, headerSrc, formSrc, detailSrc, hostSrc]) {
      expect(src).not.toMatch(/<select\b/);
      expect(src).not.toMatch(/<datalist\b/);
      expect(src).not.toMatch(nativeTitleAttrRe);
    }
    expect(settingsSrc).toContain('更多配置');
    expect(settingsSrc).not.toContain('面板展示');
    expect(settingsSrc).not.toContain('更新配置');
  });

  it('resolves tab-aware Jira external links and clamps direct page jump inputs', () => {
    const base = 'https://jira.example.com/';
    expect(
      resolveIssuesTabExternalUrl({ connectionBaseUrl: base, binding: { projectKey: 'EAP' } }),
    ).toEqual({
      url: 'https://jira.example.com/projects/EAP/issues',
      label: '在 Jira 中打开 EAP 的 Issues',
    });
    expect(
      resolveIssuesTabExternalUrl({
        connectionBaseUrl: base,
        binding: { jql: 'project = "EAP" AND status != Done' },
      }),
    ).toEqual({
      url: 'https://jira.example.com/issues/?jql=project%20%3D%20%22EAP%22%20AND%20status%20!%3D%20Done',
      label: '在 Jira 中打开当前 JQL 查询',
    });
    expect(
      resolveIssuesTabExternalUrl({
        connectionBaseUrl: base,
        binding: { jql: 'status != Done' },
        selectedProjectKeys: ['EAP', 'OPS'],
      }),
    ).toEqual({
      url: `https://jira.example.com/issues/?jql=${encodeURIComponent('project in ("EAP", "OPS") AND (status != Done)')}`,
      label: '在 Jira 中打开当前 JQL 查询',
    });
    expect(resolveIssuesTabExternalUrl({ connectionBaseUrl: base, binding: null })).toEqual({
      url: 'https://jira.example.com/issues/?jql=',
      label: '在 Jira 中打开全部 Issues',
    });
    expect(resolveIssuesTabExternalUrl({ connectionBaseUrl: 'javascript:alert(1)', binding: null })).toBeNull();

    // Future tab without custom resolver falls back to Jira home
    expect(
      resolveTabExternalLink(
        { id: 'issues', label: 'Issues', render: () => null },
        {
          ctx: {} as PanelQueryContext['ctx'],
          workspaceId: null,
          workspaceName: null,
          binding: null,
          connectionBaseUrl: base,
          visible: true,
          refreshIntervalMs: 15000,
          refreshSignal: 0,
          onBindingChanged: () => {},
        },
      ),
    ).toEqual({ url: 'https://jira.example.com', label: '在 Jira 中打开' });

    // Page jump clamping
    expect(parseTargetPage('3', 10)).toBe(3);
    expect(parseTargetPage('0', 10)).toBe(1);
    expect(parseTargetPage('999', 10)).toBe(10);
    expect(parseTargetPage('', 10)).toBeNull();
    expect(parseTargetPage('abc', 10)).toBeNull();
  });

  it('passes shell boundary check (C-01, C-11) and contract sync check (C-15)', async () => {
    const boundary = checkShellBoundary();
    expect(boundary.ok).toBe(true);
    expect(boundary.errors).toEqual([]);

    const contract = await checkCoreContractSync();
    expect(contract.warnings).toEqual([]);
    expect(contract.installedVersion).toBe('0.1.3');
  });

  it('normalizes non-2xx plain-text host rejections and JSON error envelopes in callApi (Task 3.4)', async () => {
    const originalFetch = globalThis.fetch;
    try {
      // Plain-text 401 unauthorized
      globalThis.fetch = vi.fn(async () =>
        new Response('unauthorized', {
          status: 401,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        }),
      ) as unknown as typeof fetch;
      await expect(callApi('settings.get')).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof JiraApiClientError &&
          err.code === 'unauthorized' &&
          err.message.includes('401') &&
          err.message.includes('unauthorized'),
      );

      // Plain-text 403 forbidden
      globalThis.fetch = vi.fn(async () =>
        new Response('forbidden', {
          status: 403,
          headers: { 'content-type': 'text/plain' },
        }),
      ) as unknown as typeof fetch;
      await expect(callApi('settings.get')).rejects.toSatisfy(
        (err: unknown) => err instanceof JiraApiClientError && err.code === 'forbidden',
      );

      // Plain-text 503 authentication unavailable
      globalThis.fetch = vi.fn(async () =>
        new Response('authentication unavailable', {
          status: 503,
          headers: { 'content-type': 'text/plain' },
        }),
      ) as unknown as typeof fetch;
      await expect(callApi('settings.get')).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof JiraApiClientError &&
          err.code === 'network' &&
          err.message.includes('authentication unavailable'),
      );

      // Plain-text 500 -> internal
      globalThis.fetch = vi.fn(async () =>
        new Response('internal failure', {
          status: 500,
          headers: { 'content-type': 'text/plain' },
        }),
      ) as unknown as typeof fetch;
      await expect(callApi('settings.get')).rejects.toSatisfy(
        (err: unknown) => err instanceof JiraApiClientError && err.code === 'internal',
      );

      // Non-2xx JSON error envelope (e.g. plugin 403 forbidden / 415 validation)
      globalThis.fetch = vi.fn(async () =>
        new Response(
          JSON.stringify({
            ok: false,
            error: { code: 'validation', message: 'Content-Type 必须为 application/json' },
          }),
          {
            status: 415,
            headers: { 'content-type': 'application/json; charset=utf-8' },
          },
        ),
      ) as unknown as typeof fetch;
      await expect(callApi('settings.get')).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof JiraApiClientError &&
          err.code === 'validation' &&
          err.message === 'Content-Type 必须为 application/json',
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
