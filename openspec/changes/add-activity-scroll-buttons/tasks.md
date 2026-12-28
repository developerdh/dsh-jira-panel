# Tasks

## 1. 显隐计算纯函数与单元测试

- [x] 1.1 在 `src/client/panel/activityTab.tsx`（或同目录独立小模块）抽离纯函数 `computeScrollButtonVisibility({ scrollTop, scrollHeight, clientHeight, threshold = 120 })` 并编写单元测试，覆盖：不足一屏全隐藏、刚到阈值临界值、顶部/中部/底部状态，以及点击「加载更多」后 `scrollHeight` 增大导致 `showBottom` 从 `false` 恢复为 `true`。

## 2. 样式实现（严格按 design.md 防偏差规范）

- [x] 2.1 在 `src/client/jira.module.css` 中新增 `.jira_activityScrollControls`（`position: absolute; right: 12px; bottom: 16px; z-index: 20; display: flex; flex-direction: column; gap: 6px;`）与 `.jira_activityScrollBtn`（`28px × 28px`、`border-radius: 8px`、高不透明浅/深色基底、阴影、hover 品牌蓝、`focus-visible` 焦点环），禁止使用 `position: fixed`；为活动滚动容器配置 `padding-bottom: 56px` 防止遮挡末尾条目或「加载更多」按钮。

## 3. 组件接入与动态重算

- [x] 3.1 在 `src/client/panel/activityTab.tsx` 列表视图外层增加 `position: relative; overflow: hidden;` 包裹层并在其内挂载竖排纯图标按钮组（14×14px 线性 SVG、`aria-label`、`JiraTooltip`，仅在列表态渲染、详情态隐藏），绑定 `onScroll`、条数/筛选变更（`requestAnimationFrame`）与 `ResizeObserver`（带兜底）即时重算显隐；点击平滑滚动至顶部或底部。

## 4. 全量校验与实机验收

- [ ] 4.1 运行 `pnpm verify`（`typecheck && build && check:boundary && check:contract && test`）全部通过，并在真实 DSH 中验收：初始短列表不显示、长列表滚动显隐切换、仅剩单按钮贴合右下角、点击「加载更多」后「跳至底部」重新出现、深浅主题下无透字与无遮挡、切页签保活不串页。
