# Design

## Context

详见 `proposal.md` 中的背景与动因。当前插件 `0.1.2` 已在 `pnpm-lock.yaml` 锁定 `@deepseek-ai/dsh-host-webserver@0.3.0-rc.5`（其 `WebRoute` 类型已含 `auth?: WebAuthenticationRule`），但 `src/routes.ts` 注册 `/jira/api` 时未显式声明 `auth: 'required'`，且 `package.json` 的 `engines.dsh` 下界仍为 `^0.2.0-rc.2`。同时，代码级评审暴露了 `myself` inline 路径的单请求 PAT 外传风险、`validateConnections` 未约束 `authRef` 命名空间、`ports.ts` 未传 `boundBaseUrl`、未校验 `peer.principal.kind === 'owner'` 及 `callApi` 未处理宿主非 JSON 拒绝响应等问题。

本设计在持续遵守 C-01~C-15（尤其是 C-01 单向依赖 core、C-04 工具注册清理、C-10 路由与绑定写串行、C-13 凭据隔离、C-14 面板只读）的前提下，一次性完成路由准入、凭据边界与版本范围收紧，准备以破坏性版本 `0.1.3` 发布。

## Goals / Non-Goals

**Goals:**
- 通过显式 `auth: 'required'` 与严格的 `engines.dsh` 下界，满足 DSH HTTP 路由准入契约与 `awesome-dsh-plugin` 免披露收录条件。
- 建立「宿主准入 + Owner Peer 校验 + 全路由同源/媒体类型纵深防护」三层 HTTP 路由防线，同时封堵 `myself` inline 路径无 token 时的跨 URL PAT 外传面。
- 将 `authRef` 强绑定至 `credentialRefOf(name)` 并在 `ports.ts` 真正启用 `boundBaseUrl`，消除凭据命名空间越权并使实现与 `SECURITY.md` 一致。
- 使客户端 `callApi` 能将宿主返回的纯文本 `401`/`403`/`503` 稳定映射为结构化 `JiraApiClientError`。

**Non-Goals:**
- 不改动 `@jira-bridge/core` 包本身。
- 不改动 `scripts/capture-screenshots.mjs`（其使用独立 mock `http.createServer`，不经 `src/routes.ts`）。
- 不改动面板只读交互、Wiki 白名单渲染、C-10 绑定串行队列或 19+3 工具清单。
- 不在本次变更中将客户端 `inject` 的 `'remote.credentials'`（`.` 分隔符）迁移为 `:`（因仍保留 DSH `0.3.x` 兼容）。

## Decisions

### 1. 版本范围统一收紧为 `^0.3.0-rc.1 || ^0.4.0-rc.1` 并发布 `0.1.3`
- **选择**：将 `package.json` 的 `version` 升至 `0.1.3`，并将 `engines.dsh` 与全部 6 个 `@deepseek-ai/dsh-*` `peerDependencies` 统一改为 `"^0.3.0-rc.1 || ^0.4.0-rc.1"`。
- **理由**：
  1. npm 上 `@deepseek-ai/dsh*` 的 `0.2.3` 线从未发布过 RC 或正式版（仅发过 `0.2.3-alpha.1`~`0.2.3-alpha.4` 即切入 `0.3.0`）。
  2. DSH 运行时（`@deepseek-ai/dsh-app-boot`）与 `awesome-dsh-plugin`（`dsh-compat.mjs`）均以 `semver.satisfies(..., { includePrerelease: true })` 评估 `engines.dsh`，在此模式下 `^0.2.3` 会展开为 `>=0.2.3-0 <0.3.0-0`，导致 `semver.subset(range, '>=0.2.3', { includePrerelease: true })` 为 `false`；而在 pnpm/npm 默认 peer 模式下 `^0.2.3` 匹配不到任何已发布的 `0.2.3-alpha.*`。
  3. 采用 `^0.3.0-rc.1 || ^0.4.0-rc.1` 后，`minVersion` 为 `0.3.0-rc.1`（严格 `>=0.2.3`），在 `includePrerelease: true` 与 pnpm/npm 默认模式下完全一致、无死分支、无 peer warning，同时保留 `<0.5.0-0` 上界保护。
- **备选方案（已放弃）**：
  - `^0.2.3 || ^0.3.0-rc.1 || ^0.4.0-rc.1`：存在无正式版的死分支，且在 `includePrerelease` 下界低于 `0.2.3`。
  - `>=0.2.3`：既丢失 `0.5.0` 上界保护，又在 pnpm/npm 默认 `peerDependencies` 校验下无法匹配任何 `0.3.0-rc.*` / `0.4.0-rc.*`。

### 2. 三层 HTTP 路由防护模型（宿主准入 + Owner Peer + 全路由纵深校验）
- **选择**：
  - **第 1 层（宿主准入）**：`registerJiraRoutes` 注册 `{ kind: 'prefix', path: '/jira/api', auth: 'required', handler: (req, res, peer) => handleJiraHttpRequest(req, res, deps, peer) }`。在 DSH `0.3.x`/`0.4.x` 上，宿主 `dsh-client-connection` 的 `webserver/authorize` 会先执行 `isTrustedApiRequest`（Host 白名单 + `Sec-Fetch-Site` + `Origin` 同 authority）再执行会话认证，未通过直接返回 `403`/`401`/`503`（`Cache-Control: no-store`）。
  - **第 2 层（Owner 身份校验）**：当 `peer` 存在且 `peer.principal?.kind !== 'owner'` 时，路由入口直接返回 HTTP `403`（`Cache-Control: no-store`）与 `{ ok: false, error: { code: 'forbidden', message } }`，防止非 owner 的已认证 Peer 越权读写 Jira 配置或凭据。
  - **第 3 层（全路由入口纵深校验）**：对全部 21 条 `/jira/api/*` 路由统一执行：
    1. 拒绝 `Sec-Fetch-Site: cross-site`；
    2. 存在 `Origin`（含 `'null'`）时解析为 `http:`/`https:` URL，要求 `Host` 存在且按同协议规范化后 `originUrl.host === hostUrl.host`（同 authority 比较，兼容 HTTPS 反向代理终结 TLS 后转发到本地 HTTP 的场景）；
    3. 缺失 `Origin` 但存在 `Referer` 时执行相同的同 authority 校验；
    4. 校验 `Content-Type` 媒体类型为 `application/json`（大小写不敏感，允许 `; charset=...` 参数），不匹配返回 HTTP `415`（`Cache-Control: no-store`）与 `validation` 信封，从浏览器层彻底阻断无需 CORS preflight 的跨站 `<form>` 简单请求。
- **理由**：即使未来在未挂 `dsh-client-connection` 的定制宿主环境中运行，插件自身仍具备完整的同源、跨站与主权防护；同时常规业务请求与业务错误维持 HTTP `200` 统一信封，不破坏既有前后端契约。
- **备选方案（已放弃）**：仅对 `settings.update` 与 `bindings.update` 加 Origin 校验——会漏掉 `myself` inline PAT 外传面以及其余 18 条只读路由的跨站信息泄露面。

### 3. `authRef` 命名空间强绑定、`boundBaseUrl` 落地与 `myself` inline 防外传
- **选择**：
  - `validateConnections`（`src/host/config.ts`）：`authRef` 省略或为空白时派生 `credentialRefOf(name)`；显式传入非空值时必须严格等于 `credentialRefOf(name)`，否则抛 `JiraBridgeError('validation', ...)`。UI 侧 `SettingsCard` 始终按 `credentialRefOf(trimmedName)` 保存，不受影响。
  - `createShellCredentialsProvider`（`src/host/ports.ts`）：解析凭据前二次校验 `refName === credentialRefOf(conn.name)`，并在返回的 `JiraCredential` 中附带 `boundBaseUrl: conn.url`，使 `@jira-bridge/core` 的 `boundBaseUrl` 跨实例校验真正生效。
  - `case 'myself'` 的 `inline` 分支（`src/routes.ts`）：未显式传入 `inline.token` 时，必须先在 `store.getSettings().connections` 中找到同名（大小写不敏感）已保存连接，且 `normalizeBaseUrl(saved.url) === validatedConn.baseUrl`；否则抛 `JiraBridgeError('validation', ...)` 拒绝复用已存 PAT，要求用户显式输入 PAT 或先保存配置。正常调用 `core.getMyself` 时同样附带 `boundBaseUrl: validatedConn.baseUrl`。
- **备选方案（已放弃）**：仅限制 `authRef` 匹配 `/^JIRA_TOKEN_[A-Z0-9_]+$/`——仍允许恶意配置让连接 A 借用连接 B 的 PAT；严格等于 `credentialRefOf(name)` 同时隔离了第三方凭据与同插件多连接间凭据。

### 4. 客户端 `callApi` 兼容非 2xx / 非 JSON 宿主拒绝响应
- **选择**：`src/client/api.ts` 在 `await res.json()` 前判断响应状态与 `content-type`：若响应为 JSON 信封则按既有逻辑解析 `envelope.error`；若为非 2xx 纯文本（如宿主 `WebServer` 返回的 `401 unauthorized` / `403 forbidden` / `503 authentication unavailable`），则按状态码映射为结构化 `JiraApiClientError`（`401` -> `unauthorized`、`403` -> `forbidden`、`503` -> `network`、其它 -> `internal`）。

## Risks / Trade-offs

- **[Risk] 手工编辑过旧配置文件且使用自定义 `authRef` 的用户在升级 `0.1.3` 后启动校验会失败** → Mitigation：在 `CHANGELOG.md` 与 `README.md` 明确标注为 `0.1.3` 破坏性变更，提示将 `authRef` 留空或改为 `JIRA_TOKEN_<NAME>`。
- **[Risk] 仍停留在 DSH `0.2.0-rc.2` ~ `0.2.2-rc.5` 的用户无法安装 `0.1.3`** → Mitigation：属于有意的安全断代，旧宿主用户可停留在 `0.1.2` 或升级 DSH 至 `0.3.0-rc.1+` / `0.4.0-rc.1+`。
- **[Risk] 更新 `package.json` 后运行 `pnpm install` 可能将 `pnpm-lock.yaml` 中的 6 个 `@deepseek-ai/dsh-*` 从 `0.3.0-rc.5` 升至 `0.4.0-rc.2`** → Mitigation：已核验 `0.3.0-rc.5` 与 `0.4.0-rc.2` 的 `WebRoute` 与 `webserver/authorize` 签名一致，升级后通过 `pnpm verify` 与双线真机回归确认无类型或运行时差异。
- **[Risk] 既有路由单测的 mock `IncomingMessage` 未携带 `headers`** → Mitigation：同步更新测试辅助函数补充合法 `content-type: application/json` 与同源 `host`/`origin` 头，并为每一类拒绝场景补充专项断言。
