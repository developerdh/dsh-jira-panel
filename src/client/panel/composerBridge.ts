import { createElement, useEffect, type ReactElement } from 'react';
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import { copyToClipboard } from '../ui/primitives.js';
import type {
  DshComposerCaptureProps,
  DshInputActionsLike,
  DshInputStateLike,
} from '../types/dsh-host.js';
import { lastRememberedSessionId } from './session.js';

const CAPTURE_SLOT = 'conversation.session.header.utilities';
const CAPTURE_ID = 'dsh-jira-panel-composer-capture';

export type ComposerInjectMode = 'composer' | 'clipboard' | 'failed';

export interface ComposerInjectResult {
  readonly mode: ComposerInjectMode;
  readonly redactedCount: number;
}

interface ComposerHandle {
  readonly inputActions: DshInputActionsLike;
  draft: string;
  phase: DshInputStateLike['phase'];
}

const handles = new Map<string, ComposerHandle>();

/** Test-only cleanup for the module-level session handle registry. */
export function clearComposerHandles(): void {
  handles.clear();
}

/** Registers a handle for a given session (exported for deterministic testing). */
export function registerComposerHandle(
  sessionId: string,
  inputActions: DshInputActionsLike,
  state: DshInputStateLike,
): () => void {
  handles.set(sessionId, { inputActions, draft: state.draft, phase: state.phase });
  return () => {
    if (handles.get(sessionId)?.inputActions === inputActions) handles.delete(sessionId);
  };
}

type UseDshInput = NonNullable<DshComposerCaptureProps['useInput']>;

function ComposerCaptureWithInput(
  props: DshComposerCaptureProps & { readonly useInput: UseDshInput },
): null {
  const state = props.useInput((s) => s);
  const sessionId = props.sessionId;
  const inputActions = props.inputActions;
  useEffect(() => {
    if (!sessionId || !inputActions) return;
    return registerComposerHandle(sessionId, inputActions, state);
  }, [sessionId, inputActions, state]);
  return null;
}

/**
 * Rendered inside DSH's `conversation.session.header.utilities` session-scope slot.
 * Returns null so it never occupies layout; its only role is capturing `inputActions`.
 */
export function ComposerCapture(props: DshComposerCaptureProps): ReactElement | null {
  const useInput = props.useInput;
  if (!props.sessionId || !props.inputActions || !useInput) return null;
  return createElement(ComposerCaptureWithInput, {
    sessionId: props.sessionId,
    inputActions: props.inputActions,
    useInput,
  });
}

/** Installs the session-scope composer capture slot; safe no-op on older DSH hosts. */
export function attachComposerCapture(ctx: ClientContext): () => void {
  try {
    return ctx.slots.inject(CAPTURE_SLOT as never, () =>
      ctx.slots.register(
        { name: CAPTURE_SLOT, id: CAPTURE_ID } as never,
        ComposerCapture as never,
      ),
    ) as unknown as () => void;
  } catch {
    return () => {};
  }
}

function currentSessionId(ctx: ClientContext): string | undefined {
  try {
    const mounted = ctx.sidebarRight?.mounted?.getSnapshot();
    if (typeof mounted === 'string' && mounted !== '') return mounted;
  } catch {
    // fall back to last remembered session
  }
  return lastRememberedSessionId();
}

/**
 * Appends a redacted Issue prompt to the active DSH composer without sending.
 * Falls back to the system clipboard when the host API is absent or the composer is busy.
 */
export async function appendPromptToActiveChat(
  ctx: ClientContext,
  text: string,
  redactedCount: number,
): Promise<ComposerInjectResult> {
  let handle: ComposerHandle | undefined;
  try {
    const sid = currentSessionId(ctx);
    if (sid) handle = handles.get(sid);
  } catch {
    handle = undefined;
  }

  if (handle && handle.phase === 'plain') {
    try {
      const span = handle.inputActions.captureInsertion();
      const payload = `${handle.draft.length > 0 ? '\n\n' : ''}${text}`;
      if (handle.inputActions.insertText(payload, span)) {
        return { mode: 'composer', redactedCount };
      }
    } catch {
      // deterministic clipboard fallback
    }
  }

  const copied = await copyToClipboard(text);
  return { mode: copied ? 'clipboard' : 'failed', redactedCount };
}
