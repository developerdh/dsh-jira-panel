# Design

## Context

dsh 插件壳从零建立，仅依赖 `@jira-bridge/core`；跨仓权威决策以 `D-xx` 锚点对齐，版本以本仓 `package.json` 精确依赖为准，随包核对决策台账、对外契约与约束表。工作区绑定、配置界面与只读面板均属本壳，core 不感知工作区（D-06、D-18、D-27、D-29、D-60）。

## Goals / Non-Goals

**Goals**
- 与 dsh 宿主既有插件体验对齐的侧栏面板与配置页。
- 按工作区绑定展示对应 Jira 范围，支持只读详情钻取、wiki 白名单渲染、附件与 Issue 跳转链接。
- host 把 core 14 个工具注册进 dsh 运行时，全部 Jira 访问经 core，不在本壳复制业务逻辑；写操作由 AI agent 经 core 工具完成。

**Non-Goals**
- 不实现面板写操作入口、富文本编辑框、附件代理/上传/下载、Cloud v3 请求、创建 Issue、Agile Board/Sprint 视图、工作区全局默认 JQL 回落。
- 不承载跨仓权威基线正文，只通过 `D-xx` 引用。

## Decisions

1. **侧栏与配置三入口同源（D-16、D-23、D-45、D-46、D-57）**
   - 右侧栏 keyed 槽 + 全局入口图标/启动器 + 开始页卡片；设置页、插件管理页、面板齿轮复用同一配置界面与样式 token；`/jira/api` 全 POST，全局配置路由不需 `sessionId`，会话路由必填 dsh 宿主 `sessionId` 并由 host 校验存在（与 MCP `Mcp-Session-Id` 无关，D-55）。
   - 宿主槽位不可用即跳过该入口注册并记录 `warn`，不等待、不重试、不影响其它入口（D-57）。
   - 备选：仅做右侧栏单页签。否决原因会与宿主既有插件交互习惯不一致。
2. **host 注册 core 14 工具（D-28、D-30、D-31、D-51、D-52）**
   - host 从 core `ToolRegistry`（`mode: 'all'`）取 14 个工具注册进 dsh 运行时，`ConfigStore` 将 `url` 映射为 `baseUrl`，默认连接作为 `CoreContext.connectionName`；停用/重载注销工具。
   - 备选：只在对话中暴露 3 个绑定工具。否决原因：面板只读后写操作与查询全部依赖 core 工具，缺失则业务闭环不成立。
3. **工作区绑定只在壳内（D-18、D-19、D-44、D-47、D-55）**
   - 绑定按 `workspaceId` 索引并合并写入，解析沿用宿主 `workspaceRegistry`；所有写入经 core `normalizeScope`；绑定唯一经 `bindings.update` 写入，`settings.update` 不含 `workspaceBindings`；面板内快捷绑定、配置页与 AI 绑定工具（`jira_panel_bind`/`jira_panel_get_binding`/`jira_panel_unbind`）共用同一读写函数并触发刷新；无工作区调用返回 `validation`。
   - 备选：把绑定类型下沉 core。否决原因会向 core 引入 dsh 专属的工作区概念。
4. **未绑定不展示（D-18）**
   - 无绑定时显示空态与绑定入口，不查询、不回落全局默认 JQL，避免展示无关记录。
5. **页签式 tab 与轻量共享上下文（D-20、D-38、D-43、D-57、D-58）**
   - 面板内紧凑页签条，tab 列表自带渲染与共享查询上下文，首期只注册 `issues`；详情只读，自研轻量 wiki→受限 HTML 白名单渲染（禁 `<img>`、限 `http/https` 链接），附件与 wiki 附件语法按文件名匹配输出完整链接、未命中保留转义纯文本，附 Issue 页跳转链接；轮询不重置内联表单输入；AI 写工具成功后立即刷新。
   - 备选：引入完整视图注册框架或面板写操作表单。否决原因在首期仅一个 tab 且写操作由 AI 完成时不必要。
6. **host/client 分层（D-16、D-29、D-51）**
   - client 不 import host 运行时模块，经 `/jira/api` 通信；实现 core 的三个 port 并注入，不构成反向包依赖；token 走宿主凭据引用，不落配置文件；core 错误模型在 host 侧映射为统一信封。

## Risks / Trade-offs

- **宿主槽位/API 版本差异** → 编码前按宿主实测前置任务核对槽位 key、注册签名、工具注册与刷新通知能力，结果记入 `docs/reference-facts.md`；槽位不可用时该入口不注册并记录 `warn`（D-57）。
- **与已装插件冲突** → 独立插件 ID、槽位 key、样式前缀、工具名；快捷键组合在实际安装时核对（D-46）。
- **面板轮询开销** → 仅在可见时按配置间隔刷新，绑定变更与 AI 写工具成功后立即刷新。
- **浏览器未登录 Jira 时附件链接跳登录页** → 由 Jira 自身引导登录，符合 D-43 取舍。
- **每请求 PAT 的日志风险（MCP 侧）** → 本壳不涉及 MCP 会话凭据；dsh 侧 token 走宿主 credential-ref。

## Migration Plan

新建仓库，无既有数据迁移。配置模型从一开始即按多连接设计，配置界面首期只呈现单连接，后续扩展无需改数据结构。
