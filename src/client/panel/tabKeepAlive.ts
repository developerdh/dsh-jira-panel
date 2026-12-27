export type PanelTabId = 'issues' | 'releases' | 'activity';

export interface TabSubContext {
  projectKey?: string;
  versionId?: string;
  versionName?: string;
  issueKey?: string;
  level?: 'L1' | 'L2' | 'L3' | 'detail';
}

/** True when a hidden tab is reactivated after at least one full refresh interval. */
export function shouldProbeOnActivate(
  hiddenAt: number | undefined,
  now: number,
  refreshIntervalMs: number,
): boolean {
  if (hiddenAt === undefined || !Number.isFinite(hiddenAt)) return false;
  const interval = Math.max(1, refreshIntervalMs);
  return now - hiddenAt >= interval;
}

/** Adds the activated tab to the mounted set while keeping all previously mounted tabs alive. */
export function nextMountedTabs(
  mounted: readonly PanelTabId[],
  active: PanelTabId,
): PanelTabId[] {
  if (mounted.includes(active)) return [...mounted];
  return [...mounted, active];
}
