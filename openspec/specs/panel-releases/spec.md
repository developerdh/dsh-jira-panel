# panel-releases Specification

## Purpose

Provides a read-only Releases tab in the dsh Jira panel so users can browse project versions, track resolved/unresolved progress, resolve JQL project ambiguity gracefully, and drill down into version-scoped issues and details.

## Requirements

### Requirement: 版本列表与状态筛选
系统 SHALL 在「发布版本」页签展示当前绑定项目的只读版本列表，默认选中「未发布」并支持切换「已发布」与「已归档」；每条版本卡片展示名称、状态、发布日期、描述摘要及已解决/未解决 Issue 计数进度；未绑定工作区时不查询不展示（C-05），面板不设写操作入口（C-14）。

#### Scenario: 默认展示未发布版本及计数进度
- **WHEN** 工作区已绑定至明确项目且用户打开「发布版本」页签
- **THEN** 系统拉取该项目版本列表并默认展示未发布版本，并发或按需加载各版本的已解决与未解决 Issue 计数

#### Scenario: 切换版本状态筛选
- **WHEN** 用户点击「已发布」或「已归档」状态筛选
- **THEN** 列表切换展示对应状态的版本，空结果时展示清晰空态

### Requirement: JQL 项目解析与三态降级
系统 SHALL 在 JQL 绑定模式下通过词法扫描（忽略引号字符串与 `ORDER BY`、排除否定与歧义 `OR` 条件）解析明确项目 KEY；单项目直接加载并显示轻量来源提示，多项目提供顶部项目下拉切换，无法解析出明确项目时展示降级引导空态并提供「在 JQL 中补充项目」与「改为项目绑定」两项直达操作。

#### Scenario: JQL 解析出单个明确项目
- **WHEN** 工作区以包含单一正向 `project = "KEY"` 条件的 JQL 绑定
- **THEN** 系统自动加载该项目的发布版本列表，并在顶部展示「来自 JQL 项目：KEY」轻量提示

#### Scenario: JQL 解析出多个项目
- **WHEN** 工作区以包含 `project in (A, B)` 条件的 JQL 绑定
- **THEN** 系统在顶部展示项目下拉选择器并加载首个项目版本，切换项目时重新拉取对应版本列表

#### Scenario: JQL 无法解析出项目时的降级引导
- **WHEN** 工作区 JQL 未包含明确正向项目条件或存在无法确定的否定/`OR` 分支
- **THEN** 页签不发起版本查询，展示引导空态；点击「在 JQL 中补充项目」可内联选择项目、预览前置 `project = "<KEY>" AND (...)` 结果并经 `bindings.update` 保存（C-10），点击「改为项目绑定」则打开项目模式内联绑定表单

### Requirement: 版本三级只读钻取与筛选
系统 SHALL 支持「发布版本」三级只读钻取：L1 版本列表点击版本进入 L2 该版本下 Issue 列表（`project = "<KEY>" AND fixVersion = <versionId>`），L2 顶部提供纯图标返回按钮（带悬浮提示、不带文字）、版本元信息与默认折叠的复用筛选栏（右上角筛选图标可展开并带生效条件数徽标）；点击 L2 Issue 进入 L3 只读详情页，从 L3 纯图标返回 L2 时保留 L2 筛选与分页状态（C-14）。

#### Scenario: 从版本列表穿透至版本 Issue 列表并展开筛选
- **WHEN** 用户点击 L1 某版本进入 L2 并点击右上角筛选图标设置状态或指派人筛选
- **THEN** L2 以纯图标返回按钮展示该版本下 Issue 列表，筛选栏默认折叠、点击展开后支持复用筛选并在收起时于图标角标显示已生效筛选数

#### Scenario: 从 L3 详情返回 L2 并返回 L1
- **WHEN** 用户在 L2 点击某 Issue 进入 L3 只读详情后点击纯图标返回按钮，再于 L2 点击纯图标返回按钮
- **THEN** L3 返回至 L2 且保留 L2 当前筛选与分页状态，L2 返回至 L1 并保留当前版本状态筛选与滚动位置

### Requirement: 版本层级外部跳转链接
系统 SHALL 随「发布版本」钻取层级动态更新顶部 Jira 外部跳转链接：L1 指向项目发布版本页，L2 指向具体版本页，L3 指向具体 Issue 浏览页（C-14）。

#### Scenario: 不同层级的外链解析
- **WHEN** 用户分别停留在 L1 版本列表、L2 版本 Issue 列表与 L3 Issue 详情页
- **THEN** 顶部外链分别指向 `<baseUrl>/projects/<KEY>?selectedItem=com.atlassian.jira.jira-projects-plugin:release-page`、`<baseUrl>/projects/<KEY>/versions/<versionId>` 与 `<baseUrl>/browse/<issueKey>`
