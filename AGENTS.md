# AGENTS.md

面向在本仓库工作的 AI 代理（及人类贡献者）的操作手册。**先读本文件，再动手**。
流程性说明（发布、PR）以 [CONTRIBUTING.md](CONTRIBUTING.md) 为准，本文不重复。

## 1. 项目是什么

DeepSeek Harness（dsh）插件壳：把 Jira Data Center（经 [`@jira-bridge/core`](https://github.com/developerdh/jira-bridge)，当前基于 v8.21 REST API v2）的只读浏览与 AI 工具接进 dsh。含两半：

- **host**（Node）：装配 `@jira-bridge/core`（注入 `CredentialsProvider` / `ConfigStore` / `Logger`）、注册 19 个 `jira_*` 核心工具 + 3 个工作区绑定工具（共 22 个，C-04），并暴露 `/jira/api/*` 只读 POST 路由；唯一持有 Jira 凭据、唯一访问 Jira。
- **client**（浏览器）：寄生于 dsh 官方右侧栏的三页签只读面板（`Issues` / `发布版本` / `活动日志`）、一键添加到当前会话与三处同源设置界面。

硬性约束（改动前先确认没破坏）：

- **单向依赖边界（C-01 / C-02）**：本仓单向依赖 `@jira-bridge/core`，不得形成反向依赖；工作区绑定、配置页、面板 UI 与绑定工具均属本壳，core 不感知工作区。
- **凭据与数据安全**：Jira PAT 统一由 dsh 凭据服务管理，永不落 Config、日志、模型上下文或错误文案；host / client 不得互相 import 运行时模块（类型可共享）。
- **未绑定不查询（C-05）**：未绑定工作区时不发起 Jira 查询、不展示记录，提供内联绑定入口。
- **配置与绑定分离串行写（C-10）**：配置页与面板绑定共用同一读写函数，绑定唯一经 `bindings.update` 按 `workspaceId` 合并并经 host 串行写入队列防并发覆盖，`settings.update` 不含 `workspaceBindings`。
- **严格只读与隔离（C-11 / C-14）**：插件 ID / 槽位 key / 快捷键与已装插件隔离；面板严格只读 + Jira 外链跳转，写操作由 AI 经 core 工具完成；描述、评论、工作日志与文本类自定义字段统一经 Wiki 白名单渲染。
- **跨仓契约锚点（C-15）**：以 `package.json` 精确依赖的 `@jira-bridge/core` 版本为唯一锚点，不硬编码其它仓文档路径；随包发布的 `core-contract.md` 与 `07-config-and-constraints.md` 在 CI 中仅告警不阻断（exit 0），依赖方向检查为硬约束。

## 2. 快速开始

```sh
pnpm install
pnpm typecheck        # tsc 双 tsconfig（host / client）
pnpm build            # lib/index.js（host，tsup）+ lib/client.js（client，esbuild）
pnpm check:boundary   # 依赖方向与隔离边界检查（硬约束）
pnpm check:contract   # 核对随 @jira-bridge/core 发布的契约与工具数（警告语义）
pnpm test             # vitest 单测
pnpm verify           # 依次执行以上全部检查
```

- 提交前至少跑通 `pnpm verify`。
- `lib/` 与 `*.tgz` 是构建产物：**不要手改、不要提交**。
- 本地跨仓联调新版 `@jira-bridge/core` 时，临时替换 `node_modules/@jira-bridge/core` 后执行 `pnpm build`（**不要提交**指向本地路径的 `package.json` 或 `pnpm-lock.yaml` 改动）。
- 挂载调试使用仓库根目录 `cordis.patch.yml`（`dsh web --patch ./cordis.patch.yml`）。

## 3. 代码地图

| 路径 | 职责 |
|---|---|
| `src/index.ts` | host 入口：Config Schema、Store、Ports、Core、路由与工具装配 |
| `src/routes.ts` | `/jira/api/*` POST 路由分发与错误信封封装 |
| `src/host/config.ts` | 配置与工作区绑定类型、`credentialRefOf` 派生与规范化 |
| `src/host/store.ts` | 设置 / 绑定读写分离、host 串行写入队列与 `refreshToken` 维护 |
| `src/host/ports.ts` | 实现并注入 core 的 `CredentialsProvider` / `ConfigStore` / `Logger` |
| `src/host/workspace.ts` | 会话到工作区解析（归属索引优先、`cwd` 兜底）与工作区清单 |
| `src/tools/registerTools.ts` | 注册 19 个 core 工具 + 3 个绑定工具，写操作成功后递增刷新令牌 |
| `src/client/index.tsx` | client 入口：右侧栏面板、左侧栏入口、设置与插件配置槽位、快捷键注册 |
| `src/client/api.ts` | `/jira/api/*` 客户端封装与 DTO 定义 |
| `src/client/panel/` | 三页签视图（`issueListView` / `issueDetailView` / `releasesTab` / `activityTab`）、保活缓存（`workspaceKeepAlive` / `tabKeepAlive`）、会话引用（`sendToChatButton`）与写监听 |
| `src/client/ui/` | 统一自绘控件（`JiraSelect` / `JiraMultiSelect` / `JiraTooltip` / `JiraModalDialog`） |
| `src/client/wikiRenderer.ts` | 自研轻量 Jira Wiki 白名单安全渲染 |
| `src/client/redact.ts` | 会话引用块脱敏与 `environment` 结构化 Mock |
| `src/client/jira.module.css` | 单文件样式表（深浅主题令牌、容器查询与 `jira_` 类隔离） |
| `openspec/` | 本仓能力规格与变更记录（行为唯一事实源） |
| `docs/` | `features.md`（功能）、`design.md`（架构）、`ui-guidelines.md`（视觉规范）、`environment.md`（联调）、`reference-facts.md`（宿主事实） |

## 4. 代码与前端约定

### 通用代码约定
- TypeScript ESM；**相对导入必须带 `.js` 后缀**（NodeNext）。仅类型导入使用 `import type`。
- `strict` 开启；禁止无理由 `any`、`@ts-ignore`；宿主边界类型缺失时用最小结构面 + `as never`/`try-catch` 容错，并在注释说明依据。
- 注释用中文，只写「为什么 / 约束 / 兼容依据」，不复述代码字面行为。
- **纯函数抽出来单独导出**（JQL 组装、时间跟踪进度计算、脱敏、LRU 缓存、滚动显隐等），组件与路由只做编排，单测直接覆盖纯函数。
- 命名：绑定工具 `jira_panel_*`；核心工具 `jira_*`；data 属性与设置分区 `dsh-jira-panel-*`；CSS 类 `jira_*`；样式文件保持单文件隔离。
- 注册即返回 disposer：工具、路由、槽位一律收进 `ctx.effect` 并在卸载时注销，避免重载重复注册。

### 前端界面与交互原则（细则见 [docs/ui-guidelines.md](docs/ui-guidelines.md)）
- **统一自绘控件**：严禁使用原生 `<select>`、`<datalist>` 与 `title` 属性；下拉、多选、悬浮提示与弹窗统一复用 `src/client/ui/` 自绘组件。
- **工具栏与窄屏适配**：工具栏操作统一使用纯图标按钮 + `JiraTooltip`；面板容器交由宿主右侧栏托管，布局须适配窄屏。
- **主动刷新 vs 后台无感刷新**：仅主动刷新展示局部加载态；定时轮询、切回探测与后台补齐数据必须完全静默（不闪烁、不先清空旧数据、不打断输入与阅读），子视图依赖对象保持引用稳定。
- **宿主白名单边界**：快捷键默认声明等宿主接入项须严格遵循宿主白名单，具体页签排版与视觉细则以 [docs/ui-guidelines.md](docs/ui-guidelines.md) 为准。

## 5. 测试约定

- 测试统一放在 `tests/*.test.ts`。
- 新增或改动行为**必须补测试**；优先测纯函数，其次用注入的假 `core` / 假 `fetch`（不打真实 Jira）。
- 修 bug 时先补能复现问题的用例，再改实现。
- 涉及工具数、路由或跨仓契约变更时，同步更新 `scripts/check-contract.mjs`、`tests/routes-and-tools.test.ts` 与对应文档。

## 6. 文档撰写风格

### 6.1 语言与结构
- 中文、书面语、结论先行；**不写 emoji、感叹号、营销形容词**（如"强大 / 优雅 / 无缝"）。
- 一段只讲一件事，单行不过长；能用表格或短句列表就不用长段落。
- 术语固定：工作区（workspace）、绑定（binding）、连接（connection）、页签（tab）、时间跟踪（time tracking）、工作日志（worklog）。字段名、工具名、路由名用反引号标出。
- 示例必须使用真实字段名与真实命令，不臆造不存在的参数。
- **单一事实源**：同一内容只在一处写，其它地方给链接（例如详细功能写进 `docs/features.md`，`README.md` 只放速览表）。

### 6.2 `CHANGELOG.md`
- 面向**使用者**写「变化了什么、影响什么」，不写实现内幕、不做技术论证、不带任务编号。
- 每条 1–2 行，句式统一为「变更 + 结果」，与同节既有条目同颗粒度。
- 不带「用户报障」「实测」「勘误」等来源标记；不写内部函数名等实现细节。
- 分类只用 `新增 / 变更 / 修复 / 移除`；同一条只归一类，按影响面排序。

### 6.3 `docs/*`
- 只写**当前**事实与契约：现在时、陈述句；代码与 `openspec/` 是唯一依据，文档随实现更新。
- **禁止**：版本演进史、决策记录、废弃方案对比（`~~旧方案~~ → 新方案`）、实测探针记录或迁移过程；需要长期保留的原因写进代码注释，不进设计文档。
- 新增模块、路由或工具时同步更新对应表格，不允许文档与类型/实现脱节。

### 6.4 对比示例

| 场景 | 不要写 | 应当写 |
|---|---|---|
| README | 在首页用 300 字长段落逐条解释每个按钮、脱敏正则与降级细节 | 首页用紧凑表格速览核心能力，详细说明放进 `docs/features.md` 并给出链接。 |
| CHANGELOG | 修复 `computeTimeTrackingProgress` 中 `remainingEstimateSeconds === 0` 导致 `spent / (spent + 0)` 算成 100% 的问题 | 修复无预估但有已登记工时时进度条误显示 `100%` 的问题；超出预估时改为蓝红双段展示并标注超出时长。 |
| 设计文档 | ~~0.1.0 只有单页签~~ → 0.1.1 实测后重构为三页签保活 | 面板按 `Issues` → `发布版本` → `活动日志` 组织，首次访问懒挂载、切页显隐保活。 |

### 6.5 改动纪律
- 改行为就同步改对应文档章节；改文档不顺带重排无关段落，减少 diff 噪声。
- 提交前自检：新增内容是否描述「当前是什么」而非「当初为什么」？是否与其他文档重复？

## 7. 提交与自检

提交信息用 Conventional Commits + 中文标题（`feat:` / `fix:` / `docs:` / `chore:` / `ci:`），一个提交只做一件事；发布流程见 [CONTRIBUTING.md](CONTRIBUTING.md)。

提交前检查：

- [ ] `pnpm verify`（`typecheck`、`build`、`check:boundary`、`check:contract`、`test`）全绿
- [ ] 行为变更配了测试；工具/路由/界面契约变更同步了对应文档
- [ ] 没有提交 `lib/`、`*.tgz` 或本地联调临时修改的 `core` 依赖路径
- [ ] 文档符合 §6，没有把历史过程与实现内幕写进 `CHANGELOG.md` 或 `docs/*`
