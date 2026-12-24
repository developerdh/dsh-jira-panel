# Spec Delta

## Purpose

Defines configuration owned by the dsh shell: connections, credential references, workspace bindings, and panel display settings, kept separate from core which holds no configuration.

## ADDED Requirements

### Requirement: 连接配置
系统 SHALL 在数据模型上支持多个命名连接与一个默认连接，配置界面首期仅呈现单连接；每个连接保存地址、认证引用与超时，token 仅以宿主凭据引用形式保存。

#### Scenario: 配置单连接
- **WHEN** 用户在配置页填写连接地址与凭据并保存
- **THEN** 配置保存成功，凭据以引用形式存储，不出现在配置文件中

#### Scenario: 连接命名冲突
- **WHEN** 新增连接使用与已有连接重复的名称
- **THEN** 系统拒绝保存并提示命名冲突

### Requirement: 工作区绑定存储
系统 SHALL 以工作区标识为键保存绑定关系（项目 KEY 或 JQL 二选一），配置页与面板内绑定入口共用同一读写逻辑。

#### Scenario: 保存绑定
- **WHEN** 通过配置页或面板内入口保存某工作区绑定
- **THEN** 两处读取到同一绑定结果，后续面板查询按该绑定执行

### Requirement: 面板展示配置
系统 SHALL 提供面板默认宽度与可见时刷新间隔配置项，并对非法数值进行校验。

#### Scenario: 设置刷新间隔
- **WHEN** 用户设置超出允许范围的刷新间隔
- **THEN** 系统拒绝保存并提示有效范围
