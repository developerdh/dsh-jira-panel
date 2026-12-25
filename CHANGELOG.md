# 更新日志

本文件记录本项目的所有重要变更，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

## [0.1.0] - 2026-12-25

### 新增

- 首个公开版本，支持 DeepSeek Harness `^0.2.0-rc.2` 与 `^0.3.0-rc.1`（web profile）。
- 右侧栏只读 Jira 面板与左侧栏全局入口（支持快捷键 `Ctrl+K` / `Cmd+K`、Web `Ctrl+Alt+K`）：
  - 按工作区绑定展示 Issue 列表，默认每页 30 条，面板内可调整页大小与翻页；未绑定时不查询并提供内联绑定入口。
  - 只读详情页支持自研轻量 wiki 白名单渲染（禁 `<img>` 与脚本注入）、扩展与自定义字段展示（超长文本折叠）、附件列表与 Jira 跳转链接。
- 注册 `@jira-bridge/core` 14 个 Jira AI 工具及 3 个工作区绑定工具（`jira_panel_get_binding`、`jira_panel_bind`、`jira_panel_unbind`），写操作或绑定更新成功后自动触发面板刷新。
- 提供设置页分区、插件管理页配置与面板头部覆盖层三处同源配置入口；PAT 经 dsh 凭据服务管理，不落配置明文。
