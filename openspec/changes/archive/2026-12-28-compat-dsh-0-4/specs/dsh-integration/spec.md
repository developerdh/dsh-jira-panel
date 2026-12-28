# Spec Delta

## ADDED Requirements

### Requirement: 宿主版本兼容与最小依赖声明
插件包元数据 SHALL 同时声明 `engines.dsh` 与最小必需 `@deepseek-ai/dsh-*` `peerDependencies`，版本范围覆盖 `^0.2.0-rc.2 || ^0.3.0-rc.1 || ^0.4.0-rc.1`；插件 MUST NOT 声明或注入源码未实际使用的宿主包或宿主服务。

#### Scenario: 在受支持的 DSH 版本上通过兼容门禁
- **WHEN** 用户在 DSH `0.2.0-rc.2`、`0.3.x` 或 `0.4.x` 运行时安装并启动本插件
- **THEN** 宿主兼容性检查通过，插件正常加载 host 与 client 入口，不触发不兼容拒载提示

#### Scenario: 仅声明并注入实际使用的宿主依赖
- **WHEN** 检查插件 `package.json` 的 `peerDependencies` 与 host 入口的 `inject` 列表
- **THEN** 列表不包含未使用的 `@deepseek-ai/dsh-llm` 包与未使用的 `agents` 服务，且构建产物与既有 20 个工具注册及 `/jira/api` 路由功能保持完整
