# workspace-binding Specification

## Purpose

Maps dsh workspaces to Jira query scopes inside the dsh shell only, so the panel shows the relevant issues per workspace without leaking workspace concepts into core.

## Requirements

### Requirement: 当前工作区解析
系统 SHALL 优先依据宿主工作区注册表的会话归属索引（`sessionIds`）解析当前工作区标识，未命中时再以当前会话工作目录解析兜底；两者均失败时视为未绑定。工作区显示名称 SHALL 优先取工作区自身名称（`title` 优先于 `name`），仅当两者均缺失时回退取目录末段名（多目录工作区取默认环境主目录，单目录旧版取工作区路径），仍无法获取时回退工作区标识。

#### Scenario: 切换工作区会话
- **WHEN** 用户切换到另一个工作区的会话并展开面板
- **THEN** 系统解析新工作区并按其绑定刷新展示

#### Scenario: 多目录工作区按会话归属优先解析
- **WHEN** 当前会话归属于一个包含多个目录的 DSH 0.4+ 工作区，且其中一个目录同时被其它工作区包含
- **THEN** 系统优先通过工作区 `sessionIds` 索引定位到该会话实际归属的工作区标识，不被目录顺序首项误匹配

#### Scenario: 会话索引未命中时回退目录解析
- **WHEN** 工作区注册表未提供 `sessionIds` 或当前会话尚未出现在任何工作区的 `sessionIds` 列表中，但会话携带有效 `cwd`
- **THEN** 系统通过 `cwd` 解析对应工作区标识并生效

#### Scenario: 多目录工作区名称与主目录兜底
- **WHEN** 系统解析 DSH 0.4+ 多目录工作区的显示名称
- **THEN** 存在 `title` 或 `name` 时直接返回工作区名称；两者均缺失且无 `path` 字段时，读取默认环境的主目录末段名作为显示名称；仍无法获取时返回工作区标识

#### Scenario: 无法解析工作区
- **WHEN** 会话无归属工作区且工作目录未匹配任何已注册工作区
- **THEN** 面板按未绑定状态处理，不报错

### Requirement: 绑定生效与未绑定空态
系统 SHALL 仅在存在绑定时查询并展示 Issue 记录；未绑定时 MUST NOT 查询或展示记录，也不回落全局默认 JQL（C-05）。

#### Scenario: 已绑定工作区
- **WHEN** 当前工作区绑定了项目 KEY 或 JQL
- **THEN** 面板展示该范围的 Issue 记录

#### Scenario: 未绑定工作区
- **WHEN** 当前工作区无绑定
- **THEN** 面板展示未绑定空态与绑定入口，不发起 Issue 查询

### Requirement: 面板内快捷绑定
系统 SHALL 允许在面板内直接绑定、编辑或解绑当前工作区，绑定方式支持项目 KEY 与 JQL 二选一，写入经 core `normalizeScope` 校验后通过 `bindings.update` 按 `workspaceId` 合并并立即生效。

#### Scenario: 面板内新增绑定
- **WHEN** 用户在面板内联表单选择项目 KEY 并保存
- **THEN** 绑定经 `bindings.update` 写入配置，面板立即加载该项目 Issue 记录

#### Scenario: 解绑当前工作区
- **WHEN** 用户解绑当前工作区
- **THEN** 面板回到未绑定空态，不再展示记录

### Requirement: AI 绑定工具
系统 SHALL 在 dsh 壳提供 `jira_panel_bind`、`jira_panel_get_binding`、`jira_panel_unbind` 三个工具供 AI 对话配置绑定，复用壳当前工作区解析，写入经 core `normalizeScope` 校验并按 `workspaceId` 合并，写入后触发面板刷新；当前会话无法解析工作区时 MUST 返回 `validation` 结构化错误且不写入任何绑定；这些工具 MUST NOT 进入 core 或 MCP 入口。

#### Scenario: 通过 AI 绑定
- **WHEN** 对话中调用 `jira_panel_bind` 为当前工作区设置合法 JQL
- **THEN** 绑定保存成功，面板刷新展示对应查询结果

#### Scenario: 无工作区会话调用绑定
- **WHEN** 对话中调用 `jira_panel_bind` 但当前会话无法解析工作区
- **THEN** 返回 `code` 为 `validation` 的结构化错误，不写入任何绑定

#### Scenario: 非法 JQL 落库拦截
- **WHEN** 对话中调用 `jira_panel_bind` 提交含控制字符或超长 JQL
- **THEN** 返回 `validation` 错误，配置不落库
