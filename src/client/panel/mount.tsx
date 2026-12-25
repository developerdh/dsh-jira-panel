import type { Context as ClientContext } from '@deepseek-ai/cordis';
import { JIRA_PANEL_COMMAND } from '../shortcut.js';
import type { SidebarRightTabInfoFace } from '../types/dsh-host.js';
import { PanelBody } from './panelHost.js';

export const TAB_ID = 'dsh-jira-panel';
export const TAB_KIND = 'dsh-jira-panel';

function JiraGuideIcon(props: { readonly size?: number; readonly className?: string }) {
  const size = props.size ?? 22;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={props.className}
      aria-hidden="true"
    >
      <path d="M12.5 3L21 11.5L12.5 20L9 16.5L14 11.5L9 6.5L12.5 3Z" fill="currentColor" />
      <path d="M7 8.5L12 13.5L7 18.5L3.5 15L5 13.5L3.5 12L7 8.5Z" fill="currentColor" opacity="0.7" />
    </svg>
  );
}

export const GUIDE_ENTRY = {
  id: 'panel',
  order: 45,
  title: () => 'Jira 面板',
  description: () => '查看当前工作区绑定项目的 Jira Issue',
  commandId: JIRA_PANEL_COMMAND,
  icon: JiraGuideIcon,
} as const;

function sidebarRightOf(ctx: ClientContext): ClientContext['sidebarRight'] | undefined {
  try {
    return ctx.sidebarRight;
  } catch {
    return undefined;
  }
}

function sidebarRightTabsOf(ctx: ClientContext): ClientContext['sidebarRightTabs'] | undefined {
  try {
    return ctx.sidebarRightTabs;
  } catch {
    return undefined;
  }
}

export function openJiraPanel(ctx: ClientContext): void {
  try {
    sidebarRightOf(ctx)?.openTab(TAB_KIND);
  } catch {
    // Ignore when right sidebar is not mounted
  }
}

export function closeJiraPanel(ctx: ClientContext): void {
  try {
    const sidebar = sidebarRightOf(ctx);
    if (sidebar?.isExpanded()) sidebar.toggleExpanded();
  } catch {
    // Ignore
  }
}

export function isJiraPanelOpen(ctx: ClientContext): boolean {
  try {
    return sidebarRightOf(ctx)?.isExpanded() === true;
  } catch {
    return false;
  }
}

export function panelVisibleOf(info: SidebarRightTabInfoFace | undefined | null): boolean {
  return info?.tab?.visible !== false;
}

export function registerPanel(ctx: ClientContext): () => void {
  const tabs = sidebarRightTabsOf(ctx);
  if (!tabs) {
    console.warn('[dsh-jira-panel] sidebarRightTabs 不可用，跳过右侧栏面板注册');
    return () => {};
  }

  let disposeType: () => void = () => {};
  try {
    disposeType = tabs.register({
      id: TAB_ID,
      kind: TAB_KIND,
      priority: 'extension',
      title: () => 'Jira 面板',
      guide: [GUIDE_ENTRY],
    });
  } catch (err) {
    console.warn('[dsh-jira-panel] sidebarRightTabs.register 失败，跳过注册', err);
    return () => {};
  }

  function PanelBodyBridge(props: { useTabInfo?: () => SidebarRightTabInfoFace | undefined }) {
    const visible = panelVisibleOf(props.useTabInfo?.());
    return <PanelBody ctx={ctx} visible={visible} />;
  }

  let disposeBody: () => void = () => {};
  try {
    disposeBody = ctx.slots.inject('sidebar.right.pane.tab' as never, () =>
      ctx.slots.register(
        { name: 'sidebar.right.pane.tab', key: TAB_ID } as never,
        PanelBodyBridge as never,
      ),
    ) as unknown as () => void;
  } catch (err) {
    console.warn('[dsh-jira-panel] sidebar.right.pane.tab 槽位不可用，跳过正文注册', err);
  }

  return () => {
    disposeBody();
    disposeType();
  };
}
