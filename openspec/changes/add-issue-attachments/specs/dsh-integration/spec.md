## ADDED Requirements

### Requirement: 注册附件上传工具与对象数组参数映射及写后刷新
host SHALL 将 `@jira-bridge/core` 的全部 20 个工具（含 `jira_add_attachment`）连同 3 个 `jira_panel_*` 绑定工具（共 23 个）注册进 dsh 工具运行时并在卸载时逆序注销（C-04）；参数转换 `toDshParameters` MUST 按 `items.type` 保留对象数组参数结构以支持 `attachments`；`jira_add_attachment` 执行成功后 host MUST 递增刷新令牌，client 写监听 MUST 触发面板刷新（详情态同步重拉详情与附件清单，活动日志仍刻意忽略全局写刷新信号），面板 UI MUST 保持严格只读（C-14）。

#### Scenario: 注册 20 个核心工具与 3 个绑定工具并保留对象数组 Schema
- **WHEN** host 调用 `buildAllShellTools` 与 `registerJiraTools`
- **THEN** 注册恰好 23 个无重名工具（含 `jira_add_attachment`），且 `jira_add_attachment`、`jira_add_comment`、`jira_transition_issue` 的 `attachments` 参数映射为 `type: 'array'` 且 `items.type === 'object'`

#### Scenario: 执行 jira_add_attachment 成功后触发刷新令牌与面板监听
- **WHEN** AI 成功调用 `jira_add_attachment` 或带 `attachments` 的 `jira_add_comment`
- **THEN** host 递增 `refreshToken`，且 client `writeListener` 在武装态收到 `jira_add_attachment` 成功结果时立即触发面板刷新回调
