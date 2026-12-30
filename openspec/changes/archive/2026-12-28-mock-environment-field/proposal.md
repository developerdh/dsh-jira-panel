# Change Proposal: 客户端对齐 `environment` 字段结构化 Mock 脱敏

## Why

企业 Jira 的 `environment` 字段常自由填写内网地址、域名、IP/端口与裸账密。上游 `@jira-bridge/core` 已对 AI 工具出口引入结构化 Mock 脱敏，面板「添加到当前会话」引用块需采用同一口径，避免敏感信息经会话上下文进入 AI；面板 UI 只读详情页仍展示原文以便人工排查。

## What Changes

- 在客户端零依赖脱敏模块新增 `mockEnvironmentText`，与 `@jira-bridge/core` 规则对齐：高置信度密钥全屏蔽为 `[REDACTED:...]`；URL/域名/IPv4/IPv6/端口/邮箱/账密对/非白名单英文或混合串及 `>= 6` 位纯数字串按 `***` 或 `首***尾` 打码；安全环境词白名单与短版本号原样保留；正则线性无回溯。
- 「添加到当前会话」详情态引用块的 `environment` 改用 `mockEnvironmentText`，并计入脱敏处数。
- 面板 UI 只读详情页保持展示 Jira 原始 `environment` 文本。

## Capabilities

### Modified Capabilities
- `panel-issues`：明确 AI 出口的 `environment` 字段脱敏规则与面板 UI 原文展示保持分离。

## Impact

- `src/client/redact.ts`、`src/client/panel/issuePrompt.ts`、`tests/mock-environment-field.test.ts`。
