# Change Proposal: 活动日志页面右下角新增竖排「回到顶部 / 跳至底部」按钮

## Why

在「活动日志」页签中，用户通过手动点击「加载更多」不断拉取历史活动后，时间线高度会显著增长。目前要快速回到顶部查看最新活动或跳至底部继续加载历史，只能持续滚动鼠标滚轮，长列表场景下操作成本较高。

本变更在「活动日志」列表视图右下角新增竖排的「回到顶部」与「跳至底部」两个纯图标按钮，并根据容器实时高度、初始加载与「加载更多」后的动态高度变化精确控制两个按钮的显隐，同时固化定位与样式约束，避免实现偏差。

## What Changes

- 在 `ActivityTab`（`src/client/panel/activityTab.tsx`）的**列表视图**右下角新增竖排浮动按钮组（上为「回到顶部」，下为「跳至底部」）。
- 基于容器实时 `scrollTop`、`scrollHeight`、`clientHeight` 动态控制显隐（阈值 `120px`）：
  - 列表不可滚动时（`scrollHeight - clientHeight <= 120`）全部隐藏；
  - 列表可滚动时，「回到顶部」仅在 `scrollTop > 120` 时显示，「跳至底部」仅在 `scrollHeight - scrollTop - clientHeight > 120` 时显示。
- 除 `scroll` 事件外，在活动条目数变化（首次加载完成、「加载更多」追加批次、切换筛选胶囊）及 `ResizeObserver` 尺寸变化时即时重算显隐状态。
- 严格固化 CSS 定位与主题样式（禁止 `position: fixed`、采用 `position: absolute` 挂载于列表视图层、滚动区预留 `padding-bottom: 56px`、`jira_` 前缀隔离、高不透明浅/深色基底、仅显示单按钮时贴合右下角）。
- 切换至其它页签或钻取进入只读 `IssueDetailView` 时自动隐藏浮动按钮组。

## Capabilities

### Modified Capabilities
- `panel-activity`：补充活动日志列表右下角竖排「回到顶部 / 跳至底部」按钮、动态高度重算与显隐控制要求。

## Impact

- **`dsh-jira-panel`**：仅涉及 `src/client/panel/activityTab.tsx`、`src/client/jira.module.css` 及对应纯函数单元测试；不涉及 `jira-bridge`、Host 路由或其他页签。
