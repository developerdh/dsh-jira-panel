# dsh-integration Specification

## Purpose

Defines how the dsh shell attaches to the host runtime, including sidebar entry points, host core-tool registration, settings surfaces, keyboard shortcut, styling, and host-client communication.

## Requirements

### Requirement: 插件入口与侧栏注册
系统 SHALL 通过 dsh 插件清单声明 host 与 client 入口，并向右侧栏页签、全局侧栏入口与开始页注册独立标识的 Jira 面板入口。

#### Scenario: 打开侧栏面板
- **WHEN** 用户从全局入口或开始页卡片激活 Jira 面板
- **THEN** 右侧栏显示 Jira 面板页签，且不影响已安装的其它面板

#### Scenario: 槽位未就绪
- **WHEN** 某入口组依赖的宿主槽位不可用
- **THEN** 系统记录 `warn` 并跳过该入口组的注册且不展示该入口，不阻塞其它入口组、不抛未捕获异常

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

### Requirement: 快捷键
系统 SHALL 提供语义键 `K` 的快捷键（桌面与 Web 统一为 `primary+alt+K`，Windows/Linux 为 `Ctrl+Alt+K`、macOS 为 `Cmd+Alt+K`）打开或聚焦本面板，且标识与快捷键 MUST 与已安装插件隔离（C-11）。

#### Scenario: 触发快捷键
- **WHEN** 用户按下面板快捷键
- **THEN** Jira 面板打开或获得焦点，不触发其它插件命令

### Requirement: 配置入口同源
系统 SHALL 在设置页、插件管理页与面板内齿轮提供同一套配置界面，读写同一份配置数据。

#### Scenario: 多入口修改配置
- **WHEN** 在任一入口修改连接配置并保存
- **THEN** 其它入口与面板读取到一致结果

### Requirement: 样式与主题隔离
系统 SHALL 以单文件样式注入并适配宿主浅色与深色主题，使用独立类名与 data 属性前缀，不污染宿主样式；渲染内容需覆盖标题、粗体、代码块、链接与列表样式。

#### Scenario: 主题切换
- **WHEN** 宿主切换到深色主题
- **THEN** 面板与配置界面自动跟随深色 token，浮层保持不透明基底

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

### Requirement: 宿主版本兼容与最小依赖声明
插件包元数据 SHALL 同时声明 `engines.dsh` 与最小必需 `@deepseek-ai/dsh-*` `peerDependencies`，版本范围覆盖 `^0.2.0-rc.2 || ^0.3.0-rc.1 || ^0.4.0-rc.1`；插件 MUST NOT 声明或注入源码未实际使用的宿主包或宿主服务。

#### Scenario: 在受支持的 DSH 版本上通过兼容门禁
- **WHEN** 用户在 DSH `0.2.0-rc.2`、`0.3.x` 或 `0.4.x` 运行时安装并启动本插件
- **THEN** 宿主兼容性检查通过，插件正常加载 host 与 client 入口，不触发不兼容拒载提示

#### Scenario: 仅声明并注入实际使用的宿主依赖
- **WHEN** 检查插件 `package.json` 的 `peerDependencies` 与 host 入口的 `inject` 列表
- **THEN** 列表不包含未使用的 `@deepseek-ai/dsh-llm` 包与未使用的 `agents` 服务，且构建产物与既有 20 个工具注册及 `/jira/api` 路由功能保持完整
