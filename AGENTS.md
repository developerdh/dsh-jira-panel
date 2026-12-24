# dsh-jira-panel 项目规则

## 项目边界

- 本仓是 dsh 插件壳，仅依赖 `@jira-bridge/core`，不反向提供 core 所需能力（D-05、D-06）。
- 工作区绑定、配置页、面板 UI 与 AI 绑定工具均属本壳；core 不感知工作区（D-18、D-19）。
- 设计文档统一在 `jira-bridge` 仓 `docs/`，本仓只保留 `README.md` 索引页，不复制正文（D-24）。

## 跨仓引用规则

- 引用共享设计一律使用决策编号 `D-xx`，格式：`仓库 + D-xx + 所依赖的 @jira-bridge/core 版本`，不硬编码 core 仓文档文件路径。
- 决策台账随 `@jira-bridge/core` 包附带（`docs/shared/02-decisions.md`），按所依赖包版本核对锚点。
- 跨仓锚点校验在 CI 中**只输出警告提醒，不使构建失败**（exit 0）。
- core 仓已发布文档路径不做静默重命名；如需迁移应有显式记录。

## 硬约束

- 未绑定工作区不查询、不展示 Issue 记录（C-05）。
- 配置页与面板内绑定入口共用同一读写函数（C-10）。
- 插件 ID / 槽位 key / 快捷键与已装插件隔离（C-11）。
- 其余约束见 `jira-bridge/docs/shared/07-config-and-constraints.md` 对应版本的约束表。
