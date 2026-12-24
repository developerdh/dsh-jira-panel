# Spec Delta

## Purpose

Maps dsh workspaces to Jira query scopes inside the dsh shell only, so the panel shows the relevant issues per workspace without leaking workspace concepts into core.

## ADDED Requirements

### Requirement: 当前工作区解析
系统 SHALL 从当前会话工作目录解析工作区标识，失败时以会话归属的工作区兜底；两者均失败时视为未绑定。

#### Scenario: 切换工作区会话
- **WHEN** 用户切换到另一个工作区的会话并展开面板
- **THEN** 系统解析新工作区并按其绑定刷新展示

#### Scenario: 无法解析工作区
- **WHEN** 工作目录未匹配任何已注册工作区且会话无归属
- **THEN** 面板按未绑定状态处理，不报错

### Requirement: 绑定生效与未绑定空态
系统 SHALL 仅在存在绑定时查询并展示 Issue 记录；未绑定时 MUST NOT 查询或展示记录，也不回落全局默认 JQL。

#### Scenario: 已绑定工作区
- **WHEN** 当前工作区绑定了项目 KEY 或 JQL
- **THEN** 面板展示该范围的 Issue 记录

#### Scenario: 未绑定工作区
- **WHEN** 当前工作区无绑定
- **THEN** 面板展示未绑定空态与绑定入口，不发起 Issue 查询

### Requirement: 面板内快捷绑定
系统 SHALL 允许在面板内直接绑定、编辑或解绑当前工作区，绑定方式支持项目 KEY 与 JQL 二选一，保存后立即生效并刷新。

#### Scenario: 面板内新增绑定
- **WHEN** 用户在面板内联表单选择项目 KEY 并保存
- **THEN** 绑定写入配置，面板立即加载该项目 Issue 记录

#### Scenario: 解绑当前工作区
- **WHEN** 用户解绑当前工作区
- **THEN** 面板回到未绑定空态，不再展示记录

### Requirement: AI 绑定工具
系统 SHALL 在 dsh 壳提供绑定查询、绑定与解绑工具供 AI 对话配置，并在写入后触发面板刷新；这些工具 MUST NOT 进入 core 或 MCP 入口。

#### Scenario: 通过 AI 绑定
- **WHEN** 对话中调用绑定工具为当前工作区设置 JQL
- **THEN** 绑定保存成功，面板刷新展示对应查询结果
