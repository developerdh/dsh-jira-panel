# 环境前置与联调

本文件描述本仓的开发、验证与依赖接入方式，非规划基线；跨仓契约与硬约束版本以本仓 `package.json` 精确依赖的 `@jira-bridge/core` 版本为准（C-15）。

## 环境前置

- Node.js 与包管理器：Node >= 22、pnpm >= 10；具体以 `package.json` 的 `engines` 与 `packageManager` 为准。
- dsh web profile：需支持 HTTP 路由准入、右侧栏 keyed 槽、全局侧栏入口、设置页分区与插件管理页配置槽位（兼容 `^0.3.0-rc.1 || ^0.4.0-rc.1`，由 `engines.dsh` 与最小 `peerDependencies` 共同声明；已核实的宿主槽位与 API 事实见 `docs/reference-facts.md`）。
- Jira 验证环境：Jira Data Center v8.21.0 实例及具备相应项目权限的 PAT（Bearer 认证）；无实例时仅做界面与契约级验证。
- 宿主插件隔离：与其它已装 dsh 插件的插件 ID、槽位 key、样式前缀与快捷键保持隔离（C-11）。

## 依赖 core 与联调

- 本壳仅依赖 `@jira-bridge/core`（精确版本锁定），不形成对 core 的反向包依赖；实现并注入 core 定义的 `CredentialsProvider`、`ConfigStore`、`Logger` port（C-01）。
- `package.json` 以精确版本锁定 `@jira-bridge/core`，`pnpm-workspace.yaml` 与 `pnpm-lock.yaml` 均不再包含指向本地 `../jira-bridge` 的 `file:` 覆盖，独立克隆后可直接从 npm registry 安装；`prepare: pnpm build` 保证 `npm install github:developerdh/dsh-jira-panel` 时产出 `lib/`。
- 上游 `@jira-bridge/core@<version>` 发布前（本地联调）：在 `jira-bridge` 构建 `packages/core`，临时在本仓 `pnpm-workspace.yaml` 的 `overrides` 加入 `"@jira-bridge/core": "file:../jira-bridge/packages/core"`，运行 `pnpm install --no-frozen-lockfile --trust-lockfile` 与 `pnpm verify`；联调结束后删除该临时覆盖、恢复 `pnpm-lock.yaml`，不提交本地路径。
- 上游发布后：删除临时覆盖，`pnpm install --lockfile-only` 刷新锁文件至 registry 精确版本，再运行 `pnpm install --frozen-lockfile && pnpm verify`；外部用户与 CI 无需任何本地路径配置。
- 跨仓版本以 `package.json` 精确依赖为准；随包核对 `core-contract.md` 与 `07-config-and-constraints.md` 两份规范文件；契约一致性 CI 校验只输出警告（exit 0），依赖方向检查为硬约束（C-15、C-01）。
- 本壳实现设计见 `docs/design.md`；行为契约见 `openspec/`（未归档变更在 `openspec/changes/`，已归档能力在 `openspec/specs/`）。

## 验证入口

| 层次 | 验证内容 |
|---|---|
| 宿主前置实测 | 按「宿主实测前置任务」核对槽位/工具注册/凭据/工作区解析/刷新通知/快捷键，结果落 `docs/reference-facts.md` |
| 入口安装 | 插件装入目标 dsh profile 后，侧栏页签、全局入口图标、开始页卡片与快捷键 `K`（桌面与 Web 统一 `primary+alt+K`）可用；槽位不可用时该入口不注册并记录 `warn`，其它入口不受影响 |
| core 工具注册 | host 将 19 个 core 工具与 3 个绑定工具注册进 dsh 运行时且不重名；工具定义与随包 `core-contract.md` 一致；插件停用/重载后注销无残留 |
| 配置面 | 设置页、插件管理页、面板齿轮三入口同源；连接与凭据引用保存正确（`authRef` 严格等于 `credentialRefOf(name)`、`settings.update` 不含 `workspaceBindings`）；空 `connections` 允许 `defaultConnection` 为空；绑定仅经 `bindings.update` 合并且写入串行化；`deploymentMode?` 预留不暴露 |
| 路由准入与会话 | `/jira/api` 显式声明 `auth: 'required'`，未登录返回 `401`，非 owner Peer 与跨站/跨源返回 `403`，非 `application/json` 返回 `415`；全部 21 条路由中 20 条配置/元数据/显式查询路由免 `sessionId`（设置页可直接调 `project.list`/`myself`），仅 `workspace.current` 必填 POST body 顶层 `sessionId` 并由 host 校验存在；路由 `sessionId` 与 `Mcp-Session-Id` 不混用 |
| 工作区绑定 | 切换工作区按绑定刷新；未绑定不查询不展示；面板内联与 AI 绑定工具（`jira_panel_bind`/`jira_panel_get_binding`/`jira_panel_unbind`）写入经 `normalizeScope` 并按 `workspaceId` 合并；无工作区调用返回 `validation` |
| 面板链路 | Issue 列表字段与状态点着色；只读详情 wiki 白名单渲染（禁 `<img>`）、附件与 Issue 跳转链接（未命中保留纯文本）；轮询不重置内联绑定表单；AI 写工具成功后立即刷新 |
| 端到端 | 连接真实 DC v8.21.0 实例，核对列表、详情与只读链路；写操作经 AI 工具在 core 侧验证 |
