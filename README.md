# dsh-jira-panel

deepseek-harness（dsh）Jira 只读侧边栏面板插件：按工作区绑定展示 Issue 列表（默认每页 30 条，面板内可调页大小与翻页）与只读详情（wiki 安全渲染、扩展与自定义字段区、附件与 Jira 页面跳转链接），提供连接与工作区绑定配置界面，并把 `@jira-bridge/core` 的 14 个 Jira 工具注册进 dsh 对话，由 AI 经工具完成评论、流转与指派。

## 目录

- `docs/design.md`：本壳实现设计与接口契约
- `docs/environment.md`：环境前置、验证入口、依赖 core 的联调方式
- `openspec/`：能力规格与任务清单（未归档在 `openspec/changes/`，已归档在 `openspec/specs/`）
- `AGENTS.md`：跨仓引用规则与硬约束

## 契约与约束依赖

跨仓版本以本仓 `package.json` 精确依赖的 `@jira-bridge/core` 版本为唯一锚点；随 `@jira-bridge/core` 同版本核对 `core-contract.md`（对外契约）与 `07-config-and-constraints.md`（`C-01`~`C-15` 硬约束）两份规范文件，不复制正文（C-15）。
