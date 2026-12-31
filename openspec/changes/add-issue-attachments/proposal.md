# Proposal

## Why

`@jira-bridge/core` 新增了统一附件管理工具 `jira_issue_attachment`（支持 `action: 'add' | 'list' | 'delete'`，默认 `'add'`）并为 `jira_add_comment`、`jira_transition_issue` 扩展了对象数组形态的可选 `attachments` 参数；`dsh-jira-panel` 需要同步注册全部 20 个 core 工具、修复宿主参数转换中数组元素类型硬编码为 `string` 的问题，并在附件变更操作（`add`/`delete`）成功后触发面板即时刷新（`list` 跳过刷新令牌递增）。

## What Changes

- `dsh-jira-panel` host 工具注册（`src/tools/registerTools.ts`）SHALL 全量注册 `@jira-bridge/core` 的 20 个核心工具与 3 个工作区绑定工具（共 23 个，C-04），将 `jira_issue_attachment` 纳入写刷新判断并在非 `action: 'list'` 时递增刷新令牌。
- `toDshParameters` 参数转换 SHALL 根据 JSON Schema 的 `items.type` 保留对象数组结构（`items: { type: 'object', additionalProperties: true }`），确保 `jira_issue_attachment`、`jira_add_comment` 与 `jira_transition_issue` 的 `attachments` 参数可被 dsh 工具运行时正常校验与透传。
- 面板写监听（`src/client/panel/writeListener.ts`）SHALL 将 `jira_issue_attachment` 加入 `REFRESH_TRIGGER_TOOLS`，附件变更成功后即时刷新右侧面板（含详情页附件清单）；面板本身 MUST 继续保持严格只读（C-14），21 条 `/jira/api/*` 路由契约保持不变。

## Capabilities

### New Capabilities

### Modified Capabilities
- `dsh-integration`: 扩展工具注册与写刷新监听覆盖 `jira_issue_attachment`（20 core + 3 binding 共 23 个工具，`list` 不递增刷新令牌）并正确映射对象数组参数 Schema。

## Impact

- Host 与 Client：`src/tools/registerTools.ts`、`src/client/panel/writeListener.ts`、`scripts/check-contract.mjs`。
- 测试与文档：`tests/routes-and-tools.test.ts`、`tests/client-logic.test.ts`、`docs/features.md`、`docs/design.md`、`docs/reference-facts.md`、`AGENTS.md`。
