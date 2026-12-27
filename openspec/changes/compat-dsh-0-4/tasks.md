# Tasks

## 1. 宿主版本声明与最小依赖清理

- [x] 1.1 在 `package.json` 新增 `engines.dsh: "^0.2.0-rc.2 || ^0.3.0-rc.1 || ^0.4.0-rc.1"`，将实际使用的 6 个 `@deepseek-ai/dsh-*` `peerDependencies`（`dsh-client-ui-slots`、`dsh-credentials`、`dsh-host-webserver`、`dsh-session`、`dsh-tools`、`dsh-util-values`）统一更新为 `^0.2.0-rc.2 || ^0.3.0-rc.1 || ^0.4.0-rc.1`，并移除未使用的 `@deepseek-ai/dsh-llm`；验证 `package.json` 为合法 JSON 且 `peerDependencies` 不含 `@deepseek-ai/dsh-llm`。
- [x] 1.2 从 `tsup.config.ts` 的 `peerExternal` 中移除 `@deepseek-ai/dsh-llm`，并从 `src/index.ts` 的 `inject` 数组中移除未使用的 `'agents'`；运行 `pnpm typecheck && pnpm build` 验证 host 与 client 构建产物生成且无类型或打包报错。
- [x] 1.3 更新 `docs/environment.md`、`docs/reference-facts.md`、`README.md` 与 `CHANGELOG.md` 中的支持版本范围（`^0.2.0-rc.2 || ^0.3.0-rc.1 || ^0.4.0-rc.1`）及最小依赖说明，并在 `docs/reference-facts.md` 记录客户端 `remote.credentials` 的 `.` 分隔符在未来放弃 `0.2.x` / `0.3.x` 兼容时迁移至 `:` 的待办事项；验证文档中不再残留旧版本范围 `^0.2.0-rc.2 || ^0.3.0-rc.1`（历史变更记录除外）或误将 `'agents'` 列为当前宿主 `inject` 键。

## 2. 多目录工作区解析与显示名兼容

- [x] 2.1 更新 `src/host/workspace.ts` 中的 `WorkspaceEntryLike` 与 `WorkspaceRegistryLike` 类型定义，增加可选 `defaultEnvironmentId?: string` 与 `environments?: { mainDirectory?(envId: string): string | undefined }`，并改造 `extractWorkspaceDisplayName()` 按 `title` → `name` → `path`（0.2/0.3）→ `environments.mainDirectory(defaultEnvironmentId)`（0.4+ 主目录末段名）顺序取值，同时在 `resolveWorkspaceNameMap()` 与 `listAvailableWorkspaces()` 中透传 `workspaceRegistry` 以支持主目录兜底；验证 TypeScript 类型检查通过且无 `any` 泄漏。
- [x] 2.2 调整 `src/host/workspace.ts` 中 `resolveWorkspaceForSession()` 的解析顺序为：优先按 `workspaceRegistry.list()` 的 `sessionIds` 精确匹配会话归属工作区，未命中或 `list()` 不可用时再回退至 `session.cwd ?? session.header?.cwd` 调用 `workspaceRegistry.resolveByPath(cwd)`，两者皆失败返回 `undefined`；验证 `/jira/api/workspace.current` 与 AI 绑定工具（`jira_panel_bind`、`jira_panel_get_binding`、`jira_panel_unbind`）在无工作区时仍返回 `validation` 错误且不写入绑定。
- [x] 2.3 在单元测试（`tests/config-and-store.test.ts` 或新增工作区解析测试）中补充覆盖：（a）多工作区共享目录时 `sessionIds` 优先命中实际归属工作区；（b）`sessionIds` 未命中时回退 `cwd` → `resolveByPath`；（c）0.4+ 工作区无 `path` 时优先返回 `title`/`name`，缺失时回退 `environments.mainDirectory(defaultEnvironmentId)` 末段名，仍缺失时回退 `workspaceId`；（d）旧版仅含 `path` 的单目录工作区仍正常返回目录末段名；运行 `pnpm test` 验证新增与既有测试全部通过。
- [x] 2.4 在 `docs/reference-facts.md` 补充 DSH 0.4+ 多目录工作区的解析顺序（`sessionIds` 优先、`cwd` 兜底）与显示名回退（`title`/`name` 优先、`environments.mainDirectory` 主目录末段名兜底）基线说明；验证文档与 `src/host/workspace.ts` 行为一致。

## 3. 全量验证与双版本宿主集成验收

- [x] 3.1 运行 `pnpm verify`（包含 `typecheck`、`build`、`check:boundary`、`check:contract`、`test`），验证全部检查通过，确认 17 个 core 工具 + 3 个绑定工具（`jira_panel_bind`、`jira_panel_get_binding`、`jira_panel_unbind`）注册、`/jira/api` 路由分组（18 条豁免 `sessionId`、仅 `workspace.current` 校验 `sessionId`）及面板只读与外链约束均无回归。
- [ ] 3.2 在 DSH `0.4.0-rc.1`（及 `0.3.x` 回归环境）安装并启动构建产物，实机验证：（a）无不兼容拦截且停用/重载无重复注册错误；（b）多目录工作区下右侧栏面板识别工作区名称、切换工作区刷新，且 `jira_panel_bind` / `jira_panel_get_binding` / `jira_panel_unbind` 可正确解析当前工作区；（c）新双栏插件管理页的 `plugins.bundle.config` 与 `plugins.row.config` 以及设置页 `settings.section` 中 `SettingsCard` 排版、PAT 凭据保存与测试连接正常；（d）AI 写工具成功后实时刷新面板；将实测结果回写 `docs/reference-facts.md`。
