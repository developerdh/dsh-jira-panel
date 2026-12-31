# 界面规范（UI Guidelines）

本规范规定 `dsh-jira-panel` Web 界面（设置页分区、插件管理页配置、面板内设置覆盖层、右侧栏两行头部/标签栏、Issue 列表与只读详情视图）的布局、视觉令牌、组件与交互约束。新增或修改界面时应遵循本规范；确需调整时先更新本规范再改代码。

## 1. 隔离与样式组织

- 所有类名统一使用 `jira_` 前缀，数据属性使用 `data-dsh-jira-panel-*`，避免与宿主及其他已装插件冲突（C-11）。
- 样式集中维护在 `src/client/jira.module.css`，构建期由 `scripts/build-client.mjs` 注入 `<style data-plugin="dsh-jira-panel">`。
- 尺寸、列宽与响应式阈值统一写在 CSS 中，TSX 内不散落硬编码视觉常量。
- 面板头部与标签栏由 `src/client/panel/panelHeader.tsx` 渲染，共享上下文由纯函数 `src/client/panel/panelContext.ts` 推导；所有测试锚点使用 `data-dsh-jira-panel-*`。
- 品牌与入口图标统一复用 `src/client/ui/panelIcon.tsx`（`IssueBoardIcon`）的原创看板 SVG，使用 `currentColor` 适配浅/深色主题；插件管理页图标使用随包发布的 `assets/icon.png`（透明底），不得使用或仿绘 Atlassian / Jira 官方商标图形。

## 2. 颜色与主题令牌

所有颜色均取自 `--jira-*` CSS 变量（`:root` 浅色主题，`body[data-ds-dark-theme]` 深色主题覆盖），不在组件中写死色值：

| 用途 | 令牌 |
|---|---|
| 面板底 / 基础底 / 卡片底 / 输入底 / 代码底 | `--jira-bg-panel` / `--jira-bg-base` / `--jira-bg-elev` / `--jira-bg-field` / `--jira-bg-code` |
| 主文本 / 次文本 / 弱文本 | `--jira-text` / `--jira-text-2` / `--jira-text-3` |
| 常规描边 / 强描边 | `--jira-border` / `--jira-border-strong` |
| 强调色 / 淡底 / 强淡底 / 强调描边 | `--jira-accent` / `--jira-accent-soft` / `--jira-accent-soft2` / `--jira-accent-border` |
| 悬停底 / 强悬停底 | `--jira-hover` / `--jira-hover-strong` |
| 成功 / 失败 | `--jira-st-ok` / `--jira-st-fail` |
| 状态分类点（To Do / In Progress / Done / Unknown） | `--jira-st-todo` / `--jira-st-progress` / `--jira-st-done` / `--jira-st-unknown` |
| 语义徽标色板（状态 / 类型 / 优先级） | `--jira-b-todo-*`、`--jira-b-prog-*`、`--jira-b-done-*`、`--jira-b-bug-*`、`--jira-b-story-*`、`--jira-b-task-*`、`--jira-b-epic-*`、`--jira-b-prio-hi-*`、`--jira-b-prio-med-*` |
| 修复版本与版本状态徽标色板 | `--jira-b-fix-*`、`--jira-b-ver-unreleased-*`、`--jira-b-ver-released-*`、`--jira-b-ver-archived-*`、`--jira-b-ver-overdue-*` |
| 圆角 | `--jira-radius-s`（6px）/ `--jira-radius-m`（8px）/ `--jira-radius-xl`（12px） |
| 阴影 | `--jira-shadow-card` / `--jira-shadow-card-hover` / `--jira-shadow-float` |
| 顶栏上下文 / 弱化占位 | `--jira-header-bg` / `--jira-header-border` / `--jira-context-name` / `--jira-context-muted` |
| 上下文 KEY 胶囊 / JQL 胶囊 | `--jira-context-badge-bg` / `--jira-context-badge-fg` / `--jira-context-badge-bd`；`--jira-context-jql-bg` / `--jira-context-jql-fg` / `--jira-context-jql-bd` |
| 第二行标签栏与刷新按钮 | `--jira-tabbar-bg` / `--jira-tabbar-border` / `--jira-tabbar-active-bg` / `--jira-tabbar-active-fg` / `--jira-tabbar-active-bar`；`--jira-refresh-bg` / `--jira-refresh-bd` / `--jira-refresh-fg` |
| 活动日志分层基底（滚动底 / 卡片底 / 内嵌块底） | `--jira-act-stage-bg` / `--jira-act-card-bg` / `--jira-act-inner-bg` |

浮层（下拉菜单、说明气泡、设置覆盖层）必须使用不透明背景令牌（如 `--jira-bg-panel`、`--jira-bg-elev2`），不得直接透明穿透底层列表内容。

## 3. 布局与响应式

### 3.1 配置卡片与折叠块

- 配置容器 `.jira_settingsCard` 宽度 `100%`、`max-width: 760px`、`margin: 0 auto` 水平居中，卡片间距 `16px`。
- 折叠块 `.jira_fold` 统一采用 `border-radius: var(--jira-radius-xl)` 与 `var(--jira-shadow-card)`；块头 `.jira_foldHead` 结构为 **展开指示 + 名称（`13.5px / 600`）+ 实时状态摘要（`11px`，单行省略）**，整行由 `<button aria-expanded>` 承载。
- 字段栅格 `.jira_fields` 默认两列（`grid-template-columns: 1fr 1fr; column-gap: 24px`），长字段（如 URL、JQL）通过 `.jira_fieldWide`（`grid-column: 1 / -1`）独占整行。
- 字段行 `.jira_field` 采用 `grid-template-columns: 64px 1fr; column-gap: 10px`，标签左对齐不换行，`padding-top: 9px` 与输入框首行对齐。

### 3.2 窄容器适配（容器查询）

面板宽度与浏览器视口无关，窄容器降列必须使用 **CSS 容器查询**（`container-type: inline-size`），不得使用视口媒体查询：

```css
.jira_settingsSheet { container-type: inline-size; }
@container (max-width: 400px) {
  .jira_settingsSheet .jira_fields { grid-template-columns: 1fr; }
}
```

### 3.3 面板内设置覆盖层

- `.jira_settingsSheet` 使用 `position: absolute; inset: 0; z-index: 20` 覆盖面板内容区，头部保持可见可点；内部主体 `.jira_settingsSheetBody` 独立滚动（`flex: 1; min-height: 0; overflow: auto`）。
- 与宿主设置页、插件管理页复用同一 `SettingsCard` 组件，确保三处入口读写同源、文案与交互一致。

### 3.4 面板两行头部与标签栏

- **第 1 行（共享上下文）**：固定 `42px` 高度（`box-sizing: border-box`，底部分割线与主会话区标题底线对齐）；左侧固定「Jira 面板」图标与标题，经 `1.5px × 14px` 竖线（`.jira_headerDivider`，颜色 `--jira-header-divider`）分隔后紧接展示跨标签共享的项目上下文（名称 `font-weight: 500` 以与 `600` 主标题区分主次，元素间距 `8px`）；右侧集中纯图标按钮（修改绑定、外部打开链接与设置齿轮，均使用 `.jira_iconBtn` + `JiraTooltip`、不带文字），操作区 `flex: none` 不被挤压。
- 上下文展示名称优先级为 **用户自定义备注名 > 解析项目名 > 默认占位**（`multiple` 为「多项目」、已绑定无项目限定的 JQL 为「全部项目」、未绑定为「未绑定」，`none` 默认占位弱化展示）；名称容器 `.jira_contextName` 固定 `max-width: 10em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap`，悬停经 `JiraTooltip` 展示完整名称。
- 项目 KEY 多选下拉框：已绑定工作区统一使用自绘 `JiraMultiSelect`（未绑定工作区不渲染、不查询，C-05）；单项目仅提供该唯一项目编号选项并锁定选中；多项目默认显示 `[首项目KEY +N]`，支持勾选过滤 1 个或多个项目与清空恢复；无项目限定 JQL 以「筛选项目」弱化占位提供当前连接项目目录多选（超 8 项启用下拉内搜索）。所选项目 KEY 同步驱动下方三个页签（`Issues` / `发布版本` / `活动日志`）与顶部外链。仅当上下文来自 JQL 时展示 `[JQL]` 胶囊，悬停展示完整 JQL 原文。
- **第 2 行（视图导航与融合衔接）**：`Issues / 发布版本 / 活动日志` 固定顺序独立成行；选中标签采用顶部圆角、顶部强调条（`::before` `border-top`）与与内容区同色的底边（`--jira-tabbar-active-bg` = `--jira-bg-panel`），通过 `.jira_tabStrip` 负底边距覆盖标签栏底部分割线，与下方内容区无缝融合为整体。最右侧操作区固定纯图标「刷新」按钮（仅刷新当前激活标签并呈现加载态，非激活标签无刷新请求）；`Issues` 列表态的筛选图标按钮提升至同一排、位于「刷新」按钮左侧，不再挤占内容区顶部独立行。
- 窄容器下通过 `@container (max-width: 420px)` 收紧两行头部与标签内边距，上下文名称由 flex 收缩继续省略，不发生横向溢出。

## 4. 组件与排版

### 4.1 字号档位

| 场景 | 字号 | 说明 |
|---|---|---|
| 块标题 / 覆盖层标题 | `13.5px` / `600` | 折叠块头、面板顶栏 |
| 常规正文 / 输入值 / 标签 | `12.5px`–`13px` | 表单标签与输入框 |
| 按钮 / 列表次要信息 / 回执 | `12px` | 动作按钮、评论元信息 |
| 摘要 / 单位 / 错误提示 / 辅助说明 | `11px`–`11.5px` | 单位后缀（`ms`、`px`）、校验告警 |

### 4.2 输入框、按钮与动作行

- 输入框（`.jira_field input`、`.jira_input`、`.jira_textarea`）统一 `box-sizing: border-box`、`padding: 8px 11px`、`border-radius: var(--jira-radius-m)`；聚焦态使用 `--jira-accent` 描边与 `0 0 0 2px var(--jira-accent-soft)` 外环。
- 按钮分为常规（`.jira_pillBtn`）、主操作（`.jira_primaryBtn` / `.jira_pillBtnPrimary`）、危险（`.jira_dangerBtn` / `.jira_pillBtnDanger`）与图标按钮（`.jira_iconBtn`）；忙碌或不可写时禁用（`opacity: 0.55`）。
- 动作行 `.jira_formOps` / `.jira_foldOps` 按钮间距 `8px`、右对齐，校验错误 `.jira_formErr` 使用 `--jira-st-fail` 与 `role="alert"`。

### 4.3 只读面板与 Wiki 排版

- 面板严格保持**只读**，不提供评论输入、状态流转或指派表单（C-14）；列表行展示状态点（按 `statusCategory` 着色）、Key、Summary、状态/类型/优先级徽标、系统字段 `fixVersions` 修复版本徽章（空值不占位，多值折叠为首个版本 + `+N` 并在 `JiraTooltip` 列出全部）、指派人与更新时间。
- 三页签固定按 `Issues` → `发布版本` → `活动日志` 顺序排列，使用 `.jira_tabPane` 显隐保活；仅激活页签轮询，非激活页签暂停并在切回超时（`>= refreshIntervalMs`）后静默探测。
- 各标签内容区 **不得** 重复渲染标签大标题、项目上下文条或内置刷新按钮：Issues 直接以筛选条起始，发布版本以筛选条/状态胶囊起始，活动日志以本地筛选胶囊起始；仅保留必要的钻取头（发布版本 L2/L3 返回图标 + 版本名、详情工具栏）。
- 「发布版本」统一消费顶栏项目 KEY 多选下拉框的生效项目集（不在页签内重复提供目标项目选择器）：单一有效项目按服务端分页拉取；多项目生效时以有限并发（4）聚合拉取并在版本卡片展示项目 KEY 徽标（`.jira_badgeProjectKey`），点击钻取对应项目的 L2/L3；无项目态展示空态绑定引导并提示可通过顶栏项目下拉框或「修改绑定」指定项目，未绑定与无项目态均不发起查询。
- 「发布版本」页签使用 `.jira_releaseStatusPills` 状态筛选与 `.jira_versionCard` 版本卡片（进度条与已解决/未解决计数）；版本计数在后台静默加载并就地无感更新，不展示「正在加载版本计数」进度条或单卡「正在加载计数…」闪烁文案；L2/L3 返回按钮一律为纯图标 `.jira_iconBtn` + `JiraTooltip`（不带文字），L2 筛选栏默认折叠、图标角标显示生效条件数。
- 「活动日志」页签使用日期分组时间线（`今天 · M月D日` / `昨天 · M月D日` / 具体日期 + 分割线）与带本地计数的筛选胶囊 `.jira_activityPill`，副标题右侧不展示探测间隔文案；时间线保留原型空心圆点与竖向轴线，卡片内部取消大头像列缩进（行内小头像头行 + 全宽 Issue 引用条 + 字段变更 diff 胶囊 / 可展开评论引用块），兼顾时间线层次与窄屏数据展示宽度；新活动提示浮条 `.jira_newActivityBanner` 位于内容区顶部，不重置用户阅读位置。
- 详情页的描述、评论及文本类扩展/自定义字段统一经白名单 wiki 渲染器输出，禁止 `<img>`、`script`、`iframe` 与危险协议；超长扩展/自定义字段默认折叠并提供「展开/收起」开关。
- 列表可见时按 `panel.refreshIntervalMs` 轮询，但**不得重置或关闭未提交的内联绑定表单**；详情态不自动重绘打断阅读；活动日志不响应 AI 写工具触发的面板刷新信号。
- 顶栏「修改绑定」复用 `InlineBindingForm` 与 `bindings.update`（C-10），保存后立即更新本地绑定状态并通过 `contextKey` 重置、`refreshSignal` 通知各视图；取消仅关闭弹窗、不写回。

### 4.4 前端交互、控件与刷新硬规则

本节汇总面板前端必须遵守的硬性规范（与单元测试及 `AGENTS.md` 同步约束，后续改造不得回退）：

1. **统一自绘控件，禁用原生控件**：
   - 单选下拉统一使用 `JiraSelect`，多选下拉统一使用 `JiraMultiSelect`，项目输入联想统一使用自绘 `jira_comboMenu`，悬浮提示统一使用 `JiraTooltip`，弹窗统一使用 `JiraModalDialog`。
   - **严禁**在任何面板或表单组件中使用原生 HTML `<select>`、`<datalist>` 或浏览器原生 `title` 属性（CI 单测强制校验）。
2. **工具栏纯图标按钮与布局排布**：
   - 第 1 行右侧全局操作（「修改绑定」「在 Jira 中打开」「设置」）、第 2 行右侧操作（「筛选」「刷新」）以及 L2/L3 返回按钮一律使用纯图标 `.jira_iconBtn` + `JiraTooltip` + `aria-label`，**不得**改为带文字的按钮。
   - `Issues` 列表态的筛选图标按钮必须提升至第 2 行标签栏右侧、位于「刷新」按钮左侧同排展示，**不得**挤落到内容区顶部独占一行。
3. **两行头部与标签无缝融合**：
   - 第 1 行主标题「Jira 面板」（`font-weight: 600`）与项目上下文名（`font-weight: 500`）之间使用清晰可见的 `1.5px × 14px` 竖线（`.jira_headerDivider`，专用 `--jira-header-divider` 浅/深色令牌）分隔。
   - KEY 多选下拉框悬浮提示仅列出当前生效的项目 KEY（如 `EAP` 或 `EAP、OPS`），无项目限定未选时提示多选筛选；多项目 JQL（含 `project in (...)`、纯多项目 `OR` 并集、括号复合条件、项目名/数字 ID 目录解析）均须正确解析并默认展示 `首项目KEY +N`。
   - 第 2 行激活标签必须与下方内容区融为整体：标签栏与内容区区分基底色，激活标签采用顶部圆角、`::before` 顶部强调边（兼容高对比度）与内容区同色底边，通过 `.jira_tabStrip` 负底边距覆盖分割线，下方筛选条与内容区同底（`--jira-bg-panel`）；两行头部保持精确高度（`box-sizing: border-box`，顶栏 `42px` 与主会话区标题底线对齐 / 标签栏 `34px` / 分割线到标签顶边 `4px`）。
4. **主动刷新 vs 定时/后台静默刷新规范**：
   - **主动刷新**（点击第 2 行刷新图标、首次加载、切换筛选/状态）：按 `activeTab` 隔离刷新令牌，仅刷新当前激活页签；刷新图标保持旋转（`jira_spin`）且内容区渲染局部居中的 `<JiraPanelLoadingOverlay />`（不遮挡顶栏、不弹窗）。
   - **定时/后台静默刷新**（按 `panel.refreshIntervalMs` 轮询、切回超时静默探测、AI 写工具触发同步）：**必须完全无感**——不得触发 `loading` 态、不得旋转刷新图标、不得显示加载遮罩、不得让列表/分页/版本计数出现「加载中」闪烁样式、不得重置未提交表单或打断详情/历史活动阅读。
   - **渐进次级数据无感更新**（如发布版本各版本 Issue 计数）：不展示「正在加载版本计数（X/Y）」等进度条文案，也不在卡片上展示「正在加载计数…」；刷新时**严禁**先清空已有 `counts`（如 `setCounts({})`），应在后台拉取后就地合并更新，仅在工作区/绑定/连接/目标项目切换时清空。
   - **稳定引用防误刷**：传给子视图的 `scope`、`binding` 须通过 `useMemo` 或 `ref + 序列化 key` 稳定依赖，避免父组件重渲染误触发非静默重新加载。
5. **活动日志原型视觉与窄屏空间原则**：
   - 保留原型时间线元素：日期分组分割线（`今天 · M月D日`）、带本地计数的筛选胶囊（副标题右侧严禁展示探测间隔文案）、左侧空心圆点 `.jira_actNodeDot` + 竖向轴线（不使用卡片左侧 3px 粗色条）、行内头像头行 + 相对时间（悬停完整时间）、全宽 Issue 引用条、字段变更 `旧值 → 新值` diff 胶囊与可展开评论引用块。
   - 窄屏空间优化：头像仅置首行行内，卡片主体内容全宽排布，不为左侧头像预留整列缩进。
6. **DSH 宿主快捷键白名单约束**：
   - `SHORTCUT_DEFAULTS` 仅声明宿主白名单允许的 4 个 profile（`desktop:macos`、`desktop:windows`、`desktop:linux`、`web:windows`），统一使用 `primary+alt+K`（`Ctrl+Alt+K` / `Cmd+Alt+K`）；**严禁**添加不在宿主 Web 白名单中的 `web:linux` 或 `web:macos`，避免 `shortcuts.register` 校验抛错导致快捷键静默失效。

## 5. 可访问性

- 折叠头使用 `<button aria-expanded>`，图标按钮必须提供 `aria-label`，装饰性 SVG 标注 `aria-hidden="true"`。
- 标签栏使用 `role="tablist"` / `role="tab"` / `aria-selected`，刷新按钮位于 `tablist` 之外的右侧操作区并提供 `aria-label="刷新"`；顶栏「修改绑定」窄屏隐藏文字时仍保留 `aria-label` 与 Tooltip。
- 校验错误与请求失败提示使用 `role="alert"`；提示气泡经 `JiraTooltip`（portal 定位）实现，不使用浏览器原生 `title` 属性承载复杂说明。
- 键盘可 Tab 遍历所有可交互控件，支持 `Esc` 关闭浮层与覆盖层。

## 6. 提交前检查清单

- [ ] 新增类名与属性均使用 `jira_` / `data-dsh-jira-panel-*` 前缀，未写死浅/深色绝对色值？
- [ ] 全仓前端组件未引入原生 HTML `<select>`、`<datalist>` 或原生 `title` 属性（全部走 `JiraSelect` / `JiraMultiSelect` / `JiraTooltip` / `JiraModalDialog`）？
- [ ] 顶栏「修改绑定 / 外链 / 设置」、第 2 行「筛选 / 刷新」及 L2/L3「返回」均为纯图标按钮，且 Issues 筛选图标位于第 2 行刷新左侧？
- [ ] 两行头部竖线清晰、上下文名称 `10em` 单行省略、KEY 悬浮提示仅列 KEY、激活标签与内容区同底无缝融合？
- [ ] 主动刷新有局部 `<JiraPanelLoadingOverlay />` 与图标旋转且仅刷新当前激活标签；定时/后台静默刷新与版本计数更新完全无感、不清空旧计数、不闪烁？
- [ ] 快捷键 `SHORTCUT_DEFAULTS` 仅包含宿主白名单允许的 4 个 profile（不含 `web:linux` / `web:macos`）？
- [ ] 设置卡片居中且 `max-width: 760px`，窄容器通过 `@container` 降单列？
- [ ] 设置页、插件管理页、面板覆盖层三处入口复用同一 `SettingsCard` 且行为一致？
- [ ] 面板未引入写操作入口，wiki 渲染与附件链接遵守白名单约束？
- [ ] 本地运行 `pnpm verify`（`typecheck` + `build` + `check:boundary` + `check:contract` + `test`）全部通过？
