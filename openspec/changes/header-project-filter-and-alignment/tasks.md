# Tasks

## 1. 纯函数：项目多选范围合成与上下文解析

- [x] 1.1 在 `src/client/filterJql.ts` 新增 `prependProjectsToJql` 与 `applyProjectFilterToScope`，并在 `src/client/panel/panelContext.ts` 新增 `resolveSelectableProjects`、`sanitizeSelectedProjectKeys`、`resolveEffectiveProjectKeys` 与 `formatProjectFilterTrigger`；在 `tests/client-logic.test.ts` 与 `tests/panel-header-layout.test.ts` 补齐单项目、多项目、无项目限定、保留 `ORDER BY` 与非法 KEY 断言并验证通过。

## 2. 自绘多选控件与顶栏交互、间距及高度对齐

- [x] 2.1 扩展 `src/client/ui/primitives.tsx` 中的 `JiraMultiSelect`（支持 `sublabel`、`displayLabel`、`tooltip`、`headerSummary`、`emptyText`、`searchable`、`allowClear`、`singleLocked`、`dataAttr`、`anchorClassName`、`active`），不引入原生 `<select>` / `<datalist>` / `title`，并通过 `pnpm typecheck` 验证类型无误。
- [x] 2.2 改造 `src/client/panel/panelHeader.tsx` 与 `src/client/panel/panelHost.tsx`：将顶栏项目 KEY 胶囊替换为 `JiraMultiSelect`（覆盖单项目锁定、多项目多选与无项目限定目录多选，未绑定工作区严格不渲染不查询，C-05），按工作区 `cacheKey` 维护 `selectedProjectKeys` 并纳入 `WorkspacePanelContainer` 的 `memo` 比较；在 `tests/panel-header-layout.test.ts` 验证各状态 SSR 输出与交互契约。
- [x] 2.3 在 `src/client/jira.module.css` 将 `.jira_topBar` 高度调整为 `42px`（`box-sizing: border-box`）以对齐主会话区标题底线，收敛 `.jira_contextGroup` 与下拉控件间距及窄容器回退样式，新增 `.jira_contextKeyAnchor`、`.jira_contextKeySelect`、`.jira_selectOptionSub`、`.jira_multiSearch*` 与 `.jira_badgeProjectKey` 深浅色令牌样式；在 `tests/panel-header-layout.test.ts` 断言 `height: 42px` 与间距规则。

## 3. 三页签联动与外部跳转链接

- [x] 3.1 更新 `src/client/panel/tabs.tsx`、`src/client/panel/issuesTab.tsx` 与 `src/client/panel/issueListView.tsx`：`Issues` 页签消费顶栏 `selectedProjectKeys` 计算有效查询范围与单项目状态元数据，仅切换顶栏项目时重置到第 1 页并保留本地筛选条件，外链同步指向过滤后的项目或 JQL（C-14）；在 `tests/client-logic.test.ts` 验证外链与范围过滤断言。
- [x] 3.2 更新 `src/client/panel/releasesTab.tsx`：移除页签内重复的 `目标项目` 选择器，改为统一消费顶栏 `selectedProjectKeys`；单项目沿用服务端分页，多项目以有限并发（4）聚合版本并展示项目 KEY 徽标，无项目限定 JQL 选中顶栏项目即解除降级空态，钻取态取消选中当前项目自动回退 L1；在 `tests/panel-header-layout.test.ts` 与 `tests/new-tabs-logic.test.ts` 验证多项目合并、切片与渲染断言。
- [x] 3.3 更新 `src/client/panel/activityTab.tsx`：消费顶栏 `selectedProjectKeys` 过滤活动流查询与外链，切换项目选择时重置内存水位缓冲并保持忽略 AI 写工具全局刷新信号（C-14）；在 `tests/new-tabs-logic.test.ts` 验证活动流外链与源码隔离断言。

## 4. 文档同步与全量回归校验

- [x] 4.1 同步更新 `docs/ui-guidelines.md`、`docs/features.md` 与 `docs/design.md`，确保文档仅描述当前实现且与代码及 OpenSpec 规格一致。
- [x] 4.2 运行 `pnpm verify`（`typecheck`、`build`、`check:boundary`、`check:contract`、`test`），确认 21 条 `/jira/api/*` 路由准入、19 个 core 工具 + 3 个 `jira_panel_*` 绑定工具、只读约束（C-14）与全部单测均全绿通过。
