# Tasks

## 1. 版本范围收紧与依赖同步

- [x] 1.1 更新 `package.json`：将 `version` 升至 `0.1.3`，并将 `engines.dsh` 与 6 个 `@deepseek-ai/dsh-*` `peerDependencies`（`dsh-client-ui-slots`、`dsh-credentials`、`dsh-host-webserver`、`dsh-session`、`dsh-tools`、`dsh-util-values`）统一改为 `"^0.3.0-rc.1 || ^0.4.0-rc.1"`，随后执行 `pnpm install` 同步 `pnpm-lock.yaml`；验证 `package.json` 无 `0.2.0-rc.2` 残留、安装无 peer mismatch 告警，且 `node_modules/@deepseek-ai/dsh-host-webserver` 类型定义包含 `WebRoute.auth`。

## 2. 凭据命名空间与 `boundBaseUrl` 加固

- [x] 2.1 修改 `src/host/config.ts` 的 `validateConnections`：省略或空白 `authRef` 时自动派生 `credentialRefOf(name)`，显式传入非空 `authRef` 时强制要求严格等于 `credentialRefOf(name)`，否则抛 `JiraBridgeError('validation', ...)`；在 `tests/config-and-store.test.ts` 补充合法省略、合法匹配、任意第三方凭据名拒绝与跨连接 `JIRA_TOKEN_*` 拒绝用例，运行 `pnpm test` 验证全部通过且 `SettingsCard` 单连接保存流程无回归。
- [x] 2.2 修改 `src/host/ports.ts` 的 `createShellCredentialsProvider`：解析凭据前二次校验 `refName === credentialRefOf(conn.name)`，并在返回的 `JiraCredential` 中附带 `boundBaseUrl: conn.url`；在 `tests/config-and-store.test.ts` 补充单测验证非法 `authRef` 不调用 `hostCredentials.resolve` 且正常解析结果含 `boundBaseUrl` 并通过 `@jira-bridge/core` 校验。

## 3. HTTP 路由准入、Owner 校验、全路由纵深防护与 `myself` 修复

- [x] 3.1 修改 `src/routes.ts` 的 `registerJiraRoutes`：显式声明 `auth: 'required'`，并在 `handler(req, res, peer)` 中将 `peer` 透传给 `handleJiraHttpRequest`；在 `tests/routes-and-tools.test.ts` 新增断言验证 `ctx.webServer.register` 收到 `kind: 'prefix'`、`path: '/jira/api'` 与 `auth: 'required'`。
- [x] 3.2 修改 `src/routes.ts` 的 `handleJiraHttpRequest` 入口（覆盖全部 21 条 `/jira/api/*` 路由，保持仅 `workspace.current` 强制校验 `sessionId`、其余 20 条路由豁免 `sessionId`）：（a）当 `peer` 存在且 `peer.principal?.kind !== 'owner'` 时返回 HTTP `403` + `Cache-Control: no-store` + `forbidden` 信封；（b）拒绝 `Sec-Fetch-Site: cross-site`、跨 authority 的 `Origin`、`Origin: null` 或缺失 `Origin` 时跨 authority 的 `Referer`（返回 HTTP `403` + `Cache-Control: no-store` + `forbidden` 信封，并放行 HTTPS 反向代理同 authority 请求）；（c）校验 `Content-Type` 媒体类型为 `application/json`（否则返回 HTTP `415` + `Cache-Control: no-store` + `validation` 信封）；更新 `tests/routes-and-tools.test.ts` 中 `callHttp` 携带合法头并补齐上述拒绝/放行用例，验证常规请求与业务错误维持 HTTP `200` 统一信封，且 19 个 core 工具与 3 个 AI 绑定工具（`jira_panel_bind`、`jira_panel_get_binding`、`jira_panel_unbind`）注册与清理无回归。
- [x] 3.3 修复 `src/routes.ts` 中 `case 'myself'` 的 `inline` 临时测试分支：未显式传入 `token` 时，校验同名连接已存在于 `store.getSettings().connections` 且归一化 URL 等于 `validatedConn.baseUrl`，否则抛 `JiraBridgeError('validation', ...)` 且不调用 `deps.credentials.resolve` 或 `core.getMyself`；正常调用 `core.getMyself` 时附带 `boundBaseUrl: validatedConn.baseUrl`；在 `tests/routes-and-tools.test.ts` 新增用例验证篡改 `inline.url` 且留空 `token` 时拒绝外传 PAT、同 URL 时正常放行。
- [x] 3.4 增强 `src/client/api.ts` 的 `callApi`：对非 2xx HTTP 状态或非 JSON 响应（如宿主准入返回的纯文本 `401 unauthorized`、`403 forbidden`、`503 authentication unavailable`）归一映射为结构化 `JiraApiClientError`（不抛出 `SyntaxError`）；在 `tests/client-logic.test.ts` 新增单测验证纯文本 `401`/`403`/`503` 与非 2xx JSON 错误信封均返回预期 `JiraApiClientError.code`。

## 4. 文档与规范同步

- [x] 4.1 同步更新现行文档：`README.md`（安装前置与兼容性表新增 `0.1.3` 行）、`CHANGELOG.md`（记录 `0.1.3` 安全加固与破坏性变更）、`SECURITY.md`（更新路由准入、owner 校验、同源防护、`authRef` 强约束、`myself` 防护与 `boundBaseUrl` 实际机制）、`docs/design.md`（路由准入契约及 21 路由 / 19+3 工具现状）、`docs/environment.md`（DSH 版本范围）、`docs/reference-facts.md`（`webServer.register` 示例补 `auth: 'required'` 与版本范围说明）及 `openspec/config.yaml`（路由准入与工具/路由数量上下文）；验证现行文档不再将 `^0.2.0-rc.2` 列为当前支持下界（历史兼容表与 `openspec/changes/archive/` 除外），且面板只读与外部跳转链接约束无回归。

## 5. 全量构建、真机验收与发版投稿

- [x] 5.1 运行 `pnpm install --frozen-lockfile && pnpm verify`（包含 `typecheck`、`build`、`check:boundary`、`check:contract`、`test`）与 `npm pack --dry-run`；验证全部检查零错误通过，产物清单包含 `lib/index.js`、`lib/client.js`、`dsh.plugin.json`、`cordis.patch.yml`，`package.json` 字段正确，且 `scripts/capture-screenshots.mjs` 不受影响。
- [x] 5.2 在真实 DSH `0.3.x` / `0.4.x` web profile 挂载验收：（a）宿主兼容门禁通过且停用/重载无重复注册错误；（b）未登录执行 `curl -i -X POST http://127.0.0.1:<port>/jira/api/settings.get -H 'content-type: application/json' -d '{}'` 返回 HTTP `401`；（c）携带 `Origin: https://evil.example` 与 `Sec-Fetch-Site: cross-site` 请求返回 HTTP `403`；（d）已登录浏览器中设置页测试连接（同 URL 成功、修改 URL 且留空 PAT 被拒）、保存设置、配置工作区绑定及右侧栏三页签只读展示与外部跳转链接均正常。
- [ ] 5.3 发布 `dsh-jira-panel@0.1.3` 至 npm 并打 Git tag / Release，运行 `npm view dsh-jira-panel version dist-tags engines.dsh dist.tarball` 确认官方源与 npmmirror 均已同步至 `0.1.3`，再向 `awesome-dsh-plugin` 提交 `data/plugins/developerdh__dsh-jira-panel.yml`（不带路由准入披露附注，PR 描述附 `src/routes.ts` 路由行号、`engines.dsh` 与未登录返回 `401` 的实测记录）。

## Workflow follow-up

- 实现与真机验收完成后，通过 OpenSpec archive 流程将本变更归档并同步 delta specs 至 `openspec/specs/dsh-integration/spec.md` 与 `openspec/specs/dsh-config/spec.md`。
