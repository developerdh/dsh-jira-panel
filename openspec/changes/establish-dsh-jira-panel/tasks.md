# Tasks

## 1. 插件骨架、宿主实测与 host/client 通信

- [ ] 1.1 建立 dsh 插件清单与 host/client 入口，验证清单声明的入口产物存在且独立标识不与已装插件冲突
- [ ] 1.2 建立 `/jira/api` 路由与 client 侧调用通道；全局配置路由（`settings.get/update`、`bindings.get/update`）不需 `sessionId`，会话路由必填 `sessionId` 并由 host 用 `ctx.sessions.get` 校验存在（缺失/不存在返回 `validation` 且不发 Jira 请求）；验证全部请求为 POST、client 不 import host 运行时模块且凭据仅在 host 侧解析（D-49、D-55）
- [ ] 1.3 编码前执行宿主实测前置任务（槽位 key/注册签名、工具注册/注销 API、凭据读取、`ctx.sessions`/`workspaceRegistry`、刷新通知能力、快捷键冲突），结果记录到 `docs/reference-facts.md`，验证未核实事实不写入正式契约

## 2. 侧栏与配置入口

- [ ] 2.1 注册右侧栏 keyed 槽页签、全局侧栏入口/启动器与开始页卡片；槽位可用即注册，不可用记录 `warn` 并跳过该入口注册、不等待重试且不影响其它入口（D-57）
- [ ] 2.2 注册快捷键命令（语义键 `K`：桌面 `primary+K`、Web `primary+alt+K`），验证打开/聚焦面板且不触发其它插件命令
- [ ] 2.3 注册设置页、插件管理页与面板齿轮三处配置入口并复用同一配置界面，验证任一入口保存后其它入口读取一致

## 3. 配置模型、core 接入与工具注册

- [ ] 3.1 定义多命名连接与默认连接配置模型（含 `deploymentMode?` 预留），配置界面首期只呈现单连接，验证命名冲突被拒绝且 token 以宿主凭据引用保存
- [ ] 3.2 定义 `workspaceBindings`、`panel.defaultWidth`、`panel.refreshIntervalMs` 配置字段与校验；`settings.update` 仅原子更新 `connections`/`defaultConnection`/`panel` 且不含 `workspaceBindings`，绑定仅经 `bindings.update` 写入（D-55）
- [ ] 3.3 实现 core 的 `CredentialsProvider`、`ConfigStore`、`Logger` port 并注入宿主实现；`ConfigStore` 将 `connections[].url` 映射为 core `baseUrl`、`defaultConnection` 作为默认连接，验证 core 能够完成一次真实查询且无反向包依赖（D-29、D-52）
- [ ] 3.4 host 从 core `ToolRegistry`（`mode:'all'`）取 14 个工具注册进 dsh 运行时（`inputSchema` 与随包契约一致，与 3 个绑定工具不重名），默认连接注入 `CoreContext`；验证 AI 可调用查询/评论/流转/指派工具，插件停用/重载后工具注销无残留（D-28、D-30、D-51）

## 4. 工作区绑定与 AI 工具

- [ ] 4.1 实现基于当前会话工作目录与会话归属的两级工作区解析，验证切换工作区会话可解析新工作区且无法解析时按未绑定处理
- [ ] 4.2 实现绑定生效与未绑定空态，验证已绑定展示对应范围记录、未绑定不查询不展示且不回落默认 JQL
- [ ] 4.3 实现面板内绑定/编辑/解绑入口并与配置页共用读写函数，验证经 `bindings.update` 按 `workspaceId` 合并、写入经 core `normalizeScope`、保存或解绑后立即生效
- [ ] 4.4 注册 `jira_panel_bind`、`jira_panel_get_binding`、`jira_panel_unbind` 并接通面板刷新，验证 AI 对话绑定后展示对应结果、无工作区返回 `validation` 结构化错误且不写入绑定、工具不进入 core 或 MCP（D-44、D-57）

## 5. 面板骨架与只读 Issues 视图

- [ ] 5.1 实现面板内页签式紧凑 tab 条与轻量 tab 列表，共享查询上下文并仅注册 `issues` tab，验证新增 tab 项无需改面板骨架
- [ ] 5.2 实现 Issue 列表字段、绑定来源提示与刷新/会话切换，验证状态点按 `statusCategory` 着色（`UNKNOWN` 中性色）、自定义字段经字段字典映射且无写死的自定义字段 ID
- [ ] 5.3 实现只读详情钻取：描述（`descriptionFormat`）与评论（`bodyFormat`）经自研轻量 wiki→受限 HTML + 固定白名单渲染（允许 `p`/`br`/`h1`~`h6`/`strong`/`em`/`del`/`code`/`pre`/`ul`/`ol`/`li`/`blockquote`/`a`，仅 `a[href]` 的 `http`/`https` 且附 `target="_blank"` 与 `rel="noopener noreferrer"`，禁 `<img>`/脚本/样式/事件属性/`style`/`class`），返回列表后保留列表状态（D-58）
- [ ] 5.4 实现 `<baseUrl>/browse/<key>` 跳转链接与附件清单（图片与非图片均给完整 `content` URL；wiki `[^filename]`/`!filename!` 按 `Issue.attachments[].filename` 精确匹配首条转链接，未命中保留转义纯文本不拼假链接、不内联加载图片），验证面板无写操作入口（D-43、D-58）
- [ ] 5.5 统一列表与详情的加载、空态、错误与刷新逻辑；轮询仅刷新列表数据、不重置内联绑定表单未提交输入，工作区/会话切换才重置表单；AI 经 core 写工具成功后立即重拉；错误态提供重试入口（D-57）

## 6. 样式与主题

- [ ] 6.1 建立单文件样式与构建期注入，适配宿主浅色/深色 token，验证主题切换后样式跟随、浮层不透明且 wiki 渲染内容样式完整
- [ ] 6.2 统一 `jira_` 类名与 `data-dsh-jira-panel-*` 属性前缀，验证不影响宿主样式及已装插件

## 7. 集成校验

- [ ] 7.1 在目标 dsh profile 安装并打开面板，验证侧栏入口、快捷键、配置页三入口、工作区绑定、只读详情链路与 host 注册的 14 个 core 工具可用，槽位与快捷键冲突实测核对
- [ ] 7.2 运行类型检查、测试与构建，验证产物完整且无对 core 内部实现的直接依赖，随包三份文件与依赖版本一致
