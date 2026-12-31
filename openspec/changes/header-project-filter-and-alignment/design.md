# Design

## Context

参见 `proposal.md`。本变更完全位于插件 client 侧与样式层，不改变 host 侧 21 条 `/jira/api/*` 路由（含 `auth: 'required'`、owner Peer 与同源纵深防护）以及已注册的 19 个 core 工具与 3 个 `jira_panel_*` 绑定工具（C-01、C-02、C-04、C-10、C-14、C-15）。

## Goals / Non-Goals

**Goals:**
- 将顶栏静态项目 KEY 胶囊升级为统一自绘 `JiraMultiSelect` 多选下拉控件，支持单项目、多项目与无项目限定 JQL 三种已绑定形态；未绑定工作区严格不渲染不查询（C-05）。
- 以 `PanelBody` 按工作区 `cacheKey` 维度持有项目多选状态，经 `PanelQueryContext` 统一驱动 `Issues`、`发布版本` 与 `活动日志` 三个页签及顶栏外部跳转链接。
- 将 `.jira_topBar` 高度对齐至 `42px`（`box-sizing: border-box`），并与主会话区标题底部分割线对齐，同时收敛顶栏各元素间距与窄容器回退行为。

**Non-Goals:**
- 不持久化用户临时的顶栏项目下拉过滤到 `workspaceBindings` 配置（修改持久化绑定仍统一经顶栏「修改绑定」与 `bindings.update`，C-10）。
- 不新增 host 路由或修改 `@jira-bridge/core` 接口。

## Decisions

1. **空选语义与单项目锁定**：
   - 多项目与无项目限定 JQL 下，空数组 `[]` 表示「未附加额外项目过滤（沿用原始绑定范围）」，与既有 `JiraMultiSelect` 筛选习惯保持一致，点击单项目 1 次即可完成过滤，点击「清空」即可恢复全量。
   - 单项目模式下，下拉框仅呈现该唯一项目并锁定勾选（`singleLocked: true`、`allowClear: false`），避免单项目下清空出现语义歧义。
   - 替代方案：多项目默认全选。缺点是在多项目场景下只想筛选单个项目时需先清空再选或逐项反选，操作步数更多。
2. **JQL 范围叠加策略**：
   - 新增纯函数 `prependProjectsToJql` 与 `applyProjectFilterToScope`，在保留原 JQL 尾部 `ORDER BY` 的前提下以 `project = "KEY" AND (...)` 或 `project in ("A", "B") AND (...)` 前置收窄。
   - 相比重写原 JQL AST，前置 `AND (...)` 在复杂 `OR` 分支（如 `(project = A AND status = Open) OR (project = B AND priority = High)`）下可严格保留原分支条件，不破坏用户 JQL 语义。
3. **发布版本多项目聚合**：
   - 单一有效项目继续沿用服务端分页 `listVersions`。
   - 多个有效项目时，以有限并发（4）拉取各项目版本并标注 `projectKey`，经纯函数 `mergeMultiProjectVersions` 按发布日期倒序合并并在客户端分页切片；版本计数 `fetchVersionCountsBounded` 仅针对当前页可见条目拉取。
   - 由此移除 `发布版本` 页签内重复的 `目标项目` 选择器，避免顶栏与页签内双下拉冲突。
4. **状态归属与 LRU 缓存兼容**：
   - `selectedProjectKeysByKey` 在 `PanelBody` 按 `cacheKey`（含 `workspaceId|binding|connection`）存储：切换缓存工作区时保留各自选择，工作区/绑定/连接变更时因 `cacheKey` 变化自动归零。
   - `WorkspacePanelContainer` 的自定义 `memo` 比较器显式比较 `selectedProjectKeys`，空选统一复用常量引用 `EMPTY_PROJECT_KEYS`，避免隐藏工作区无谓重渲染。
5. **顶栏高度对齐与控件隔离**：
   - 基于宿主界面实测，`.jira_topBar` 原有效渲染高度为 `39px`，距主会话区底线差 `3px`，调整为固定 `height: 42px; min-height: 42px; box-sizing: border-box;` 精确对齐。
   - `JiraMultiSelect` 新增 `anchorClassName`（顶栏传入 `jira_contextKeyAnchor`），避免继承筛选条 `.jira_multiSelectAnchor` 的 `flex: 1 1 92px` 拉伸规则。

## Risks / Trade-offs

- [多项目聚合下单个项目版本超过 100 条] → 单项目场景保持完整服务端分页；多项目场景每个项目拉取 100 条在绝大多数项目下足够覆盖未发布/近期版本，后续如需全量可再扩展游标拉取。
- [无项目限定 JQL 连接下项目目录较长] → 下拉选项超过 8 项时自动启用下拉内搜索框，兼顾大目录可检索性与小目录紧凑度。
- [无项目限定 JQL 切换工作区时目录尚未返回] → 仅在目录就绪后做选项清洗，不在目录为空时主动清空已保存的 `selectedProjectKeysByKey`。
