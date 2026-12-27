import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type {
  ShortcutBindingLike,
  ShortcutCommandLike,
  ShortcutContextLike,
  ShortcutProfileLike,
  ShortcutResolutionLike,
} from './types/dsh-host.js';

export const JIRA_PANEL_COMMAND = 'jira.panel';

const SHORTCUT_DEGRADE = '[dsh-jira-panel] 快捷键服务不可用，跳过快捷键注册（开始页与侧栏入口不受影响）';

export const SHORTCUT_DEFAULTS: Readonly<
  Partial<Record<ShortcutProfileLike, ShortcutBindingLike>>
> = {
  'desktop:macos': { code: 'KeyK', modifiers: ['primary', 'alt'] },
  'desktop:windows': { code: 'KeyK', modifiers: ['primary', 'alt'] },
  'desktop:linux': { code: 'KeyK', modifiers: ['primary', 'alt'] },
  'web:windows': { code: 'KeyK', modifiers: ['primary', 'alt'] },
};

const REGIONS: ShortcutCommandLike['regions'] = ['page', 'editable', 'terminal'];

function sidebarRightOf(ctx: ClientContext): ClientContext['sidebarRight'] | undefined {
  try {
    return ctx.sidebarRight;
  } catch {
    return undefined;
  }
}

function shortcutsOf(ctx: ClientContext): ClientContext['shortcuts'] | undefined {
  try {
    return ctx.shortcuts;
  } catch {
    return undefined;
  }
}

export function panelOpenFor(
  sidebar: ClientContext['sidebarRight'] | undefined,
  kind: string,
  element: Element | null,
): ShortcutResolutionLike {
  let target: unknown;
  try {
    target = sidebar?.commandTarget(element);
  } catch {
    return { status: 'blocked', reason: '当前没有可显示的会话' };
  }
  if (target === undefined) {
    return { status: 'blocked', reason: '当前没有可显示的会话' };
  }
  return {
    status: 'handled',
    run: () => {
      try {
        sidebar?.openTabFromTarget(kind, target);
      } catch {
        // Target expired; next keypress will re-capture
      }
    },
  };
}

export function panelShortcutCommand(ctx: ClientContext, kind: string): ShortcutCommandLike {
  return {
    id: JIRA_PANEL_COMMAND,
    label: () => '打开 Jira 面板',
    aliases: ['jira', 'jira panel'],
    defaults: SHORTCUT_DEFAULTS,
    regions: REGIONS,
    modals: [],
    resolve: (context: ShortcutContextLike) =>
      panelOpenFor(sidebarRightOf(ctx), kind, context.target),
  };
}

export function registerPanelShortcut(ctx: ClientContext, kind: string): () => void {
  const shortcuts = shortcutsOf(ctx);
  if (!shortcuts) {
    console.warn(SHORTCUT_DEGRADE);
    return () => {};
  }
  try {
    return shortcuts.register(panelShortcutCommand(ctx, kind));
  } catch (err) {
    console.warn(SHORTCUT_DEGRADE, err);
    return () => {};
  }
}
