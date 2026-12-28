# Design: 一键将 Issue 添加到当前会话

## Context

- `dsh-jira-panel` 客户端通过 `scripts/check-boundary.mjs` 强制约束 `src/client/` 禁止直接 import `@jira-bridge/core`、Node 内置模块或 `src/host/*`（C-01）。
- 面板展示的是 Jira 原始文本（便于人工核对），而 AI 工具链在 Host 侧经 `@jira-bridge/core` 的 `redactToolValue` / `redactSensitiveText` 脱敏。
- 用户明确要求：
  1. 采用**四角星芒（Sparkles）**线性图标；
  2. 采用**精炼文本引用块**填入当前会话输入框（不塞入 12,000 字符长文，不自动发送）；
  3. 点击过程**完全无感**（无加载遮罩、无按钮转圈）；
  4. 仅在 `Issues` 列表（`IssueListView`，自动覆盖 `发布版本` L2）与 `IssueDetailView` 出现，`活动日志` 列表不加。

## Goals / Non-Goals

### Goals
- 点击星芒按钮后 **0ms 同步完成**拼装、脱敏与注入，页面无任何 loading 遮罩或布局抖动。
- 精炼引用块控制在约 **200–500 字符**（列表态更短，详情态上限约 **800 字符**），既带足关键上下文又保持会话输入框清爽，并明确指引 AI 按需调用已注册的 `jira_get_issue` / `jira_get_comments` 获取完整脱敏信息。
- 在客户端入口处守住敏感信息底线，避免明文凭据进入会话输入框。
- 对不同 DSH 版本（`0.2.x` / `0.3.x` / `0.4.x`）提供确定性的宿主能力探测与剪贴板降级。

### Non-Goals
- 不自动提交/发送会话消息。
- 不改动 `jira-bridge` 或新增 Host 侧 `/jira/api/*` 路由。
- 不在点击列表行按钮时发起额外 HTTP 请求拉取详情或评论。
- 不在 `活动日志` 列表行增加该按钮。

## Decisions

### 1. 纯客户端同步拼装 + 客户端脱敏模块（零网络延迟 & 满足 C-01 边界）
- **决策**：新增 `src/client/redact.ts`（零外部依赖、浏览器安全），对齐 `@jira-bridge/core` 的高置信度脱敏规则（PEM 私钥、`Authorization` 头、JWT、URI/JDBC 密码、AWS/阿里云/GitHub/GitLab/`sk-`/Slack 密钥、中英文键值凭据与常见占位符豁免），并补充**敏感字段名整值替换**（字段名含 `password`/`secret`/`token`/`credential`/`密码`/`口令`/`密钥`/`秘钥`/`令牌` 时整值替换为 `[REDACTED:SENSITIVE_FIELD]`）。
- **权衡**：相比新增 Host 路由 `/jira/api/issue.context`，纯客户端同步拼装不需要任何本机 HTTP 往返，彻底实现 0ms 无感点击且不触碰 `src/client/` 禁止导入 `@jira-bridge/core` 的边界规则；代价是客户端无法直接持有当前连接的 Jira PAT 列表（PAT 严格隔离在 Host 侧），但 PAT 本身不会出现在 Jira Issue 自身内容中，且 AI 后续调 `jira_get_issue` / `jira_get_comments` 时仍会经过 Host 侧含 PAT 的完整脱敏。

### 2. 精炼引用块格式与长度预算（`src/client/panel/issuePrompt.ts`）
- **列表态（基于 `IssueDto` 轻量字段，约 180–350 字符）**：
  ```text
  [Jira Issue] PROJ-123: <脱敏后的 Summary>
  - 类型: Bug | 状态: 处理中 | 优先级: High | 修复版本: v1.2.0 | 指派人: 张三 | 更新: 2026-12-28 10:00
  - 提示: 如需完整描述、自定义字段或评论，请调用 jira_get_issue(key="PROJ-123") / jira_get_comments(key="PROJ-123")。
  ```
- **详情态（基于已加载的 `IssueDto` + `comments.length`，上限约 800 字符）**：
  在列表态字段基础上补充（仅在非空时输出，省略空项）：
  - `父任务` / `关联 Issue`（最多列前 4 条关系 + Key + 脱敏标题摘要，超出标 `+N`）；
  - `模块` / `标签` / `环境`（环境经脱敏并截断至 120 字符）；
  - `描述摘要`：去除多余空白后脱敏，截断至 **300 字符**（超出附 `…`）；
  - `评论`：仅附条数概要（如 `共 8 条评论`）；`附件`：仅附数量与前 3 个文件名（绝不附 `content` URL）；
  - 尾注引导 AI 按需调用 `jira_get_issue` / `jira_get_comments`（若绑定了非默认连接，附 `connection="<name>"` 参数提示）。
- 所有文本组装完毕后统一再经一次 `redactSensitiveText`，保证无跨字段拼接漏检。

### 3. DSH 会话输入框注入桥接与降级（`src/client/panel/composerBridge.ts`）
- **前置实测要求**：先在目标 DSH 宿主环境中核验会话输入框注入的官方客户端 API（例如 `ctx.uiConversation` 或 `ctx.sessions` 暴露的 composer / input 写入与聚焦方法），将实测签名记录到 `docs/reference-facts.md` 并镜像至 `src/client/types/dsh-host.d.ts`。
- **注入逻辑**：
  1. 通过 `try/catch` 安全探测宿主输入框写入能力；若当前存在活跃会话（经既有 `ctx.sidebarRight.mounted` / 当前会话追踪获取）且注入能力可用，则读取当前草稿或调用宿主追加 API，以 `\n\n` 与已有文本分隔追加并聚焦输入框，**不触发发送**；
  2. 若宿主 API 不可用或无活跃会话，自动调用 `navigator.clipboard.writeText(text)` 降级复制，并返回 `{ mode: 'clipboard', redactedCount }` 供按钮展示轻量 Tooltip 反馈（如「已复制 Issue 上下文，请粘贴到会话」）。

### 4. 图标与视觉交互规范（`SendToChatButton`）
- **图标**：采用 14×14px 四角星芒（Sparkles）纯 SVG 路径（`currentColor`、`strokeWidth="1.5"`，零外部图标库依赖），视觉重量与既有复制、外链图标一致。
- **样式隔离**：统一使用 `jira_` 类名前缀与 `data-dsh-jira-panel-*` 属性（C-11），浅色/深色主题跟随现有 `--jira-*` token。
- **无感反馈**：
  - 点击列表行按钮时 `e.stopPropagation()` 阻止进入详情；
  - 不渲染任何遮罩或 spinner；
  - 成功后图标在 1.5 秒内切为 `✓`（品牌蓝高亮）后自动复原；Tooltip 同步显示「已添加到当前会话」或「已添加到当前会话（已脱敏 N 处）」/「已复制至剪贴板」。

## Risks / Trade-offs

- **风险 1：DSH 不同版本（`0.2.x` / `0.3.x` / `0.4.x`）会话输入框 API 存在差异或未公开**
  - 缓解：前置实测核验目标宿主 API；桥接层全链路 `try/catch` 探测，缺失时确定性降级到剪贴板并明确提示用户粘贴。
- **风险 2：客户端脱敏规则与 `@jira-bridge/core` 长期演进漂移**
  - 缓解：在 `tests/` 中新增覆盖全套高置信度脱敏用例（含 PEM、JWT、URI/JDBC 密码、云密钥、中英文键值、敏感字段名与占位符豁免）的单元测试，并在注释中注明与 `@jira-bridge/core` `redactor.ts` 保持规则对齐。
