# dsh-jira-panel 项目规则

## 项目边界

- 本仓是 dsh 插件壳，仅依赖 `@jira-bridge/core`；不形成对 core 的反向包依赖，但实现并注入 core 定义的 `CredentialsProvider`、`ConfigStore`、`Logger` port（C-01）。
- 工作区绑定、配置页、面板 UI 与 AI 绑定工具均属本壳；core 不感知工作区（C-02）。
- 本仓能力行为以 `openspec/` 规格为准，实现设计见 `docs/design.md`，前端视觉/控件/刷新规则见 `docs/ui-guidelines.md`，环境前置与联调见 `docs/environment.md`；不复制跨仓基线正文。

## 前端界面与交互规范（详见 `docs/ui-guidelines.md`）

- **统一自绘控件**：严禁使用原生 HTML `<select>`、`<datalist>` 与原生 `title` 属性；下拉、多选、悬浮提示与弹窗统一使用 `JiraSelect`、`JiraMultiSelect`、`JiraTooltip`、`JiraModalDialog`。
- **纯图标工具栏与标签融合**：顶栏操作（「修改绑定 / 外链 / 设置」）、第 2 行「筛选 / 刷新」及返回按钮均为纯图标 `.jira_iconBtn` + `JiraTooltip`（不带文字）；Issues 筛选图标位于第 2 行刷新左侧；激活标签必须与内容区同底无缝融合。
- **主动刷新 vs 后台无感刷新**：主动刷新（手动点击/首次加载/切换筛选）仅刷新当前激活页签并展示局部居中 `<JiraPanelLoadingOverlay />` 与刷新图标旋转；定时轮询、切回静默探测与版本计数更新必须完全无感（不触发 `loading`、不闪烁计数、不先清空旧 `counts`、不打断输入与阅读），子列表 `scope`/`binding` 须保持引用稳定。
- **活动日志与快捷键边界**：活动日志保留原型空心圆点 + 竖向轴线（不用卡片左侧粗色条），头像置首行行内以保证窄屏全宽内容；`SHORTCUT_DEFAULTS` 仅声明宿主白名单允许的 4 个 profile（`desktop:macos/windows/linux` + `web:windows`，统一 `primary+alt+K`），不得添加 `web:linux` / `web:macos`。

## 跨仓引用规则

- 跨仓契约版本以本仓 `package.json` 精确依赖的 `@jira-bridge/core` 版本为唯一锚点，不硬编码其它仓文档文件路径。
- 对外契约 `core-contract.md` 与硬约束表 `07-config-and-constraints.md` 两份规范文件随 `@jira-bridge/core` 包同版本发布，按所依赖包版本核对（C-15）。
- 契约版本与随包两份规范文件的 CI 校验在 CI 中**只输出警告提醒，不使构建失败**（exit 0，C-15）；依赖方向检查为硬约束（C-01）。

## 硬约束

- 未绑定工作区不查询、不展示 Issue 记录（C-05）。
- 配置页与面板内绑定入口共用同一读写函数，绑定唯一经 `bindings.update` 按 `workspaceId` 合并并经 host 串行写入队列防并发覆盖，`settings.update` 不含 `workspaceBindings`（C-10）。
- 插件 ID / 槽位 key / 快捷键与已装插件隔离（C-11）。
- 面板只读 + 跳转链接，写操作由 AI 经 core 工具完成；描述、评论与文本类自定义字段统一经 wiki 白名单渲染；附件与 wiki 附件语法均为完整链接文本（C-14）。
- host 将 core 17 工具注册进 dsh 工具运行时（连同 3 个绑定工具共 20 个，C-04）。
- 其余约束以所依赖 `@jira-bridge/core` 版本随包附带的 `core-contract.md` 与 `07-config-and-constraints.md` 为准。
