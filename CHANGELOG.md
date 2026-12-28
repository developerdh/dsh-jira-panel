# 更新日志

本文件记录本项目的所有重要变更，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，
版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### 新增

- `IssueListView` 列表行与 `IssueDetailView` 顶部操作栏新增「添加到当前会话」星芒纯图标按钮：同步拼装脱敏后的精炼 Issue 上下文引用块（列表态基础元数据、详情态关联/描述摘要/评论与附件概要，≤ 800 字符并附 `jira_get_issue` / `jira_get_comments` 调用引导），以空行分隔追加至当前 dsh 会话输入框且不自动发送；DSH 0.4.x 经会话作用域 `inputActions` 写入，0.2/0.3 或无活跃会话时确定性降级为剪贴板。
- 「活动日志」列表视图右下角新增竖排「回到顶部 / 跳至底部」纯图标按钮，按容器实时高度与 `120px` 阈值动态显隐，滚动、筛选切换、加载更多与 `ResizeObserver` 尺寸变化即时重算；按钮组以 `position: absolute` 挂载于列表视图层，进入只读详情或切页保活隐藏时不串页。
- 客户端零依赖脱敏模块新增 `mockEnvironmentText`，与 `@jira-bridge/core` 对齐 `environment` 字段结构化 Mock 规则，并应用于「添加到会话」详情态引用块；面板只读详情页继续展示 Jira 原始 `environment` 文本。

### 变更

- 声明 `engines.dsh` 与 6 个必需 `@deepseek-ai/dsh-*` `peerDependencies` 范围为 `^0.2.0-rc.2 || ^0.3.0-rc.1 || ^0.4.0-rc.1`，适配 DSH `0.4.x` 并移除未使用的 `@deepseek-ai/dsh-llm` 依赖声明与宿主 `'agents'` 服务注入。
- 调整工作区解析顺序为会话归属索引（`sessionIds`）优先、会话目录（`cwd`）兜底，并支持 DSH 0.4+ 多目录工作区按 `title` / `name` / `environments.mainDirectory` 主目录末段名解析显示名。

## [0.1.1] - 2026-12-27

### 新增

- 面板升级为 `Issues` → `发布版本` → `活动日志` 三页签懒挂载保活骨架：切页不卸载、非激活页签暂停轮询、切回超时静默探测，工作区/绑定/连接变更时全量重置。
- `Issues` 列表请求系统字段 `fixVersions` 并展示修复版本徽章（空值不占位、多值折叠为首个版本 + `+N` 并在提示中列出全部）；抽取共享 `IssueListView`（可折叠筛选栏、生效条件数徽标、分页与只读详情钻取）。
- 新增「发布版本」页签：版本状态筛选（未发布/已发布/已归档）、有限并发计数进度、JQL 项目词法解析三态降级（单项目提示、多项目下拉、「在 JQL 中补充项目」/「改为项目绑定」）及 L1→L2→L3 三级只读钻取与层级外链。
- 新增「活动日志」页签：日期分组时间线、本地筛选胶囊、纯内存水位缓冲手动「加载更多」、防打断静默刷新（不响应 AI 写工具刷新信号）与只读详情钻取。
- 新增 `/jira/api/version.list`、`/jira/api/version.counts`、`/jira/api/activity.list` 三条免 `sessionId` 只读 POST 路由（共 18 条路由）；host 全量注册 `@jira-bridge/core@0.1.1` 的 17 个核心工具与 3 个绑定工具（共 20 个）。

### 变更

- `@jira-bridge/core` 精确依赖升级至 `0.1.1`；契约核对脚本的预期工具数同步为 17（仍为 exit 0 警告语义）。

## [0.1.0] - 2026-12-25

### 新增

- 首个公开版本，支持 DeepSeek Harness `^0.2.0-rc.2` 与 `^0.3.0-rc.1`（web profile）。
- 右侧栏只读 Jira 面板与左侧栏全局入口（支持快捷键 `Ctrl+K` / `Cmd+K`、Web `Ctrl+Alt+K`）：
  - 按工作区绑定展示 Issue 列表，默认每页 30 条，面板内可调整页大小与翻页；未绑定时不查询并提供内联绑定入口。
  - 只读详情页支持自研轻量 wiki 白名单渲染（禁 `<img>` 与脚本注入）、扩展与自定义字段展示（超长文本折叠）、附件列表与 Jira 跳转链接。
- 注册 `@jira-bridge/core` 14 个 Jira AI 工具及 3 个工作区绑定工具（`jira_panel_get_binding`、`jira_panel_bind`、`jira_panel_unbind`），写操作或绑定更新成功后自动触发面板刷新。
- 提供设置页分区、插件管理页配置与面板头部覆盖层三处同源配置入口；PAT 经 dsh 凭据服务管理，不落配置明文。
