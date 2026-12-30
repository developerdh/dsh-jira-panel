# dsh-integration Specification (Delta)

## ADDED Requirements

### Requirement: 暴露只读工作日志路由并联动 jira_add_worklog 自动刷新

宿主路由 SHALL 新增 `POST /jira/api/worklogs.list`（调用 `@jira-bridge/core` 的 `getWorklogs`）供面板只读拉取工作日志。客户端 `REFRESH_TRIGGER_TOOLS` 与宿主 `refreshToken` 写操作通知集合 SHALL 纳入 `jira_add_worklog`，在 AI 成功登记工作日志后立即触发当前可见面板刷新。

#### Scenario: AI 登记工作日志后自动刷新当前详情页
- **WHEN** 用户在面板中打开某 Issue 详情页，并在对话中通过 `jira_add_worklog` 成功登记工时
- **THEN** 面板自动刷新该 Issue 的 `timeTracking` 汇总与工作日志列表，无需手动点击刷新
