# 安全策略

## 报告漏洞

请**不要**通过公开 Issue 报告安全漏洞。请在 GitHub 仓库页面通过 **Security → Advisories → Report a vulnerability** 提交私密漏洞报告，或通过仓库 Owner 的 GitHub 主页联系方式私信报告。

请在报告中包含：受影响版本、复现步骤、影响面（如凭据泄露、XSS/注入、跨实例凭据误用等），以及可行的修复建议。收到后将在 7 天内确认，并在修复发布后按你的意愿公开致谢。

## 支持范围

只对最新发布的次版本提供安全修复；预发布版本（`-rc.N`）仅跟进最新 rc。

## 安全设计要点

- **HTTP 路由准入与三层防护**：
  - `/jira/api` 前缀路由通过 `ctx.webServer.register` 显式声明 `auth: 'required'`，且 `engines.dsh` 仅允许 `^0.3.0-rc.1 || ^0.4.0-rc.1`（确保宿主启用路由准入拦截未登录访问）。
  - 路由处理器校验宿主传入的已认证 `peer`，当 `peer.principal?.kind !== 'owner'` 时拒绝访问并返回 HTTP `403`（`Cache-Control: no-store`）。
  - 全部 21 条 `/jira/api/*` 路由入口统一执行纵深防护：拒绝 `Sec-Fetch-Site: cross-site`、跨 authority 的 `Origin`（含 `Origin: null`）以及缺失 `Origin` 时跨 authority 的 `Referer`（兼容 HTTPS 反向代理同 authority 场景）；强制要求 `Content-Type` 媒体类型为 `application/json`（否则返回 HTTP `415` + `Cache-Control: no-store`），阻断跨站表单简单请求。
- **PAT 不落配置文件与日志**：Jira Personal Access Token 统一存放在 dsh 凭据服务中（credential-ref），插件配置仅保存引用名，不写入明文 Token。
- **`authRef` 命名空间强绑定与防越权**：连接配置 `authRef` 省略或留空时自动派生 `JIRA_TOKEN_<NAME>`，显式传入非空值时必须严格等于 `credentialRefOf(name)`；host 凭据解析器（`createShellCredentialsProvider`）在解析前执行二次校验，杜绝引用其它插件或其它连接的宿主凭据。
- **跨实例凭据隔离与 `myself` inline 防外传**：
  - `createShellCredentialsProvider` 向 `@jira-bridge/core` 返回的 `JiraCredential` 均附带 `boundBaseUrl: conn.url`，由 core 在发请求前强制校验目标地址与凭据绑定地址一致。
  - `/jira/api/myself` 的 `inline` 测试路径在未显式传入 `token` 时，要求同名已保存连接存在且归一化 URL 与 `inline.url` 完全一致，防止单次请求诱导复用已存 PAT 发往任意第三方地址。
- **凭据仅在 host 侧解析**：client 半通过 `/jira/api/*` 与 host 通信，不直接接触 PAT 明文；`callApi` 将宿主返回的纯文本 `401`/`403`/`503` 归一化为结构化 `JiraApiClientError`。
- **只读面板与 wiki 白名单渲染**：面板内不提供写操作入口，写操作全部经 AI 工具走 core 校验；描述、评论与扩展文本字段经白名单 HTML 渲染，禁止 `<img>`、`script`、`iframe`、`on*` 事件与 `javascript:`/`data:` 等危险协议，避免 XSS 与外链追踪。
- **最小权限原则**：插件完全以用户配置的 Jira PAT 权限运行，不做额外提权；建议为日常使用配置最小必要权限的 PAT。

如你在部署或使用中发现上述边界可被绕过，请按上述流程私密报告。
