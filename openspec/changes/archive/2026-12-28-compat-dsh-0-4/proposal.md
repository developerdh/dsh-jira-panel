# Proposal

## Why

DeepSeek Harness（DSH）发布 `0.4.0-rc.1` 后，`dsh-jira-panel@0.1.1` 因未声明 `engines.dsh` 且 `@deepseek-ai/dsh-*` `peerDependencies` 仅覆盖 `^0.2.0-rc.2 || ^0.3.0-rc.1`，在启动阶段被宿主兼容性门禁直接拦截无法加载。同时，DSH `0.4.0-rc.1` 引入多目录工作区模型（工作区存储域升至 v3，移除 `Workspace.path` 改为环境主目录，成员归属不再依赖会话目录），需要同步调整工作区解析优先级与显示名回退逻辑，以在单个版本中同时稳定兼容 DSH `0.2.x`、`0.3.x` 与 `0.4.x`。

## What Changes

- 插件包元数据 SHALL 声明 `engines.dsh` 与最小必需 `@deepseek-ai/dsh-*` `peerDependencies`，范围统一为 `^0.2.0-rc.2 || ^0.3.0-rc.1 || ^0.4.0-rc.1`，使插件可在 DSH `0.2.0-rc.2`、`0.3.x` 与 `0.4.x` 上通过宿主兼容检查并正常启动。
- 移除未使用的 `@deepseek-ai/dsh-llm` peer 依赖声明、打包 external 项，以及宿主入口未使用的 `'agents'` 服务注入，缩减不必要的宿主兼容校验面与启动依赖。
- 调整工作区解析与显示名契约：当前工作区解析 SHALL 优先按工作区会话归属索引（`sessionIds`）匹配工作区标识，未命中时再回退至会话工作目录解析；工作区显示名 SHALL 优先取工作区名称（`title` / `name`），仅在两者均缺失时回退取目录末段名（0.4+ 多目录工作区取默认环境主目录，0.2/0.3 旧版取工作区路径），仍无法获取时回退工作区标识（不违反 C-02，core 仍不感知工作区）。
- 保留客户端 `remote.credentials` 既有 `.` 分隔符注入写法以兼顾 `0.2.x` / `0.3.x` 兼容，并将未来放弃旧版兼容时迁移至 `:` 分隔符的事项记入参考基线文档。
- 同步更新宿主实测事实基线与环境说明文档中的版本范围与多目录工作区兼容约定。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `dsh-integration`: 新增宿主版本兼容与最小依赖声明要求（`engines.dsh` 与最小必需 `peerDependencies` 覆盖 `0.2.0-rc.2` / `0.3.x` / `0.4.x`，不声明或注入未使用的宿主包与服务）。
- `workspace-binding`: 修改「当前工作区解析」要求，由目录优先改为会话归属工作区优先、目录解析兜底，并明确工作区名称优先、多目录主目录末段名兜底的显示名解析规则。

## Impact

- 包与构建配置：`package.json`、`tsup.config.ts`
- 宿主源码：`src/index.ts`、`src/host/workspace.ts`
- 单元测试：`tests/config-and-store.test.ts`（或工作区解析专项测试）
- 项目文档：`docs/environment.md`、`docs/reference-facts.md`、`README.md`、`CHANGELOG.md`
- 不涉及 `@jira-bridge/core` 改动，不破坏 C-01~C-15 硬约束，不改变 `/jira/api` 路由契约、20 个工具注册清单或面板只读约束。
