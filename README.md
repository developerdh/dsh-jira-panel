# dsh-jira-panel

[![license](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

面向 Jira Data Center 的 [DeepSeek Harness](https://www.deepseek.com) (dsh) 插件：提供按工作区绑定的只读侧边栏三页签面板（`Issues` / `发布版本` / `活动日志`），并将 [`@jira-bridge/core`](https://github.com/developerdh/jira-bridge) 的 17 个 Jira 工具与 3 个工作区绑定工具注册进 dsh 对话，由 AI 经工具完成评论、状态流转与指派。

> DeepSeek Harness (dsh) plugin for Jira Data Center: workspace-bound read-only Jira sidebar panel with Issues / Releases / Activity tabs, unified settings surfaces, AI workspace-binding tools, and `@jira-bridge/core` 17-tool integration.

## 功能

- **只读侧边栏三页签面板（client 半）**：接入 dsh 官方右侧栏与左侧栏全局面板列表，固定按 `Issues` → `发布版本` → `活动日志` 顺序展示；页签首次访问懒挂载、切页显隐保活、非激活页签暂停轮询、切回超时静默探测，工作区/绑定/连接变更时全量重置。
  - `Issues`：Issue 列表（默认每页 30 条、可调页大小与翻页、系统字段 `fixVersions` 修复版本徽章）与只读详情（wiki 白名单安全渲染、扩展与自定义字段区、附件清单与 Jira 页面跳转链接）。
  - `发布版本`：版本状态筛选（未发布/已发布/已归档）、有限并发版本计数进度、JQL 项目三态降级（单项目提示、多项目下拉、无法解析时「在 JQL 中补充项目」或「改为项目绑定」）及 L1→L2→L3 三级只读钻取与层级外链。
  - `活动日志`：按日期分组（今天/昨天/具体日期）的创建/变更/评论时间线与本地筛选胶囊、纯内存水位缓冲手动「加载更多」、防打断静默刷新（不响应 AI 写工具刷新信号）、只读详情钻取，以及列表右下角竖排「回到顶部 / 跳至底部」纯图标按钮（按容器实时高度与 `120px` 阈值动态显隐，加载更多与尺寸变化即时重算）。
  - 未绑定工作区时不查询、不展示记录，并提供内联绑定表单；全面板严格只读，仅提供 Jira 外链跳转（C-05、C-14）。
- **一键添加到当前会话（client 半）**：Issue 列表行操作区与 Issue 详情页顶部提供四角星芒（Sparkles）纯图标按钮，点击后零网络请求、零加载遮罩地同步拼装脱敏后的精炼 Issue 上下文引用块（≤ 800 字符，含基础元数据、详情态关联/描述摘要/评论与附件概要及 `jira_get_issue` / `jira_get_comments` 调用提示），追加到当前 dsh 会话输入框而不自动发送；若宿主未暴露会话输入框写入能力或无活跃会话，则降级写入系统剪贴板并给出轻量提示。敏感凭据、用户邮箱与附件下载 URL 均被替换为 `[REDACTED:...]` 占位标记，面板内原始只读展示不变（C-14）。
- **AI 工具（host 半）**：注册 [`@jira-bridge/core`](https://github.com/developerdh/jira-bridge) 的 17 个 `jira_*` 工具（JQL 搜索、Issue 详情与评论、带必填字段校验的状态流转、指派，用户/项目/状态/字段/问题类型/创建元数据只读查询，以及版本列表/版本计数/活动流查询）和 3 个工作区绑定工具（`jira_panel_get_binding`、`jira_panel_bind`、`jira_panel_unbind`）。写操作或绑定更新成功后自动刷新面板。
- **连接与凭据隔离**：Jira PAT（Bearer Token）统一交由 dsh 凭据服务管理（credential-ref），配置与日志不落明文；client 半仅通过 `/jira/api/*` POST 路由通信，不直接接触 Token。
- **AI 工具返回脱敏（含已知边界）**：`@jira-bridge/core` 在工具返回（如 `jira_get_issue`、`jira_get_comments`、`jira_get_activity` 等）送入 AI 上下文前，会递归执行敏感信息脱敏并替换为占位标记（`[REDACTED:...]`）：
  - **已覆盖规则**：当前已知 Jira PAT（`[REDACTED:JIRA_PAT]`）、PEM 私钥（`[REDACTED:PRIVATE_KEY]`）、`Authorization` 请求头与 JWT、URI/JDBC 连接串内嵌密码、常见平台密钥前缀（AWS、阿里云、GitHub、GitLab、`sk-` API Key、Slack），以及高置信度中英文键值凭据（`password`/`passwd`/`pwd`/`secret`/`api_key`/`密码`/`口令`/`密钥`/`秘钥` 等，及长度 ≥ 8 的 `token`/`令牌` 键值）。对 `environment` 字段（含 `jira_get_issue` 返回与「添加到会话」引用块）额外执行结构化 Mock 脱敏：高置信度密钥全屏蔽为 `[REDACTED:...]` 不留首尾；URL/域名/IPv4/IPv6/端口/邮箱/账密对/非白名单英文或混合串及 `≥ 6` 位纯数字串打码为固定 `***` 或 `首***尾`（`< 5` 全屏蔽），安全环境词白名单与短版本号原样保留。
  - **已知限制 / 缺陷**：仅面向高置信度文本模式，**无法识别**无关键词标记的裸密码、变形/编码写法或图片与附件文件内容中的敏感信息；为避免误伤，会跳过常见占位符（如 `null`、`xxx`、`${VAR}`、`<token>`、`暂无`）、过短值（一般键值 < 2 字符、`token` 键值 < 8 字符、已知 PAT < 6 字符）以及 `id`/`key`/`created`/`updated` 等不可变元数据字段；附件 `content` URL 仅脱敏已知 PAT 与 URI 内嵌密码。该脱敏仅作用于 AI 工具输出，不修改 Jira 原始数据，**侧边栏只读面板展示的仍为 Jira 原始文本**。
- **三处同源配置页**：① 宿主设置页分区；② 插件管理页配置槽位（`plugins.bundle.config` / `plugins.row.config`）；③ 面板头部齿轮覆盖层。连接配置与工作区绑定写入分离并串行化，避免并发覆盖。
- **快捷键**：命令 `jira.panel`（切换 Jira 面板）；桌面端默认 `Ctrl+Alt+K`（macOS `Cmd+Alt+K`），Web 端默认不绑键（避免与宿主内置 `session.search` 冲突）。当右侧栏已展开且当前激活的是 Jira 页签时，再按一次会折叠收起右侧栏（保留页签状态）。所有端均可在「设置 → 快捷键」中自定义绑定；若默认键位与其他命令冲突，插件会自动回退为无默认键位注册以确保改键入口可用。

## 界面预览

| 右侧栏 Issue 列表 | Issue 只读详情（Wiki / 自定义字段 / 评论） |
|---|---|
| ![Issue 列表](./assets/screenshots/01-issues-list.png) | ![Issue 详情](./assets/screenshots/02-issue-detail.png) |

| 发布版本（状态筛选 / 计数进度 / 层级钻取） | 活动日志（按日期分组时间线 / 筛选胶囊） |
|---|---|
| ![发布版本](./assets/screenshots/03-releases.png) | ![活动日志](./assets/screenshots/04-activity.png) |

## 安装

前置要求：
- Node.js ≥ 22.0.0、pnpm ≥ 10.0.0（仅本地构建时需要）
- DeepSeek Harness（dsh）`^0.2.0-rc.2 || ^0.3.0-rc.1 || ^0.4.0-rc.1`（web profile）
- Jira Data Center（已针对 v8.21.0 REST API v2 验证）及具备对应项目权限的 Personal Access Token（PAT）

```sh
# npm 发布版（发布后使用）
dsh plugin --profile <name> add dsh-jira-panel@<version>
```

也可以直接从 GitHub 或 Release 产物安装：

```sh
npm install github:developerdh/dsh-jira-panel
# 或下载 Release 中的 .tgz 包
npm install ./dsh-jira-panel-<version>.tgz
```

安装后在 dsh 设置页配置 Jira 连接（URL、超时）与 PAT 凭据，打开面板后为当前工作区绑定项目 KEY 或 JQL 即可开始使用。

## 配置速览

| 配置项 | 默认值 | 说明 |
|---|---|---|
| `connections` | `[]` | Jira 连接清单（`name` / `url` / `authRef` / `timeoutMs`，`timeoutMs` 默认 30000，范围 1000–120000） |
| `defaultConnection` | `""` | 缺省连接名（连接列表非空时默认取第一项） |
| `workspaceBindings` | `{}` | 工作区到查询范围（`projectKey` 或 `jql`，二者互斥）的映射，仅经绑定入口写入 |
| `panel.defaultWidth` | `560` | 右侧栏面板默认宽度（360–960） |
| `panel.refreshIntervalMs` | `15000` | 面板可见时的列表轮询间隔（5000–120000） |

## 本地开发

```sh
pnpm install
pnpm verify     # 依次执行 typecheck、build、check:boundary、check:contract、test
```

单独执行各项检查：

```sh
pnpm build            # host 半（tsup）+ client 半（esbuild → ModuleLoader 协议产物）
pnpm typecheck        # tsc 双 tsconfig
pnpm check:boundary   # 依赖方向边界检查
pnpm check:contract   # 核对随 @jira-bridge/core 发布的契约与硬约束
pnpm test             # vitest 单测
```

挂载调试：使用仓库根目录的 `cordis.patch.yml` 插入本地插件（`dsh web --patch ./cordis.patch.yml`）。

## 文档

| 文档 | 内容 |
|---|---|
| [docs/design.md](./docs/design.md) | 架构设计、host/client 接入、工作区绑定、路由与配置契约 |
| [docs/ui-guidelines.md](./docs/ui-guidelines.md) | 界面规范：主题令牌、布局、容器查询、只读面板与可访问性约定 |
| [docs/environment.md](./docs/environment.md) | 环境前置、跨仓依赖 `@jira-bridge/core` 与联调验证入口 |
| [docs/reference-facts.md](./docs/reference-facts.md) | 已核实的 dsh 宿主槽位与 API 事实 |
| [CHANGELOG.md](./CHANGELOG.md) | 版本更新日志 |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | 开发环境、提交规范、PR 与跨仓发布流程 |
| [SECURITY.md](./SECURITY.md) | 安全策略与漏洞私密报告方式 |

跨仓核心能力与 17 个工具的完整契约由 [`jira-bridge`](https://github.com/developerdh/jira-bridge) 维护，本仓以 `package.json` 精确依赖的 `@jira-bridge/core` 版本为锚点，随包核对 `core-contract.md` 与 `07-config-and-constraints.md`。

## 参与贡献

欢迎在 GitHub 仓库的 Issues 与 Pull Requests 中提交反馈与贡献：缺陷请选用 Bug 反馈模板，功能建议请选用功能建议模板，贡献规范见 [CONTRIBUTING.md](./CONTRIBUTING.md)。安全漏洞请按 [SECURITY.md](./SECURITY.md) 私密报告，不要创建公开 Issue。

## 兼容性

| 插件版本 | dsh 版本 | `@jira-bridge/core` | 说明 |
|---|---|---|---|
| 0.1.2 | `^0.2.0-rc.2 \|\| ^0.3.0-rc.1 \|\| ^0.4.0-rc.1` | `0.1.1` | 新增 Issue 一键添加到当前会话（精炼脱敏引用块、剪贴板降级；DSH 0.4.x 支持直接写入输入框，0.2/0.3 降级剪贴板）、活动日志右下角竖排滚动按钮与 `environment` 字段结构化 Mock 脱敏 |
| 0.1.1 | `^0.2.0-rc.2 \|\| ^0.3.0-rc.1 \|\| ^0.4.0-rc.1` | `0.1.1` | 新增发布版本与活动日志页签、修复版本徽章、17 个核心工具与 18 条路由，并兼容 DSH 0.4.x 多目录工作区 |
| 0.1.0 | `^0.2.0-rc.2` 或 `^0.3.0-rc.1` | `0.1.0` | 首个公开版本，支持 Jira Data Center v8.21 REST API v2 |

## 商标声明

- **Jira®** 是 Atlassian Pty Ltd 的注册商标。
- 本插件为独立的第三方开源项目，与 Atlassian 无任何隶属、赞助或背书关系；文中提及 Jira 仅用于说明兼容性与集成目标。

## License

[MIT](./LICENSE)
