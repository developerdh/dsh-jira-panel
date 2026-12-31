import { IssueBoardIcon } from '../ui/panelIcon.js';
import { JiraMultiSelect, JiraTooltip, type JiraSelectOption } from '../ui/primitives.js';
import {
  formatProjectFilterTrigger,
  type PanelContext,
  type PanelContextProject,
} from './panelContext.js';
import { PANEL_TABS, type TabExternalLink, type TabFilterToggleState } from './tabs.js';
import type { PanelTabId, TabSubContext } from './tabKeepAlive.js';

export interface PanelHeaderProps {
  context: PanelContext;
  /** Whether the current workspace has an active binding (C-05: unbound hides project dropdown). */
  hasBinding?: boolean;
  /** Selectable project options for the top-bar Project KEY dropdown (defaults to `context.projects`). */
  projectOptions?: readonly PanelContextProject[];
  /** Currently selected project keys in the top-bar dropdown (empty = unfiltered binding scope). */
  selectedProjectKeys?: readonly string[];
  onSelectedProjectKeysChange?: (nextKeys: string[]) => void;
  externalLink: TabExternalLink | null;
  sheetId: string;
  settingsOpen: boolean;
  bindingEditOpen?: boolean;
  onEditBinding: () => void;
  onToggleSettings: () => void;
}

/** Row 1: shared project context on the left, global icon actions on the right. */
export function PanelHeader(props: PanelHeaderProps) {
  const {
    context,
    hasBinding = context.mode !== 'none' || context.isJql,
    projectOptions = context.projects,
    selectedProjectKeys = [],
    onSelectedProjectKeysChange,
    externalLink,
    sheetId,
    settingsOpen,
    bindingEditOpen = false,
    onEditBinding,
    onToggleSettings,
  } = props;
  const isPlaceholderNone = context.mode === 'none' && !context.customLabel;
  const isSingleMode = context.mode === 'single';
  const effectiveValues =
    isSingleMode && projectOptions[0] ? [projectOptions[0].key] : selectedProjectKeys;
  const trigger = formatProjectFilterTrigger(context.mode, projectOptions, selectedProjectKeys);
  const dropdownOptions: JiraSelectOption[] = projectOptions.map((p) => ({
    value: p.key,
    label: p.key,
    ...(p.name && p.name !== p.key ? { sublabel: p.name } : {}),
  }));
  const headerSummary = isSingleMode
    ? '已选 1 项'
    : selectedProjectKeys.length > 0
      ? `已选 ${selectedProjectKeys.length} 项`
      : context.mode === 'multiple'
        ? `全部项目（${projectOptions.length}）`
        : '未筛选（全部）';

  return (
    <header className="jira_topBar" data-dsh-jira-panel-header="">
      <div className="jira_brandGroup">
        <IssueBoardIcon size={16} className="jira_brandIcon" />
        <span className="jira_headerTitle">Jira 面板</span>
      </div>

      <span className="jira_headerDivider" aria-hidden="true" />

      <div className="jira_contextGroup" data-dsh-jira-panel-context="" data-mode={context.mode}>
        <JiraTooltip
          content={context.displayName}
          side="bottom"
          className="jira_contextNameAnchor"
        >
          <span
            className={
              isPlaceholderNone
                ? 'jira_contextName jira_contextNameMuted'
                : 'jira_contextName'
            }
            data-dsh-jira-panel-context-name=""
          >
            {context.displayName}
          </span>
        </JiraTooltip>

        {hasBinding && (
          <JiraMultiSelect
            values={effectiveValues}
            options={dropdownOptions}
            placeholder={trigger.label}
            displayLabel={trigger.label}
            tooltip={trigger.tooltip ?? null}
            headerSummary={headerSummary}
            emptyText="暂无可选项目"
            ariaLabel="按项目 KEY 筛选"
            placement="bottom"
            dataAttr="data-dsh-jira-panel-context-key"
            anchorClassName="jira_contextKeyAnchor"
            className={
              trigger.isMuted
                ? 'jira_contextKeySelect jira_contextKeySelectMuted'
                : 'jira_contextKeySelect'
            }
            active={trigger.isFiltered}
            singleLocked={isSingleMode}
            allowClear={!isSingleMode}
            searchable={projectOptions.length > 8}
            onChange={(next) => {
              if (!isSingleMode) {
                onSelectedProjectKeysChange?.(next);
              }
            }}
          />
        )}

        {context.isJql && (
          <JiraTooltip content={context.jql} side="bottom">
            <span className="jira_badge jira_contextJqlBadge" data-dsh-jira-panel-context-jql="">
              JQL
            </span>
          </JiraTooltip>
        )}
      </div>

      <div className="jira_headerActions">
        <JiraTooltip content="修改绑定" side="bottom">
          <button
            type="button"
            className={bindingEditOpen ? 'jira_iconBtn jira_iconBtnActive' : 'jira_iconBtn'}
            aria-label="修改绑定"
            aria-expanded={bindingEditOpen}
            data-dsh-jira-panel-edit-binding=""
            onClick={onEditBinding}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M12 20h9M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4L16.5 3.5z"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </JiraTooltip>

        {externalLink && (
          <JiraTooltip content={externalLink.label} side="bottom">
            <a
              className="jira_iconBtn"
              href={externalLink.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={externalLink.label}
              data-dsh-jira-panel-open-jira=""
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path
                  d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M15 3h6v6M10 14L21 3"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </a>
          </JiraTooltip>
        )}

        <JiraTooltip content="设置" side="bottom">
          <button
            type="button"
            className="jira_iconBtn jira_settingsBtn"
            aria-label="设置"
            aria-expanded={settingsOpen}
            aria-controls={sheetId}
            data-dsh-jira-panel-gear=""
            onClick={onToggleSettings}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.38a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.7" />
            </svg>
          </button>
        </JiraTooltip>
      </div>
    </header>
  );
}

/** Hide Row 2 TabBar refresh icon when drilled into L2/L3/detail views that own their own refresh. */
export function shouldShowTabBarRefresh(subContext?: TabSubContext): boolean {
  if (!subContext) return true;
  return (
    subContext.level !== 'detail' &&
    subContext.level !== 'L2' &&
    subContext.level !== 'L3' &&
    !subContext.issueKey
  );
}

export interface PanelTabBarProps {
  activeTabId: PanelTabId;
  loading: boolean;
  filterToggle?: TabFilterToggleState | null;
  showRefresh?: boolean;
  onActivateTab: (tabId: PanelTabId) => void;
  onRefresh: () => void;
}

/** Row 2: independent view tab bar with optional filter toggle (left) and refresh icon (right). */
export function PanelTabBar(props: PanelTabBarProps) {
  const {
    activeTabId,
    loading,
    filterToggle = null,
    showRefresh = true,
    onActivateTab,
    onRefresh,
  } = props;
  const activeTab = PANEL_TABS.find((t) => t.id === activeTabId) ?? PANEL_TABS[0];

  const filterTip = filterToggle
    ? filterToggle.collapsed
      ? filterToggle.activeCount > 0
        ? `展开筛选（已选 ${filterToggle.activeCount} 项）`
        : '展开筛选'
      : '收起筛选'
    : '';

  return (
    <div className="jira_tabBar" data-dsh-jira-panel-tab-bar="">
      <div className="jira_tabStrip" role="tablist" aria-label="面板视图" data-dsh-jira-panel-tabs="">
        {PANEL_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={tab.id === activeTab.id}
            className={
              tab.id === activeTab.id ? 'jira_tabBtn jira_tabBtnActive' : 'jira_tabBtn'
            }
            data-dsh-jira-panel-tab={tab.id}
            onClick={() => onActivateTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {(filterToggle || showRefresh) && (
        <div className="jira_tabBarActions">
          {filterToggle && (
            <JiraTooltip content={filterTip} side="bottom">
              <button
                type="button"
                className={
                  !filterToggle.collapsed || filterToggle.activeCount > 0
                    ? 'jira_iconBtn jira_filterToggleBtn jira_iconBtnActive'
                    : 'jira_iconBtn jira_filterToggleBtn'
                }
                aria-label={filterTip}
                aria-expanded={!filterToggle.collapsed}
                data-dsh-jira-panel-filter-toggle=""
                onClick={filterToggle.onToggle}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M3 5h18l-7 8v5l-4 2v-7L3 5z"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinejoin="round"
                  />
                </svg>
                {filterToggle.collapsed && filterToggle.activeCount > 0 && (
                  <span className="jira_filterCountBadge" aria-hidden="true">
                    {filterToggle.activeCount}
                  </span>
                )}
              </button>
            </JiraTooltip>
          )}

          {showRefresh && (
            <JiraTooltip content={loading ? '正在刷新…' : `刷新${activeTab.label}`} side="bottom">
              <button
                type="button"
                className={
                  loading
                    ? 'jira_iconBtn jira_tabRefreshBtn jira_iconBtnBusy'
                    : 'jira_iconBtn jira_tabRefreshBtn'
                }
                aria-label="刷新"
                disabled={loading}
                data-dsh-jira-panel-refresh=""
                onClick={onRefresh}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  className={loading ? 'jira_spin' : undefined}
                  aria-hidden="true"
                >
                  <path
                    d="M21 12a9 9 0 1 1-2.64-6.36L21 8"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M21 3v5h-5"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </JiraTooltip>
          )}
        </div>
      )}
    </div>
  );
}
