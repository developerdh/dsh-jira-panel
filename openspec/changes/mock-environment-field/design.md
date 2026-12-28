# Design: 同步接入 `environment` Mock 脱敏（待补充其他优化点）

## Context

- 遵循单向依赖约束 `dsh-jira-panel → @jira-bridge/core`（C-01）：客户端模块不能直接 import `@jira-bridge/core`。
- 核心规则与 20 组破坏性用例以 `jira-bridge` 的 `mock-environment-field` 变更及 `docs/core-contract.md` 为权威事实源。

## Decisions

1. **AI 工具出口**：通过升级 `@jira-bridge/core` 精确版本自动获得 `redactToolValue` 内的 `environment` Mock 能力，host 层无需重复实现。
2. **客户端「添加到会话」引用块**：在客户端零依赖脱敏模块中对齐同一套 `mockEnvironmentText` 规则（无回溯域名正则、URL CJK/逗号边界、`lastIndexOf('@')`、固定 `***` + `< 5` 全屏蔽），避免与核心库口径漂移。
3. **UI 原文展示不变**：`IssueDetailView` 继续按原有白名单渲染原始 `environment` 文本，方便人工排查复现。

*（待补充：随后续新增优化点一并完善。）*
