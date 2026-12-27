# Design

## Context

`dsh-jira-panel@0.1.0` 已具备单页签 `Issues` 面板、工作区绑定单写路径（C-10）、只读 `IssueDetailView` 与自研轻量 wiki 白名单渲染（C-14）、隔离样式前缀（C-11）以及 host 注册 core 工具的桥接架构（C-01、C-02、C-04）。上游 `@jira-bridge/core@0.2.0` 新增 `listVersions`、`getVersionCounts`、`getActivity` 及 3 个对应 AI 工具后，本仓在单一集成变更中落地「发布版本」「活动日志」两项新页签与 `Issues` 修复版本增强。

## Goals / Non-Goals

**Goals:**
- 将 `@jira-bridge/core` 精确依赖升级至 `0.2.0`（C-15），host 自动全量注册 17 个 core 工具 + 3 个绑定工具（C-04），并新增 `/jira/api/version.list`、`/jira/api/version.counts`、`/jira/api/activity.list` 三条免 `sessionId` 只读 POST 路由。
- 将 `panelHost` 升级为三页签（`Issues` → `发布版本` → `活动日志`）懒挂载保活骨架，支持非激活页签暂停轮询与切回超时静默探测。
- 在 `Issues` 页签支持系统字段 `fixVersions` 徽章并抽取复用 `IssueListView` 供 `发布版本` 二级视图使用。
- 落地只读 `发布版本`（含 JQL 项目词法解析三态降级与三级钻取）与 `活动日志`（含水位缓冲手动加载更多与防打断静默刷新）。

**Non-Goals:**
- 不在面板任何页签中提供版本创建/发布、Issue 编辑、评论提交或状态流转等写操作（严格遵守 C-14，写操作统一由 AI 经 core 工具完成）。
- 不为活动日志引入持久化本地缓存（IndexedDB / localStorage），全部采用纯内存状态并在工作区/绑定/连接变化时清空。
- 不探测或猜测自定义字段作为版本字段，仅展示 Jira 官方系统字段 `fixVersions`（C-07）。

## Decisions

### 1. 三页签顺序与懒挂载保活机制
- **决定**：`PANEL_TABS` 固定顺序为 `issues`（「Issues」）→ `releases`（「发布版本」）→ `activity`（「活动日志」）。`panelHost.tsx` 维护 `mountedTabs: Set<PanelTabId>`，页签首次激活时挂载，之后通过容器样式隐藏/显示保活，并向各页签注入 `isActive: boolean` 与 `lastVisibleAt`（或页签内部记录上次成功同步时间戳）。
- **理由**：活动日志可能已手动加载多批、发布版本可能已穿透至 L2/L3，若切页卸载会导致状态丢失与重复请求；保活同时在 `isActive === false` 时停止定时器，切回且 `Date.now() - lastSyncedAt >= refreshIntervalMs` 时触发一次静默后台探测，兼顾实时性与不打断体验。

### 2. 复用 `IssueListView` 与 L2 默认折叠筛选栏
- **决定**：将 `IssuesTab` 中的筛选栏、列表行（含 `fixVersions` 徽章）、分页器与 `IssueDetailView` 钻取逻辑抽取为共享组件 `IssueListView`，支持外部传入基础 JQL/scope、是否展示 `fixVersions`、筛选栏初始折叠状态（`Issues` 默认展开，`发布版本` L2 默认折叠并通过右上角筛选图标 + 生效计数徽标切换）。
- **理由**：避免两套 Issue 列表/筛选/详情代码分叉，同时在 L2 狭窄侧栏中默认折叠筛选栏以保留首屏列表密度。

### 3. JQL 项目词法解析（`extractProjectsFromJql`）
- **决定**：在 `src/client/filterJql.ts` 中沿用已有词法扫描器风格实现 `extractProjectsFromJql(jql)`：跳过单/双引号字符串与尾部 `ORDER BY`，仅识别顶层合取（`AND`）语义下的正向 `project = <KEY>` 与 `project in (<KEY>, ...)`；若遇到 `!=`、`not in`、`NOT` 或导致项目范围不确定的 `OR` 分支，则判定为无法确定项目并返回空集合。
- **理由**：正则匹配容易被引号内容、`OR` 分支或否定条件误导；保守词法解析可确保只在项目归属无歧义时直连版本列表，其余情况统一进入降级引导空态，并通过「在 JQL 中补充项目」（调用 `/jira/api/project.list` 选项目 + `bindings.update` 唯一写入口，C-10）或「改为项目绑定」安全闭环。

### 4. 活动日志水位缓冲与防打断刷新
- **决定**：`ActivityTab` 在内存中维护 `emittedIds`、`displayedEvents`、`bufferEvents`、`nextStartAt`、`hasMore` 与 `pendingNewCount`。
  - 翻批加载：每次拉取 `activity.list` 返回 `items`、`watermark`、`nextStartAt`、`hasMore`，将新 `items` 与 `bufferEvents` 按 `event.id` 去重并按 `timestamp` 降序排序；当 `hasMore === true` 时仅将 `timestamp >= watermark` 的条目追加到 `displayedEvents`，其余留存 `bufferEvents`；若单次推进新增不足 15 条则自动续拉最多 2 批；`hasMore === false` 时冲刷全部缓冲区。
  - 静默探测：定时轮询或切回超时时仅拉取首页（`startAt: 0`），按 `event.id` 差集计算新增数；若用户在顶部且未翻批则直接合并至顶部，否则更新 `pendingNewCount` 弹出「有 N 条新活动，点击刷新」浮条；不订阅 AI 写工具的 `refreshSignal`。
- **理由**：保证一顺向下加载绝不出现跨批时间乱序，同时彻底避免后台轮询或 AI 写操作在用户阅读历史动态时造成列表跳动。

### 5. 统一返回按钮与外链上下文
- **决定**：L2、L3 与活动详情的返回按钮全部复用现有 `.jira_iconBtn` 纯图标样式加 `JiraTooltip`（不带文字），保持全插件视觉一致。`tabs.tsx` 的 `resolveExternalUrl` 支持读取各页签上报的当前子上下文（如 L1/L2/L3 对应的 `projectKey`/`versionId`/`issueKey`），动态生成准确的 Jira 外部链接。

## Risks / Trade-offs

- **版本列表多版本并发计数请求**：项目未发布版本数量较多时，逐个请求 `version.counts` 可能造成瞬时并发偏高 → 客户端按可见状态分组后采用有限并发队列（如并发 4）拉取，并配合 `AbortController` 与 `requestSeq` 在切项目/切工作区时中止过期请求。
- **跨仓联调期包版本衔接**：开发联调期上游 `@jira-bridge/core@0.2.0` 尚未正式发布时，采用 `pnpm pack` 本地 `.tgz` + 临时 `pnpm-workspace.yaml` `overrides` 验证全量 `pnpm verify`，发版前必须移除临时 override 并以精确 `"0.2.0"` 重建 lockfile（C-15）。
