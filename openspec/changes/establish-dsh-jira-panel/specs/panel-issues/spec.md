# Spec Delta

## Purpose

Defines the tabbed dsh panel skeleton and the initial issues view, including issue list fields, detail drill-down, dependent operations, and loading/refresh behavior.

## ADDED Requirements

### Requirement: 页签式面板骨架
系统 SHALL 使用紧凑页签式 tab 条与轻量 tab 列表；每个 tab 共享当前查询上下文并自主决定展示形态，首期仅提供 issues tab。

#### Scenario: 扩展其它展示形态
- **WHEN** 后续新增一个非列表形态的 tab
- **THEN** 只需增加 tab 项并复用共享查询上下文，不改变面板骨架

### Requirement: Issue 列表展示
系统 SHALL 在列表行展示状态点、Key、Summary、状态、类型、优先级、指派人与更新时间，顶部显示当前绑定来源与刷新/会话切换；自定义字段经字段字典映射，MUST NOT 写死自定义字段 ID。

#### Scenario: 展示绑定结果
- **WHEN** 工作区已绑定且查询成功
- **THEN** 列表按绑定范围展示 Issue 记录，顶部显示工作区与绑定来源

#### Scenario: 自定义字段展示
- **WHEN** 列表需要展示自定义字段
- **THEN** 通过字段字典解析其可读名称，不在代码中固定字段 ID

### Requirement: 详情钻取与操作
系统 SHALL 支持点击 Issue 记录进入详情，展示描述、评论列表与新增评论，并提供流转状态与指派操作；流转前 SHALL 获取可用流转列表，指派前 SHALL 获取可选用户。

#### Scenario: 流转状态
- **WHEN** 用户在详情中选择流转状态
- **THEN** 系统先展示该 Issue 当前可用的流转选项，提交有效流转后刷新详情

#### Scenario: 指派
- **WHEN** 用户在详情中执行指派
- **THEN** 系统提供用户搜索结果供选择，提交后刷新详情

#### Scenario: 返回列表
- **WHEN** 用户从详情返回
- **THEN** 回到 Issue 列表并保留当前列表状态

### Requirement: 加载、空态、错误与刷新
系统 SHALL 对列表与详情统一处理加载、空态、错误与刷新；工作区或会话变化时重新解析绑定并拉取，面板可见时按配置间隔刷新，绑定变更后立即刷新。

#### Scenario: 工作区切换
- **WHEN** 面板保持打开且当前工作区发生变化
- **THEN** 面板按新工作区绑定重新查询并刷新展示

#### Scenario: 请求失败
- **WHEN** Jira 请求返回错误
- **THEN** 面板展示错误信息与重试入口，不影响其它 tab 与配置入口
