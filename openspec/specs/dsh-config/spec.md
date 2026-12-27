# dsh-config Specification

## Purpose

Defines configuration owned by the dsh shell: connections, credential references, workspace bindings, and panel display settings, kept separate from core which holds no configuration.

## Requirements

### Requirement: 连接配置
系统 SHALL 在数据模型上支持多个命名连接与一个默认连接，配置界面首期仅呈现单连接；每个连接保存地址、认证引用、超时及预留的 `deploymentMode?`/`apiVersion?`，token 仅以宿主凭据引用形式保存，预留字段首期 UI 不暴露；`connections` 为空时 MUST 允许 `defaultConnection` 为空或 `undefined`，非空时 MUST 匹配 `connections` 中某项（大小写不敏感）。

#### Scenario: 初始空配置校验
- **WHEN** 插件首次安装且 `connections` 为空数组、`defaultConnection` 为空或 `undefined`
- **THEN** 配置校验通过，系统进入未配置连接状态

#### Scenario: 配置单连接
- **WHEN** 用户在配置页填写连接地址与凭据并保存
- **THEN** 配置保存成功，凭据以引用形式存储，不出现在配置文件中

#### Scenario: 连接命名冲突
- **WHEN** 新增连接使用与已有连接重复的名称（大小写不敏感）
- **THEN** 系统拒绝保存并提示命名冲突

### Requirement: 配置分区更新与绑定唯一写入
系统 SHALL 使 `settings.update` 仅原子更新 `connections`、`defaultConnection`、`panel` 三项且不含 `workspaceBindings`；`workspaceBindings` MUST 仅经 `bindings.update` 写入（按 `workspaceId` 合并，`binding: null` 解绑），配置页、面板内联与 AI 绑定工具共用同一 host 绑定读写函数，且 host 侧持久化写入 MUST 经进程内串行队列执行以防并发覆盖；孤儿绑定保留不自动清理。

#### Scenario: 保存连接配置不影响绑定
- **WHEN** 用户在配置页保存连接与面板配置
- **THEN** 仅 `connections`/`defaultConnection`/`panel` 更新，现有 `workspaceBindings` 保持不变

#### Scenario: 保存绑定
- **WHEN** 通过任一入口保存某工作区的绑定
- **THEN** 仅该 `workspaceId` 的绑定被更新，其它工作区绑定不受影响，其它入口读取到一致结果

#### Scenario: 解绑工作区
- **WHEN** 通过 `bindings.update` 提交某 `workspaceId` 且 `binding` 为 `null`
- **THEN** 删除该 `workspaceId` 的绑定，其它工作区绑定保持不变

#### Scenario: 并发写入不同工作区
- **WHEN** 两个入口先后保存不同工作区的绑定
- **THEN** 两项绑定均保留，后写不覆盖先写

#### Scenario: 非法绑定写入
- **WHEN** 提交的绑定包含非法项目 KEY、超限 JQL 或控制字符
- **THEN** 系统经 core `normalizeScope` 校验后返回 `validation`，绑定不落库

### Requirement: 面板展示配置
系统 SHALL 提供面板默认宽度（360~960，默认 560）与可见时刷新间隔（5000~120000，默认 15000）配置项，并对非法数值进行校验。

#### Scenario: 设置刷新间隔
- **WHEN** 用户设置超出允许范围的刷新间隔
- **THEN** 系统拒绝保存并提示有效范围
