# Tasks

## 1. 依赖升级与 host 桥接扩展

- [x] 1.1 保持 `package.json` 精确依赖 `"@jira-bridge/core": "0.1.1"`，联调期仅通过 `pnpm-workspace.yaml` 的 dev-only override `"@jira-bridge/core": "file:../jira-bridge/packages/core"` 指向同工作区本地构建；运行 `pnpm install --no-frozen-lockfile --trust-lockfile` 与 `pnpm check:contract` 验证契约版本对齐（C-15）
- [x] 1.2 在 host 路由层新增 `/jira/api/version.list`、`/jira/api/version.counts`、`/jira/api/activity.list` 三条免 `sessionId` 的只读 POST 路由及对应 client API 封装，并编写单测验证统一信封、错误码透传与免 `sessionId` 语义
- [x] 1.3 更新 host 工具注册与停用清理测试，验证 host 全量注册 17 个 core 工具与 3 个绑定工具（共 20 个、无重名）并在停用/重载时完整注销（C-04）

## 2. 三页签保活骨架与 Issues 页签增强

- [x] 2.1 更新 `src/client/panel/tabs.tsx` 与 `src/client/panel/panelHost.tsx`：按 **`Issues` → `发布版本` → `活动日志`** 顺序注册三页签，实现首次访问懒挂载、切页显隐保活不卸载、非激活页签暂停轮询、切回超时（>= `refreshIntervalMs`）触发静默后台探测及工作区/绑定/连接变更全量重置，并编写单测验证保活状态与超时探测触发条件
- [x] 2.2 在 `Issues` 列表查询中请求系统字段 `fixVersions`，在状态/类型/优先级徽章后紧跟渲染修复版本徽章（空值不渲染、多值折叠为首个版本 + `+N` 并于 `JiraTooltip` 列出完整版本，不猜测自定义字段，C-07），并编写单测覆盖单值、多值与空值场景
- [x] 2.3 从 `IssuesTab` 抽取可复用 `IssueListView` 组件（支持自定义基础 scope、筛选栏初始展开/折叠配置、右上角筛选图标与生效条件数徽标、分页及只读 `IssueDetailView` 钻取），验证 `Issues` 页签既有交互与单测全部通过

## 3. JQL 项目解析与发布版本页签

- [x] 3.1 在 `src/client/filterJql.ts` 实现词法级 `extractProjectsFromJql`（跳过引号字符串与 `ORDER BY`、识别正向 `project = KEY` / `project in (...)`、排除否定与歧义 `OR` 分支）以及补充项目前置拼接工具，并编写单测覆盖单项目、多项目、引号干扰、否定条件与 `OR` 降级场景
- [x] 3.2 实现 `ReleasesTab`（L1 版本列表）：支持默认「未发布」及「已发布」「已归档」状态筛选、有限并发拉取各版本计数进度、JQL 三态处理（单项目轻量来源提示、多项目顶部下拉切换、无法解析时展示降级引导空态并提供「在 JQL 中补充项目」调用 `project.list` 预览并经 `bindings.update` 保存与「改为项目绑定」直达操作，C-10），并编写单测验证三态切换与引导写回
- [x] 3.3 实现 `ReleasesTab` L2 版本下 Issue 列表（`project = "<KEY>" AND fixVersion = <versionId>`）与 L3 只读 `IssueDetailView` 三级钻取：L2/L3 均使用纯图标 `.jira_iconBtn` 返回按钮加 `JiraTooltip`（不带文字），L2 复用 `IssueListView` 且筛选栏默认折叠，顶部外链随 L1/L2/L3 动态切换至对应 Jira 页面（C-14），并编写单测验证钻取返回状态保留与外链地址

## 4. 活动日志页签

- [x] 4.1 实现 `ActivityTab` 时间线与本地筛选：标题为「活动日志」，按日期分组（今天/昨天/具体日期）展示创建、字段变更与评论条目，提供本地筛选胶囊（全部/状态流转/评论/创建与编辑/与我相关），副标题右侧不显示探测间隔文案，未绑定不查询（C-05），严格只读（C-14）
- [x] 4.2 实现纯内存水位缓冲与手动「加载更多」引擎（`emittedIds`/`bufferEvents`/`watermark`/`nextStartAt`/`hasMore`）：工作区/绑定/连接变更时清空内存状态，翻批严格按时间降序发射 `>= watermark` 条目并在本批条目不足时有限自动推进、`hasMore === false` 时冲刷缓冲区，并编写单测验证乱序防护、去重与末批冲刷
- [x] 4.3 实现防打断静默刷新与详情钻取：不响应 AI 写工具触发的面板刷新信号，仅通过手动刷新、可见页签定时静默探测与切回超时探测拉取首页；顶部首批平滑合并，已下滚或翻批时不重置列表并在顶部浮出「有 N 条新活动，点击刷新」提示条；点击活动条目进入只读 `IssueDetailView`（纯图标返回保留原列表与滚动位置），外链指向项目概要页或 JQL 降级页，并编写单测验证防打断与 AI 写信号隔离

## 5. 样式隔离、跨仓联调与最终收口

- [x] 5.1 补充三页签、版本卡片、三级钻取头部、活动时间线与新活动提示浮条的隔离前缀样式（`jira_` / `data-dsh-jira-panel-*`，C-11），核验宿主浅色与深色主题下的可读性与对比度
- [ ] 5.2 运行全量 `pnpm verify`（`typecheck && build && check:boundary && check:contract && test`）通过，并在真实 dsh + Jira DC 环境完成三页签、JQL 三态降级、版本穿透筛选、活动加载更多与防打断刷新的端到端联调验收
- [ ] 5.3 待 `@jira-bridge/core@0.1.1` 正式发版后，移除 `pnpm-workspace.yaml` 中 dev-only override、以精确 `"0.1.1"` 重建 `pnpm-lock.yaml`、同步更新 `openspec/config.yaml` 中工具数与路由数上下文，并再次运行 `pnpm verify` 全绿

## Workflow follow-up

- 端到端联调验收通过并完成 `0.1.1` 正式依赖收口后，同步主规格并归档 `add-releases-and-activity-tabs`。
