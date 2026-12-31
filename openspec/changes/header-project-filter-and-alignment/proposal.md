# Proposal

## Why

当前面板顶栏的项目 KEY 仅以静态胶囊展示，用户在多项目 JQL 或未限定项目的 JQL 绑定下无法直接按项目 KEY 快速过滤三个页签数据；同时面板第 1 行顶栏底部分割线比 DSH 主会话区底部分割线偏高，视觉未对齐。

## What Changes

- 顶栏项目 KEY 胶囊 SHALL 替换为统一自绘的多选下拉框（`JiraMultiSelect`），在已绑定工作区的单项目、多项目与无项目限定三态下均可用，未绑定工作区 MUST 不渲染该控件且不发起查询（C-05）：
  - 单项目绑定或单项目 JQL 时，下拉框 SHALL 仅提供该唯一项目编号选项并保持选中锁定。
  - 多项目 JQL 时，下拉框 SHALL 列出全部解析项目并支持多选过滤；清空后恢复为绑定范围内的全部项目。
  - 无项目限定 JQL 时，下拉框 SHALL 提供当前连接可用项目目录并支持多选过滤（选项超过 8 项时提供下拉内搜索）；清空后恢复为无项目限定的原始 JQL。
- 顶栏各元素间距 SHALL 重新收敛，保证窄容器下不挤压右侧操作按钮且不引入原生 `<select>` 或 `title`。
- 下方三个页签（`Issues`、`发布版本`、`活动日志`）及顶栏外部跳转链接 SHALL 统一受顶栏多选项目 KEY 影响；`发布版本`在多项目生效时聚合展示各项目版本并标注项目 KEY，移除页签内重复的目标项目选择器，保持全面板只读（C-14）。
- 顶栏（`.jira_topBar`）高度 SHALL 提升至 `42px`（`box-sizing: border-box`），使其底部分割线与 DSH 主会话区标题底部分割线对齐。

## Capabilities

### New Capabilities

### Modified Capabilities
- `panel-header-layout`: 顶栏项目 KEY 胶囊升级为多选下拉框（覆盖单项目、多项目与无项目限定三态）、优化顶栏元素间距并将顶栏高度调整为 `42px` 以对齐主会话区底线。
- `panel-issues`: `Issues` 页签列表查询、状态元数据与外部跳转链接响应顶栏多选项目 KEY 过滤，且仅切换顶栏项目过滤时保留当前页签本地筛选条件。
- `panel-releases`: `发布版本` 页签统一响应顶栏多选项目 KEY，多项目时聚合展示版本列表与项目 KEY 徽标并移除页签内重复目标项目下拉；无项目 JQL 选中顶栏项目后立即解除降级空态。
- `panel-activity`: `活动日志` 页签活动流查询与外部跳转链接响应顶栏多选项目 KEY 过滤，切换项目选择时重置内存水位缓冲并按新范围加载。

## Impact

- Client UI 与纯函数：`src/client/filterJql.ts`、`src/client/panel/panelContext.ts`、`src/client/ui/primitives.tsx`、`src/client/panel/panelHeader.tsx`、`src/client/panel/panelHost.tsx`、`src/client/panel/tabs.tsx`、`src/client/panel/issuesTab.tsx`、`src/client/panel/issueListView.tsx`、`src/client/panel/releasesTab.tsx`、`src/client/panel/activityTab.tsx`、`src/client/jira.module.css`。
- 不改动 `/jira/api/*` 21 条路由契约、host 注册的 19 个 core 工具与 3 个 `jira_panel_*` 绑定工具（C-04、C-10、C-14、C-15）。
- 同步更新单元测试与 `docs/ui-guidelines.md`、`docs/features.md`、`docs/design.md`。
