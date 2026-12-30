# Design: 客户端对齐 `environment` Mock 脱敏

## Context

- 遵循单向依赖约束 `dsh-jira-panel → @jira-bridge/core`（C-01）：客户端模块不能直接 import `@jira-bridge/core`。
- 核心规则与破坏性用例以 `jira-bridge` 的 `mock-environment-field` 变更及 `docs/core-contract.md` 为权威事实源。

## Decisions

1. **AI 工具出口**：由 `@jira-bridge/core` 的 `redactToolValue` 统一承担 `environment` Mock 脱敏，host 层无需重复实现；仅待上游发布后按 C-15 同步精确依赖版本。
2. **客户端「添加到会话」引用块**：在 `src/client/redact.ts` 移植同一套 `mockEnvironmentText` 规则（全角归一化保留中文括号、高置信度密钥全屏蔽、URL CJK/逗号边界、IPv4/IPv6/域名/账密/标签/兜底 token 打码、占位符防二次打码、线性正则），`issuePrompt.ts` 详情态 `environment` 调用并计入脱敏处数。
3. **UI 原文展示不变**：`IssueDetailView` 继续按原有白名单渲染原始 `environment` 文本，方便人工排查复现。
