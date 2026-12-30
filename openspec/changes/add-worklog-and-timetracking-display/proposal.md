# Proposal: Issue 详情页展示时间跟踪与工作日志并联动 AI 登记刷新

## Why

伴随上游 `@jira-bridge/core` 新增时间跟踪（`Issue.timeTracking`）与工作日志读写能力（`jira_get_worklogs` / `jira_add_worklog`），`dsh-jira-panel` 需要在 Issue 详情页同步提供只读展示，并在 AI 通过 `jira_add_worklog` 登记工作日志后自动刷新当前详情，确保面板始终与 Jira 实际工时一致。

## What Changes

- **面板路由与客户端 API (`src/routes.ts` / `src/client/api.ts`)**：新增只读路由 `worklogs.list`（透传至 `core.getWorklogs`），扩展客户端 `IssueDto.timeTracking`，新增 `WorklogDto` 与 `fetchWorklogs`。
- **Issue 详情页只读展示 (`src/client/panel/issueDetailView.tsx` / `issuesTab.tsx` / `releasesTab.tsx` / `jira.module.css`)**：
  - 面板保持纯展示定位（不增加登记工作日志弹窗或写表单，写操作统一由 AI 工具 `jira_add_worklog` 承担）；
  - 在「基本信息」下方新增「时间跟踪」区块（仅当 `issue.timeTracking` 存在有效工时数据时展示，包含预估 / 已登记 / 剩余及轻量进度条）；
  - 在「评论」上方新增「工作日志」折叠区，**默认折叠**；有记录时在标题摘要显示条数与累计已耗时（如 `3 条 · 共 1d 4h`），无记录时展开显示「暂无工作日志」；每条记录展示登记人、耗时徽章、开始时间及工作说明（复用 Wiki 安全渲染）。
- **AI 写操作自动刷新联动 (`src/client/panel/writeListener.ts` / `src/index.ts`)**：将 `jira_add_worklog` 加入 `REFRESH_TRIGGER_TOOLS` 与宿主 `refreshToken` 写工具集合，AI 登记工作日志成功后立即触发当前详情页刷新。

## Capabilities

### Modified Capabilities

- `panel-issues`: Issue 详情页新增「时间跟踪」汇总展示区与「工作日志」默认折叠区（位于评论上方、无记录显示「暂无工作日志」、与评论并行拉取且失败降级）。
- `dsh-integration`: 扩展宿主只读路由 `worklogs.list` 与 AI 写工具自动刷新白名单（纳入 `jira_add_worklog`）。

## Impact

- **上游依赖**：依赖 `jira-bridge` 完成 `add-worklog-and-timetracking` 变更并升级 `@jira-bridge/core` 版本。
- **受影响文件**：
  - `src/routes.ts`
  - `src/index.ts`
  - `src/client/api.ts`
  - `src/client/panel/writeListener.ts`
  - `src/client/panel/issueDetailView.tsx`
  - `src/client/panel/issuesTab.tsx`
  - `src/client/panel/releasesTab.tsx`
  - `src/client/jira.module.css`
  - `tests/` 对应单元测试
  - `package.json`、`README.md`、`CHANGELOG.md`
- **明确不在范围内**：不在面板 UI 中提供登记/编辑/删除工作日志的交互表单。
