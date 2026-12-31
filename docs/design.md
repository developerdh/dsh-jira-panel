# dsh-jira-panel 设计

dsh 插件壳仅依赖 `@jira-bridge/core`，负责 dsh 运行时接入、工作区绑定、只读面板界面与配置界面；写操作由 AI agent 经 dsh/MCP 工具完成。core 对外契约与硬约束见随 `@jira-bridge/core` 同版本发布的 `core-contract.md` 与 `07-config-and-constraints.md`（C-15）。

## host 侧接入

- `dsh.plugin.json`：独立 id `dsh-external/dsh-jira-panel`；`main` 指向 host 产物，`client.main` 指向 client 产物；`contributes.tools` 为空，工具由运行时动态注册。
- host 入口注入 `tools`、`credentials`、`webServer`、`sessions`、`workspaceRegistry` 等必要服务，构造 core 实例（`createJiraCore`）并注入 `CredentialsProvider`、`ConfigStore`、`Logger`（属于实现 core port，不构成反向包依赖）。
- `ConfigStore` 实现：`getConnection(name)` / `listConnections()` 把壳 `connections[]` 的 `url` 映射为 core `JiraConnectionConfig.baseUrl`（`apiVersion`/`deploymentMode` 透传预留字段，默认 `timeoutMs` 30000），`getDefaultConnectionName()` 返回 `defaultConnection`；不返回凭据明文。
- `CredentialsProvider` 实现：解析前二次校验 `authRef === credentialRefOf(conn.name)`，并在返回的 `JiraCredential` 中附带 `boundBaseUrl: conn.url` 供 core 执行跨实例凭据隔离校验。
- **注册 core 20 个工具进 dsh 运行时**：host 从 core `ToolRegistry` 取全部 20 个 `ToolDefinition`（`ToolSelectionPolicy` 为 `{ mode: 'all' }`，固定全量），以 `definition.name` / `description` / `inputSchema`（规范 JSON Schema）逐个调用宿主 `tools.register`；校验与 3 个 `jira_panel_*` 工具不重名。每个工具 handler 调用 `definition.execute(args, ctx)`，`ctx` 传入默认连接（`defaultConnection`）作为 `CoreContext.connectionName`；工具入参的 `connection` 由 core 按优先级解析；凭据经壳 `CredentialsProvider` 由 `authRef` 解析为 `JiraCredential`。`ToolResult` 直接映射宿主工具结果（`ok:false` 返回结构化错误 `{ code, message, detail? }`）。
- **停用/重载清理**：插件停用或重载时注销 host 注册的 20 个 core 工具与 3 个绑定工具，并释放 core 实例；不得残留同名工具（C-04）。
- HTTP 路由：注册 `/jira/api` 前缀并显式声明 `auth: 'required'`，透传宿主 `peer`；入口统一执行 owner Peer 校验（非 `owner` 返回 HTTP `403` + `Cache-Control: no-store`）、同源纵深校验（拒绝 `Sec-Fetch-Site: cross-site` 与跨 authority `Origin`/`Referer`，返回 HTTP `403` + `Cache-Control: no-store`）与 `Content-Type: application/json` 校验（否则返回 HTTP `415` + `Cache-Control: no-store`）。通过准入后全部统一 POST、响应统一信封 `{ ok: true, value }` / `{ ok: false, error: { code, message, detail? } }`，常规请求与业务错误保持 HTTP 200；client 侧经 `callApi` 走该通道（并将宿主返回的纯文本 `401`/`403`/`503` 映射为结构化 `JiraApiClientError`），不在浏览器端直接 import host 运行时模块。
- 成功执行任一 core 写工具（`jira_add_comment`、`jira_issue_attachment` 的 `add`/`delete`、`jira_add_worklog`、`jira_transition_issue`、`jira_assign_issue`）后，host 递增面板刷新令牌并通知 client 立即刷新（失败或 `jira_issue_attachment` 的只读 `list` 不触发）；绑定工具写入成功后同样递增刷新令牌。通知通道以宿主实测能力为准，若宿主不支持推送则降级为轻量 `refreshToken` 探测轮询。
- token 经 `ctx.credentials` 的 credential-ref 管理，不进 Config 与日志。

## client 侧接入

| 宿主槽位 | 用途 | 未就绪处理 |
|---|---|---|
| `sidebar.right.pane.tab`（keyed，key=`dsh-jira-panel`） | 右侧栏面板主体，桥接组件闭包捕获 `ctx` 与 `visible` | 右侧栏入口组未就绪即记录 `warn` 并跳过注册，不展示 |
| `sidebarRightTabs.register`（`priority:'extension'`） | 右侧栏页签标题「Jira 面板」与开始页卡片 | 与 `sidebar.right.pane.tab` 同属右侧栏入口组 |
| `main` + `sidebar.panellist` | 全局侧栏入口图标与 `PanelLauncher` | 全局侧栏入口组任一槽位未就绪即记录 `warn` 并跳过注册，不阻塞右侧栏入口组 |
| `settings.section`（id=`dsh-jira-panel`） | 设置页分区，注入 `api = ctx.remote.credentials` | 槽位未就绪记录 `warn` 并跳过该入口注册 |
| `plugins.bundle.config` / `plugins.row.config` | 插件管理页配置入口，与设置页同源 `SettingsCard` | 各自槽位未就绪记录 `warn` 并跳过注册 |
| 快捷键 | 命令 `jira.panel`，语义键 `K`：桌面与 Web 统一 `primary+alt+K`（`Ctrl+Alt+K` / macOS `Cmd+Alt+K`），与已装插件隔离 | — |

- 槽位注册不等待、不重试：可用即注册，不可用记录 `warn` 并放弃该入口注册，不抛未捕获异常、不影响其它入口。已核实的宿主槽位 API 签名见 `docs/reference-facts.md`。
- 面板头部齿轮打开覆盖层，复用同一 `SettingsCard`；顶栏「修改绑定」打开 `InlineBindingForm` 弹窗，写入仍统一经 `bindings.update`（C-10），保存后立即更新本地 `binding` 并通过 `contextKey` 重置与 `refreshSignal` 通知各视图，取消不写回。
- 样式：单文件 CSS + 构建期改写为自执行 JS 注入 `<style data-plugin="dsh-jira-panel">`；`:root` 浅色与 `body[data-ds-dark-theme]` 深色 token 覆盖；`jira_` 类名前缀与 `data-dsh-jira-panel-*` 属性；浮层不透明基底；wiki 渲染内容需覆盖标题、粗体、代码块、链接、列表样式。

## 工作区绑定（仅 dsh 壳概念）

```ts
type WorkspaceBinding = { projectKey?: string; jql?: string }; // 二者互斥
type WorkspaceBindingMap = Record<string, WorkspaceBinding>;  // workspaceId -> binding
```

- 解析 current workspace：两级解析——`ctx.sessions.get(id).cwd` → `workspaceRegistry.resolveByPath(cwd)`；失败时用 `workspaceRegistry.list()` 中 `sessionIds.includes(id)` 兜底；均失败则无绑定。
- 绑定来源：插件配置 `workspaceBindings` 为唯一事实源，配置页统一管理；所有写入入口（配置页、面板内联、AI 工具）经 core `normalizeScope` 校验，按 `workspaceId` 合并写入。
- **绑定唯一写入通道与串行化**：host 侧 `bindings.update` 路由与 AI 绑定工具共用同一绑定读写函数（读-合并-写，仅替换目标 `workspaceId` 项，`binding: null` 删除该项）；host 侧对 `settings.update`、`bindings.update` 与 AI 绑定工具的持久化写入加进程内串行队列（mutex / promise chain），杜绝异步并发写覆盖；`settings.update` 不包含 `workspaceBindings`，不得整段覆盖绑定。
- **未绑定不查询、不展示 Issue 记录**，显示未绑定空态与内联绑定入口；不回落全局默认 JQL。
- 面板内快捷绑定入口：头部显示当前工作区名与绑定状态（项目 KEY 或 JQL）；未绑定时内联表单（项目 KEY 下拉来自 `/project`，或 JQL 输入），已绑定可就地编辑/解绑。
- AI 绑定工具：`jira_panel_bind`、`jira_panel_get_binding`、`jira_panel_unbind`，注册在 dsh 壳，复用壳当前工作区解析，写入经 `normalizeScope` 并按 `workspaceId` 合并并触发面板刷新；当前工作区无法解析时返回 `validation` 结构化错误且不写入绑定；这些工具不进 core 与 MCP。

## 面板界面设计（只读）

- 面板内页签：本壳在右侧栏面板里自建紧凑页签条（横向排列、选中态下划线/胶囊），不采用铺满整行的多 tab 布局；这不是宿主槽位。
- tab 列表为轻量结构，每项自带 `id`/`label`/`render` 与可选 `resolveExternalUrl`，共享 `PanelQueryContext`（当前工作区、绑定 scope、连接、刷新令牌、`isActive`、`probeSignal` 与子上下文上报）。固定顺序注册 `issues`（Issues）→ `releases`（发布版本）→ `activity`（活动日志）三页签：`panelHost` 维护 `mountedTabs`，首次激活时懒挂载、切页通过显隐保活不卸载；`isActive` 为 false 时暂停定时轮询；切回已挂载页签且距上次隐藏达到 `refreshIntervalMs` 时递增 `probeSignal` 触发一次静默后台探测；工作区/绑定/连接变更时通过 `resetKey` 全量重置并回收内存状态。
- 面板头部采用两行结构：第 1 行固定 `42px` 高度（与主会话区标题底线对齐），承载共享项目上下文（`single` / `multiple` / `none` 三态、`customLabel` 优先、`10em` 截断与全称 Tooltip、自绘项目 KEY 多选下拉框与 `[JQL]` 胶囊）及纯图标「修改绑定」/外部打开/设置全局操作；第 2 行为独立标签栏（选中标签与下方内容区同底无缝衔接）与最右侧纯图标操作区（`Issues` 列表态筛选图标位于「刷新」左侧，其余视图仅展示「刷新」）。各标签内部不再重复渲染同名子标题、上下文胶囊或内置刷新按钮。
- 顶栏项目 KEY 多选状态在 `panelHost` 按工作区 `cacheKey` 维度维护，经 `PanelQueryContext` 下发至三个页签与顶部外链解析器；工作区、绑定或连接变更时自动重置，缓存切换时各自保活。
- 刷新令牌按 `activeTab` 隔离（`refreshVersionByTab` + `loadingByTab`），第 2 行刷新按钮仅递增当前激活标签的 `tabRefreshSignal` 并展示其 loading 态；全局 `refreshSignal`（AI 写、绑定成功、设置关闭）继续供非活动标签使用，活动日志仍刻意忽略全局 `refreshSignal`。
- `IssueListView` 为 `issues` 与 `releases` L2 共用的只读列表组件：支持自定义基础 scope、`fixVersions` 系统字段徽章、筛选栏初始展开/折叠（Issues 列表将筛选图标提升至第 2 行标签栏右侧，Releases L2 在版本子头右上角展示并带生效条件数徽标）、分页及只读 `IssueDetailView` 钻取；定时轮询静默更新列表与计数，不触发加载遮罩或闪烁。
- `releases` 页签：统一响应顶栏项目 KEY 多选下拉框（移除页签内重复目标项目选择器）；单一有效项目按服务端分页拉取，多个有效项目以有限并发 4 聚合拉取并在版本卡片展示项目 KEY 徽标，版本计数在后台静默拉取并就地无感更新；无项目/未绑定态展示空态引导且不发起查询（在顶栏选中项目后即刻解除降级）；L2 版本下 Issue 列表（`project = "<KEY>" AND fixVersion = <versionId>`，筛选栏默认折叠、纯图标返回 + 悬浮提示）、L3 只读详情；钻取态取消选中当前项目自动回退 L1；顶部外链随有效项目与 L1/L2/L3 动态解析。
- `activity` 页签：响应顶栏项目 KEY 多选过滤，切换项目选择时重置纯内存水位缓冲并按新范围拉取；采用纯内存水位缓冲（`emittedIds`/`bufferEvents`/`watermark`/`nextStartAt`/`hasMore`），手动「加载更多」严格按时间降序发射 `>= watermark` 条目、本批不足 15 条时自动续拉最多 2 批、`hasMore === false` 时冲刷缓冲区；仅手动刷新、可见页签定时探测与切回超时探测拉取首页，不响应 AI 写工具 `refreshSignal`；顶部首批平滑合并，已下滚或翻批时浮出「有 N 条新活动，点击刷新」提示条；副标题仅展示带本地计数的筛选胶囊（右侧不显示探测间隔文案），时间线卡片保留原型空心圆点与竖向轴线，卡片内部采用行内头像头行、全宽 Issue 引用条、字段变更 diff 胶囊与可展开评论引用块以兼顾窄屏空间。
- 列表与详情的 loading/error/empty 与刷新统一封装，避免重复实现。
- `issues` tab：
  - 顶部共享上下文与刷新已提升至两行头部，内容区直接以筛选条起始。
  - 列表行与排序分页：列表查询默认仅拉取 9 项轻量字段（不含 `description`/`attachment`），默认按 `updated` 降序展示当前页，默认每页 30 条，面板内提供分页控制与用户可调页大小（不固定死页大小，工作区/绑定变更重置回第 1 页，从详情返回保留当前页码与页大小，轮询仅重拉当前页）；列表行展示状态点 + Key + Summary + 状态/类型/优先级 + 指派人 + 更新时间；状态点按 `statusCategory` 着色（`UNKNOWN` 中性色），自定义字段经 `/field` 映射按需扩展、不写死 `customfield_*`。
  - 点击行钻取**只读详情**：描述（`descriptionFormat`）、评论（`bodyFormat`）以及 `Issue.fields` 中的文本类扩展/自定义字段（含 `environment`）均经**自研轻量 wiki→受限 HTML 转换 + 固定白名单**渲染：允许标签 `p`/`br`/`h1`~`h6`/`strong`/`em`/`del`/`code`/`pre`/`ul`/`ol`/`li`/`blockquote`/`a`，仅 `a[href]` 且协议限 `http`/`https` 并附 `target="_blank"` 与 `rel="noopener noreferrer"`；禁止 `<img>`、`script`/`style`/`iframe`、`on*`、`style`/`class`、`javascript:`/`data:`/`vbscript:`/`file:`；未识别 wiki 语法按转义纯文本输出。
  - 扩展与自定义字段区：详情页直接消费 `Issue.fields`（自描述 `IssueFieldValue`：含 `name`/`schemaType`/`value`）展示非空自定义字段与 8 个非空扩展系统字段；超长文本默认折叠并提供「展开/收起」按钮，未识别复杂对象值按安全转义纯文本截断展示。
  - 附件与附件语法：详情展示 `Issue.attachments` 附件清单，图片与非图片均提供完整 `content` URL 点击浏览器打开，并展示 `<baseUrl>/browse/<key>` 跳转链接；wiki `[^filename]`/`!filename!` 按 `Issue.attachments[].filename` 精确匹配首条转为完整链接，未命中保留转义纯文本、不拼假链接、不内联加载图片。
  - 评论输入与流转/指派入口不设在面板内，写操作由 AI agent 经 core 工具完成（C-14）。
  - 轮询、并发竞态与输入态保护：client 侧为列表与详情分别维护递增请求序号（`requestSeq`）并配合 `AbortController`，工作区/会话切换或新拉取触发时中止同通道在途请求并丢弃过期响应。可见时按 `panel.refreshIntervalMs` 轮询：列表态仅刷新列表数据且**不重置/不关闭内联绑定表单及未提交输入**，详情态不自动重绘打断阅读；AI 写工具成功或手动刷新在列表态重拉列表，在**详情态同时重拉当前 Issue 详情与评论**并标记列表脏状态（返回列表时同步刷新）；仅工作区或会话切换时按新工作区重新初始化内联表单（丢弃旧工作区未提交输入）。
- 工作区或会话变化时重新解析绑定并重拉数据。

## 接口契约附录

### host/client 路由

`/jira/api/*` 前缀路由显式声明 `auth: 'required'`，并在入口执行三层防护（宿主准入 + owner Peer 校验 + 全路由同源/`Content-Type: application/json` 校验）；准入/安全拒绝返回 HTTP `401`/`403`/`415`/`503`（带 `Cache-Control: no-store`）。通过入口校验后全部统一 POST、响应统一信封 `{ ok: true, value }` / `{ ok: false, error: { code, message, detail? } }`，常规业务请求与业务错误保持 HTTP 200（错误码见随 core 包发布的 `core-contract.md`）。

**`sessionId` 语义与适用范围**：壳路由的 `sessionId` 是 **dsh 宿主会话标识**（用于解析当前工作区），与 MCP 的 `Mcp-Session-Id` 无任何关系、不可混用。全部 21 条路由中，仅 `workspace.current` 强制要求 POST JSON body 顶层字段 `sessionId: string`（缺失或不存在时返回 `validation`）；其余 20 条路由（配置、绑定、连接元数据、显式参数查询与 `refresh.status`）均豁免 `sessionId`（允许全局设置页与插件管理页在无会话上下文时正常调用 `project.list`、`myself` 等接口）。

| 路由 | `sessionId` | 请求体 payload | `value` |
|---|---|---|---|
| `/jira/api/settings.get` | 不需要 | `{}` | `{ connections, defaultConnection, panel }` |
| `/jira/api/settings.update` | 不需要 | `{ connections, defaultConnection, panel }`（原子更新这三项，**不含 `workspaceBindings`**） | `{ connections, defaultConnection, panel }` |
| `/jira/api/bindings.get` | 不需要 | `{}` | `{ bindings, workspaceNames, workspaces }` |
| `/jira/api/bindings.update` | 不需要 | `{ workspaceId: string, binding: WorkspaceBinding \| null }`（`null` 解绑，按 `workspaceId` 合并） | `{ workspaceId, binding }` |
| `/jira/api/query.search` | 不需要 | `{ scope: JiraQueryScope, startAt?, maxResults?, fields?: string[], connection? }` | `Page<Issue>` |
| `/jira/api/issue.get` | 不需要 | `{ key: string, fields?: string[], connection? }` | `Issue` |
| `/jira/api/issue.comment.list` | 不需要 | `{ key: string, connection? }` | `Comment[]` |
| `/jira/api/issue.worklog.list` | 不需要 | `{ key: string, connection? }` | `Worklog[]` |
| `/jira/api/user.search` | 不需要 | `{ query: string, maxResults?: number, connection? }` | `User[]` |
| `/jira/api/myself` | 不需要 | `{ connection?, inline?: { name?, url, timeoutMs?, token? } }`（`inline` 省略 `token` 时须命中同名已保存连接且归一化 URL 一致） | `User` |
| `/jira/api/project.list` | 不需要 | `{ connection? }` | `Project[]` |
| `/jira/api/status.list` | 不需要 | `{ projectKey?: string, connection? }` | `Status[]` |
| `/jira/api/field.list` | 不需要 | `{ connection? }` | `Field[]` |
| `/jira/api/issuetype.list` | 不需要 | `{ connection? }` | `IssueType[]` |
| `/jira/api/createmeta.get` | 不需要 | `{ projectKey: string, issueTypeId: string, connection? }` | `CreateMeta` |
| `/jira/api/issue.transitions.get` | 不需要 | `{ key: string, connection? }` | `Transition[]` |
| `/jira/api/version.list` | 不需要 | `{ projectKey: string, status?: 'unreleased' \| 'released' \| 'archived' \| 'all', startAt?: number, maxResults?: number, connection? }` | `Page<ProjectVersion>` |
| `/jira/api/version.counts` | 不需要 | `{ versionId: string, connection? }` | `VersionIssueCounts` |
| `/jira/api/activity.list` | 不需要 | `{ scope: JiraQueryScope, startAt?, maxIssues?, maxEvents?, types?, connection? }` | `ActivityPage` |
| `/jira/api/workspace.current` | **必填** | `{ sessionId: string }` | `{ workspaceId, workspaceName, binding, refreshToken }` |
| `/jira/api/refresh.status` | 不需要 | `{}` | `{ refreshToken }` |

写操作（评论、工作日志、流转、指派）由 AI agent 经已注册的 core 工具执行，不设面板 host 写路由。

### Config 字段类型与默认值

| 字段 | 类型 | 默认值 / 校验 |
|---|---|---|
| `connections` | `Array<{ name, url, authRef, timeoutMs, deploymentMode?, apiVersion? }>` | `[]`；`name` 匹配 `^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$` 且大小写不敏感唯一；`url` 匹配 `^https?://.+`；`authRef` 省略或留空时派生 `JIRA_TOKEN_<NAME>`，显式传入非空值必须严格等于 `credentialRefOf(name)`；`timeoutMs` 默认 30000（1000~120000）；`deploymentMode`/`apiVersion` 首期保留不暴露；UI 首期只呈现单连接；经 `ConfigStore` 映射为 core `baseUrl` |
| `defaultConnection` | `string \| undefined` | `connections` 为空时允许 `undefined` / `""`；非空时默认第一个连接名且必须存在于 `connections`（大小写不敏感） |
| `workspaceBindings` | `Record<workspaceId, { projectKey?: string; jql?: string }>` | `{}`；`projectKey` 与 `jql` 互斥且至少一个必填；写入经 core `normalizeScope` 校验，按 `workspaceId` 合并，孤儿绑定保留；仅经 `bindings.update` 写入 |
| `panel.defaultWidth` | `number` | 560（360~960） |
| `panel.refreshIntervalMs` | `number` | 15000（5000~120000） |

token 仅以宿主 credential-ref 形式保存于 `authRef`，不进入 Config。

### AI 绑定工具 Schema

| 工具 | 输入 | 输出 |
|---|---|---|
| `jira_panel_get_binding` | `{}` | `{ workspaceId: string \| null, binding: WorkspaceBinding \| null }` |
| `jira_panel_bind` | `{ projectKey?: string; jql?: string }`（互斥，至少一个，经 `normalizeScope`） | `{ workspaceId: string, binding: WorkspaceBinding }`；无工作区返回 `validation` 结构化错误且不写入 |
| `jira_panel_unbind` | `{}` | `{ workspaceId: string, binding: null }`；无工作区返回 `validation` 结构化错误且不写入 |
