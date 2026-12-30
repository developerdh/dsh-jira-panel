# Design: 工作区面板 LRU 保活与 Issues 默认指派人筛选

## 1. 配置扩展：`panel.workspaceCacheSize`

- **常量定义**（`src/host/config.ts`）：
  - `DEFAULT_WORKSPACE_CACHE_SIZE = 3`
  - `MIN_WORKSPACE_CACHE_SIZE = 1`
  - `MAX_WORKSPACE_CACHE_SIZE = 8`
- **Schema 与校验**：
  - `PanelDisplayConfig` 新增 `workspaceCacheSize: number`。
  - `validatePanelConfig` 在字段缺省时回退 `DEFAULT_WORKSPACE_CACHE_SIZE`（兼容已有 `settings.json`），存在时校验为 `1~8` 的整数，越界抛 `JiraBridgeError('validation', ...)`。
  - `src/index.ts` Cordis `Schema` 同步声明 `workspaceCacheSize: Schema.number().default(DEFAULT_WORKSPACE_CACHE_SIZE)`。
  - `src/client/settingsCard.tsx` 在「面板展示」分组中新增数字输入框（`min=1`, `max=8`, `step=1`），标签「工作区缓存数（LRU）」，说明「跨工作区切换时最多保留的面板实例数（1~8，设为 1 仅保留当前工作区）」，并在 `panelSummary` 中附加 `· 缓存 ${savedPanel.workspaceCacheSize} 个工作区`。

## 2. 纯函数 LRU 池管理：`src/client/panel/workspaceKeepAlive.ts`

抽离零 React 依赖的纯函数模块，便于单测验证边界：

```ts
export interface WorkspacePoolEntry {
  readonly cacheKey: string;      // `${workspaceId}|${bindingKey}|${connKey}`（不含 sessionId）
  readonly workspaceId: string;
  readonly binding: WorkspaceBinding | null;
  readonly workspaceName: string | null;
}
```

- `buildWorkspaceCacheKey(workspaceId, binding, connectionName)`:
  - 仅依赖 `workspaceId`、`binding` 序列化与 `connectionName`，**严禁包含 `sessionId`**。
  - `workspaceId` 为 `null`（未关联工作区状态）时不入 LRU 池，直接走轻量无工作区占位态。
- `touchWorkspacePool(pool, entry, limit)`:
  - 若 `pool` 中已存在同 `cacheKey`，更新其元数据并移至队尾（MRU）。
  - 若 `pool` 中存在同 `workspaceId` 但 `cacheKey` 不同（说明该工作区修改了绑定或切换了连接），移除旧条目，避免同一工作区残留两份 DOM。
  - 将新条目追加到队尾；若长度超过 `clamp(limit, 1, 8)`，从队首（LRU）裁剪超出部分。
- `trimWorkspacePool(pool, limit, activeCacheKey?)`:
  - 当用户在设置中调小 `workspaceCacheSize` 时调用，保留 `activeCacheKey` 并将总长度裁剪至 `limit`。

## 3. `PanelBody` 容器拆分与静音隔离（`src/client/panel/panelHost.tsx`）

### 3.1 为什么必须拆分 `WorkspacePanelContainer`
当前 `PanelBody` 将 `activeTabId`、`mountedTabs`、`tabSubContexts`、`filterToggleByTab`、`loadingByTab`、`probeSignals`、`hiddenAtRef` 全部放在单一顶层 state 中。若跨工作区保活多个实例，这些状态必须**按工作区独立持有**，否则切换工作区时会导致：
- 后台工作区的 `loading` / `filterToggle` / `subContext` 覆盖当前顶栏状态；
- 后台工作区响应当前工作区的 `refreshSignal` 产生无效请求。

### 3.2 拆分结构
- **`PanelBody`**（顶层协调器）：
  - 订阅 `sessionId = useSessionId(ctx)`，每次 `sessionId` 变化静默调用 `loadCurrentWorkspace(sessionId)`（带 `preserveOnError: true` 防瞬时闪断）。
  - 维护 `workspacePool: WorkspacePoolEntry[]`，仅当 `workspaceId` 非空时 `touchWorkspacePool`。
  - 维护按 `cacheKey` 索引的顶栏投影回调（仅当 `entry.cacheKey === activeCacheKey` 时，将子容器上报的 `activeTabId`、`loading`、`filterToggle`、`subContext`、`externalLink` 渲染到顶栏 `PanelHeader` 和 `PanelTabBar`）。
  - 渲染 `workspacePool.map(entry => <WorkspacePanelContainer key={entry.cacheKey} isCurrent={entry.cacheKey === activeCacheKey} ... />)`，外层容器通过 `style={{ display: isCurrent ? 'flex' : 'none' }}` 控制显隐。
  - `visible` 传给子容器为 `visible && !settingsOpen && isCurrent`。
- **`WorkspacePanelContainer`**（单工作区独立保活单元）：
  - 持有该工作区独立的 `activeTabId`、`mountedTabs`、`tabSubContexts`、`filterToggleByTab`、`loadingByTab`、`refreshVersionByTab`、`probeSignals`、`hiddenAtRef`。
  - 当 `isCurrent` 从 `true -> false`：记录 `hiddenAtRef.current[activeTabId] = Date.now()`；子 Tab 收到 `visible=false, isActive=false`，立即暂停所有轮询定时器。
  - 当 `isCurrent` 从 `false -> true`：若距离 `hiddenAt` 已超过 `refreshIntervalMs`（经 `shouldProbeOnActivate` 判定），仅对当前 `activeTabId` 递增一次 `probeSignal` 做后台静默探测，保留滚动位置与浏览态。
  - 当 `refreshSignal`（AI 写工具触发）递增时，仅当前活跃工作区转发给自身子 Tab，非当前工作区标记脏或等待切回时 `probeSignal` 刷新。

### 3.3 移除 `sessionId` 引起的次级重置
以下 4 处 `useEffect` 依赖数组中移除 `sessionId`（保留最新的 `sessionId` prop 供保存绑定/会话桥使用）：
- `src/client/panel/issueListView.tsx`（第 238 行）
- `src/client/panel/releasesTab.tsx`（第 197 行）
- `src/client/panel/activityTab.tsx`（第 129 行）
- `src/client/panel/inlineBindingForm.tsx`（第 56 行）

## 4. Issues Tab 默认指派人筛选

- 在 `src/client/filterJql.ts` 中保持 `DEFAULT_ISSUE_FILTER`（`assignees: []`）作为「全量无筛选」基准，新增导出：
  ```ts
  export const ISSUES_TAB_DEFAULT_FILTER: IssueListFilter = {
    keyword: '',
    statuses: [],
    issueTypes: [],
    assignees: ['me'],
  };
  ```
- `IssueListViewProps` 新增可选属性 `initialFilter?: IssueListFilter`（缺省为 `DEFAULT_ISSUE_FILTER`）：
  - 初始 `useState<IssueListFilter>(() => initialFilter)`，并在工作区/绑定/scope 重置时回到 `initialFilter`。
  - 点击「清空筛选」（`handleResetFilters`）时仍重置为 `DEFAULT_ISSUE_FILTER`（`assignees: []`，即「全部人员」），保证用户一键可看全部 Issue，不会被「清空后依然只看自己」困惑。
- `IssuesTab` 传入 `initialFilter={ISSUES_TAB_DEFAULT_FILTER}`；`ReleasesTab` 下钻 L2 不传（继续默认全部人员）。
- 筛选按钮角标与高亮沿用现有 `activeFilterCount` 逻辑：默认选中「指派给我」时显示已选 1 项并高亮，清晰提示当前处于「指派给我」视图。
