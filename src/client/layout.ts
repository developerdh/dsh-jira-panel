import type { Context as ClientContext } from '@deepseek-ai/cordis';

export interface LayoutFace {
  selectPanel(id: string | null): void;
}

export function layoutOf(ctx: ClientContext): LayoutFace | undefined {
  try {
    const get = (ctx as unknown as { get?: (name: string) => unknown }).get;
    const service =
      typeof get === 'function'
        ? get.call(ctx, 'layout')
        : (ctx as unknown as { layout?: unknown }).layout;
    if (service && typeof (service as { selectPanel?: unknown }).selectPanel === 'function') {
      return service as LayoutFace;
    }
  } catch {
    // Fallback to right-sidebar tab path when layout service is absent
  }
  return undefined;
}
