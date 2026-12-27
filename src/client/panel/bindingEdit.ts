import type { WorkspaceBinding } from '../api.js';

/**
 * Pure state transitions for the top-bar 「修改绑定」 modal.
 * The form itself writes exclusively through `InlineBindingForm` -> `saveBinding`
 * -> `/jira/api/bindings.update` (C-10); cancel performs no write at all.
 */
export interface BindingEditState {
  open: boolean;
  binding: WorkspaceBinding | null;
  refreshSignal: number;
  contextRevision: number;
}

export function createBindingEditState(binding: WorkspaceBinding | null): BindingEditState {
  return { open: false, binding, refreshSignal: 0, contextRevision: 0 };
}

export function openBindingEdit(state: BindingEditState): BindingEditState {
  return state.open ? state : { ...state, open: true };
}

export function cancelBindingEdit(state: BindingEditState): BindingEditState {
  return state.open ? { ...state, open: false } : state;
}

/** Immediately updates the local binding, bumps the view refresh signal and context reset revision. */
export function applyBindingSave(
  state: BindingEditState,
  nextBinding: WorkspaceBinding | null,
): BindingEditState {
  return {
    open: false,
    binding: nextBinding,
    refreshSignal: state.refreshSignal + 1,
    contextRevision: state.contextRevision + 1,
  };
}
