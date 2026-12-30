## 1. 宿主路由、写监听与客户端 API

- [ ] 1.1 同步依赖新版 `@jira-bridge/core`（含 `timeTracking` 与 `getWorklogs` / `jira_add_worklog`，待发布/本地 link `0.1.2`）
- [x] 1.2 在 `src/routes.ts` 新增 `issue.worklog.list` 路由并在 `src/tools/registerTools.ts` 将 `jira_add_worklog` 纳入写操作 `refreshToken` 递增集合
- [x] 1.3 在 `src/client/api.ts` 扩展 `IssueDto.timeTracking`、新增 `TimeTrackingDto` / `WorklogDto` 与 `fetchWorklogs`；在 `src/client/panel/writeListener.ts` 将 `jira_add_worklog` 加入 `REFRESH_TRIGGER_TOOLS`

## 2. Issue 详情页展示与样式

- [x] 2.1 更新 `src/client/panel/issueListView.tsx` 与 `src/client/panel/activityTab.tsx`：加载详情时并行拉取 `fetchWorklogs`（单接口失败静默降级为 `[]`）并透传给 `IssueDetailView`
- [x] 2.2 更新 `src/client/panel/issueDetailView.tsx` 与 `src/client/jira.module.css`：在「基本信息」下方新增「时间跟踪」区块（有数据时展示数值与进度条）；在「评论」上方新增默认折叠的「工作日志」区块（无记录提示「无工作日志」/ 展开显示「暂无工作日志」，有记录逐条渲染登记人、耗时、开始时间与 Wiki 安全说明）

## 3. 测试、文档与构建验证

- [x] 3.1 补充单元测试覆盖：`issue.worklog.list` 路由、`writeListener` 识别 `jira_add_worklog`、以及详情页时间跟踪进度计算与工作日志渲染逻辑
- [ ] 3.2 更新 `README.md`、`CHANGELOG.md` 与 `package.json` 描述，运行 `tsc`、构建（`tsup` + `build-client.mjs`）、`check-boundary.mjs`、`check-contract.mjs` 与单元测试验证通过（构建与脚本校验已运行；本地待运行 `pnpm test`）
