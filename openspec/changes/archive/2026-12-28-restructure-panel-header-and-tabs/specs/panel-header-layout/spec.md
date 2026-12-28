# panel-header-layout Delta Specification

## Purpose

Provides a two-row panel header layout for the dsh Jira panel: a shared first-row
project context bar (custom label priority, single/multiple/none states, JQL and
project key badges, binding entry) and a second-row tab bar with active-tab-only
refresh, eliminating duplicated sub-headers inside individual tabs.

## ADDED Requirements

### Requirement: 面板顶栏共享项目上下文与全局操作
面板顶栏（第 1 行）SHALL 在最左侧展示面板图标与「Jira 面板」名称，其后紧接展示跨标签共享的项目上下文，并在最右侧集中展示全局操作按钮（含修改项目绑定、外部打开与设置）。上下文名称 SHALL 按「用户自定义备注名 > 解析项目名 > 默认占位（多项目为「多项目」、无项目为「全部项目」）」优先级展示，展示宽度 MUST 限制在 10 个汉字以内，超出部分以省略号截断并在悬停时以 Tooltip 展示完整名称；当上下文来源于 JQL 时 SHALL 展示独立的 `JQL` 胶囊，悬停该胶囊 MUST 以 Tooltip 展示完整 JQL 内容。

#### Scenario: 单项目显式绑定展示
- **WHEN** 面板已显式绑定单个项目（非 JQL 推导）
- **THEN** 顶栏依次展示「Jira 面板」、上下文名称（自定义备注名优先，否则项目名，超 10 汉字截断）、项目 KEY 胶囊
- **AND** 不展示 `JQL` 胶囊，右侧展示「修改绑定」及既有全局操作按钮

#### Scenario: 单项目 JQL 推导展示与悬停提示
- **WHEN** 当前项目上下文来源于包含单一项目的 JQL
- **THEN** 顶栏依次展示「Jira 面板」、上下文名称（自定义备注名优先，否则项目名，超 10 汉字截断）、项目 KEY 胶囊与 `JQL` 胶囊
- **AND** 鼠标悬停在 `JQL` 胶囊上时以 Tooltip 展示完整的 JQL 表达式

#### Scenario: 多项目 JQL 聚合展示
- **WHEN** 当前 JQL 解析出 2 个及以上项目
- **THEN** 顶栏依次展示「Jira 面板」、上下文名称（自定义备注名优先，未设置时默认「多项目」，超 10 汉字截断）、`[首项目KEY +N]` 聚合胶囊与 `JQL` 胶囊
- **AND** 鼠标悬停在聚合胶囊上时展示全部解析到的项目名与 KEY 清单
- **AND** 强依赖单项目的视图（如发布版本）在内容区提供目标项目切换器，默认选中首个解析项目

#### Scenario: 无项目限定兜底展示
- **WHEN** 未绑定项目且 JQL 未限定具体 `project`
- **THEN** 顶栏展示上下文名称（自定义备注名优先，未设置时默认弱化展示「全部项目」，超 10 汉字截断）且不渲染项目 KEY 胶囊（存在 JQL 时仍展示 `JQL` 胶囊）
- **AND** 强依赖单项目的视图展示空态引导，引导用户通过顶栏「修改绑定」指定项目

#### Scenario: 顶栏修改项目绑定
- **WHEN** 用户点击顶栏右侧的「修改绑定」按钮
- **THEN** 打开既有项目绑定/配置交互，保存后顶栏项目上下文（含自定义备注名与 KEY/JQL 状态）即时更新并同步通知各视图

### Requirement: 二级标签栏下沉与激活标签局部刷新
视图切换标签（Issues / 发布版本 / 活动日志）SHALL 下沉至顶栏下方的独立第 2 行标签栏；各标签内容区 MUST NOT 重复渲染与当前标签同名的子标题行及项目上下文条。刷新按钮 SHALL 固定位于第 2 行标签栏最右侧，触发时 MUST 仅刷新当前激活的标签视图，不得触发其他非激活标签的数据请求。

#### Scenario: 切换标签与移除重复子标题
- **WHEN** 用户在第 2 行标签栏切换至「发布版本」或「活动日志」
- **THEN** 顶栏项目上下文保持稳定不动，内容区直接呈现该标签的专属筛选条与主体内容，不再出现重复的标签大标题行

#### Scenario: 仅刷新当前激活标签
- **WHEN** 当前激活标签为「发布版本」，用户点击标签栏最右侧的刷新按钮
- **THEN** 仅触发「发布版本」视图的数据刷新并呈现加载态
- **AND** 未激活的「Issues」与「活动日志」不发起刷新请求
