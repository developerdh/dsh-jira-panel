# dsh-jira-panel 设计

dsh 插件壳仅依赖 `@jira-bridge/core`，负责 dsh 运行时接入、工作区绑定、只读面板界面与配置界面；写操作由 AI agent 经 dsh/MCP 工具完成。对应 D-04、D-06、D-16~D-23、D-26~D-60。core 对外契约见随 `@jira-bridge/core` 同版本发布的契约文件（D-27、D-60）。

## host 侧接入

- `dsh.plugin.json`：独立 id `dsh-external/dsh-jira-panel`；`main` 指向 host 产物，`client.main` 指向 client 产物；`contributes.tools` 为空，工具由运行时动态注册。
- host 入口注入 `tools`、`credentials`、`webServer`、`sessions`、`workspaceRegistry`、`agents` 等必要服务，构造 core 实例（`createJiraCore`）并注入 `CredentialsProvider`、`ConfigStore`、`Logger`（属于实现 core port，不构成反向包依赖，D-29）。
- `ConfigStore` 实现：`getConnection(name)` / `listConnections()` 把壳 `connections[]` 的 `url` 映射为 core `JiraConnectionConfig.baseUrl`（`apiVersion`/`deploymentMode` 透传预留字段，默认 `timeoutMs` 30000），`getDefaultConnectionName()` 返回 `defaultConnection`；不返回凭据明文（D-22、D-52）。
- **注册 core 14 个工具进 dsh 运行时**：host 从 core `ToolRegistry` 取全部 14 个 `ToolDefinition`（`ToolSelectionPolicy` 为 `{ mode: 'all' }`，首期固定全量），以 `definition.name` / `description` / `inputSchema`（规范 JSON Schema）逐个调用宿主 `tools.register`；校验与 3 个 `jira_panel_*` 工具不重名。每个工具 handler 调用 `definition.execute(args, ctx)`，`ctx` 传入默认连接（`defaultConnection`）作为 `CoreContext.connectionName`；工具入参的 `connection` 由 core 按优先级解析（D-30）；凭据经壳 `CredentialsProvider` 由 `authRef` 解析为 `JiraCredential`。`ToolResult` 直接映射宿主工具结果（`ok:false` 返回结构化错误 `{ code, message, detail? }`）（D-28、D-31、D-51）。
- **停用/重载清理**：插件停用或重载时注销 host 注册的 14 个 core 工具与 3 个绑定工具，并释放 core 实例；不得残留同名工具（C-04）。
- HTTP 路由：注册 `/jira/api` 前缀，全部统一 POST；响应统一信封 `{ ok: true, value }` / `{ ok: false, error: { code, message, detail? } }`，HTTP 状态恒为 200；client 侧经 `callApi` 走该通道，不在浏览器端直接 import host 运行时模块（D-45、D-49、D-51）。
- 成功执行任一 core 写工具（`jira_add_comment`、`jira_transition_issue`、`jira_assign_issue`）后，host 递增面板刷新令牌并通知 client 立即重拉当前 tab 数据（失败不触发）；绑定工具写入成功后同样递增刷新令牌（D-19、D-44、D-57）。通知通道以宿主实测能力为准。
- token 经 `ctx.credentials` 的 credential-ref 管理，不进 Config 与日志（D-22）。

## client 侧接入

| 宿主槽位 | 用途 | 未就绪处理 |
|---|---|---|
| `sidebar.right.pane.tab`（keyed，key=`dsh-jira-panel`） | 右侧栏面板主体，桥接组件闭包捕获 `ctx` 与 `visible` | 右侧栏入口组未就绪即记录 `warn` 并跳过注册，不展示 |
| `sidebarRightTabs.register`（`priority:'extension'`） | 右侧栏页签标题「Jira 面板」与开始页卡片 | 与 `sidebar.right.pane.tab` 同属右侧栏入口组 |
| `main` + `sidebar.panellist` | 全局侧栏入口图标与 `PanelLauncher` | 全局侧栏入口组任一槽位未就绪即记录 `warn` 并跳过注册，不阻塞右侧栏入口组 |
| `settings.section`（id=`dsh-jira-panel`） | 设置页分区，注入 `api = ctx.remote.credentials` | 槽位未就绪记录 `warn` 并跳过该入口注册 |
| `plugins.bundle.config` / `plugins.row.config` | 插件管理页配置入口，与设置页同源 `SettingsCard` | 各自槽位未就绪记录 `warn` 并跳过注册 |
| 快捷键 | 命令 `jira.panel`，语义键 `K`：桌面 `primary+K`、Web `primary+alt+K`（D-46），与已装插件隔离 | — |

- 槽位注册不等待、不重试：可用即注册，不可用记录 `warn` 并放弃该入口注册，不抛未捕获异常、不影响其它入口（D-57）。宿主槽位 API 签名待实测核验，结果写入 `docs/reference-facts.md` 后作为实现依据。
- 面板头部齿轮打开覆盖层，复用同一 `SettingsCard`。
- 样式：单文件 CSS + 构建期改写为自执行 JS 注入 `<style data-plugin="dsh-jira-panel">`；`:root` 浅色与 `body[data-ds-dark-theme]` 深色 token 覆盖；`jira_` 类名前缀与 `data-dsh-jira-panel-*` 属性；浮层不透明基底；wiki 渲染内容需覆盖标题、粗体、代码块、链接、列表样式（D-41、D-58）。

## 工作区绑定（仅 dsh 壳概念）

```ts
type WorkspaceBinding = { projectKey?: string; jql?: string }; // 二者互斥
type WorkspaceBindingMap = Record<string, WorkspaceBinding>;  // workspaceId -> binding
```

- 解析 current workspace：两级解析——`ctx.sessions.get(id).cwd` → `workspaceRegistry.resolveByPath(cwd)`；失败时用 `workspaceRegistry.list()` 中 `sessionIds.includes(id)` 兜底；均失败则无绑定。
- 绑定来源：插件配置 `workspaceBindings` 为唯一事实源，配置页统一管理；所有写入入口（配置页、面板内联、AI 工具）经 core `normalizeScope` 校验（D-44），按 `workspaceId` 合并写入（D-47）。
- **绑定唯一写入通道**：host 侧 `bindings.update` 路由与 AI 绑定工具共用同一绑定读写函数（读-合并-写，仅替换目标 `workspaceId` 项，`binding: null` 删除该项）；`settings.update` 不包含 `workspaceBindings`，不得整段覆盖绑定（D-55）。
- **未绑定不查询、不展示 Issue 记录**（D-18），显示未绑定空态与内联绑定入口；不回落全局默认 JQL。
- 面板内快捷绑定入口：头部显示当前工作区名与绑定状态（项目 KEY 或 JQL）；未绑定时内联表单（项目 KEY 下拉来自 `/project`，或 JQL 输入），已绑定可就地编辑/解绑。
- AI 绑定工具：`jira_panel_bind`、`jira_panel_get_binding`、`jira_panel_unbind`（D-44），注册在 dsh 壳，复用壳当前工作区解析，写入经 `normalizeScope` 并按 `workspaceId` 合并并触发面板刷新；当前工作区无法解析时返回 `validation` 结构化错误且不写入绑定；这些工具不进 core 与 MCP（D-19、D-44、D-57）。

## 面板界面设计（只读）

- 面板内页签：本壳在右侧栏面板里自建紧凑页签条（横向排列、选中态下划线/胶囊），不采用铺满整行的多 tab 布局；这不是宿主槽位（D-20）。
- tab 列表为轻量结构，每项自带 `id`/`label`/`render`，共享 `PanelQueryContext`（当前工作区、绑定 scope、连接、刷新令牌），各自决定展示形态；首期仅注册 `issues` tab，未来新增非列表形态 tab 只需加一项（D-20）。
- 列表与详情的 loading/error/empty 与刷新统一封装，避免重复实现。
- `issues` tab：
  - 顶部：绑定来源（工作区名 · 项目 KEY 或 JQL）、刷新、会话切换。
  - 列表行：状态点 + Key + Summary + 状态/类型/优先级 + 指派人 + 更新时间；状态点按 `statusCategory` 着色（`UNKNOWN` 中性色），自定义字段经 `/field` 映射按需扩展、不写死 `customfield_*`（D-48）。
  - 点击行钻取**只读详情**：描述（`descriptionFormat`）与评论（`bodyFormat`）经**自研轻量 wiki→受限 HTML 转换 + 固定白名单**渲染（D-58）：允许标签 `p`/`br`/`h1`~`h6`/`strong`/`em`/`del`/`code`/`pre`/`ul`/`ol`/`li`/`blockquote`/`a`，仅 `a[href]` 且协议限 `http`/`https` 并附 `target="_blank"` 与 `rel="noopener noreferrer"`；禁止 `<img>`、`script`/`style`/`iframe`、`on*`、`style`/`class`、`javascript:`/`data:`/`vbscript:`/`file:`；未识别 wiki 语法按转义纯文本输出。
  - 附件与附件语法（D-43、D-58）：详情展示 `Issue.attachments` 附件清单，图片与非图片均提供完整 `content` URL 点击浏览器打开，并展示 `<baseUrl>/browse/<key>` 跳转链接；wiki `[^filename]`/`!filename!` 按 `Issue.attachments[].filename` 精确匹配首条转为完整链接，未命中保留转义纯文本、不拼假链接、不内联加载图片。
  - 评论输入与流转/指派入口不设在面板内，写操作由 AI agent 经 core 工具完成（D-38、C-14）。
  - 轮询与输入态保护（D-57）：工作区/会话变化时重拉；可见时按 `panel.refreshIntervalMs` 轮询，轮询只刷新 Issue 列表数据，**不重置/不关闭内联绑定表单及未提交输入**；绑定变更或 AI 写工具成功后立即刷新；仅工作区或会话切换时按新工作区重新初始化内联表单（丢弃旧工作区未提交输入）。
- 工作区或会话变化时重新解析绑定并重拉数据。

## 接口契约附录

### host/client 路由

`/jira/api/*` 全部统一 POST；响应统一信封 `{ ok: true, value }` / `{ ok: false, error: { code, message, detail? } }`，HTTP 状态恒为 200（错误码见随 core 包发布的契约文件，D-49、D-51）。

**`sessionId` 语义与适用范围（D-55）**：壳路由的 `sessionId` 是 **dsh 宿主会话标识**（用于 `ctx.sessions.get(sessionId)` 校验与工作区上下文），与 MCP 的 `Mcp-Session-Id` 无任何关系、不可混用。全局配置路由不要求 `sessionId`（发送则忽略）；带 `sessionId` 标记的会话路由必须携带，缺失或 `ctx.sessions.get(sessionId)` 不存在时返回 `validation` 且不发起 Jira 请求。

| 路由 | `sessionId` | 请求体 payload | `value` |
|---|---|---|---|
| `/jira/api/settings.get` | 不需要 | `{}` | `{ connections, defaultConnection, panel }` |
| `/jira/api/settings.update` | 不需要 | `{ connections, defaultConnection, panel }`（原子更新这三项，**不含 `workspaceBindings`**） | `{ connections, defaultConnection, panel }` |
| `/jira/api/bindings.get` | 不需要 | `{}` | `{ bindings: Record<workspaceId, WorkspaceBinding> }` |
| `/jira/api/bindings.update` | 不需要 | `{ workspaceId: string, binding: WorkspaceBinding \| null }`（`null` 解绑，按 `workspaceId` 合并） | `{ workspaceId, binding }` |
| `/jira/api/query.search` | 必填 | `{ scope: JiraQueryScope, startAt?, maxResults?, fields?: string[], connection? }` | `Page<Issue>` |
| `/jira/api/issue.get` | 必填 | `{ key: string, connection? }` | `Issue` |
| `/jira/api/issue.comment.list` | 必填 | `{ key: string, connection? }` | `Comment[]` |
| `/jira/api/user.search` | 必填 | `{ query: string, maxResults?: number, connection? }` | `User[]` |
| `/jira/api/myself` | 必填 | `{ connection? }` | `User` |
| `/jira/api/project.list` | 必填 | `{ connection? }` | `Project[]` |
| `/jira/api/status.list` | 必填 | `{ projectKey?: string, connection? }` | `Status[]` |
| `/jira/api/field.list` | 必填 | `{ connection? }` | `Field[]` |
| `/jira/api/issuetype.list` | 必填 | `{ connection? }` | `IssueType[]` |
| `/jira/api/createmeta.get` | 必填 | `{ projectKey: string, issueTypeId: string, connection? }` | `CreateMeta` |
| `/jira/api/issue.transitions.get` | 必填 | `{ key: string, connection? }` | `Transition[]` |

写操作（评论、流转、指派）由 AI agent 经已注册的 core 工具执行，不设面板 host 写路由。

### Config 字段类型与默认值

| 字段 | 类型 | 默认值 / 校验 |
|---|---|---|
| `connections` | `Array<{ name, url, authRef, timeoutMs, deploymentMode?, apiVersion? }>` | `[]`；`name` 匹配 `^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$` 且大小写不敏感唯一；`url` 匹配 `^https?://.+`；`timeoutMs` 默认 30000（1000~120000）；`deploymentMode`/`apiVersion` 首期保留不暴露；UI 首期只呈现单连接；经 `ConfigStore` 映射为 core `baseUrl`（D-52） |
| `defaultConnection` | `string` | 默认第一个连接名；必须存在于 `connections` |
| `workspaceBindings` | `Record<workspaceId, { projectKey?: string; jql?: string }>` | `{}`；`projectKey` 与 `jql` 互斥且至少一个必填；写入经 core `normalizeScope` 校验，按 `workspaceId` 合并，孤儿绑定保留；仅经 `bindings.update` 写入（D-55） |
| `panel.defaultWidth` | `number` | 560（360~960） |
| `panel.refreshIntervalMs` | `number` | 15000（5000~120000） |

token 仅以宿主 credential-ref 形式保存于 `authRef`，不进入 Config。

### AI 绑定工具 Schema

| 工具 | 输入 | 输出 |
|---|---|---|
| `jira_panel_get_binding` | `{}` | `{ workspaceId: string \| null, binding: WorkspaceBinding \| null }` |
| `jira_panel_bind` | `{ projectKey?: string; jql?: string }`（互斥，至少一个，经 `normalizeScope`） | `{ workspaceId: string, binding: WorkspaceBinding }`；无工作区返回 `validation` 结构化错误且不写入 |
| `jira_panel_unbind` | `{}` | `{ workspaceId: string, binding: null }`；无工作区返回 `validation` 结构化错误且不写入 |
