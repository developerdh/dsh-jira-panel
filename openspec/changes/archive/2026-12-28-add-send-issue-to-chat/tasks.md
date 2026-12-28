# Tasks

## 1. DSH 宿主会话输入框 API 前置实测

- [x] 1.1 在当前 DSH 宿主环境核验客户端向当前会话输入框追加/写入文本并聚焦的官方 API 签名（检查 `uiConversation`、`sessions`、`sidebarRight` 等已注入服务及 `0.2.x` / `0.3.x` / `0.4.x` 差异），将实测结论补充至 `docs/reference-facts.md`，并在 `src/client/types/dsh-host.d.ts` 中镜像最小可选类型面；验证 `pnpm typecheck` 通过。

## 2. 客户端敏感信息脱敏与精炼引用块拼装

- [x] 2.1 新增 `src/client/redact.ts`（纯浏览器零外部依赖，不 import `@jira-bridge/core` 以遵守 C-01 边界），实现 `redactSensitiveText`（覆盖 PEM 私钥、`Authorization` 头、JWT、URI/JDBC 内嵌密码、AWS/阿里云/GitHub/GitLab/`sk-`/Slack 密钥、中英文键值凭据与常见占位符豁免，并返回命中脱敏次数）及敏感字段名判定 `isSensitiveFieldName`；编写单测验证各类凭据被替换为 `[REDACTED:...]` 且占位符不误伤。
- [x] 2.2 新增 `src/client/panel/issuePrompt.ts`，实现 `buildIssueChatPrompt`：列表态输出精炼基础元数据与 `jira_get_issue` / `jira_get_comments` 调用提示；详情态额外补充父任务/关联 Issue（最多 4 条）、模块/标签/环境、截断至 300 字符的描述摘要、评论条数与附件文件名概要（绝不输出附件 `content` URL 与用户邮箱），并对所有文本与整段结果执行脱敏；编写单测验证列表态/详情态格式、长度上限、敏感字段整值替换、URL/邮箱剥离与脱敏计数。

## 3. 会话注入桥接与星芒图标按钮组件

- [x] 3.1 新增 `src/client/panel/composerBridge.ts`，实现 `appendPromptToActiveChat(ctx, text)`：优先通过前置实测确认的 DSH 会话输入框 API 将文本以 `\n\n` 分隔追加至当前会话输入框并聚焦（不自动发送）；当接口不可用或无活跃会话时确定性降级至 `navigator.clipboard.writeText`，返回 `{ mode: 'composer' | 'clipboard' | 'failed' }`；编写单测覆盖追加不覆盖、无活跃会话降级与异常容错。
- [x] 3.2 在 `src/client/ui/primitives.tsx`（或独立组件 `src/client/panel/sendToChatButton.tsx`）新增四角星芒（Sparkles）14×14px SVG 图标与 `SendToChatButton` 纯图标按钮组件：零加载遮罩、零转圈态，点击同步触发拼装与注入，成功后图标短暂切换为 `✓`（约 1.5s）并经 `JiraTooltip` 反馈结果（含脱敏处数或剪贴板降级提示），样式严格使用 `jira_` 前缀与浅/深色主题 token（C-11）。

## 4. 接入 Issue 列表与详情页

- [x] 4.1 在 `src/client/panel/issueListView.tsx` 的每条 Issue 行右侧操作区接入 `SendToChatButton`（传入当前行 `IssueDto` 与 `connectionName`，点击阻止事件冒泡不触发进入详情），确认 `Issues` 页签与 `发布版本` L2 列表均自动生效，且 `活动日志` 列表条目不包含该按钮。
- [x] 4.2 在 `src/client/panel/issueDetailView.tsx` 顶部操作栏接入 `SendToChatButton`（传入已加载的完整 `IssueDto`、`comments.length` 与 `connectionName`），确认 `Issues`、`发布版本` L3 与 `活动日志` 详情页均自动生效，且不新增任何 Jira 写操作入口（C-14）。

## 5. 全量校验与文档收口

- [x] 5.1 运行 `pnpm verify`（`typecheck`、`build`、`check:boundary`、`check:contract`、`test`），确认客户端构建产物正常、依赖边界检查通过（`src/client/` 未违规引入 `@jira-bridge/core`）、全部新增与既有单测通过。
- [x] 5.2 在真实 DSH 环境中验证列表页与详情页点击星芒按钮的无感写入体验（含已有草稿追加、不自动发送、含敏感文本脱敏及无会话时剪贴板降级），并在 `README.md` 与 `CHANGELOG.md`（`[Unreleased]`）补充该能力说明。
