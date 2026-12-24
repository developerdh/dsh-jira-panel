# 环境前置与联调

本文件描述本仓的开发、验证与依赖接入方式，非规划基线；权威决策以 `D-xx` 为锚点，版本以本仓 `package.json` 精确依赖的 `@jira-bridge/core` 版本为准（D-60）。

## 环境前置

- Node.js 与包管理器：Node >= 22、pnpm >= 10（D-42）；具体以 `package.json` 的 `engines` 与 `packageManager` 为准。
- dsh web profile：需支持右侧栏 keyed 槽、全局侧栏入口、设置页分区与插件管理页配置槽位；目标 dsh 版本与槽位/API 签名待实测核验，不写入正式契约。
- **宿主实测前置任务（编码前执行）**：
  1. 核对目标 dsh 版本的槽位 key 与注册签名（`sidebar.right.pane.tab`、`sidebarRightTabs.register`、`main`、`sidebar.panellist`、`settings.section`、`plugins.bundle.config`、`plugins.row.config`）以及槽位未就绪时的可用性判断方式；
  2. 核对宿主工具注册/注销 API 与工具 schema 字段（`inputSchema` JSON Schema）、工具结果错误结构；
  3. 核对 `ctx.credentials` credential-ref 读取方式、`ctx.remote.credentials`（设置页 `api` 注入）、`ctx.sessions.get(id)` 与 `workspaceRegistry.resolveByPath` / `list()` 的签名；
  4. 核对面板刷新通知能力（宿主推送或订阅/轮询可用方式），用于 AI 写工具成功后立即可见面板刷新（D-57）；
  5. 核对桌面 `primary+K` / Web `primary+alt+K` 与已装插件冲突情况（D-46）。
  - 实测结果记录到本仓 `docs/reference-facts.md`（该文件仅记录已核实的宿主事实，待实测后生成/更新，未核实前不写入正式契约）；行为契约以 `openspec/` 为准。
- Jira 验证环境：Jira Data Center v8.21.0 实例及具备相应项目权限的 PAT（Bearer 认证）；无实例时仅做界面与契约级验证。端到端验证状态待实例具备后确认。
- 宿主机已装插件：与 `dsh-jenkins-panel`、`dsh-jira-tasks` 的插件 ID、槽位 key、样式前缀与快捷键保持隔离（C-11）。

## 依赖 core 与联调

- 本壳仅依赖 `@jira-bridge/core`（初始版本 `0.1.0`，首期本地依赖接入，D-60），不形成对 core 的反向包依赖；实现并注入 core 定义的 `CredentialsProvider`、`ConfigStore`、`Logger` port（D-05、D-06、D-29）。
- 按 `@jira-bridge/core` 的具体版本依赖（`package.json` 精确版本）；本地联调通过包管理器 link 指向 core 构建产物，core 变更后重新构建并刷新本仓依赖。
- 跨仓引用以 `D-xx` 为锚点，版本以 `package.json` 精确依赖为准；随包核对契约文件、决策台账与约束表三份文件（D-27、D-60）；契约版本与锚点 CI 校验只输出警告（exit 0），依赖方向检查为硬约束（C-15、C-01）。
- 本壳实现设计见 `docs/design.md`；行为契约见 `openspec/`（未归档变更在 `openspec/changes/`，已归档能力在 `openspec/specs/`）。

## 验证入口

| 层次 | 验证内容 |
|---|---|
| 宿主前置实测 | 按「宿主实测前置任务」核对槽位/工具注册/凭据/工作区解析/刷新通知/快捷键，结果落 `docs/reference-facts.md` |
| 入口安装 | 插件装入目标 dsh profile 后，侧栏页签、全局入口图标、开始页卡片与快捷键 `K`（桌面 `primary+K` / Web `primary+alt+K`）可用；槽位不可用时该入口不注册并记录 `warn`，其它入口不受影响 |
| core 工具注册 | host 将 14 个 core 工具与 3 个绑定工具注册进 dsh 运行时且不重名；工具定义与随包 `core-contract.md` 一致；插件停用/重载后注销无残留 |
| 配置面 | 设置页、插件管理页、面板齿轮三入口同源；连接与凭据引用保存正确（`settings.update` 不含 `workspaceBindings`）；绑定仅经 `bindings.update` 合并；`deploymentMode?` 预留不暴露 |
| 路由与会话 | 全局配置路由无 `sessionId` 可调用；会话路由缺 `sessionId` 或宿主会话不存在返回 `validation` 且不发 Jira 请求；路由 `sessionId` 与 `Mcp-Session-Id` 不混用 |
| 工作区绑定 | 切换工作区按绑定刷新；未绑定不查询不展示；面板内联与 AI 绑定工具（`jira_panel_bind`/`jira_panel_get_binding`/`jira_panel_unbind`）写入经 `normalizeScope` 并按 `workspaceId` 合并；无工作区调用返回 `validation` |
| 面板链路 | Issue 列表字段与状态点着色；只读详情 wiki 白名单渲染（禁 `<img>`）、附件与 Issue 跳转链接（未命中保留纯文本）；轮询不重置内联绑定表单；AI 写工具成功后立即刷新 |
| 端到端 | 连接真实 DC v8.21.0 实例，核对列表、详情与只读链路；写操作经 AI 工具在 core 侧验证 |
