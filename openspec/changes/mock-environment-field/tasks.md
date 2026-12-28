# Tasks

## 1. 上游依赖与客户端规则对齐

- [ ] 1.1 待上游 `jira-bridge` 完成 `mock-environment-field` 并发布新版本 `@jira-bridge/core` 后，更新本仓 `package.json` 精确依赖版本与 `pnpm-lock.yaml`，验证 `pnpm check:contract` 通过（C-15）。
- [x] 1.2 在本仓客户端脱敏模块中对齐 `mockEnvironmentText` 规则（与 `add-send-issue-to-chat` 协同），并补充覆盖混合环境、URL/CJK 边界、含 `@` 密码、IPv4/IPv6、短串全屏蔽与 ReDoS 压测的单元测试。

## 2. 补充优化点（待用户补充）

- [ ] 2.1 待用户补充本变更需一并纳入的其他优化项后再拆解具体任务与验收标准。

## 3. 全量校验

- [x] 3.1 运行 `pnpm verify`（`typecheck && build && check:boundary && check:contract && test`）全部通过，并确认面板 UI 详情页仍展示 `environment` 原文。
