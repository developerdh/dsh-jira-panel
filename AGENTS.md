# dsh-jira-panel 项目规则

## 项目边界

- 本仓是 dsh 插件壳，仅依赖 `@jira-bridge/core`；不形成对 core 的反向包依赖，但实现并注入 core 定义的 `CredentialsProvider`、`ConfigStore`、`Logger` port（D-05、D-06、D-29）。
- 工作区绑定、配置页、面板 UI 与 AI 绑定工具均属本壳；core 不感知工作区（D-18、D-44）。
- 本仓实现设计见 `docs/design.md`，环境前置与联调见 `docs/environment.md`；不复制跨仓权威基线正文（D-25）。

## 跨仓引用规则

- 引用共享设计一律使用 `D-xx` 锚点，不硬编码其它仓文档文件路径；契约版本以本仓 `package.json` 精确依赖的 `@jira-bridge/core` 版本为准（D-60）。
- 契约文件、决策台账与约束表三份随 `@jira-bridge/core` 包同版本发布，按所依赖包版本核对（D-27、D-60）。
- 契约版本与 `D-xx` 锚点校验在 CI 中**只输出警告提醒，不使构建失败**（exit 0，C-15）；依赖方向检查为硬约束（C-01）。

## 硬约束

- 未绑定工作区不查询、不展示 Issue 记录（C-05）。
- 配置页与面板内绑定入口共用同一读写函数，绑定唯一经 `bindings.update` 按 `workspaceId` 合并，`settings.update` 不含 `workspaceBindings`（C-10、D-47、D-55）。
- 插件 ID / 槽位 key / 快捷键与已装插件隔离（C-11、D-46）。
- 面板只读 + 跳转链接，写操作由 AI 经 core 工具完成；附件与 wiki 附件语法均为完整链接文本（C-14、D-38、D-43、D-58）。
- host 将 core 14 工具注册进 dsh 工具运行时（C-04、D-28）。
- 其余约束以所依赖 `@jira-bridge/core` 版本随包附带的决策台账与约束表为准。
