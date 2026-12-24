# 环境前置与联调

本文件描述本仓的开发、验证与依赖接入方式，非规划基线；权威决策见 `jira-bridge/docs/shared/02-decisions.md`。

## 环境前置

- dsh web profile：需支持右侧栏 keyed 槽、全局侧栏入口、设置页分区与插件管理页配置槽位；宿主版本以目标 profile 实际支持的槽位 API 为准。
- Node.js 与包管理器：以 `package.json` 的 `engines` 与 `packageManager` 为准。
- Jira 验证环境：Jira Data Center v8.21.0 实例及具备相应项目权限的 PAT（Bearer 认证）；无实例时仅做界面与契约级验证。
- 宿主机已装插件：与 `dsh-jenkins-panel`、`dsh-jira-tasks` 的插件 ID、槽位 key、样式前缀与快捷键保持隔离（C-11）。

## 依赖 core 与联调

- 本壳仅依赖 `@jira-bridge/core`，不反向提供 core 所需能力；core 零 dsh/agent 依赖（D-05、D-06）。
- 按 `@jira-bridge/core` 的具体版本依赖；本地联调通过包管理器 link 指向 `jira-bridge` 仓 core 构建产物，core 变更后重新构建并刷新本仓依赖。
- 共享设计以 `D-xx` 为锚点核对，core 包附带 `docs/shared/02-decisions.md`；跨仓锚点 CI 校验只输出警告，不使构建失败。
- 本壳实现设计见 `docs/design.md`；行为契约见 `openspec/`（未归档变更在 `openspec/changes/`，已归档能力在 `openspec/specs/`）。

## 验证入口

| 层次 | 验证内容 |
|---|---|
| 入口安装 | 插件装入目标 dsh profile 后，侧栏页签、全局入口图标、开始页卡片与快捷键 `K` 可用 |
| 配置面 | 设置页、插件管理页、面板齿轮三入口同源；连接与凭据引用保存正确 |
| 工作区绑定 | 切换工作区后按绑定刷新；未绑定不查询不展示；面板内联与 AI 绑定工具写入后刷新 |
| 面板链路 | Issue 列表字段、详情钻取、评论/流转/指派、加载/空态/错误与刷新 |
| 端到端 | 连接真实 DC v8.21.0 实例，核对列表、详情与写操作结果 |
