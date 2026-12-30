# Spec Delta

## ADDED Requirements

### Requirement: Issues Tab 默认指派人筛选为「指派给我」
`Issues` Tab 首次加载或在工作区/绑定变更重置时，人员筛选 SHALL 默认选中「指派给我」（`assignees: ['me']`），仅展示与当前登录 Jira 账号指派相关的 Issue，并在筛选按钮上正常展示激活态与已选计数；用户可手动取消「指派给我」或点击「清空筛选」一键切回「全部人员」（`assignees: []`）。「发布版本」Tab 下钻至版本 Issues 列表（L2）MUST 保持默认「全部人员」，不受此默认值影响。

#### Scenario: 打开 Issues Tab 默认仅看指派给自己的 Issue
- **WHEN** 用户首次打开已绑定工作区的 `Issues` Tab
- **THEN** 人员筛选默认选中「指派给我」，请求 JQL 包含 `assignee = currentUser()`，且筛选切换按钮显示已激活筛选提示

#### Scenario: 清空筛选切回全部人员且发布版本 L2 不受影响
- **WHEN** 用户在 `Issues` Tab 点击「清空筛选」
- **THEN** 人员筛选重置为「全部人员」（`assignees: []`），列表重新加载该工作区绑定范围内的全部 Issue
- **WHEN** 用户从「发布版本」Tab 下钻进入某版本的 Issues 列表（L2）
- **THEN** 人员筛选默认为「全部人员」，展示该版本下所有成员的 Issue
