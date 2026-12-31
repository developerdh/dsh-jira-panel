# Tasks

## 1. Host 工具注册、参数映射与 Client 写监听

- [x] 1.1 更新 `src/tools/registerTools.ts`：将 `jira_issue_attachment` 加入 `CORE_WRITE_TOOL_NAMES` 并在 `action === 'list'` 时跳过 `bumpRefreshToken`，修复 `toDshParameters` 按 `items.type` 保留对象数组 Schema 并透传 `description`；在 `tests/routes-and-tools.test.ts` 验证 20+3=23 个工具注册、`attachments` 对象数组参数结构及 `add`/`delete` 递增与 `list` 不递增 `refreshToken`。
- [x] 1.2 更新 `src/client/panel/writeListener.ts` 将 `jira_issue_attachment` 加入 `REFRESH_TRIGGER_TOOLS`，在 `tests/client-logic.test.ts` 验证武装态 `jira_issue_attachment` 成功结果触发刷新回调。
- [x] 1.3 更新 `scripts/check-contract.mjs` 工具数校验为 20，并同步 `docs/features.md`、`docs/design.md`、`docs/reference-facts.md` 与 `AGENTS.md`（保持 21 条 `/jira/api/*` 路由与面板只读约束 C-14 一致）。
- [x] 1.4 运行 `pnpm verify` 确认 `typecheck`、`build`、`check:boundary`、`check:contract` 与全部单测全绿通过。
