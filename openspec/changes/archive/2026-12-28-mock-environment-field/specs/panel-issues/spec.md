# Spec Delta

## ADDED Requirements

### Requirement: 客户端 `environment` 字段结构化 Mock 脱敏
系统 SHALL 在「添加到当前会话」精炼引用块中对 Jira 标准字段 `environment` 执行与 `@jira-bridge/core` 一致的结构化 Mock 脱敏：高置信度密钥（PEM 私钥、`Authorization` 头、JWT、平台固定前缀密钥、高确定性键值凭据）全屏蔽为 `[REDACTED:...]` 且不留首尾；URL/域名/IPv4/IPv6/端口/邮箱/账密对/非白名单英文或混合串及 `>= 6` 位纯数字串打码为固定 `***` 或 `首***尾`（长度 `< 5` 全屏蔽为 `***`）；安全环境词白名单与短版本号（如 `v2.3.1`、`128`、`2026`）原样保留。该处理仅作用于 AI 出口与会话引用块，面板 UI 只读详情页 MUST 保持展示原始 `environment` 文本。所有正则 MUST 线性无回溯。

#### Scenario: 会话引用块对 `environment` 执行结构化 Mock
- **WHEN** Issue 的 `environment` 包含中文描述、安全环境词、带端口的 URL、内网 IPv4/IPv6、裸域名或账密对，用户点击「添加到当前会话」
- **THEN** 引用块保留安全环境词，地址与凭据被打码为 `***` / `首***尾`，不包含原始完整 URL、域名、IP、端口或密码；详情只读页仍展示原文

#### Scenario: 高置信度密钥与短串全屏蔽
- **WHEN** `environment` 包含 JWT、云密钥、`密码: A!9b` 或长度 `< 5` 的非白名单 token
- **THEN** 对应片段替换为 `[REDACTED:...]` 或 `***`，不保留首尾字符

#### Scenario: 全角与空格拆分绕过防护
- **WHEN** `environment` 包含全角 ASCII 形式的 URL/IP/账密或空格拆分的 IPv4（如 `10 . 12 . 34 . 56`）
- **THEN** 归一化与匹配规则将其识别并打码，输出中不包含原始地址与凭据
