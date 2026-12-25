# 安全策略

## 报告漏洞

请**不要**通过公开 Issue 报告安全漏洞。请在 GitHub 仓库页面通过 **Security → Advisories → Report a vulnerability** 提交私密漏洞报告，或通过仓库 Owner 的 GitHub 主页联系方式私信报告。

请在报告中包含：受影响版本、复现步骤、影响面（如凭据泄露、XSS/注入、跨实例凭据误用等），以及可行的修复建议。收到后将在 7 天内确认，并在修复发布后按你的意愿公开致谢。

## 支持范围

只对最新发布的次版本提供安全修复；预发布版本（`-rc.N`）仅跟进最新 rc。

## 安全设计要点

- **PAT 不落配置文件与日志**：Jira Personal Access Token 统一存放在 dsh 凭据服务中（credential-ref），插件配置仅保存引用名，不写入明文 Token。
- **凭据仅在 host 侧解析**：client 半通过 `/jira/api/*` 与 host 通信，不直接接触 PAT 明文。
- **跨实例凭据隔离**：连接变更与调用均经 `@jira-bridge/core` 校验 `boundBaseUrl`，防止某个实例的 PAT 被误发到其他 Jira 地址。
- **只读面板与 wiki 白名单渲染**：面板内不提供写操作入口，写操作全部经 AI 工具走 core 校验；描述、评论与扩展文本字段经白名单 HTML 渲染，禁止 `<img>`、`script`、`iframe`、`on*` 事件与 `javascript:`/`data:` 等危险协议，避免 XSS 与外链追踪。
- **最小权限原则**：插件完全以用户配置的 Jira PAT 权限运行，不做额外提权；建议为日常使用配置最小必要权限的 PAT。

如你在部署或使用中发现上述边界可被绕过，请按上述流程私密报告。
