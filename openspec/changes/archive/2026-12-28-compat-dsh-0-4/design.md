# Design

## Context

详见 `proposal.md` 中的背景说明。当前插件在 `0.1.1` 版本仅面向 DSH `0.2.0-rc.2` 与 `0.3.x` 声明了 `peerDependencies`，未声明 `engines.dsh`，且工作区解析以单目录路径匹配为主导。本设计聚焦如何在单一发布版本中同时兼容 DSH `0.2.0-rc.2`、`0.3.x` 与 `0.4.x`，同时严格遵守 C-01~C-15（尤其是 C-01 单向依赖 core、C-02 工作区仅属壳层、C-04 工具注册清理、C-05 未绑定不查询、C-10 路由与绑定写串行、C-14 面板只读）。

## Goals / Non-Goals

**Goals:**
- 通过方案 B 的显式版本范围（`^0.2.0-rc.2 || ^0.3.0-rc.1 || ^0.4.0-rc.1`）在 `engines.dsh` 与 `peerDependencies` 中建立精确、可预期的兼容边界。
- 使工作区解析与显示名提取天然面向「工作区身份」而非「单个目录路径」，同时兼容 0.2/0.3 单目录数据结构与 0.4+ 多目录环境模型。
- 清理未使用的宿主依赖声明与服务注入，降低后续 DSH 演进带来的被动破坏面。
- 明确记录延后迁移项，确保后续放弃旧版兼容时有据可依。

**Non-Goals:**
- 不在本次变更中把版本范围放宽到 `0.5.0` 或 `<1.0.0`（遵循方案 B，待 0.5.x 发布后再独立评估）。
- 不修改客户端 `inject` 中的 `'remote.credentials'` 为 `'remote:credentials'`（避免破坏 0.2/0.3 旧版 Cordis）。
- 不修改 `@deepseek-ai/dsh-client-ui-slots` 的纯类型导入路径为 `/client` 子路径（避免破坏 0.2.0-rc.2 类型检查）。
- 不改动 `@jira-bridge/core`、`/jira/api` 路由清单、20 个工具定义或面板只读 UI 契约。

## Decisions

### 1. 版本兼容范围采用方案 B 并补充 `engines.dsh`
- **选择**：在 `package.json` 新增 `engines.dsh: "^0.2.0-rc.2 || ^0.3.0-rc.1 || ^0.4.0-rc.1"`，并将 6 个实际使用的 `@deepseek-ai/dsh-*` `peerDependencies` 同步更新为同一范围。
- **理由**：DSH 的 `evaluatePluginCompatibility()` 优先校验 `engines.dsh`，缺席时才回退逐项检查 `@deepseek-ai/dsh-*` peer。两者保持一致既符合 DSH 官方推荐的宿主契约，也能保证 `pnpm`/`npm` 依赖解析与宿主运行时门禁语义统一。相比方案 A（`<1.0.0`），方案 B 不会对尚未发布、可能含破坏性变更的 `0.5.0+` 做出无声兼容承诺。

### 2. 清理未使用的 `@deepseek-ai/dsh-llm` 与 `'agents'` 注入
- **选择**：从 `package.json` `peerDependencies` 与 `tsup.config.ts` `peerExternal` 中删除 `@deepseek-ai/dsh-llm`；从 `src/index.ts` 的 `inject` 数组中删除 `'agents'`。
- **理由**：经全仓静态检索，源码中无任何对 `@deepseek-ai/dsh-llm` 或 `ctx.agents` 的引用。DSH `0.4.0` 对 `Agent` 与 `dsh-llm` 均有较大重构，保留无用声明与注入只会扩大不兼容风险。

### 3. 工作区解析改为「会话归属优先，目录解析兜底」，显示名「工作区名优先，主目录兜底」
- **选择**：
  - `resolveWorkspaceForSession()` 先遍历 `workspaceRegistry.list()` 查找 `ws.sessionIds?.includes(id)`；仅当未命中或 `list()` 不可用时，再回退读取 `session.cwd ?? session.header?.cwd` 并调用 `workspaceRegistry.resolveByPath(cwd)`。
  - `extractWorkspaceDisplayName()` 按 `entry.title` → `entry.name` → `entry.path`（0.2/0.3 旧版）→ `workspaceRegistry.environments?.mainDirectory?.(entry.defaultEnvironmentId)`（0.4+ 多目录主目录）顺序提取，仍为空则回退 `workspaceId`。
- **理由**：本插件绑定的是「工作区」而非具体本地目录。DSH 0.4.0-rc.1 中工作区可关联多个目录，编辑工作区对话框始终维护工作区名称与主目录标记，且工作区成员归属不再由会话目录决定。将 `sessionIds` 提升为第一优先级可在 0.4+ 多目录/共享目录场景下精确定位工作区，同时保留 `cwd` 兜底以兼容旧版或尚未投影到 `sessionIds` 的会话。
- **备选方案（已放弃）**：继续以 `resolveByPath(cwd)` 为第一优先级——当两个工作区包含同一目录时，会误命中注册表顺序中靠前的工作区。

### 4. Cordis 关联服务键名分隔符（`.` → `:`）延后迁移策略
- **选择**：`src/client/index.tsx` 保持 `inject` 中的 `'remote.credentials'` 不变，并在 `docs/reference-facts.md` 中显式记录为「放弃 DSH `0.2/0.3` 兼容后的待办迁移项」。
- **理由**：DSH `0.4.0-rc.1` 明确保持对 `.` 历史写法的兼容；若现在改为 `:`，会导致 `0.2.x` / `0.3.x` 旧版无法解析依赖而启动阻塞。

## Risks / Trade-offs

- **[Risk] DSH 0.4.0-rc.1 插件管理页改为双栏导航布局，可能影响 `SettingsCard` 排版或滚动** → Mitigation：在实现任务的真机验收环节覆盖 `plugins.bundle.config` 与 `plugins.row.config` 两个入口的实机目视检查，必要时再做样式微调。
- **[Risk] DSH 0.4.0-rc.1 中 `ToolRunContext.agent?.id` 或 `workspaceRegistry.environments.mainDirectory` 实际字段签名与文档存在细微偏差** → Mitigation：宿主侧对 `environments?.mainDirectory` 做全链路可选链与 `try/catch` 防御，且在真机验收中实测 `jira_panel_bind` / `jira_panel_get_binding` 与多目录工作区名称解析，实测结果回写 `docs/reference-facts.md`。
- **[Risk] 方案 B 在 DSH 升级至 `0.5.0-rc.1` 时会再次触发兼容门禁** → Mitigation：属于有意设计的安全边界，届时结合 `0.5.0` 升级指南与延后的 `:` 分隔符迁移一并评估发版。
