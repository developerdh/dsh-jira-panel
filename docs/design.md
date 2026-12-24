# dsh-jira-panel 设计

dsh 插件壳仅依赖 `@jira-bridge/core`，负责 dsh 运行时接入、工作区绑定、面板界面与配置界面。对应 D-04、D-06、D-16~D-23。

## host 侧接入

- `dsh.plugin.json`：独立 id `dsh-external/dsh-jira-panel`；`main` 指向 host 产物，`client.main` 指向 client 产物；`contributes.tools` 为空由运行时动态注册。
- host 入口注入 `tools`、`credentials`、`webServer`、`sessions`、`workspaceRegistry`、`agents` 等必要服务，构造 core 实例并注入 `CredentialsProvider`/`ConfigStore`/`Logger` 实现。
- HTTP 路由：注册 `/jira/api` 前缀，统一信封 `{ ok: true, value }` / `{ ok: false, error }`；client 侧经 `callApi` 走该通道，不在浏览器端直接 import host 运行时模块。
- token 经 `ctx.credentials` 的 credential-ref 管理，不进 Config 与日志。

## client 侧接入

| 槽位 | 用途 |
|---|---|
| `sidebar.right.pane.tab`（keyed，key=`dsh-jira-panel`） | 右侧栏面板主体，桥接组件闭包捕获 `ctx` 与 `visible` |
| `sidebarRightTabs.register`（`priority:'extension'`） | 页签标题「Jira 面板」与开始页卡片 |
| `main` + `sidebar.panellist`（两者就绪后注册） | 全局侧栏入口图标与 `PanelLauncher` |
| `settings.section`（id=`dsh-jira-panel`） | 设置页分区，注入 `api = ctx.remote.credentials` |
| `plugins.bundle.config` / `plugins.row.config` | 插件管理页配置入口，与设置页同源 `SettingsCard` |
| 快捷键 | 命令 `jira.panel`，`K`（桌面 `primary+K` / Web `primary+alt+K`），避让已装插件的快捷键与 `dsh-jira-tasks` |

- 面板头部齿轮打开覆盖层，复用同一 `SettingsCard`。
- 样式：单文件 CSS + 构建期改写为自执行 JS 注入 `<style data-plugin="dsh-jira-panel">`；`:root` 浅色与 `body[data-ds-dark-theme]` 深色 token 覆盖；`jira_` 类名前缀与 `data-dsh-jira-panel-*` 属性；浮层不透明基底。

## 工作区绑定（仅 dsh 壳概念）

```ts
type WorkspaceBinding = { projectKey?: string; jql?: string }; // 二者互斥
type WorkspaceBindingMap = Record<string, WorkspaceBinding>;  // workspaceId -> binding
```

- 解析 current workspace：两级解析——`ctx.sessions.get(id).cwd` → `workspaceRegistry.resolveByPath(cwd)`；失败时用 `workspaceRegistry.list()` 中 `sessionIds.includes(id)` 兜底；均失败则无绑定。
- 绑定来源：插件配置 `workspaceBindings` 为唯一事实源，配置页统一管理。
- **未绑定不查询、不展示 Issue 记录**（D-18），显示未绑定空态与内联绑定入口；不回落全局默认 JQL。
- 面板内快捷绑定入口：头部显示当前工作区名与绑定状态（项目 KEY 或 JQL）；未绑定时内联表单（项目 KEY 下拉来自 `/project`，或 JQL 输入），已绑定可就地编辑/解绑；与配置页共用同一读写函数。
- AI 绑定工具：`jira_panel_bind`、`jira_panel_get_binding`、`jira_panel_unbind`，注册在 dsh 壳，写入后触发面板刷新；不进 core 与 MCP。

## 面板界面设计

- 页签式紧凑 tab 条（横向排列、选中态下划线/胶囊），不采用铺满整行的多 tab 布局。
- tab 列表为轻量结构，每项自带 `id`/`label`/`render`，共享 `PanelQueryContext`（当前工作区、绑定 scope、连接、刷新令牌），各自决定展示形态；首期仅注册 `issues` tab，未来新增非列表形态 tab 只需加一项（D-20）。
- 列表与详情的 loading/error/empty 与刷新统一封装，避免重复实现。
- `issues` tab：
  - 顶部：绑定来源（工作区名 · 项目 KEY 或 JQL）、刷新、会话切换。
  - 列表行：状态点 + Key + Summary + 状态/类型/优先级 + 指派人 + 更新时间；自定义字段经 `/field` 映射按需扩展，不写死 `customfield_*`。
  - 点击行钻取详情：描述、评论列表与新增评论；操作条含流转状态（先查 `transitions`）与指派（先查 `user/search`）；支持返回列表。
- 工作区或会话变化时重新解析绑定并重拉数据；面板可见时按 `panel.refreshIntervalMs` 刷新，并在 AI 绑定工具写入后立即刷新。

## 接口契约附录

### host/client 路由

所有写请求使用 `POST`，请求体带 `sessionId` 与可选 `connection`；响应统一信封 `{ ok: true, value }` / `{ ok: false, error: { code, message, detail? } }`，HTTP 状态恒为 200（错误码见 `jira-bridge/docs/core-design.md`）。

| 路由 | 用途 |
|---|---|
| `/jira/api/settings.get`、`/jira/api/settings.update` | 读取与原子更新整段 Config |
| `/jira/api/bindings.get`、`/jira/api/bindings.update` | 读取与更新 `workspaceBindings` |
| `/jira/api/query.search` | 按 `scope` 搜索 Issue |
| `/jira/api/issue.get`、`/jira/api/issue.comment.list`、`/jira/api/issue.comment.add` | Issue 详情与评论 |
| `/jira/api/issue.transitions.get`、`/jira/api/issue.transition`、`/jira/api/issue.assign` | 流转查询/执行与指派 |
| `/jira/api/user.search`、`/jira/api/myself`、`/jira/api/project.list`、`/jira/api/status.list`、`/jira/api/field.list`、`/jira/api/issuetype.list`、`/jira/api/createmeta.get` | 依赖只读查询字典 |

### Config 字段类型与默认值

| 字段 | 类型 | 默认值 / 校验 |
|---|---|---|
| `connections` | `Array<{ name, url, authRef, timeoutMs, apiVersion? }>` | `[]`；`name` 匹配 `^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$` 且大小写不敏感唯一；`url` 匹配 `^https?://.+`；`timeoutMs` 默认 30000（1000~120000）；`apiVersion` 首期保留不暴露；UI 首期只呈现单连接 |
| `defaultConnection` | `string` | 默认第一个连接名；必须存在于 `connections` |
| `workspaceBindings` | `Record<workspaceId, { projectKey?: string; jql?: string }>` | `{}`；`projectKey` 与 `jql` 互斥且至少一个必填 |
| `panel.defaultWidth` | `number` | 560（360~960） |
| `panel.refreshIntervalMs` | `number` | 15000（5000~120000） |

token 仅以宿主 credential-ref 形式保存于 `authRef`，不进入 Config。

### AI 绑定工具 Schema

| 工具 | 输入 | 输出 |
|---|---|---|
| `jira_panel_get_binding` | `{}` | `{ workspaceId: string \| null, binding: WorkspaceBinding \| null }` |
| `jira_panel_bind` | `{ projectKey?: string; jql?: string }`（互斥，至少一个） | `{ workspaceId: string, binding: WorkspaceBinding }` |
| `jira_panel_unbind` | `{}` | `{ workspaceId: string, binding: null }` |
