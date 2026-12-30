import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import { JIRA_PANEL_COMMAND } from '../shortcut.js';
import type { SidebarRightTabInfoFace } from '../types/dsh-host.js';
import { IssueBoardIcon } from '../ui/panelIcon.js';
import { PanelBody } from './panelHost.js';

export const TAB_ID = 'dsh-jira-panel';
export const TAB_KIND = 'dsh-jira-panel';

const SCROLL_CONTAINER_SELECTOR =
  '.jira_issueListScroll, .jira_detailBody, .jira_releaseScroll, .jira_activityScroll, .jira_settingsSheetBody';

function JiraGuideIcon(props: { readonly size?: number; readonly className?: string }) {
  return <IssueBoardIcon size={props.size ?? 22} className={props.className} />;
}

export const GUIDE_ENTRY = {
  id: 'panel',
  order: 45,
  title: () => 'Jira 面板',
  description: () => '查看当前工作区绑定的 Jira Issue、发布版本与活动日志',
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

interface PersistentPanelHost {
  attach: (slotEl: HTMLElement, visible: boolean) => void;
  setVisible: (slotEl: HTMLElement, visible: boolean) => void;
  detach: (slotEl: HTMLElement) => void;
  dispose: () => void;
}

/**
 * Keeps a single PanelBody React root + DOM subtree alive across DSH host
 * session switches (where DSH unmounts and remounts `sidebar.right.pane.tab`).
 * - Moving the fixed `portalHost` via `appendChild` never changes the React root container.
 * - Parking is deferred to a microtask so same-commit session switches move `portalHost`
 *   directly from slot A to slot B without toggling through `display: none`.
 * - Scroll capture only inspects the handful of real scroll containers (never `*`).
 */
function createPersistentPanelHost(ctx: ClientContext): PersistentPanelHost | null {
  if (typeof document === 'undefined' || !document.body) return null;

  const parkingHost = document.createElement('div');
  parkingHost.setAttribute('data-dsh-jira-panel-parking', '');
  parkingHost.style.display = 'none';
  document.body.appendChild(parkingHost);

  const portalHost = document.createElement('div');
  portalHost.setAttribute('data-dsh-jira-panel-host', '');
  portalHost.style.display = 'flex';
  portalHost.style.flexDirection = 'column';
  portalHost.style.flex = '1';
  portalHost.style.minHeight = '0';
  portalHost.style.width = '100%';
  portalHost.style.height = '100%';
  parkingHost.appendChild(portalHost);

  let currentSlot: HTMLElement | null = null;
  let currentVisible = false;
  let pendingParkSlot: HTMLElement | null = null;
  let root: Root | null = null;
  let disposed = false;
  const savedScrolls = new Map<HTMLElement, { top: number; left: number }>();
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const fn of listeners) fn();
  };

  const subscribe = (fn: () => void) => {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  };

  const getVisibleSnapshot = () => currentVisible && currentSlot !== null && pendingParkSlot === null;

  function PersistentPanelApp() {
    const visible = useSyncExternalStore(subscribe, getVisibleSnapshot, getVisibleSnapshot);
    return <PanelBody ctx={ctx} visible={visible} />;
  }

  const ensureMounted = () => {
    if (root || disposed) return;
    root = createRoot(portalHost);
    root.render(<PersistentPanelApp />);
  };

  const captureScrolls = () => {
    savedScrolls.clear();
    const nodes = portalHost.querySelectorAll<HTMLElement>(SCROLL_CONTAINER_SELECTOR);
    nodes.forEach((el) => {
      if (el.scrollTop > 0 || el.scrollLeft > 0) {
        savedScrolls.set(el, { top: el.scrollTop, left: el.scrollLeft });
      }
    });
  };

  const restoreScrolls = () => {
    if (savedScrolls.size === 0) return;
    for (const [el, pos] of savedScrolls) {
      if (portalHost.contains(el)) {
        el.scrollTop = pos.top;
        el.scrollLeft = pos.left;
      }
    }
    savedScrolls.clear();
  };

  return {
    attach(slotEl: HTMLElement, visible: boolean) {
      if (disposed) return;
      ensureMounted();
      pendingParkSlot = null;
      const prevVisible = getVisibleSnapshot();
      if (portalHost.parentNode !== slotEl) {
        if (portalHost.parentNode && portalHost.parentNode !== parkingHost) {
          captureScrolls();
        }
        slotEl.appendChild(portalHost);
        restoreScrolls();
      }
      currentSlot = slotEl;
      currentVisible = visible;
      if (getVisibleSnapshot() !== prevVisible) {
        notify();
      }
    },

    setVisible(slotEl: HTMLElement, visible: boolean) {
      if (disposed || currentSlot !== slotEl) return;
      if (currentVisible !== visible) {
        currentVisible = visible;
        notify();
      }
    },

    detach(slotEl: HTMLElement) {
      if (disposed || currentSlot !== slotEl) return;
      captureScrolls();
      pendingParkSlot = slotEl;
      queueMicrotask(() => {
        if (disposed || pendingParkSlot !== slotEl || currentSlot !== slotEl) return;
        pendingParkSlot = null;
        currentSlot = null;
        currentVisible = false;
        if (portalHost.parentNode === slotEl) {
          parkingHost.appendChild(portalHost);
        }
        notify();
      });
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      pendingParkSlot = null;
      currentSlot = null;
      currentVisible = false;
      savedScrolls.clear();
      listeners.clear();
      const toUnmount = root;
      root = null;
      if (toUnmount) {
        queueMicrotask(() => {
          try {
            toUnmount.unmount();
          } catch {
            // Ignore
          }
          portalHost.remove();
          parkingHost.remove();
        });
      } else {
        portalHost.remove();
        parkingHost.remove();
      }
    },
  };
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

  const persistentHost = createPersistentPanelHost(ctx);

  function PanelBodyBridge(props: { useTabInfo?: () => SidebarRightTabInfoFace | undefined }) {
    const visible = panelVisibleOf(props.useTabInfo?.());
    const slotRef = useRef<HTMLDivElement | null>(null);
    const visibleRef = useRef(visible);
    visibleRef.current = visible;

    useLayoutEffect(() => {
      const el = slotRef.current;
      if (!el || !persistentHost) return;
      persistentHost.attach(el, visibleRef.current);
      return () => {
        persistentHost.detach(el);
      };
    }, []);

    useLayoutEffect(() => {
      const el = slotRef.current;
      if (!el || !persistentHost) return;
      persistentHost.setVisible(el, visible);
    }, [visible]);

    if (!persistentHost) {
      return <PanelBody ctx={ctx} visible={visible} />;
    }

    return (
      <div
        ref={slotRef}
        data-dsh-jira-panel-slot=""
        style={{
          display: 'flex',
          flexDirection: 'column',
          flex: 1,
          minHeight: 0,
          width: '100%',
          height: '100%',
        }}
      />
    );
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
    persistentHost?.dispose();
  };
}
