import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type { RemoteFace } from './api.js';
import { SettingsCard, summaryTextOf } from './settingsCard.js';
import type { PluginConfigViewProps } from './types/dsh-host.js';

export const BUNDLE_CONFIG_SLOT = 'plugins.bundle.config';
export const ROW_CONFIG_SLOT = 'plugins.row.config';
export const PLUGIN_PACKAGE_NAME = 'dsh-jira-panel';
export const PLUGIN_ENTRY_ID = '@dsh-external/dsh-jira-panel';
export const ROW_CONFIG_KEY = `${PLUGIN_PACKAGE_NAME}#${PLUGIN_ENTRY_ID}`;

export function pageModeOf(
  props:
    | { readonly view?: string; readonly form?: { readonly state?: { readonly status?: string } } | undefined }
    | undefined
    | null,
): 'summary' | 'native' | 'fallback' {
  if (props?.view !== 'page') return 'summary';
  if (props.form?.state?.status === 'ready') return 'native';
  return 'fallback';
}

export function PluginPageConfig(
  props: PluginConfigViewProps & { api?: RemoteFace['credentials'] | null },
) {
  const mode = pageModeOf(props);
  if (mode === 'summary') {
    return (
      <div className="jira_pluginSummary" data-dsh-jira-panel-plugin-summary="">
        {summaryTextOf(props.form?.state?.value)}
      </div>
    );
  }
  return <SettingsCard api={props.api} configForm={mode === 'native' ? props.form : undefined} />;
}

export function registerPluginPageConfig(ctx: ClientContext): () => void {
  const api = (ctx as unknown as { remote?: RemoteFace }).remote?.credentials ?? null;
  const registerAt = (slotName: string, key: string): (() => void) => {
    try {
      return ctx.slots.inject(slotName as never, () =>
        ctx.slots.register(
          { name: slotName, key } as never,
          function PluginPageConfigBridge(props: PluginConfigViewProps) {
            return <PluginPageConfig {...props} api={api} />;
          } as never,
        ),
      );
    } catch (err) {
      console.warn(`[dsh-jira-panel] ${slotName} 槽位不可用，跳过注册`, err);
      return () => {};
    }
  };

  const disposeBundle = registerAt(BUNDLE_CONFIG_SLOT, PLUGIN_PACKAGE_NAME);
  const disposeRow = registerAt(ROW_CONFIG_SLOT, ROW_CONFIG_KEY);
  return () => {
    disposeRow();
    disposeBundle();
  };
}
