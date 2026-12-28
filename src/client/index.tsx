import './jira.module.css';
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import { registerPanelEntry } from './entryIcon.js';
import { attachComposerCapture } from './panel/composerBridge.js';
import { TAB_KIND, registerPanel } from './panel/mount.js';
import { trackCurrentSession } from './panel/session.js';
import { registerPluginPageConfig } from './pluginPageConfig.js';
import { registerSettingsCard } from './settingsCard.js';
import { registerPanelShortcut } from './shortcut.js';

export const name = 'dsh-jira-panel';

export const inject = [
  'slots',
  'sessions',
  'uiConversation',
  'sidebarRight',
  'sidebarRightTabs',
  'remote',
  'remote.credentials',
];

export function apply(ctx: ClientContext): void {
  ctx.effect(() => registerPanel(ctx), 'dsh-jira-panel: panel register');
  ctx.effect(() => registerPanelEntry(ctx), 'dsh-jira-panel: panel entry');
  ctx.effect(() => trackCurrentSession(ctx), 'dsh-jira-panel: session tracker');
  ctx.effect(() => attachComposerCapture(ctx), 'dsh-jira-panel: composer capture');

  ctx.inject(['shortcuts'], (scope) => {
    scope.effect(
      () => registerPanelShortcut(scope, TAB_KIND),
      'dsh-jira-panel: panel shortcut',
    );
  });

  ctx.effect(() => registerSettingsCard(ctx), 'dsh-jira-panel: settings card');
  ctx.effect(() => registerPluginPageConfig(ctx), 'dsh-jira-panel: plugin page config');
}
