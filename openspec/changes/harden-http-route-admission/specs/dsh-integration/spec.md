# Spec Delta

## MODIFIED Requirements

### Requirement: host 与 client 通信
client SHALL 仅经 `/jira/api` 路由与 host 通信，不直接 import host 模块；host 注册 `/jira/api` 路由时 MUST 显式声明 `auth: 'required'`，并在 `peer` 存在且 `peer.principal?.kind !== 'owner'` 时返回 HTTP `403`（`Cache-Control: no-store`）。全部 21 条 `/jira/api/*` 路由入口 MUST 统一校验同源（拒绝 `Sec-Fetch-Site: cross-site` 及跨 authority 的 `Origin`/`Referer`，返回 HTTP `403`）与 `Content-Type: application/json`（否则 HTTP `415`）。通过入口校验后保持统一 POST、HTTP `200` 与信封格式，仅 `workspace.current` 强制要求顶层 `sessionId`，其余 20 条路由豁免。`/jira/api/myself` 的 `inline` 测试在未提供 `token` 时 MUST 校验同名已保存连接存在且归一化 URL 一致。client 的 `callApi` SHALL 将非 2xx 或非 JSON 响应映射为结构化 `JiraApiClientError`。

#### Scenario: 路由注册启用宿主准入
- **WHEN** host 启动并向 `ctx.webServer` 注册 `/jira/api` 前缀路由
- **THEN** 注册对象明确包含 `kind: 'prefix'`、`path: '/jira/api'` 与 `auth: 'required'`

#### Scenario: 非 owner Peer 访问被拒绝
- **WHEN** 已认证但 `peer.principal.kind` 不为 `'owner'` 的请求到达 `/jira/api/*` 路由处理器
- **THEN** host 返回 HTTP `403`、响应头含 `Cache-Control: no-store` 及 `code: 'forbidden'` 错误信封，且不执行任何配置读写或 Jira 查询

#### Scenario: 跨站或跨源请求在路由入口被拒绝
- **WHEN** 请求携带 `Sec-Fetch-Site: cross-site`、跨 authority 的 `Origin`、`Origin: null` 或缺失 `Origin` 时跨 authority 的 `Referer` 访问任意 `/jira/api/*` 路由
- **THEN** host 在路由入口返回 HTTP `403`、响应头含 `Cache-Control: no-store` 及 `code: 'forbidden'` 错误信封，且不执行业务逻辑

#### Scenario: HTTPS 反向代理同 authority 同源请求正常放行
- **WHEN** 浏览器经 HTTPS 反向代理访问本地服务并携带 `Origin: https://dsh.example`、`Host: dsh.example` 与 `Content-Type: application/json`
- **THEN** 同源 authority 校验通过，路由正常分发并返回 HTTP `200` 统一信封

#### Scenario: 非 JSON Content-Type 简单请求被拒绝
- **WHEN** 请求携带非 `application/json` 的 `Content-Type`（如 `text/plain` 或 `application/x-www-form-urlencoded`）访问 `/jira/api/*`
- **THEN** host 返回 HTTP `415`、响应头含 `Cache-Control: no-store` 及 `code: 'validation'` 错误信封

#### Scenario: myself inline 变更 URL 且未提供 token 时拒绝复用已存 PAT
- **WHEN** 调用 `/jira/api/myself` 传入 `inline.url` 与已保存同名连接 URL 不同且未提供 `inline.token`
- **THEN** host 返回 `validation` 错误，不解析宿主已存凭据且不向目标 URL 发起请求

#### Scenario: myself inline 保持已保存连接 URL 且未提供 token 时允许测试
- **WHEN** 调用 `/jira/api/myself` 传入 `inline.url` 与已保存同名连接归一化 URL 一致且未提供 `inline.token`
- **THEN** host 解析该连接的宿主凭据并向该已保存 URL 发起连接测试，返回统一信封

#### Scenario: 客户端收到宿主纯文本 401 或 403 时抛出结构化错误
- **WHEN** `callApi` 收到宿主准入返回的纯文本 HTTP `401`、`403` 或 `503` 响应
- **THEN** `callApi` 抛出 `code` 分别为 `'unauthorized'`、`'forbidden'` 或 `'network'` 的 `JiraApiClientError`，不抛出原始 JSON 解析异常

#### Scenario: 全局设置页拉取项目列表或校验连接
- **WHEN** 用户在无当前会话上下文的设置页或插件管理页发起同源合法请求调用 `project.list` 或 `myself` 且未携带 `sessionId`
- **THEN** host 正常处理并转发 core，凭据在 host 侧解析并返回统一信封

#### Scenario: 显式参数查询路由调用
- **WHEN** 客户端发起同源合法请求调用 `query.search`、`issue.get`、`version.list`、`version.counts` 或 `activity.list` 等显式携带 `scope`/`key`/`projectKey`/`versionId` 的路由
- **THEN** 请求由 host 转发 core 并返回统一信封，不强制要求 `sessionId`

#### Scenario: 依赖工作区解析的路由缺少或传入无效会话标识
- **WHEN** `workspace.current` 路由缺失 POST body 顶层 `sessionId` 或宿主中不存在该会话
- **THEN** 返回 `validation` 错误且不发起 Jira 请求

#### Scenario: 全局配置路由无会话标识
- **WHEN** `settings.get` 或 `bindings.update` 收到同源合法请求且未携带 `sessionId`
- **THEN** 请求正常处理并返回统一信封，不要求会话上下文

### Requirement: 宿主版本兼容与最小依赖声明
插件包元数据 SHALL 同时声明 `engines.dsh` 与最小必需 `@deepseek-ai/dsh-*` `peerDependencies`，版本范围统一收紧为 `^0.3.0-rc.1 || ^0.4.0-rc.1`（放弃 DSH `0.2.x` 兼容，严格满足 `>=0.2.3` 路由准入前提）；插件 MUST NOT 声明或注入源码未实际使用的宿主包或宿主服务。

#### Scenario: 在受支持的 DSH 版本上通过兼容门禁
- **WHEN** 用户在 DSH `0.3.x`（`>=0.3.0-rc.1`）或 `0.4.x`（`>=0.4.0-rc.1`）运行时安装并启动本插件
- **THEN** 宿主兼容性检查通过，插件正常加载 host 与 client 入口，不触发不兼容拒载提示

#### Scenario: 在不支持路由准入的 DSH 0.2.x 版本上触发兼容拒绝
- **WHEN** 用户在 DSH `0.2.0-rc.2` 至 `0.2.2-rc.5` 运行时检查或加载本插件
- **THEN** 宿主兼容性检查判定 `engines.dsh` 不满足并拒绝静默加载

#### Scenario: 仅声明并注入实际使用的宿主依赖
- **WHEN** 检查插件 `package.json` 的 `peerDependencies` 与 host 入口的 `inject` 列表
- **THEN** 列表不包含未使用的 `@deepseek-ai/dsh-llm` 包与未使用的 `agents` 服务，且构建产物与既有 19 个 core 工具及 3 个绑定工具（`jira_panel_bind`、`jira_panel_get_binding`、`jira_panel_unbind`）注册与 `/jira/api` 路由功能保持完整
