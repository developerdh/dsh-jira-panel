# Proposal

## Why

`dsh-jira-panel@0.1.2` 通过 `ctx.webServer.register` 注册 `/jira/api` HTTP 前缀路由时未显式声明 `auth: 'required'`，且 `package.json` 的 `engines.dsh` 下界仍为 `^0.2.0-rc.2`（低于 DSH `0.2.3` 路由准入基线），既会触发 `awesome-dsh-plugin` 收录时的 HTTP 路由准入安全披露附注，也会在旧版宿主上暴露未受准入保护的 `/jira/api/*` 接口。

代码级安全评审同时发现四项需要一次修齐的边界缺口：（1）连接配置校验接受任意非空 `authRef` 且宿主凭据提供器未向 `@jira-bridge/core` 传递 `boundBaseUrl`，存在凭据命名空间越权与跨实例防护未实际生效的问题；（2）`/jira/api/myself` 的 `inline` 临时测试路径在未提供 `token` 时会解析已保存宿主 PAT 并直接发往请求体指定的 `inline.url`，形成单请求凭据外传面；（3）路由处理器未校验已认证 `peer` 的 `owner` 身份，且入口缺少覆盖全部 `/jira/api/*` 路由的同源与媒体类型纵深防护；（4）客户端 `callApi` 未兼容宿主准入拒绝时返回的纯文本 HTTP `401`/`403`/`503` 响应，导致前端抛出原始 JSON 解析错误。

## What Changes

- **BREAKING** 插件发布版本升至 `0.1.3` 并放弃 DSH `0.2.x` 兼容：`package.json` 的 `engines.dsh` 与全部 6 个 `@deepseek-ai/dsh-*` `peerDependencies` 范围 SHALL 统一收紧为 `^0.3.0-rc.1 || ^0.4.0-rc.1`，确保插件仅在支持 HTTP 路由准入的宿主运行时（严格满足 `>=0.2.3`）加载。
- `/jira/api` 路由注册 SHALL 显式声明 `auth: 'required'`；当宿主向处理器传入 `peer` 且 `peer.principal?.kind !== 'owner'` 时，路由处理器 MUST 返回 HTTP `403`（带 `Cache-Control: no-store`）与 `forbidden` 错误信封。
- `/jira/api/*` 全部 21 条路由入口 SHALL 统一执行纵深防护：拒绝 `Sec-Fetch-Site: cross-site`，存在 `Origin`（含 `'null'`）或缺失 `Origin` 但存在 `Referer` 时 MUST 与 `Host` 保持相同 authority（兼容 HTTPS 反向代理），不满足时返回 HTTP `403`（`Cache-Control: no-store`）与 `forbidden` 错误信封；请求头 `Content-Type` 媒体类型 MUST 为 `application/json`，否则返回 HTTP `415`（`Cache-Control: no-store`）与 `validation` 错误信封。
- `/jira/api/myself` 的 `inline` 临时测试路径在未显式传入 `token`（回退解析宿主已存凭据）时，MUST 校验同名连接已存在于已保存配置且归一化 URL 与 `inline.url` 一致；不存在或 URL 不一致时 MUST 返回 `validation` 错误且不得解析凭据或发起外部请求。
- **BREAKING** 连接配置 `authRef` SHALL 严格限定为插件自身命名空间：缺省或空字符串时自动派生 `JIRA_TOKEN_<NAME>`（连接名大写、`-` 转 `_`），显式传入非空值时 MUST 严格等于 `credentialRefOf(name)`，否则拒绝保存或加载并返回 `validation` 错误；host 凭据解析器 MUST 二次校验命名空间并向 `@jira-bridge/core` 传递 `boundBaseUrl`（对齐 C-13 与跨实例凭据隔离约束）。
- 客户端 `callApi` 在收到非 2xx HTTP 状态或非 JSON 响应（包括宿主准入返回的纯文本 `401`/`403`/`503`）时，SHALL 归一映射为结构化 `JiraApiClientError`，不再抛出原始 JSON 解析异常。
- 同步更新安全策略、架构设计、环境前置、宿主实测基线、变更日志与 OpenSpec 上下文说明，确保文档与实际路由/工具清单及安全边界保持一致（持续满足 C-01~C-15）。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `dsh-integration`: 强化 `/jira/api` 路由准入（显式 `auth: 'required'`、owner Peer 校验、全路由同源与 `Content-Type` 纵深防护、`myself` inline 跨 URL 凭据外传防护、客户端非 2xx/非 JSON 响应归一化），并将 `engines.dsh` 与最小必需 `@deepseek-ai/dsh-*` `peerDependencies` 范围收紧为 `^0.3.0-rc.1 || ^0.4.0-rc.1`。
- `dsh-config`: 收紧连接配置 `authRef` 命名空间强约束（缺省派生、显式传入必须严格等于 `credentialRefOf(name)`），并在 host 凭据解析层二次校验命名空间并向 core 传递 `boundBaseUrl`。

## Impact

- 包元数据与锁文件：`package.json`、`pnpm-lock.yaml`
- Host 源码：`src/routes.ts`、`src/host/config.ts`、`src/host/ports.ts`
- Client 源码：`src/client/api.ts`
- 单元测试：`tests/routes-and-tools.test.ts`、`tests/config-and-store.test.ts`、`tests/client-logic.test.ts`
- 项目文档与规格：`README.md`、`CHANGELOG.md`、`SECURITY.md`、`docs/design.md`、`docs/environment.md`、`docs/reference-facts.md`、`openspec/config.yaml`
- 不涉及 `@jira-bridge/core` 包改动、`scripts/capture-screenshots.mjs` 改动或面板只读 UI 契约变更（C-01、C-10、C-14 保持不变）。
