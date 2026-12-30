# Change: 工作区面板 LRU 保活与 Issues 默认指派人筛选

## Why

1. **同工作空间切会话会销毁重建面板**：当前 `panelHost.tsx` 将 `sessionId` 拼接进了 `contextKey`，并在 `issueListView.tsx`、`releasesTab.tsx`、`activityTab.tsx`、`inlineBindingForm.tsx` 的重置 `useEffect` 依赖中包含 `sessionId`。在同一个工作空间内切换不同会话时，即使 `workspaceId`、绑定关系与连接完全一致，三个 Tab 的组件树也会被强制卸载重建，导致筛选条件、翻页位置、Issue 详情页与活动流已加载历史全部丢失并触发多余的 Jira API 请求。
2. **跨工作空间切换缺少保活机制**：开发者常在 2–3 个工作空间之间高频切换查看各自的 Jira 看板；每次切走即销毁导致切回时必须重新加载列表、版本与活动流。引入按 `workspaceId` 维度的 LRU 保活池并允许在设置中配置保留数量（默认 `3`，范围 `1~8`），可在内存可控的前提下消除反复重建。
3. **Issues Tab 默认展示全部人员噪音偏大**：日常进入 Issues Tab 时，用户最先关注的是指派给自己的任务；当前默认「全部人员」需要每次手动点选「指派给我」。

## What Changes

- **配置层（`dsh-config`）**：
  - 在 `panel` 配置中新增 `workspaceCacheSize`（工作区保活 LRU 上限），默认 `3`，合法范围为 `1~8` 的整数；旧配置缺省该字段时向后兼容为 `3`。
  - 在设置页与面板内配置抽屉的「面板展示」分组中提供对应配置项与摘要展示，修改调小后立即淘汰超出上限的旧工作区缓存实例。
- **面板保活层（`panel-header-layout` / `panelHost`）**：
  - 将 `sessionId` 从面板重置键 `contextKey` 及 4 个子组件的重置 `useEffect` 依赖中移除，确保同工作空间内切会话零销毁、零重置、零重拉（同时仍静默校验会话归属工作区，且「添加到当前会话」继续实时投递到当前活跃会话）。
  - 在 `PanelBody` 中实现按工作区维度（`workspaceId | bindingKey | connKey`）隔离的 **LRU 保活容器池**：非当前工作区以 `display: none` 隐藏且强制 `visible=false` / `isActive=false` 静音，不跑后台轮询、不向顶栏上报状态；切回已缓存工作区时复用 `shouldProbeOnActivate` 静默探测刷新；同一工作区修改绑定或切换默认连接时淘汰旧缓存实例。
- **Issues 默认筛选（`panel-issues`）**：
  - `IssuesTab` 初始筛选默认选中「指派给我」（`assignees: ['me']`），筛选条高亮与激活计数正常反映该状态；点击「清空筛选」时仍重置为全部人员（`assignees: []`），方便一键查看全量。
  - 「发布版本」Tab 下钻 L2 的版本 Issues 列表不受影响，仍默认「全部人员」。

## Impact

- Affected specs: `dsh-config`, `panel-header-layout`, `panel-issues`
- Affected files:
  - `src/host/config.ts`、`src/index.ts`、`src/client/api.ts`、`src/client/settingsCard.tsx`
  - `src/client/panel/workspaceKeepAlive.ts`（新增纯函数模块）
  - `src/client/panel/panelHost.tsx`
  - `src/client/panel/issueListView.tsx`、`src/client/panel/issuesTab.tsx`、`src/client/panel/releasesTab.tsx`、`src/client/panel/activityTab.tsx`、`src/client/panel/inlineBindingForm.tsx`
  - `tests/`（补充 LRU 池、跨会话不重建、配置校验、默认筛选单测）
