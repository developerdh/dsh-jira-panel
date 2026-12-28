# Proposal

## Why

当前 `dsh-jira-panel` 仅提供 `Issues` 单一页签，用户在日常研发协作中无法在侧栏直接查看项目的「发布版本」（Releases）进度及版本下属 Issue 明细，也无法追踪项目近期的「活动日志」（Activity）动态。同时，`Issues` 列表尚未展示系统字段 `fixVersions`（修复版本），且面板切页会卸载非活动页签导致筛选与滚动状态丢失。

## What Changes

- 升级 `@jira-bridge/core` 精确依赖至 `0.1.1`（C-15），`host` 自动向 dsh 工具运行时注册全部 17 个核心工具（连同 3 个绑定工具共 20 个，C-04），并新增 3 条免 `sessionId` 的只读 POST 路由：`/jira/api/version.list`、`/jira/api/version.counts`、`/jira/api/activity.list`（C-01、C-02）。
- 升级面板页签骨架为三页签保活架构：页签顺序固定为 **`Issues` → `发布版本` → `活动日志`**；页签首次访问时懒挂载、切换时保活不卸载、非激活页签暂停定时轮询、切回超时（>= 配置轮询间隔）时执行静默后台探测，工作区/绑定/连接变更时全量重置。
- 增强 `Issues` 页签（`panel-issues`）：
  - 列表查询请求系统字段 `fixVersions`（仅采用 Jira 系统字段，不猜测自定义版本字段），在状态/类型/优先级徽章后紧跟展示修复版本徽章（空值不占空间，多值折叠为首个版本 + `+N` 并在提示中列出完整版本）。
  - 抽取可复用的 `IssueListView`（筛选栏、分页与只读 `IssueDetailView` 钻取），供 `Issues` 与 `发布版本` 二级视图共用。
- 新增 `发布版本` 页签（`panel-releases`）：
  - 支持版本状态筛选（默认「未发布」，可切换「已发布」「已归档」）与三级只读钻取：L1 版本列表 → L2 版本下 Issue 列表（纯图标返回按钮 + 默认折叠的复用筛选栏与生效筛选计数徽标）→ L3 只读 `IssueDetailView`（纯图标返回至 L2 并保留状态）；顶部外部跳转链接随层级动态指向 Jira 对应页面（C-14）。
  - 支持 JQL 项目解析与三态降级：解析到单一项目或项目模式直接加载；解析到多项目提供顶部项目下拉切换；无法解析出明确项目时展示降级引导空态，提供「在 JQL 中补充项目」（内联选项目并经 `bindings.update` 保存，C-10）与「改为项目绑定」两个直达操作。
- 新增 `活动日志` 页签（`panel-activity`）：
  - 展示按日期分组（今天/昨天/具体日期）的近期活动时间线，支持本地类型筛选（全部/状态流转/评论/创建与编辑/与我相关）、点击条目钻取只读 `IssueDetailView`（纯图标返回按钮，无文字）、以及基于游标水位与内存缓冲区的手动「加载更多」一顺向下加载。
  - 采用纯内存状态与防打断刷新策略：不设持久化缓存、不响应 AI 写工具触发的自动刷新、副标题右侧不显示探测间隔文案；仅当定时轮询或切回探测到新事件且用户已下滚或翻批时，在顶部浮出「有 N 条新活动，点击刷新」提示条，不打断当前阅读位置；顶部外部链接指向 Jira 项目概要页。

## Capabilities

### New Capabilities
- `panel-releases`: 只读发布版本页签能力，涵盖版本状态筛选、JQL 项目解析三态降级、L1→L2→L3 三级钻取（含默认折叠筛选栏与纯图标返回）及层级外链跳转。
- `panel-activity`: 只读活动日志页签能力，涵盖日期分组时间线、本地筛选、水位缓冲手动加载更多、防打断静默探测刷新、只读详情钻取及外链跳转。

### Modified Capabilities
- `dsh-integration`: host 注册核心工具由 14 个扩展为 17 个（共 20 个工具），并新增 `/jira/api/version.list`、`/jira/api/version.counts`、`/jira/api/activity.list` 三条免 `sessionId` 只读 POST 路由。
- `panel-issues`: 页签骨架扩展为 `Issues` → `发布版本` → `活动日志` 三页签懒挂载保活与切换静默探测机制；`Issues` 列表新增系统字段 `fixVersions` 徽章展示并抽取共享 `IssueListView`。

## Impact

- 受影响依赖：`package.json` 精确锁定 `"@jira-bridge/core": "0.1.1"`（联调期经 `pnpm-workspace.yaml` dev-only override 指向同工作区本地包验证，正式发版前清理，C-15）。
- 受影响模块：host 路由与工具注册层、client 面板宿主（`panelHost.tsx`、`tabs.tsx`）、JQL 词法工具（`filterJql.ts` / `extractProjectsFromJql`）、共享 `IssueListView`、`ReleasesTab`、`ActivityTab` 及隔离前缀样式表（C-11）。
- 所有新增视图严格保持只读加外部跳转链接（C-14），未绑定工作区下不查询不展示（C-05）。
