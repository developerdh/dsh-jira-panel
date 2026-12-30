# panel-activity Specification

## Purpose

Provides a read-only Activity Log tab in the dsh Jira panel that aggregates recent issue creations, field changes, and comments into a date-grouped timeline with manual watermark pagination and non-disruptive background refresh.

## Requirements

### Requirement: 活动日志时间线与本地筛选
系统 SHALL 提供标题为「活动日志」的只读页签，按日期分组（今天、昨天及具体日期）倒序展示近期活动流，支持本地筛选（全部、状态流转、评论、创建与编辑、与我相关）；副标题右侧 MUST NOT 展示探测间隔说明文案；未绑定工作区时不查询不展示（C-05），面板不设写操作入口（C-14）。

#### Scenario: 展示按日期分组的活动流与本地筛选
- **WHEN** 工作区已绑定且活动数据拉取成功，用户切换「评论」或「与我相关」筛选胶囊
- **THEN** 时间线按日期分组展示匹配条目且不重复请求后端，副标题栏右侧不出现轮询周期文案

### Requirement: 水位缓冲与手动加载更多
系统 SHALL 在客户端纯内存维护活动分页状态（不设持久化缓存，工作区/绑定/连接变更时清空），基于后端返回的 `watermark` 与内存缓冲区严格按时间降序向列表底部追加历史活动；点击「加载更多」时继续拉取下一批并在本批可发射条目不足时自动推进有限批次，待 `hasMore === false` 时清空并输出剩余缓冲区条目。

#### Scenario: 手动加载更多并保持时间顺序连续
- **WHEN** 用户点击活动列表底部的「加载更多」按钮
- **THEN** 系统以 `nextStartAt` 拉取下一批活动，与内存缓冲区合并去重后将时间戳不早于新 `watermark` 的条目顺延追加至列表底部，避免乱序插入

#### Scenario: 拉取至末批冲刷缓冲区
- **WHEN** 某次「加载更多」响应返回 `hasMore: false`
- **THEN** 系统将缓冲区剩余活动全部按时间降序输出至列表底部，并展示已加载全部的结束提示

### Requirement: 防打断刷新与静默探测
系统 SHALL 仅通过手动刷新、页签可见时定时静默探测及切回超时静默探测更新活动流，MUST NOT 响应 AI 写工具触发的面板刷新信号；当静默探测发现新事件 ID 时，若用户处于顶部首批则平滑合并至顶部，若用户已下滚浏览或已加载多批则保持当前列表与滚动位置不变并在顶部浮出「有 N 条新活动，点击刷新」提示条。

#### Scenario: 浏览历史时探测到新活动不打断阅读
- **WHEN** 用户已向下滚动或点击过「加载更多」，后台静默探测发现 N 条未见事件 ID
- **THEN** 当前列表内容与滚动位置不被重置，顶部浮出「有 N 条新活动，点击刷新」提示条；用户点击后回到顶部并刷新展示最新活动

#### Scenario: AI 写工具执行后不自动刷新活动日志
- **WHEN** AI 经 core 写工具成功添加评论或流转状态并触发面板写刷新信号
- **THEN** 「活动日志」页签不因该信号自动发起网络请求或重绘列表

### Requirement: 活动详情钻取与外部跳转
系统 SHALL 支持点击任意活动条目钻取进入只读 `IssueDetailView`，详情顶部提供纯图标返回按钮（带悬浮提示、不带文字）返回活动流并保留原列表与滚动位置；顶部外部跳转链接在项目绑定或可解析单一项目时指向 `<baseUrl>/projects/<KEY>/summary`，否则降级指向 Jira Issues 搜索页（C-14）。

#### Scenario: 点击活动条目查看只读详情并返回
- **WHEN** 用户点击某条活动记录进入只读 Issue 详情页后再点击纯图标返回按钮
- **THEN** 详情页展示完整只读信息，返回后回到活动日志且原列表条目与滚动位置保持不变


### Requirement: 活动日志列表右下角回到顶部与跳至底部按钮
系统 SHALL 在「活动日志」**列表视图**右下角提供竖排两个纯图标按钮（上为「回到顶部」，下为「跳至底部」），点击分别平滑滚动至容器顶部（`scrollTop = 0`）与当前底部（`scrollHeight`）。两个按钮 MUST 仅在列表视图中渲染；当用户切换至其它页签或钻取进入只读 `IssueDetailView` 时 MUST 不可见。按钮 MUST 提供清晰的 `aria-label`、`JiraTooltip` 与 `:focus-visible` 焦点环，并采用半透明高对比配色（浅色与深色主题均与活动区背景有明显区分，图标使用主文本色，hover 切换品牌蓝，配 `backdrop-filter` 防滚动透字）。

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

#### Scenario: 深浅主题下按钮清晰可辨
- **WHEN** 用户分别在浅色与深色主题下滚动活动列表
- **THEN** 两个按钮均带一定透明度且与活动区背景形成明显对比，图标、边框与阴影清晰可辨，滚动内容不透过按钮影响识别
