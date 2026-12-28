# Spec Delta

## ADDED Requirements

### Requirement: 活动日志列表右下角回到顶部与跳至底部按钮
系统 SHALL 在「活动日志」**列表视图**右下角提供竖排两个纯图标按钮（上为「回到顶部」，下为「跳至底部」），点击分别平滑滚动至容器顶部（`scrollTop = 0`）与当前底部（`scrollHeight`）。两个按钮 MUST 仅在列表视图中渲染；当用户切换至其它页签或钻取进入只读 `IssueDetailView` 时 MUST 不可见。按钮 MUST 提供清晰的 `aria-label`、`JiraTooltip` 与 `:focus-visible` 焦点环。

#### Scenario: 初始短列表不显示浮动按钮
- **WHEN** 活动日志首次加载完成且容器不可滚动（`scrollHeight - clientHeight <= 120`）
- **THEN** 「回到顶部」与「跳至底部」两个按钮均隐藏，不占用右下角可视区域

#### Scenario: 长列表滚动位置变化时动态显隐
- **WHEN** 活动日志列表可滚动且用户从顶部滚至中部再滚至底部
- **THEN** 顶部附近（`scrollTop <= 120`）仅显示「跳至底部」；中部同时显示两个竖排按钮；底部附近（`scrollHeight - scrollTop - clientHeight <= 120`）仅显示「回到顶部」；仅剩单个按钮时仍贴合右下角定位

#### Scenario: 点击「加载更多」导致高度增长后即时重算
- **WHEN** 用户已滚至底部（「跳至底部」当前隐藏）并点击「加载更多」追加一批新活动使 `scrollHeight` 增大超过阈值
- **THEN** 系统在条目数或容器尺寸变化后立即重算显隐状态，「跳至底部」按钮自动重新出现，点击可平滑滚动至新的列表底部

#### Scenario: 切换筛选或进入详情时正确更新显示状态
- **WHEN** 用户切换本地筛选胶囊导致列表变短，或点击某条活动进入只读 `IssueDetailView`
- **THEN** 筛选变短后立即重算并隐藏不再需要的按钮；进入详情页时浮动按钮组完全隐藏，返回列表后按当前滚动位置恢复
