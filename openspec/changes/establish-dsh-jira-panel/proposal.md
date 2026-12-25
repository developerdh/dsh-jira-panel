# Proposal

## Why

deepseek-harness（dsh）需要一个基于 Jira 的侧边栏面板，使用户按工作区查看绑定项目的 Issue；写操作由 AI agent 经 core 工具完成。同时以 `@jira-bridge/core` 为唯一业务核心，避免 dsh 侧重复实现 Jira 访问逻辑。

## What Changes

- dsh 插件 SHALL 提供 host + client 入口，覆盖侧栏两段式注册、全局入口图标与启动器、开始页卡片、配置页三入口同源设置卡、面板齿轮覆盖层与单文件 CSS token 体系；宿主槽位不可用时 MUST 跳过该入口注册并记录 `warn`。
- 快捷键 SHALL 绑定语义键 `K`（桌面 `primary+K`、Web `primary+alt+K`），插件 ID、槽位 key 与数据属性 MUST 与已装插件隔离（C-11）。
- host SHALL 从 core `ToolRegistry` 取 14 个工具定义注册进 dsh 工具运行时（默认全量，含写工具）并注入默认连接 `CoreContext`；停用/重载时 MUST 注销无残留（C-04）；`ConfigStore` 将壳 `connections[].url` 映射为 core `baseUrl`。
- 配置页 SHALL 管理连接（含 `deploymentMode?` 预留，`connections` 为空时允许 `defaultConnection` 为空）与工作区绑定；token 走 credential-ref；`settings.update` 仅更新连接与面板配置，绑定唯一经 `bindings.update` 按 `workspaceId` 合并并经 host 串行写入队列防并发覆盖，写入经 core `normalizeScope`。
- 工作区绑定 SHALL 仅属本壳：有绑定才查询展示，未绑定 MUST NOT 查询或展示记录；面板内提供内联绑定/编辑/解绑入口，与配置页共用读写函数。
- dsh 壳 SHALL 提供 `jira_panel_bind`、`jira_panel_get_binding`、`jira_panel_unbind` 工具供 AI 对话配置绑定并触发面板刷新，无工作区返回 `validation`。
- 面板 SHALL 提供页签式紧凑 tab 条、轻量 tab 列表与共享查询上下文；首期仅 `issues` tab，默认按 `updated` 降序展示轻量列表（默认每页 30 条，面板内提供翻页与用户可调页大小控制）、只读详情钻取（含自描述扩展与自定义字段区，超长文本默认折叠）、自研轻量 wiki 白名单渲染（覆盖描述、评论与文本类自定义字段，禁 `<img>`）、附件按文件名匹配链接与 Issue 跳转链接；面板 MUST NOT 设写操作入口（C-14），client 侧通过请求序号与 `AbortController` 丢弃过期响应，轮询不重置内联表单且详情态不打断阅读，AI 写工具成功后在详情态同时重拉详情与评论。
- 自建路由 SHALL 统一 `/jira/api` 前缀、全部 POST；仅需要解析当前工作区的路由强制要求 POST body 顶层 dsh 宿主 `sessionId` 并由 host 校验存在，现有 15 条配置/绑定/元数据/显式查询路由均不强制要求 `sessionId`。

## Capabilities

### New Capabilities

- `dsh-integration`: dsh 插件入口、槽位注册与不可用跳过、host 注册 core 14 工具、快捷键、样式 token 与 host/client 通信
- `dsh-config`: 连接配置、凭据引用、工作区绑定存储与面板配置
- `workspace-binding`: 工作区解析、绑定生效与未绑定空态、面板内联绑定与 AI 绑定工具
- `panel-issues`: 页签式面板骨架、Issue 列表与只读详情钻取、wiki/附件/跳转链接与加载刷新

### Modified Capabilities

None.

## Impact

- 仅依赖 `@jira-bridge/core`；实现并注入 core 定义的 port，不形成反向包依赖（C-01）；core 不感知工作区（C-02）。
- 跨仓契约与硬约束版本以本仓 `package.json` 精确依赖的 `@jira-bridge/core` 版本为准，随包核对 `core-contract.md` 与 `07-config-and-constraints.md` 两份规范文件（C-15）。
- 与已装 `dsh-jenkins-panel`、`dsh-jira-tasks` 的槽位与快捷键保持隔离（C-11）。
