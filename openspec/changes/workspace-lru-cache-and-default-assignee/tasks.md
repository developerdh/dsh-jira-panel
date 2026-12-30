## 1. 配置与设置页支持 `panel.workspaceCacheSize`

- [x] 1.1 在 `src/host/config.ts` 新增 `DEFAULT_WORKSPACE_CACHE_SIZE = 3`、`MIN_WORKSPACE_CACHE_SIZE = 1`、`MAX_WORKSPACE_CACHE_SIZE = 8`，扩展 `PanelDisplayConfig` 与 `validatePanelConfig`（缺省兼容 `3`，校验 `1~8` 整数），同步更新 `src/index.ts` Schema 与 `src/client/api.ts` 类型。
- [x] 1.2 在 `src/client/settingsCard.tsx` 的「面板展示」区域新增「工作区缓存数（LRU）」数字输入项（`1~8`，含提示文案与 `panelSummary` 摘要展示），保存后同步生效。

## 2. 工作区 LRU 保活池与同工作空间免重建

- [x] 2.1 新增 `src/client/panel/workspaceKeepAlive.ts` 纯函数模块（`buildWorkspaceCacheKey`、`touchWorkspacePool`、`trimWorkspacePool`），保证业务键不含 `sessionId`、同工作区换绑时淘汰旧键、LRU 上限裁剪正确。
- [x] 2.2 改造 `src/client/panel/panelHost.tsx`：拆分 `WorkspacePanelContainer`（按 `cacheKey` 独立持有 `activeTabId`/`mountedTabs`/`tabSubContexts`/`filterToggleByTab`/`loadingByTab`/`probeSignals`/`hiddenAtRef`），接入 LRU 保活池与 `display: none` 显隐隔离；非当前工作区强制 `visible=false`/`isActive=false` 静音；设置调小 `workspaceCacheSize` 时立即裁剪池；切回缓存工作区超 `refreshIntervalMs` 时复用 `shouldProbeOnActivate` 静默探测。
- [x] 2.3 移除 `src/client/panel/issueListView.tsx`、`src/client/panel/releasesTab.tsx`、`src/client/panel/activityTab.tsx`、`src/client/panel/inlineBindingForm.tsx` 中重置 `useEffect` 依赖里的 `sessionId`，确保同工作空间切会话不重置内部状态，同时保持 `composerBridge` 实时投递到当前活跃会话。

## 3. Issues Tab 默认筛选「指派给我」

- [x] 3.1 在 `src/client/filterJql.ts` 导出 `ISSUES_TAB_DEFAULT_FILTER`（`assignees: ['me']`），保持 `DEFAULT_ISSUE_FILTER` 为全量空筛选（`assignees: []`）。
- [x] 3.2 在 `src/client/panel/issueListView.tsx` 新增 `initialFilter?: IssueListFilter`（初始与上下文重置使用 `initialFilter`，点击「清空筛选」仍重置为 `DEFAULT_ISSUE_FILTER`）；在 `src/client/panel/issuesTab.tsx` 传入 `ISSUES_TAB_DEFAULT_FILTER`，保持 `releasesTab.tsx` L2 默认全部人员。

## 4. 单元测试与校验

- [x] 4.1 补充单元测试覆盖：`validatePanelConfig` 的 `workspaceCacheSize` 边界与缺省兼容、`workspaceKeepAlive` 的同工作空间命中/换绑淘汰/LRU 裁剪、`IssuesTab` 默认 `assignee = currentUser()` 与清空切回全部人员、以及 `ReleasesTab` L2 保持全部人员。
- [ ] 4.2 运行 `pnpm test`、`pnpm typecheck`、`pnpm build`、`pnpm check:boundary`、`pnpm check:contract` 全部通过（沙箱内已完成 `tsc -p tsconfig.client.json`、`tsup`、`build-client`、`check-boundary`、`check-contract` 全部退出码 `0`；Vitest 在沙箱受 Windows `realpath EPERM` 限制，待本机终端跑完 `pnpm test` 后勾选）。
