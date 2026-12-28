# Change Proposal: 同步接入 `environment` 字段 Mock 脱敏（待补充其他优化点）

## Why

与上游 `jira-bridge` 的 `mock-environment-field` 变更配套：对送往 AI 出口的 Jira `environment` 字段（工具返回与「添加到会话」引用块）统一执行结构化 Mock 脱敏（URL/域名/IPv4/IPv6/端口/账密/非白名单英文与特殊字符串按 `首***尾` 打码，`< 5` 位全屏蔽，高置信度密钥全屏蔽），同时不影响面板 UI 侧的原始展示。

> **状态说明**：本变更当前为先行立项的规划占位，后续将按需要继续补充 `dsh-jira-panel` 的其他优化点后再统一进入设计与实施。

## What Changes

- 升级 `@jira-bridge/core` 精确依赖至包含 `mockEnvironmentText` 的目标版本（待上游发布后锁定），自动覆盖 host 注册的 17 个 AI 工具出口。
- 在 `dsh-jira-panel` 客户端脱敏模块（配合 `add-send-issue-to-chat`）同步对齐 `environment` 字段 Mock 规则，保证「添加到会话」精炼引用块中的 `environment` 与 AI 工具出口口径一致。
- 面板 UI 只读详情页保持展示 Jira 原始 `environment` 文本，不做 Mock 处理。
- *（待补充：后续新增的其他优化项）*

## Capabilities

### Modified Capabilities
- `panel-issues`：明确 AI 出口的 `environment` 字段脱敏规则与面板 UI 原文展示保持分离。

## Impact

- **`dsh-jira-panel`**：待上游 `jira-bridge` 完成 `mock-environment-field` 并补充完本仓其他优化需求后，再细化 `design.md` 与 `tasks.md` 并推进实现。
