# Spec Delta

## ADDED Requirements

### Requirement: 面板工作区保活 LRU 数量配置
系统 SHALL 在 `panel` 配置中支持 `workspaceCacheSize` 字段，用于控制跨工作区切换时客户端保活的工作区面板实例数量上限：默认值为 `3`，合法范围为 `1` 至 `8` 的整数；历史配置文件缺少该字段时 MUST 自动兼容回退为 `3`。设置页与面板内配置抽屉的「面板展示」区域 SHALL 提供该项编辑与校验，并在用户调小上限后立即生效。

#### Scenario: 缺省配置向后兼容与越界校验
- **WHEN** 已存在的 `settings.json` 未包含 `panel.workspaceCacheSize`
- **THEN** 加载配置后 `panel.workspaceCacheSize` 自动补齐为 `3`
- **WHEN** 用户或调用方提交 `workspaceCacheSize` 为 `0`、`9` 或非整数
- **THEN** 配置校验拒绝写入并返回 `validation` 错误

#### Scenario: 调小 LRU 上限后立即释放多余缓存
- **WHEN** 当前已缓存 3 个工作区面板，用户在设置中将 `workspaceCacheSize` 修改为 `1` 并保存
- **THEN** 面板立即淘汰除当前工作区外的 2 个旧缓存实例，仅保留当前工作区
