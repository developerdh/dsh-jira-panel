# dsh-jira-panel

[![license](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

面向 Jira Data Center 的 [DeepSeek Harness](https://www.deepseek.com) (dsh) 插件：提供按工作区绑定的只读侧边栏三页签面板（`Issues` / `发布版本` / `活动日志`），并集成 [`@jira-bridge/core`](https://github.com/developerdh/jira-bridge)（当前接入基于 Jira Data Center v8.21 REST API v2）的 20 个 Jira 工具与 3 个工作区绑定工具，由 AI 经工具完成评论、附件管理、登记工作日志、状态流转与指派。

> DeepSeek Harness (dsh) plugin for Jira Data Center (via `@jira-bridge/core` on v8.21 REST API v2): workspace-bound read-only sidebar panel (`Issues` / `Releases` / `Activity`), time tracking & worklog display, one-click chat citation, unified settings, and 20-tool integration.

## 核心功能

| 模块 | 能力速览 |
|---|---|
| **三页签只读面板** | `Issues` 列表与详情（含时间跟踪、工作日志、Wiki 渲染与附件）、`发布版本` 统计与三级钻取、`活动日志` 时间线；懒挂载保活、未绑定不查询。 |
| **一键添加到会话** | 列表行与详情页星芒按钮，同步生成脱敏精炼引用块写入会话输入框（或降级剪贴板），不自动发送。 |
| **AI 工具集成** | 注册 20 个 `jira_*` 核心工具（含搜索、详情、评论、附件、工作日志、流转、指派、版本与活动流）与 3 个工作区绑定工具；写操作后自动刷新面板。 |
| **凭据隔离与脱敏** | PAT 由 dsh 凭据服务托管不落明文；AI 工具返回自动脱敏，并对 `environment` 字段做结构化 Mock（面板内仍展示原文）。 |
| **配置与快捷键** | 设置页、插件管理页与面板齿轮三处同源配置；桌面端默认 `Ctrl+Alt+K`（macOS `Cmd+Alt+K`）快速呼出/收起。 |

完整功能细节、时间跟踪进度规则、脱敏边界与快捷键说明见 **[docs/features.md](./docs/features.md)**。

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
- DeepSeek Harness（dsh）`^0.3.0-rc.1 || ^0.4.0-rc.1`（web profile，需支持 HTTP 路由准入）
- Jira Data Center（已针对 v8.21.0 REST API v2 验证）及对应项目权限的 Personal Access Token（PAT）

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

安装后在 dsh 设置页配置 Jira 连接（URL、超时）与 PAT 凭据，打开面板后为当前工作区绑定项目 KEY 或 JQL 即可使用。

## 配置速览

| 配置项 | 默认值 | 说明 |
|---|---|---|
| `connections` | `[]` | Jira 连接清单（`name` / `url` / `authRef` / `timeoutMs`，默认超时 30000ms） |
| `defaultConnection` | `""` | 缺省连接名（连接列表非空时默认取第一项） |
| `workspaceBindings` | `{}` | 工作区到查询范围（`projectKey` 或 `jql`，二者互斥）的映射 |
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
| [docs/features.md](./docs/features.md) | 详细功能说明：三页签交互、时间跟踪与工作日志、AI 工具、脱敏边界与快捷键 |
| [docs/design.md](./docs/design.md) | 架构设计、host/client 接入、工作区绑定、路由与配置契约 |
| [docs/ui-guidelines.md](./docs/ui-guidelines.md) | 界面规范：主题令牌、布局、容器查询、只读面板与可访问性约定 |
| [docs/environment.md](./docs/environment.md) | 环境前置、跨仓依赖 `@jira-bridge/core` 与联调验证入口 |
| [docs/reference-facts.md](./docs/reference-facts.md) | 已核实的 dsh 宿主槽位与 API 事实 |
| [CHANGELOG.md](./CHANGELOG.md) | 版本更新日志 |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | 开发环境、提交规范、PR 与跨仓发布流程 |
| [SECURITY.md](./SECURITY.md) | 安全策略与漏洞私密报告方式 |

跨仓核心能力与 20 个工具的完整契约由 [`jira-bridge`](https://github.com/developerdh/jira-bridge) 维护（当前接入基于 Jira Data Center v8.21 REST API v2），本仓以 `package.json` 精确依赖的 `@jira-bridge/core` 版本为锚点，随包核对 `core-contract.md` 与 `07-config-and-constraints.md`。

## 参与贡献

欢迎在 GitHub 仓库的 Issues 与 Pull Requests 中提交反馈与贡献，详见 [CONTRIBUTING.md](./CONTRIBUTING.md)。安全漏洞请按 [SECURITY.md](./SECURITY.md) 私密报告，不要创建公开 Issue。

## 兼容性

| 插件版本 | dsh 版本 | `@jira-bridge/core` | 说明 |
|---|---|---|---|
| 0.1.4 | `^0.3.0-rc.1 \|\| ^0.4.0-rc.1` | `0.1.3` | 新增 Issue 附件工具与评论/流转附带附件、顶栏项目 KEY 多选过滤；修复会话区流式输出误关下拉框与顶栏文字垂直居中 |
| 0.1.3 | `^0.3.0-rc.1 \|\| ^0.4.0-rc.1` | `0.1.2` | **安全加固（破坏性变更）**：放弃 DSH 0.2.x 兼容；`/jira/api` 显式启用 `auth: 'required'`、owner Peer 校验与全路由同源/`Content-Type` 纵深防护；`authRef` 强绑定 `JIRA_TOKEN_<NAME>` 并落地 `boundBaseUrl`；修复 `myself` inline 跨 URL PAT 外传面；客户端兼容宿主纯文本 `401`/`403`/`503` 响应 |
| 0.1.2 | `^0.2.0-rc.2 \|\| ^0.3.0-rc.1 \|\| ^0.4.0-rc.1` | `0.1.2` | 新增时间跟踪与工作日志展示及 AI 工具、一键添加到会话、活动日志滚动按钮与 `environment` Mock 脱敏 |
| 0.1.1 | `^0.2.0-rc.2 \|\| ^0.3.0-rc.1 \|\| ^0.4.0-rc.1` | `0.1.1` | 新增发布版本与活动日志页签、修复版本徽章、17 个核心工具与 18 条路由，兼容 DSH 0.4.x |
| 0.1.0 | `^0.2.0-rc.2` 或 `^0.3.0-rc.1` | `0.1.0` | 首个公开版本，支持 Jira Data Center v8.21 REST API v2 |

## 商标声明

- **Jira®** 是 Atlassian Pty Ltd 的注册商标。
- 本插件为独立的第三方开源项目，与 Atlassian 无任何隶属、赞助或背书关系；文中提及 Jira 仅用于说明兼容性与集成目标。

## License

[MIT](./LICENSE)
