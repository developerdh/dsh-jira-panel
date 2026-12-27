import type { PanelTabId } from './tabKeepAlive.js';

export type RefreshVersionByTab = Record<PanelTabId, number>;
export type LoadingByTab = Record<PanelTabId, boolean>;

export function createRefreshVersions(): RefreshVersionByTab {
  return { issues: 0, releases: 0, activity: 0 };
}

export function createLoadingByTab(): LoadingByTab {
  return { issues: false, releases: false, activity: false };
}

/** Bumps ONLY the active tab's refresh token, so inactive tabs never receive a refresh trigger. */
export function bumpActiveTabRefresh(
  tokens: RefreshVersionByTab,
  activeTab: PanelTabId,
): RefreshVersionByTab {
  return { ...tokens, [activeTab]: tokens[activeTab] + 1 };
}

export function setTabLoading(
  loading: LoadingByTab,
  tab: PanelTabId,
  value: boolean,
): LoadingByTab {
  return loading[tab] === value ? loading : { ...loading, [tab]: value };
}

/** Each tab's refresh effect compares its own token with the last handled value. */
export function shouldHandleTabRefresh(token: number, lastHandled: number): boolean {
  return token !== lastHandled;
}
