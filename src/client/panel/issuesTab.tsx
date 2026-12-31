import { useEffect, useMemo } from 'react';
import { applyProjectFilterToScope, ISSUES_TAB_DEFAULT_FILTER } from '../filterJql.js';
import { InlineBindingForm } from './inlineBindingForm.js';
import { IssueListView } from './issueListView.js';
import type { PanelQueryContext } from './tabs.js';

export { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS, parseTargetPage } from './issueListView.js';

/** Issues tab: unbound states + shared IssueListView with expanded filter bar by default. */
export function IssuesTab(props: { queryCtx: PanelQueryContext }) {
  const { queryCtx } = props;
  const {
    workspaceId,
    workspaceName,
    sessionId,
    binding,
    selectedProjectKeys,
    onBindingChanged,
    onSubContextChange,
  } = queryCtx;

  useEffect(() => {
    if (!workspaceId || !binding) {
      onSubContextChange?.(undefined);
    }
  }, [workspaceId, binding, onSubContextChange]);

  const effectiveScope = useMemo(
    () => (binding ? (applyProjectFilterToScope(binding, selectedProjectKeys ?? []) ?? binding) : null),
    [binding, selectedProjectKeys],
  );
  const statusesProjectKey =
    selectedProjectKeys && selectedProjectKeys.length === 1
      ? selectedProjectKeys[0]
      : binding?.projectKey;

  // Unbound / no workspace: C-05 no query, no display, show inline bind entry
  if (!workspaceId) {
    return (
      <div className="jira_emptyState" data-dsh-jira-panel-unbound="">
        <div>当前会话未关联工作区，无法展示 Jira Issue。</div>
        <div className="jira_muted">请切换到已打开的工作区会话后再绑定 Jira 项目或 JQL。</div>
      </div>
    );
  }

  if (!binding || !effectiveScope) {
    return (
      <div className="jira_emptyState" data-dsh-jira-panel-unbound="">
        <div className="jira_emptyTitle">工作区「{workspaceName ?? workspaceId}」尚未绑定 Jira</div>
        <div className="jira_muted">绑定项目 KEY 或自定义 JQL 后将展示对应 Issue 列表。</div>
        <InlineBindingForm
          workspaceId={workspaceId}
          sessionId={sessionId}
          initialBinding={null}
          onSaved={(next) => {
            onBindingChanged(next);
          }}
        />
      </div>
    );
  }

  return (
    <IssueListView
      queryCtx={queryCtx}
      scope={effectiveScope}
      statusesProjectKey={statusesProjectKey}
      initialFilter={ISSUES_TAB_DEFAULT_FILTER}
      initialFilterCollapsed={false}
      liftFilterToggleToTabBar
      preserveFilterOnScopeChange
      dataAttr="data-dsh-jira-panel-issues"
      onDetailKeyChange={(issueKey) => {
        onSubContextChange?.(issueKey ? { issueKey, level: 'detail' } : undefined);
      }}
    />
  );
}
