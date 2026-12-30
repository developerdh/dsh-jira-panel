# Tasks

## 1. 客户端规则对齐与测试

- [x] 1.1 在 `src/client/redact.ts` 新增与 `@jira-bridge/core` 对齐的 `mockEnvironmentText`，在 `src/client/panel/issuePrompt.ts` 详情态 `environment` 中应用并计入脱敏处数。
- [x] 1.2 新增 `tests/mock-environment-field.test.ts`，覆盖混合环境、URL/CJK 边界、含 `@` 密码、IPv4/IPv6、全角与空格拆分绕过、短串全屏蔽、高置信度密钥及 ReDoS 压测。

## 2. 全量校验

- [x] 2.1 运行 `pnpm verify`（`typecheck && build && check:boundary && check:contract && test`）全部通过，并确认面板 UI 详情页仍展示 `environment` 原文。
