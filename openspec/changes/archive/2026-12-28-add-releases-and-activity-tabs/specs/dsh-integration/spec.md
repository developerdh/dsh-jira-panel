# Spec Delta

## REMOVED Requirements

### Requirement: host 注册 core 工具
**Reason**: 核心工具全集随 `@jira-bridge/core@0.1.1` 由 14 个扩展为 17 个，原需求与场景标题固定为 14 个工具。
**Migration**: 由下方新增的 `host 全量注册核心工具` 替代，覆盖 17 个核心工具与 3 个绑定工具的注册与注销。

## ADDED Requirements

### Requirement: host 全量注册核心工具
系统 SHALL 在 host 启动时从 core `ToolRegistry` 取全部 17 个核心工具（`ToolSelectionPolicy` 为 `mode: 'all'`）注册进 dsh 工具运行时，注册内容使用 core 的 `name`/`description`/`inputSchema` 并校验与 `jira_panel_bind`/`jira_panel_get_binding`/`jira_panel_unbind` 不重名；执行时把默认连接（`defaultConnection`）作为 `CoreContext.connectionName` 传入；插件停用或重载时 MUST 注销已注册工具并释放 core 实例（C-04）。

#### Scenario: 注册 17 个核心工具
- **WHEN** dsh 加载本插件且 core 初始化完成
- **THEN** dsh 工具运行时包含 17 个 core 工具定义与 3 个绑定工具，全部工具名唯一且无重名冲突

#### Scenario: 未传 connection 的调用使用默认连接
- **WHEN** AI 调用任一 core 工具且未传 `connection` 参数
- **THEN** host 以 `CoreContext.connectionName = defaultConnection` 调用 core 执行器，连接解析按 core 优先级规则生效

#### Scenario: 停用或重载清理
- **WHEN** 插件被停用或重载
- **THEN** host 注销已注册的 17 个 core 工具与 3 个绑定工具，不残留同名工具

## MODIFIED Requirements

### Requirement: host 与 client 通信
client SHALL 不直接 import host 运行时模块，只经 `/jira/api` 路由通信；全部路由统一 POST、HTTP 状态恒 200 并使用统一信封；`sessionId`（dsh 宿主会话标识，与 MCP `Mcp-Session-Id` 无关）仅在需要解析当前工作区的路由中强制必填（统一放 POST JSON body 顶层并由 host 经 `ctx.sessions.get` 校验存在，缺失或不存在 MUST 返回 `validation`）；现有 18 条配置、绑定、连接元数据与显式参数查询路由（含新增的 `version.list`、`version.counts`、`activity.list`）均不要求 `sessionId`；凭据 token 走宿主凭据引用。

#### Scenario: 全局设置页拉取项目列表或校验连接
- **WHEN** 用户在无当前会话上下文的设置页或插件管理页调用 `project.list` 或 `myself` 且未携带 `sessionId`
- **THEN** host 正常处理并转发 core，凭据在 host 侧解析并返回统一信封

#### Scenario: 显式参数查询路由调用
- **WHEN** 客户端调用 `query.search`、`issue.get`、`version.list`、`version.counts` 或 `activity.list` 等显式携带 `scope`/`key`/`projectKey`/`versionId` 的路由
- **THEN** 请求由 host 转发 core 并返回统一信封，不强制要求 `sessionId`

#### Scenario: 依赖工作区解析的路由缺少或传入无效会话标识
- **WHEN** 需要解析当前工作区的路由缺失 POST body 顶层 `sessionId` 或 `ctx.sessions.get(sessionId)` 不存在
- **THEN** 返回 `validation` 错误且不发起 Jira 请求

#### Scenario: 全局配置路由无会话标识
- **WHEN** `settings.get` 或 `bindings.update` 请求未携带 `sessionId`
- **THEN** 请求正常处理并返回统一信封，不要求会话上下文
