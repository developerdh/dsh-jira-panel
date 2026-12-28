# Design · 顶栏上下文提升与标签栏下沉

## Context

原界面将 Tab 栏嵌在顶栏中，导致项目上下文与刷新动作下沉到各 Tab 内部重复实现。本次调整将共享作用域提升至顶栏、视图导航下沉至第二行，并复用既有 JQL 绑定自定义备注名能力。

## Decisions

### D1 · 顶栏名称优先级与截断策略
- 展示名称统一由计算属性推导：`customLabel?.trim() || (mode === 'single' ? projectName : mode === 'multiple' ? '多项目' : '全部项目')`。
- 名称容器固定 `max-width: 10em`（10 个汉字宽度）配 `overflow: hidden; text-overflow: ellipsis; white-space: nowrap`，悬停 Tooltip 展示完整名称。
- `JQL` 来源收敛为紧凑 `[JQL]` 胶囊，悬停 Tooltip 展示完整 JQL 字符串；无项目态省略 KEY 胶囊。
- 「修改绑定」按钮收拢至顶栏右侧，与外部打开、设置图标保持统一按钮样式与 Tooltip。

### D2 · 多项目状态建模与单项目视图适配
- 共享上下文模型区分 `single` / `multiple` / `none` 三态，均携带可选 `customLabel` 与 `jql` 原文；`multiple` 态保留解析出的 `projects: Array<{ key, name }>`，聚合胶囊显示 `${projects[0].key} +${projects.length - 1}`。
- `发布版本` 等强单项目视图在 `multiple` 态下维护本地 `selectedProjectKey`（默认取首项，列表变化且旧值不存在时自动重置），在筛选条左侧渲染轻量下拉选择器；`none` 态渲染空态引导。

### D3 · 激活 Tab 局部刷新
- 主容器维护 `activeTab` 与按 Tab 隔离的刷新令牌（如 `refreshVersion[activeTab]++`）及当前激活 Tab 的 `loading` 态，Tab 栏右侧刷新按钮仅驱动当前激活 Tab 重新请求，避免非激活 Tab 产生多余网络开销。
