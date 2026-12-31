import type { Context as ClientContext } from '@deepseek-ai/cordis';

export const REFRESH_TRIGGER_TOOLS = new Set([
  'jira_add_comment',
  'jira_issue_attachment',
  'jira_add_worklog',
  'jira_transition_issue',
  'jira_assign_issue',
  'jira_panel_bind',
  'jira_panel_unbind',
]);

export const WRITE_WATCH_DEFINITION_KIND = 'dsh-jira-panel-write-watch';

export interface ConversationEventLike {
  type?: string;
  surfaceOp?: string;
  data?: {
    callId?: unknown;
    name?: unknown;
    message?: { toolCallId?: unknown; isError?: unknown };
  };
}

export interface WatchCallState {
  callId: string;
  name: string | null;
}

export function readToolCallEvent(
  event: ConversationEventLike,
): { callId: string; name: string } | null {
  if (event?.type !== 'tool/call') return null;
  const callId = event.data?.callId;
  const name = event.data?.name;
  if (typeof callId !== 'string' || !callId || typeof name !== 'string' || !name) {
    return null;
  }
  return { callId, name };
}

export function readToolResultEvent(
  event: ConversationEventLike,
): { callId: string; isError: boolean } | null {
  if (event?.type !== 'tool/result') return null;
  if (event.surfaceOp !== undefined && event.surfaceOp !== 'append') return null;
  const msg = event.data?.message;
  const callId = msg?.toolCallId;
  if (typeof callId !== 'string' || !callId) return null;
  return { callId, isError: msg?.isError === true };
}

export function stepWriteWatch(
  state: WatchCallState | null,
  event: ConversationEventLike,
  seen: Set<string>,
  armed: boolean,
): { next: WatchCallState | null; fire: boolean; toolName?: string } {
  const call = readToolCallEvent(event);
  if (call) {
    return { next: { callId: call.callId, name: call.name }, fire: false };
  }
  const result = readToolResultEvent(event);
  if (!result) return { next: state, fire: false };
  if (seen.has(result.callId)) return { next: state, fire: false };
  seen.add(result.callId);
  if (!armed) return { next: state, fire: false };
  if (result.isError) return { next: state, fire: false };
  if (!state || state.callId !== result.callId || !state.name) {
    return { next: state, fire: false };
  }
  if (!REFRESH_TRIGGER_TOOLS.has(state.name)) {
    return { next: state, fire: false };
  }
  return { next: state, fire: true, toolName: state.name };
}

export function registerWriteListener(
  ctx: ClientContext,
  onMutated: (toolName: string) => void,
): { active: boolean; dispose: () => void } {
  let events: ClientContext['uiConversation']['events'] | undefined;
  try {
    events = ctx.uiConversation?.events;
  } catch {
    events = undefined;
  }
  if (!events?.register) {
    return { active: false, dispose: () => {} };
  }

  let armed = false;
  queueMicrotask(() => {
    armed = true;
  });

  const seen = new Set<string>();
  const dispose = events.register({
    kind: WRITE_WATCH_DEFINITION_KIND,
    match: ((event: ConversationEventLike) => {
      const call = readToolCallEvent(event);
      if (call) return { id: call.callId, role: 'start' as const };
      const result = readToolResultEvent(event);
      if (result) return { id: result.callId, role: 'update' as const };
      return null;
    }) as never,
    start: ((_context: unknown, match: { event: ConversationEventLike }) => {
      // DSH runtime calls ONLY `start` for role='start' (never `update`); consume tool/call here
      const outcome = stepWriteWatch(null, match.event, seen, armed);
      return outcome.next ?? { callId: '', name: null };
    }) as never,
    update: ((context: { state: WatchCallState }, match: { event: ConversationEventLike }) => {
      const outcome = stepWriteWatch(context.state, match.event, seen, armed);
      if (outcome.fire && outcome.toolName) {
        onMutated(outcome.toolName);
      }
      return outcome.next ?? context.state;
    }) as never,
  });

  return { active: true, dispose };
}
