# Design

## Context

参见 `proposal.md`。本变更遵循 `dsh-jira-panel` 单向依赖边界（C-01、C-02、C-04、C-14、C-15），不新增 `/jira/api/*` 路由，也不在面板 UI 引入写操作入口。

## Goals / Non-Goals

**Goals:**
- 将 `jira_issue_attachment` 接入 host 写工具刷新令牌（`CORE_WRITE_TOOL_NAMES`，并对 `action === 'list'` 跳过递增）与 client 实时写监听（`REFRESH_TRIGGER_TOOLS`）。
- 修复 `toDshParameters` 对 `type: 'array'` 硬编码 `items: { type: 'string' }` 的限制，使对象数组参数（`attachments`）与字符串数组参数（`fields`、`types`）均可正确映射。
- 同步 `scripts/check-contract.mjs`、单测与文档中的 20+3=23 工具契约。

**Non-Goals:**
- 不改动 21 条 `/jira/api/*` 路由准入与分组。
- 不向 `package.json` 或 `pnpm-lock.yaml` 提交本地路径依赖（本地联调仅替换 `node_modules/@jira-bridge/core` 产物）。

## Decisions

1. **对象数组参数映射**：在 `toDshParameters` 中读取 `propSchema.items.type`，若为 `'object'` 则生成 `{ type: 'array', items: { type: 'object', additionalProperties: true } }`，否则保持对应原始类型（缺省 `'string'`），并透传 `description`。
2. **写后刷新一致性与只读区分**：`jira_issue_attachment` 复用既有 `store.bumpRefreshToken()` 与 `writeListener` 通道，在 `action` 为 `'add'`（含省略默认）或 `'delete'` 时递增刷新令牌，而在 `action === 'list'` 只读查询时跳过递增；在详情页查看 Issue 时能立即刷新附件清单，同时不破坏活动日志忽略全局写刷新信号的隔离策略。
