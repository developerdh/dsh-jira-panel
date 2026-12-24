# Proposal

## Why

deepseek-harness（dsh）需要一个基于 Jira 的侧边栏面板，使用户按工作区查看绑定项目的 Issue；写操作由 AI agent 经 core 工具完成。同时以 `@jira-bridge/core` 为唯一业务核心，避免 dsh 侧重复实现 Jira 访问逻辑。

## What Changes

- 建立 dsh 插件 host + client 入口，覆盖侧栏两段式注册、全局入口图标与启动器、开始页卡片、配置页三入口同源设置卡、面板齿轮覆盖层与单文件 CSS token 体系（D-16、D-23）；宿主槽位不可用时跳过该入口注册并记录 `warn`（D-57）。
- 快捷键语义键 `K`（桌面 `primary+K`、Web `primary+alt+K`），插件 ID、槽位 key 与数据属性独立（D-17、D-46）。
- host 从 core `ToolRegistry` 取 14 个工具定义注册进 dsh 工具运行时（默认全量，含写工具），并注入默认连接 `CoreContext`；停用/重载时注销无残留；`ConfigStore` 将壳 `connections[].url` 映射为 core `baseUrl`（D-28、D-30、D-51、D-52）。
- 配置页管理连接（含 `deploymentMode?` 预留）与工作区绑定；token 走 credential-ref；`settings.update` 仅更新连接与面板配置，绑定唯一经 `bindings.update` 按 `workspaceId` 合并，写入经 core `normalizeScope`（D-18、D-22、D-44、D-47、D-55）。
- 工作区绑定仅属本壳：有绑定才查询展示，未绑定不展示记录；面板内提供内联绑定/编辑/解绑入口，与配置页共用读写函数（D-18）。
- 提供 `jira_panel_bind`、`jira_panel_get_binding`、`jira_panel_unbind` 工具供 AI 对话配置绑定并触发面板刷新，无工作区返回 `validation`（D-44、D-57）。
- 面板内页签式紧凑 tab 条、轻量 tab 列表与共享查询上下文；首期仅 `issues` tab，展示 Issue 列表并支持只读详情钻取、自研轻量 wiki 白名单渲染（禁 `<img>`）、附件按文件名匹配链接与 Issue 跳转链接；面板不设写操作入口，轮询不重置内联表单输入，AI 写工具成功后立即刷新（D-20、D-21、D-38、D-43、D-57、D-58）。
- 自建路由统一 `/jira/api` 前缀、全部 POST；全局配置路由不需 `sessionId`，会话路由必填 dsh 宿主 `sessionId` 并由 host 校验存在（D-45、D-49、D-55）。

## Capabilities

### New Capabilities

- `dsh-integration`: dsh 插件入口、槽位注册与不可用跳过、host 注册 core 14 工具、快捷键、样式 token 与 host/client 通信
- `dsh-config`: 连接配置、凭据引用、工作区绑定存储与面板配置
- `workspace-binding`: 工作区解析、绑定生效与未绑定空态、面板内联绑定与 AI 绑定工具
- `panel-issues`: 页签式面板骨架、Issue 列表与只读详情钻取、wiki/附件/跳转链接与加载刷新

### Modified Capabilities

None.

## Impact

- 仅依赖 `@jira-bridge/core`；实现并注入 core 定义的 port，不形成反向包依赖；core 不感知工作区（D-06、D-18、D-29）。
- 跨仓共享决策以 `D-xx` 引用，版本以本仓 `package.json` 精确依赖的 `@jira-bridge/core` 版本为准，随包核对契约、决策台账与约束表三份文件（D-27、D-60）。
- 与已装 `dsh-jenkins-panel`、`dsh-jira-tasks` 的槽位与快捷键保持隔离。
