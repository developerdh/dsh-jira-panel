# Spec Delta

## MODIFIED Requirements

### Requirement: 连接配置
系统 SHALL 支持多个命名连接与一个默认连接（首期 UI 仅呈现单连接），每个连接保存地址、认证引用、超时及不暴露于首期 UI 的预留字段；`connections` 为空时 MUST 允许 `defaultConnection` 为空或 `undefined`，非空时 MUST 匹配某项连接名（大小写不敏感）。每个连接的 `authRef` 省略或为空白时 MUST 派生为 `credentialRefOf(name)`，显式传入非空值时 MUST 严格等于 `credentialRefOf(name)`，否则返回 `validation` 错误。host 凭据解析器 MUST 二次校验该命名空间并向 `@jira-bridge/core` 传递 `boundBaseUrl: conn.url`。

#### Scenario: 初始空配置校验
- **WHEN** 插件首次安装且 `connections` 为空数组、`defaultConnection` 为空或 `undefined`
- **THEN** 配置校验通过，系统进入未配置连接状态

#### Scenario: 配置单连接
- **WHEN** 用户在配置页填写连接地址与凭据并保存
- **THEN** 配置保存成功，`authRef` 归一为 `credentialRefOf(name)`，凭据以引用形式存储，不出现在配置文件中

#### Scenario: 连接命名冲突
- **WHEN** 新增连接使用与已有连接重复的名称（大小写不敏感）
- **THEN** 系统拒绝保存并提示命名冲突

#### Scenario: 拒绝越权或跨连接 authRef
- **WHEN** 连接配置显式传入不等于 `credentialRefOf(name)` 的 `authRef`（如引用其它插件凭据 `OPENAI_API_KEY` 或另一连接凭据 `JIRA_TOKEN_OTHER`）
- **THEN** 配置校验抛出 `validation` 错误并拒绝保存或启动加载

#### Scenario: 凭据解析向 core 传递 boundBaseUrl
- **WHEN** host 凭据提供器为已配置连接解析 PAT 凭据
- **THEN** 仅解析等于 `credentialRefOf(conn.name)` 的宿主凭据引用，并在返回的 `JiraCredential` 中携带 `boundBaseUrl: conn.url`
