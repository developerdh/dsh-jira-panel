import type { SlotCore } from '@deepseek-ai/dsh-client-ui-slots';

interface SlotsFace {
  register: SlotCore['register'];
  inject: SlotCore['inject'];
}

export type SidebarRightGuideIconFace = (props: {
  readonly size?: number;
  readonly className?: string;
}) => unknown;

export interface SidebarRightGuideEntryFace {
  readonly id: string;
  readonly order: number;
  readonly title: () => string;
  readonly description?: () => string;
  readonly commandId?: string;
  readonly icon?: SidebarRightGuideIconFace;
}

interface SidebarRightTabsFace {
  register: (definition: {
    readonly id: string;
    readonly kind: string;
    readonly priority?: 'extension' | 'builtin' | 'fallback';
    readonly title: (address: string) => string;
    readonly patterns?: readonly string[];
    readonly guide?: readonly SidebarRightGuideEntryFace[];
  }) => () => void;
  get: (kind: string) => { readonly id: string; readonly kind: string } | undefined;
}

interface ObservableSnapshotLike<T> {
  getSnapshot: () => T;
  subscribe: (listener: () => void) => () => void;
}

interface SidebarRightFace {
  openTab: (kind: string, options?: { readonly paneId?: unknown; readonly params?: unknown }) => void;
  close: (tabId: unknown) => void;
  active: () => { readonly id: unknown; readonly kind: string } | undefined;
  isExpanded: () => boolean;
  toggleExpanded: () => void;
  readonly mounted: ObservableSnapshotLike<string | undefined>;
  commandTarget: (element?: Element | null) => unknown;
  openTabFromTarget: (kind: string, target: unknown) => void;
}

interface SessionsListFace {
  getSnapshot: () => { readonly ids: readonly string[] };
  subscribe: (fn: () => void) => () => void;
}

interface SessionsFace {
  readonly list: SessionsListFace;
}

interface ConversationNodeDefinitionLike {
  readonly kind: string;
  readonly target?: string;
  match: (event: never) => { readonly id: string; readonly role: 'start' | 'update' } | null;
  start: (...args: never[]) => unknown;
  update: (...args: never[]) => unknown;
}

interface UiConversationFace {
  readonly events: { register: (definition: ConversationNodeDefinitionLike) => () => void };
}

export interface SidebarRightTabInfoFace {
  readonly sidebar: { readonly expanded: boolean; readonly fullscreen: boolean };
  readonly tab: { readonly visible: boolean };
}

/** Minimal mirror of DSH 0.4 Session input actions (see docs/reference-facts.md §7). */
export interface DshTokenSpanLike {
  readonly start: number;
  readonly end: number;
  readonly draftRev: number;
}

export interface DshInputStateLike {
  readonly draft: string;
  readonly phase: 'plain' | 'adjudicating' | 'claimed' | 'submitting' | 'sending';
  readonly draftRev: number;
}

export interface DshInputActionsLike {
  captureInsertion(): DshTokenSpanLike;
  insertText(text: string, span: DshTokenSpanLike): boolean;
  setDraft(text: string): void;
  submit(): void;
}

/** Props injected into session-scope slots carrying the active Session's composer actions. */
export interface DshComposerCaptureProps {
  readonly sessionId?: string;
  readonly inputActions?: DshInputActionsLike | undefined;
  readonly useInput?: (<T>(selector: (state: DshInputStateLike) => T) => T) | undefined;
}

export type SettingsPathOpLike =
  | { readonly op: 'set'; readonly path: string[]; readonly value: unknown }
  | { readonly op: 'unset'; readonly path: string[] };

export interface ConfigFormSnapshotLike {
  readonly status: 'loading' | 'ready' | 'unavailable';
  readonly value: Record<string, unknown> | undefined;
  readonly writable: boolean;
}

export interface ConfigPageFormLike {
  readonly state: ConfigFormSnapshotLike;
  mutate: (ops: readonly SettingsPathOpLike[]) => Promise<boolean>;
}

export interface PluginConfigViewProps {
  readonly view: 'summary' | 'page';
  readonly form?: ConfigPageFormLike | undefined;
}

export type ShortcutProfileLike = `${'desktop' | 'web'}:${'macos' | 'windows' | 'linux'}`;

export type ShortcutModifierLike = 'primary' | 'control' | 'alt' | 'shift' | 'meta';

export interface ShortcutBindingLike {
  readonly code: string;
  readonly modifiers: readonly ShortcutModifierLike[];
}

export type ShortcutRegionLike = 'page' | 'editable' | 'terminal';

export interface ShortcutContextLike {
  readonly source?: 'keyboard' | 'menu' | 'iframe' | 'webview';
  readonly region: ShortcutRegionLike;
  readonly modal: string | null;
  readonly target: Element | null;
}

export type ShortcutResolutionLike =
  | { readonly status: 'handled'; run: () => void }
  | { readonly status: 'blocked'; readonly reason: string }
  | { readonly status: 'pass' };

export interface ShortcutCommandLike {
  readonly id: string;
  readonly label: () => string;
  readonly aliases: readonly string[];
  readonly defaults: Readonly<Partial<Record<ShortcutProfileLike, ShortcutBindingLike>>>;
  readonly regions: readonly ShortcutRegionLike[];
  readonly modals: readonly string[];
  resolve: (context: ShortcutContextLike) => ShortcutResolutionLike;
}

interface ShortcutsFace {
  register: (command: ShortcutCommandLike) => () => void;
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    slots: SlotsFace;
    sidebarRightTabs: SidebarRightTabsFace;
    sidebarRight: SidebarRightFace;
    sessions: SessionsFace;
    uiConversation: UiConversationFace;
    shortcuts: ShortcutsFace;
  }
}

export {};
