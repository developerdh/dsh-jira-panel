# Spec Delta

## Purpose

Maps dsh workspaces to Jira query scopes inside the dsh shell only, so the panel shows the relevant issues per workspace without leaking workspace concepts into core.

## ADDED Requirements

### Requirement: 当前工作区解析
系统 SHALL 从当前会话工作目录解析工作区标识，失败时以会话归属的工作区兜底；两者均失败时视为未绑定（D-18）。

#### Scenario: 切换工作区会话
- **WHEN** 用户切换到另一个工作区的会话并展开面板
- **THEN** 系统解析新工作区并按其绑定刷新展示

#### Scenario: 无法解析工作区
- **WHEN** 工作目录未匹配任何已注册工作区且会话无归属
- **THEN** 面板按未绑定状态处理，不报错

### Requirement: 绑定生效与未绑定空态
系统 SHALL 仅在存在绑定时查询并展示 Issue 记录；未绑定时 MUST NOT 查询或展示记录，也不回落全局默认 JQL（D-18、C-05）。

#### Scenario: 已绑定工作区
- **WHEN** 当前工作区绑定了项目 KEY 或 JQL
- **THEN** 面板展示该范围的 Issue 记录

#### Scenario: 未绑定工作区
- **WHEN** 当前工作区无绑定
- **THEN** 面板展示未绑定空态与绑定入口，不发起 Issue 查询

### Requirement: 面板内快捷绑定
系统 SHALL 允许在面板内直接绑定、编辑或解绑当前工作区，绑定方式支持项目 KEY 与 JQL 二选一，写入经 core `normalizeScope` 校验后通过 `bindings.update` 按 `workspaceId` 合并并立即生效（D-18、D-44、D-47、D-55）。

#### Scenario: 面板内新增绑定
- **WHEN** 用户在面板内联表单选择项目 KEY 并保存
- **THEN** 绑定经 `bindings.update` 写入配置，面板立即加载该项目 Issue 记录

#### Scenario: 解绑当前工作区
- **WHEN** 用户解绑当前工作区
- **THEN** 面板回到未绑定空态，不再展示记录

### Requirement: AI 绑定工具
系统 SHALL 在 dsh 壳提供 `jira_panel_bind`、`jira_panel_get_binding`、`jira_panel_unbind` 三个工具供 AI 对话配置绑定，复用壳当前工作区解析，写入经 core `normalizeScope` 校验并按 `workspaceId` 合并，写入后触发面板刷新；当前会话无法解析工作区时 MUST 返回 `validation` 结构化错误且不写入任何绑定；这些工具 MUST NOT 进入 core 或 MCP 入口（D-19、D-44、D-57）。

#### Scenario: 通过 AI 绑定
- **WHEN** 对话中调用 `jira_panel_bind` 为当前工作区设置合法 JQL
- **THEN** 绑定保存成功，面板刷新展示对应查询结果

#### Scenario: 无工作区会话调用绑定
- **WHEN** 对话中调用 `jira_panel_bind` 但当前会话无法解析工作区
- **THEN** 返回 `code` 为 `validation` 的结构化错误，不写入任何绑定

#### Scenario: 非法 JQL 落库拦截
- **WHEN** 对话中调用 `jira_panel_bind` 提交含控制字符或超长 JQL
- **THEN** 返回 `validation` 错误，配置不落库
