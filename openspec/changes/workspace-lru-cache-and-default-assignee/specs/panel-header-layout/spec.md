# Spec Delta

## ADDED Requirements

### Requirement: 同工作空间切会话不重建与跨工作空间 LRU 保活
右侧栏面板 SHALL 以工作区业务键（`workspaceId | binding | connection`）而非 `sessionId` 作为实例生命周期边界：
1. 在同一工作空间内切换不同会话时，面板 MUST 保持已挂载的 Tab 组件树、筛选条件、分页、详情态、活动流已加载缓冲与滚动位置不销毁、不重置，且不触发多余列表重拉；同时「添加到当前会话」功能 MUST 继续实时投递到当前活跃会话。
2. 在不同工作空间之间切换时，面板 SHALL 通过 LRU 池按 `panel.workspaceCacheSize`（默认 `3`，范围 `1~8`）保活最近访问的工作区面板实例；非当前工作区以 `display: none` 隐藏且强制 `visible=false`、`isActive=false` 静音（暂停后台轮询且不上报顶栏状态）；切回已保活工作区且隐藏时长达到 `refreshIntervalMs` 时，仅对当前激活 Tab 触发一次静默探测刷新。
3. 当同一工作区的绑定关系或默认连接发生变化时，系统 MUST 淘汰该工作区的旧缓存实例并以新业务键重建。

#### Scenario: 同工作空间切换会话保留全部浏览态
- **WHEN** 用户在工作空间 A 的会话 1 中展开了某个 Issue 详情或在活动日志加载了多页，随后切换到工作空间 A 的会话 2
- **THEN** 右侧栏面板不卸载重建，保持原有 Tab、详情页、筛选条件与滚动位置，且不重发初始化列表请求

#### Scenario: 跨工作空间切换命中 LRU 缓存与淘汰
- **WHEN** `workspaceCacheSize` 为 `3`，用户依次访问工作区 A、B、C 后切回 A
- **THEN** 工作区 A 瞬时恢复此前保活的 DOM 与状态，且不触发销毁重建
- **WHEN** 用户继续访问第 4 个工作区 D
- **THEN** 按 LRU 淘汰最久未访问的工作区 B，池内保留 C、A、D 三个实例
