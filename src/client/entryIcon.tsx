import { createElement, useLayoutEffect, type ReactElement } from 'react';
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import { layoutOf } from './layout.js';
import { openJiraPanel } from './panel/mount.js';
import { JIRA_ENTRY_LABEL, JIRA_ENTRY_ORDER, JIRA_PANEL_ID } from './panelId.js';

export interface PanelIconProps {
  readonly size?: number;
  readonly active?: boolean;
}

export function JiraPanelIcon({ size = 18 }: PanelIconProps): ReactElement {
  return createElement(
    'svg',
    {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      className: 'jira_panelEntryIcon',
      'aria-hidden': true,
    },
    createElement('path', {
      d: 'M12.5 3L21 11.5L12.5 20L9 16.5L14 11.5L9 6.5L12.5 3Z',
      fill: 'currentColor',
    }),
    createElement('path', {
      d: 'M7 8.5L12 13.5L7 18.5L3.5 15L5 13.5L3.5 12L7 8.5Z',
      fill: 'currentColor',
      opacity: 0.72,
    }),
  );
}

/**
 * Registers global sidebar entry via DSH 0.3 `main` (PanelLauncher) + `sidebar.panellist`.
 * Only registers the sidebar entry when BOTH slots are ready; skips with warn if unavailable.
 */
export function registerPanelEntry(ctx: ClientContext): () => void {
  const slots = ctx.slots as unknown as
    | {
        inject?: (name: never, callback: () => () => void) => () => void;
        register?: (options: never, component: never) => () => void;
      }
    | undefined;

  if (!slots?.inject || !slots?.register) {
    console.warn('[dsh-jira-panel] main / sidebar.panellist 槽位不可用，跳过全局侧栏入口注册');
    return () => {};
  }

  let mainReady = false;
  let sidebarReady = false;
  let disposeEntry: (() => void) | null = null;

  const syncEntry = () => {
    if (mainReady && sidebarReady && disposeEntry === null) {
      try {
        disposeEntry = slots.register!(
          {
            name: 'sidebar.panellist',
            id: JIRA_PANEL_ID,
            order: JIRA_ENTRY_ORDER,
            label: JIRA_ENTRY_LABEL,
          } as never,
          JiraPanelIcon as never,
        );
      } catch (err) {
        console.warn('[dsh-jira-panel] sidebar.panellist 槽位注册失败，跳过全局入口', err);
        disposeEntry = null;
      }
      return;
    }
    if ((!mainReady || !sidebarReady) && disposeEntry !== null) {
      disposeEntry();
      disposeEntry = null;
    }
  };

  let disposeMain: () => void = () => {};
  let disposeSidebarInject: () => void = () => {};

  try {
    disposeMain = slots.inject('main' as never, () => {
      function PanelLauncher() {
        useLayoutEffect(() => {
          const layout = layoutOf(ctx);
          try {
            layout?.selectPanel(null);
          } catch {
            // Still attempt to open the right-sidebar Jira tab
          }
          let attempts = 0;
          const tryOpen = () => {
            attempts += 1;
            let mounted: { getSnapshot?: () => unknown } | undefined;
            try {
              mounted = ctx.sidebarRight?.mounted;
            } catch {
              mounted = undefined;
            }
            const sessionReady = mounted === undefined || mounted.getSnapshot?.() !== undefined;
            if (sessionReady || attempts > 40) {
              openJiraPanel(ctx);
              return;
            }
            window.setTimeout(tryOpen, 16);
          };
          window.setTimeout(tryOpen, 0);
        }, []);
        return null;
      }

      const dispose = slots.register!(
        { name: 'main', key: JIRA_PANEL_ID } as never,
        PanelLauncher as never,
      );
      mainReady = true;
      syncEntry();
      return () => {
        mainReady = false;
        syncEntry();
        dispose();
      };
    });

    disposeSidebarInject = slots.inject('sidebar.panellist' as never, () => {
      sidebarReady = true;
      syncEntry();
      return () => {
        sidebarReady = false;
        syncEntry();
      };
    });
  } catch (err) {
    console.warn('[dsh-jira-panel] main / sidebar.panellist 槽位注册失败，跳过全局入口', err);
  }

  return () => {
    disposeSidebarInject();
    disposeMain();
    if (disposeEntry !== null) {
      disposeEntry();
      disposeEntry = null;
    }
  };
}
