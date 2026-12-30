# Design: Issue 详情页时间跟踪与工作日志只读展示

## Context

`dsh-jira-panel` 坚持「面板纯只读浏览、写操作由 AI 工具完成并自动刷新面板」的架构原则。Issue 详情页目前由 `IssueDetailView` 统一承接（同时被 `IssuesTab` 和 `ReleasesTab` 复用），各内容块通过 `DetailFoldSection` 纵向排布：

1. 基本信息（默认展开）
2. 描述（默认展开）
3. 扩展与自定义字段（有数据时默认展开）
4. 附件（有数据时默认展开）
5. 评论（默认展开）

本次在其间加入「时间跟踪」与「工作日志」，且不破坏现有布局紧凑度与零写操作边界。

## Goals / Non-Goals

**Goals:**
- 在「基本信息」下方展示结构化「时间跟踪」（有有效工时数据时显示），直观呈现预估、已登记、剩余估算及完成占比进度条。
- 在「评论」上方展示「工作日志」折叠区，默认折叠，无记录时摘要显示 `0 条`（展开显示「暂无工作日志」），有记录时摘要显示条数与累计已耗时。
- 工作日志与详情/评论并行拉取；单接口失败（如 Jira 站点关闭时间跟踪或无权限）时优雅降级为空，不阻塞 Issue 详情与评论展示。
- AI 调用 `jira_add_worklog` 成功后，当前打开的 Issue 详情自动刷新工时汇总与工作日志列表。

**Non-Goals:**
- 不在面板内提供登记、编辑或删除工作日志的弹窗/表单。
- 不改变 `SendToChatButton` 的现有上下文注入契约（除非后续单独需要）。

## Decisions

### 1. 宿主路由与并行数据加载

- `src/routes.ts` 新增 `case 'worklogs.list'`：校验 `key`，调用 `core.getWorklogs(key, ctx, connection)`，返回 `{ items: Worklog[] }`（与 `comments.list` 对齐）。
- `src/client/api.ts`：
  - `IssueDto` 新增可选 `timeTracking?: TimeTrackingDto`；
  - 新增 `WorklogDto` 与 `fetchWorklogs(key, connection?, signal?)`。
- 在 `IssuesTab` 与 `ReleasesTab` 拉取 Issue 详情时，将 `fetchWorklogs` 与 `fetchIssueDetail`、`fetchComments` 一起并行发起，使用 `Promise.allSettled`（或独立 `.catch(() => [])`），确保工作日志接口报错不影响详情主体与评论渲染。

### 2. 详情页布局与视觉规范（`issueDetailView.tsx` & `jira.module.css`）

- **「时间跟踪」区块**（位于「基本信息」正下方、「描述」上方）：
  - 仅当 `issue.timeTracking` 存在至少一项非空字段（`originalEstimate` / `timeSpent` / `remainingEstimate`）时渲染；
  - 使用 `DetailFoldSection`（`title="时间跟踪"`，`defaultOpen`，摘要如 `已登记 4h / 剩余 1d`）；
  - 内容区展示紧凑的 3 项指标（原始估算、已登记、剩余估算）与一条轻量水平进度条（当 `timeSpentSeconds` 与 `remainingEstimateSeconds` 之和 > 0 时，占比按 `spent / (spent + remaining)` 计算；若仅存在 `originalEstimateSeconds` 则按 `min(100%, spent / original)` 计算）。
- **「工作日志」折叠区**（位于「附件」下方、「评论」上方）：
  - 始终渲染 `DetailFoldSection`（`title="工作日志"`，`defaultOpen={false}`，`dataAttr="data-dsh-jira-panel-worklogs"`）；
  - 折叠栏摘要：无记录时显示 `无工作日志`；有记录时显示 `${worklogs.length} 条`（若 `issue.timeTracking?.timeSpent` 存在则拼为 `${worklogs.length} 条 · 共 ${issue.timeTracking.timeSpent}`）；
  - 展开内容：无记录时显示 `<div className="jira_muted">暂无工作日志</div>`；有记录时按条渲染（复用评论卡片风格）：登记人、耗时徽章（`jira_badge`）、开始时间（`formatDateTime(wl.started)`），以及可选工作说明（经 `renderJiraWikiToSafeHtml` 安全渲染）。

### 3. AI 写工具自动刷新联动

- `src/client/panel/writeListener.ts`：在 `REFRESH_TRIGGER_TOOLS` 集合中加入 `'jira_add_worklog'`。
- `src/index.ts`：在宿主侧写工具拦截/通知集合中加入 `'jira_add_worklog'`，确保即使在 `uiConversation.events` 不可用走 `refreshToken` 降级轮询时，也能自动触发详情刷新。

## Risks / Trade-offs

- **旧版 `@jira-bridge/core` 兼容**：实现阶段需先完成 `jira-bridge` 的 `add-worklog-and-timetracking` 并升级本地/发布版本后再同步联调 `dsh-jira-panel`，避免 `tsc` 类型缺失。
- **双处详情承载点同步**：`IssuesTab` 与 `ReleasesTab` 都会打开 `IssueDetailView`，两处均需同步接入 `worklogs` 加载与传递，避免从「发布版本」钻取进详情页时缺失工作日志。
