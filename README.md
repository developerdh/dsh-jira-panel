# dsh-jira-panel

dsh 插件壳，仅依赖 `@jira-bridge/core`。提供按工作区绑定展示 Issue 的侧边栏面板与配置界面，工作区绑定概念只属于本壳。

## 目录

- `docs/design.md`：本壳实现设计与接口契约
- `docs/environment.md`：环境前置、验证入口、依赖 core 的联调方式
- `openspec/`：能力契约与任务清单（未归档在 `openspec/changes/`，已归档在 `openspec/specs/`）
- `AGENTS.md`：跨仓引用规则与硬约束

## 设计基线依赖

跨仓权威基线见 `jira-bridge/docs/shared/`，本页只声明依赖的决策编号，随所依赖的 `@jira-bridge/core` 版本对齐：

`D-01`、`D-02`、`D-05`、`D-06`、`D-08`、`D-09`、`D-10`、`D-11`、`D-16`、`D-17`、`D-18`、`D-19`、`D-20`、`D-21`、`D-22`、`D-23`、`D-24`、`D-25`

- 决策台账：`jira-bridge/docs/shared/02-decisions.md`
- 总体架构：`jira-bridge/docs/shared/architecture.html`、`03-architecture.md`
- 配置与约束：`jira-bridge/docs/shared/07-config-and-constraints.md`
