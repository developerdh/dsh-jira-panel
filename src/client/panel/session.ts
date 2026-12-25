import { useEffect, useSyncExternalStore } from 'react';
import type { Context as ClientContext } from '@deepseek-ai/cordis';

let lastSessionId: string | undefined;

export function rememberSessionId(id: string | undefined): void {
  if (typeof id === 'string' && id !== '') {
    lastSessionId = id;
  }
}

export function lastRememberedSessionId(): string | undefined {
  return lastSessionId;
}

export function resetRememberedSessionId(): void {
  lastSessionId = undefined;
}

/**
 * Root-level session tracker: subscribes to sidebarRight.mounted and remembers
 * the last active session ID so main-panel launcher transitions do not lose context.
 */
export function trackCurrentSession(ctx: ClientContext): () => void {
  let mounted:
    | { getSnapshot: () => string | undefined; subscribe: (fn: () => void) => () => void }
    | undefined;
  try {
    mounted = ctx.sidebarRight?.mounted;
  } catch {
    mounted = undefined;
  }
  if (!mounted) return () => {};
  const update = () => rememberSessionId(mounted.getSnapshot());
  update();
  return mounted.subscribe(update);
}

export function useSessionId(ctx: ClientContext): string | undefined {
  let mounted:
    | { getSnapshot: () => string | undefined; subscribe: (fn: () => void) => () => void }
    | undefined;
  try {
    mounted = ctx.sidebarRight?.mounted;
  } catch {
    mounted = undefined;
  }
  const subscribe = (onChange: () => void) => (mounted ? mounted.subscribe(onChange) : () => {});
  const getSnapshot = () => (mounted ? mounted.getSnapshot() : undefined);
  const current = useSyncExternalStore(subscribe, getSnapshot);

  useEffect(() => {
    if (current !== undefined) {
      rememberSessionId(current);
    }
  }, [current]);

  return current ?? lastSessionId;
}
