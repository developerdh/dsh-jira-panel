## MODIFIED Requirements

### Requirement: JQL 项目解析与三态降级
系统 SHALL 将顶栏项目 KEY 多选下拉框作为「发布版本」页签的统一项目筛选来源（不再在页签内重复渲染目标项目选择器）：单一有效项目时按服务端分页加载版本；多项目生效时以有限并发（4）聚合拉取各项目版本、在版本卡片标注项目 KEY 徽标并支持点击钻取对应项目的 L2/L3；仅在无有效项目时展示降级空态引导并禁止查询（C-05）。

#### Scenario: JQL 解析出单个明确项目
- **WHEN** 工作区以包含单一正向 `project = "KEY"` 条件的 JQL 绑定，或用户在顶栏项目下拉框仅勾选 1 个项目 KEY
- **THEN** 系统直接按服务端分页加载该项目的发布版本列表，版本卡片不额外展示冗余项目 KEY 徽标，且页签内不渲染重复的目标项目选择器

#### Scenario: JQL 解析出多个项目
- **WHEN** 工作区以包含 `project in (A, B)` 条件的 JQL 绑定，或用户在顶栏项目下拉框勾选多个项目 KEY
- **THEN** 「发布版本」页签以有限并发聚合拉取这些项目的版本列表并按发布日期倒序合并分页，每条版本卡片展示对应项目 KEY 徽标，点击卡片钻取至所属项目的 L2 版本 Issue 列表

#### Scenario: JQL 无法解析出项目时的降级引导
- **WHEN** 工作区 JQL 未包含明确正向项目条件且顶栏项目下拉框未勾选任何项目
- **THEN** 页签不发起版本查询，展示引导空态（引导通过顶栏项目下拉选择项目、点击「在 JQL 中补充项目」或「改为项目绑定」）；一旦用户在顶栏下拉框勾选 1 个或多个项目即刻解除降级空态并加载对应版本

#### Scenario: 钻取态取消选中当前项目自动返回 L1
- **WHEN** 用户停留在某项目的 L2 版本 Issue 列表或 L3 Issue 详情，随后在顶栏项目下拉框取消选中该项目
- **THEN** 「发布版本」页签自动退出钻取返回 L1 版本列表并按新的有效项目集展示

### Requirement: 版本层级外部跳转链接
系统 SHALL 随「发布版本」有效项目与钻取层级动态更新顶部 Jira 外部跳转链接：L1 单一有效项目指向项目发布版本页，L1 多项目聚合降级指向当前有效范围的 Issues 查询页，L2 指向具体版本页，L3 指向具体 Issue 浏览页（C-14）。

#### Scenario: 不同层级的外链解析
- **WHEN** 用户分别停留在单一有效项目 L1、多项目聚合 L1、L2 版本 Issue 列表与 L3 Issue 详情页
- **THEN** 顶部外链分别指向 `<baseUrl>/projects/<KEY>?selectedItem=com.atlassian.jira.jira-projects-plugin:release-page`、当前有效范围的 Jira Issues 查询页、`<baseUrl>/projects/<KEY>/versions/<versionId>` 与 `<baseUrl>/browse/<issueKey>`
