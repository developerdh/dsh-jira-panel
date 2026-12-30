# Design: 活动日志右下角竖排「回到顶部 / 跳至底部」按钮

## Context

- `ActivityTab` 位于 `dsh-jira-panel/src/client/panel/activityTab.tsx`，三页签采用显隐保活（非激活页签通过隐藏样式保持挂载），且右侧栏宽度可变并支持浮出窗口。
- 活动日志支持手动「加载更多」翻批追加，列表高度在初始加载、筛选切换与翻批后差异显著。

## Goals / Non-Goals

### Goals
- 提供清晰、克制、不遮挡正文的竖排「回到顶部 / 跳至底部」快捷滚动按钮。
- 固化定位方式、尺寸、间距、主题基底与显隐阈值，防止实现时出现布局漂移、透字、遮挡「加载更多」或串页问题。
- 抽离纯函数计算显隐状态，保证边界行为可单测验证。

### Non-Goals
- 不为 `Issues` 或 `发布版本` 页签添加该按钮组。
- 不改变活动日志现有的水位缓冲、防打断刷新或只读详情钻取逻辑（C-14）。

## Decisions

### 1. 定位方式约束（禁止 `position: fixed`）
- **严禁使用 `position: fixed`**：右侧栏宽度可变、可浮出且三页签保活挂载，`fixed` 会相对整个 DSH 浏览器窗口漂移甚至串到其它页签。
- **强制层级结构**：
  - `ActivityTab` 列表视图外层包裹容器设为 `position: relative; overflow: hidden;`；
  - 实际滚动容器保持 `overflow-y: auto; height: 100%;`，并配置 `padding-bottom: 56px`（防止右下角按钮遮挡末尾条目或底部「加载更多」按钮）；
  - 浮动按钮组容器使用 `position: absolute; right: 12px; bottom: 16px; z-index: 20;`，仅挂载在列表视图层内（进入只读 `IssueDetailView` 时不渲染）。

### 2. 样式与主题防偏差规范（C-11）
- **命名隔离**：严格使用 `jira_` 类名前缀与 `data-dsh-jira-panel-*` 属性：
  - 外层容器：`.jira_activityScrollControls`（`data-dsh-jira-panel-activity-scroll-controls`）
  - 按钮：`.jira_activityScrollBtn`
- **布局**：`display: flex; flex-direction: column; gap: 6px;`；隐藏的按钮直接不渲染（或 `display: none`），确保仅显示 1 个按钮时稳稳贴合右下角，不留悬空空白。
- **尺寸与图标**：
  - 按钮 `28px × 28px`，`border-radius: 8px`，`padding: 0`，居中 Flex 布局；
  - 图标采用 `14×14px` 纯线性 SVG（`currentColor`、`strokeWidth="1.5"`，零外部图标依赖）：上为「横线 + 向上箭头」（回到顶部），下为「向下箭头 + 横线」（跳至底部）。
- **浅/深色主题（半透明高对比基底，`backdrop-filter: blur(6px)` 防滚动透字）**：
  - 浅色（`:root`）：`rgba(255, 255, 255, 0.84)` 背景、`1px solid rgba(15, 23, 42, 0.2)` 边框、阴影 `0 2px 8px rgba(15, 23, 42, 0.14)`，图标用主文本色 `var(--jira-text)`，hover 提升不透明度至 `0.96` 并切换品牌蓝 `#4176e6`；
  - 深色（`body[data-ds-dark-theme]`）：`rgba(60, 60, 64, 0.84)` 背景（与活动区基底 `#151517` 明显区分）、`1px solid rgba(255, 255, 255, 0.28)` 边框、阴影 `0 2px 10px rgba(0, 0, 0, 0.5)`，图标用主文本色 `var(--jira-text)`，hover 切换品牌蓝 `#679efe`；
  - 键盘焦点：显式保留 `:focus-visible` 轮廓（品牌蓝描边）。

### 3. 动态显隐纯函数与重算时机
- 抽离纯函数 `computeScrollButtonVisibility({ scrollTop, scrollHeight, clientHeight, threshold = 120 }) -> { showTop: boolean; showBottom: boolean }`：
  - 若 `scrollHeight - clientHeight <= threshold`，返回 `{ showTop: false, showBottom: false }`；
  - 否则 `showTop = scrollTop > threshold`，`showBottom = (scrollHeight - scrollTop - clientHeight) > threshold`。
- **重算时机**：
  1. 滚动容器 `onScroll` 事件；
  2. 活动列表条数 / 筛选状态变化后（通过 `requestAnimationFrame` 读取最新布局避免同步抖动）；
  3. 容器及内容区域 `ResizeObserver`（带存在性与 `try/catch` 兜底）回调，覆盖右侧栏拖拽缩放、窗口大小变化及「加载更多」后的高度增长。
- 点击行为：调用 `el.scrollTo({ top: 0, behavior: 'smooth' })` / `el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })`。
