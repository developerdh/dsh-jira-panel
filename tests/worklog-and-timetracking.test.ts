import { describe, expect, it, vi } from 'vitest';
import {
  computeTimeTrackingProgress,
  describeTimeTrackingProgress,
  hasTimeTracking,
} from '../src/client/panel/issueDetailView.js';
import { REFRESH_TRIGGER_TOOLS } from '../src/client/panel/writeListener.js';
import { dispatchJiraApi } from '../src/routes.js';
import { CORE_WRITE_TOOL_NAMES } from '../src/tools/registerTools.js';

describe('worklog and timeTracking display & host wiring', () => {
  it('registers jira_add_worklog in both host write tools and panel refresh triggers', () => {
    expect(CORE_WRITE_TOOL_NAMES.has('jira_add_worklog')).toBe(true);
    expect(REFRESH_TRIGGER_TOOLS.has('jira_add_worklog')).toBe(true);
    expect(REFRESH_TRIGGER_TOOLS.has('jira_get_worklogs')).toBe(false);
  });

  it('hasTimeTracking returns false for undefined or all-empty tracking', () => {
    expect(hasTimeTracking(undefined)).toBe(false);
    expect(hasTimeTracking({})).toBe(false);
    expect(
      hasTimeTracking({
        originalEstimate: '',
        remainingEstimate: '  ',
        timeSpent: '',
        originalEstimateSeconds: 0,
        remainingEstimateSeconds: 0,
        timeSpentSeconds: 0,
      }),
    ).toBe(false);
  });

  it('hasTimeTracking returns true when any estimate or spent field is present', () => {
    expect(hasTimeTracking({ timeSpent: '2h' })).toBe(true);
    expect(hasTimeTracking({ originalEstimate: '1d' })).toBe(true);
    expect(hasTimeTracking({ timeSpentSeconds: 1800 })).toBe(true);
  });

  it('describeTimeTrackingProgress handles no-estimate, normal, complete, and over-estimate states', () => {
    // No estimate at all (even when remainingEstimateSeconds === 0 from Jira) => hide progress bar
    expect(describeTimeTrackingProgress(undefined)).toBeNull();
    expect(describeTimeTrackingProgress({ timeSpent: '2h', timeSpentSeconds: 7200 })).toBeNull();
    expect(
      describeTimeTrackingProgress({
        timeSpent: '2h',
        timeSpentSeconds: 7200,
        remainingEstimate: '0m',
        remainingEstimateSeconds: 0,
      }),
    ).toBeNull();

    // Normal in-progress (based on originalEstimateSeconds)
    expect(
      describeTimeTrackingProgress({
        originalEstimateSeconds: 14400,
        timeSpentSeconds: 7200,
        remainingEstimateSeconds: 7200,
      }),
    ).toEqual({
      status: 'normal',
      percent: 50,
      baseWidthPct: 50,
      overWidthPct: 0,
    });

    // Exact 100% completion
    expect(
      describeTimeTrackingProgress({
        originalEstimateSeconds: 7200,
        timeSpentSeconds: 7200,
        remainingEstimateSeconds: 0,
      }),
    ).toEqual({
      status: 'complete',
      percent: 100,
      baseWidthPct: 100,
      overWidthPct: 0,
    });

    // Over estimate => uncapped percent + two-segment split + overLabel
    expect(
      describeTimeTrackingProgress({
        originalEstimateSeconds: 14400,
        timeSpentSeconds: 21600,
        remainingEstimateSeconds: 0,
      }),
    ).toEqual({
      status: 'over',
      percent: 150,
      baseWidthPct: 67,
      overWidthPct: 33,
      overLabel: '2h',
    });
    expect(
      computeTimeTrackingProgress({
        originalEstimateSeconds: 14400,
        timeSpentSeconds: 21600,
      }),
    ).toBe(150);

    // No originalEstimate, but positive remainingEstimate => spent / (spent + remaining)
    expect(
      describeTimeTrackingProgress({
        timeSpentSeconds: 3600,
        remainingEstimateSeconds: 10800,
      }),
    ).toEqual({
      status: 'normal',
      percent: 25,
      baseWidthPct: 25,
      overWidthPct: 0,
    });
  });

  it('dispatches issue.worklog.list route to core.getWorklogs and falls back to [] on older core', async () => {
    const sampleWorklogs = [
      {
        id: 'wl-1',
        author: { key: 'u1', displayName: 'Alice' },
        timeSpent: '1h',
        timeSpentSeconds: 3600,
        started: '2026-12-28T09:00:00.000+0800',
        comment: '排查问题',
      },
    ];
    const getWorklogs = vi.fn(async () => sampleWorklogs);
    const depsWithWorklogs = {
      core: { getWorklogs } as never,
      store: {} as never,
      resolveWorkspace: vi.fn(),
      listWorkspaces: vi.fn(),
      refreshTokenRef: { value: 0 },
    };

    const res = await dispatchJiraApi(
      'issue.worklog.list',
      { key: 'PROJ-10', connection: 'dc' },
      depsWithWorklogs as never,
    );
    expect(getWorklogs).toHaveBeenCalledWith('PROJ-10', { connectionName: 'dc' });
    expect(res).toEqual(sampleWorklogs);

    // Backward-compatibility fallback when core.getWorklogs is not present
    const depsLegacy = {
      core: {} as never,
      store: {} as never,
      resolveWorkspace: vi.fn(),
      listWorkspaces: vi.fn(),
      refreshTokenRef: { value: 0 },
    };
    const fallbackRes = await dispatchJiraApi(
      'issue.worklog.list',
      { key: 'PROJ-10' },
      depsLegacy as never,
    );
    expect(fallbackRes).toEqual([]);
  });
});
