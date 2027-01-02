# DSH 宿主实测事实基线

本文件记录 `dsh-jira-panel` 针对 DSH `^0.3.0-rc.1 || ^0.4.0-rc.1` 核验的宿主 API 签名、槽位约定、刷新机制与构建产物规范。行为契约以 `openspec/` 与随 `@jira-bridge/core` 发布的规范文件为准。

---

## 1. 宿主槽位 key、注册签名与未就绪降级

### 右侧栏两段式注册
- **Stage 1（页签类型 + 开始页卡片）**：
  ```ts
  ctx.sidebarRightTabs.register({
    id: 'dsh-jira-panel',
    kind: 'dsh-jira-panel',
    priority: 'extension',
    title: () => 'Jira 面板',
    guide: [
      {
        id: 'panel',
        order: 45, // 官方卡片占 10/20/30，dsh-jenkins-panel 占 40
        title: () => 'Jira 面板',
        description: () => '查看当前工作区绑定的 Jira Issue、发布版本与活动日志',
        commandId: 'jira.panel',
        icon: JiraGuideIcon,
      },
    ],
  })
  ```
- **Stage 2（页签正文 keyed 槽位）**：
  ```ts
  ctx.slots.inject('sidebar.right.pane.tab', () =>
    ctx.slots.register(
      { name: 'sidebar.right.pane.tab', key: 'dsh-jira-panel' },
      PanelBodyBridge,
    ),
  )
  ```
  - **关键事实**：槽位框架不向正文组件传入 `ctx`，必须在 `apply` 闭包内定义 `PanelBodyBridge` 捕获 `ctx`。
  - **可见性**：框架通过槽位 hook 合成 prop `useTabInfo?: () => SidebarRightTabInfoFace | undefined`；读取 `props.useTabInfo?.()?.tab?.visible !== false`（停靠为列展开且激活，浮出恒 `true`，缺省兜底 `true`）。
- **右侧栏开关**：`ctx.sidebarRight.openTab(kind)`、`ctx.sidebarRight.isExpanded()`、`ctx.sidebarRight.toggleExpanded()`。

### 全局左侧栏入口
- DSH 0.3 全局左侧栏面板列表采用 **`main`（keyed，key = `'dsh-jira-panel'`，挂载 `PanelLauncher`）+ `sidebar.panellist`（`id = 'dsh-jira-panel'`、`order = 55`）** 双槽位联动注册：
  - 仅在 `main` 与 `sidebar.panellist` 两槽均就绪时才注册侧栏入口；任一槽不可用时记录 `warn` 并跳过，不影响右侧栏入口。
  - 点击侧栏入口后，`PanelLauncher` 立即调用 `layout.selectPanel(null)` 切回会话并打开右侧栏 `dsh-jira-panel` 页签。

### 三入口同源配置页
- **设置页分区（`settings.section`）**：
  ```ts
  ctx.slots.inject('settings.section', () =>
    ctx.slots.register(
      {
        name: 'settings.section',
        id: 'dsh-jira-panel',
        order: 210, // dsh-jenkins-panel 占 200
        label: () => 'Jira 连接',
        inject: () => ({ api }), // api = ctx.remote?.credentials ?? null
      },
      SettingsCard,
    ),
  )
  ```
- **插件管理页（`plugins.bundle.config` 与 `plugins.row.config`）**：
  - `plugins.bundle.config`：key 为包名 `'dsh-jira-panel'`，仅收到 `view: 'page'`。
  - `plugins.row.config`：key 为 `'<包名>#<rowId>'`（与 `cordis.patch.yml` 的 `insert[].id` 严格同源），收到 `view: 'summary' | 'page'` 与可选 `form?: ConfigPageFormLike`。
  - **双通路降级事实**：desktop memory 模式下 `form.state.status` 可能为 `'unavailable'`；仅当 `form.state.status === 'ready'` 时可走原生表单写入，其余状态自动降级走 `/jira/api/settings.get` 与 `/jira/api/settings.update` 路由。

### 槽位不可用处理与生命周期清理
- 读取可选服务（`sidebarRightTabs`、`sidebarRight`、`shortcuts`、`uiConversation`）使用 `try/catch` 容错；槽位注册包裹 `try/catch` 与 `ctx.slots.inject`，不可用时记录 `console.warn` 并返回 no-op disposer，不等待、不重试、不阻塞其它入口。
- 所有注册 disposer 必须挂入 `ctx.effect(...)`，确保插件停用/重载时逆序注销。

---

## 2. 宿主工具注册/注销 API 与执行上下文

- **工具定义**：使用 `@deepseek-ai/dsh-tools` 的 `defineTool({ name, description, parameters, output: { schema: { type: 'json', description }, render: (_args, value) => [{ type: 'text', text }] }, execute(args, exec) })`。
- **注册与注销生命周期（关键事实）**：`ctx.tools.register(tool)` 返回 disposer，**同层重复注册直接报错且不随 fiber 自动清理**；必须把 20 个 core 工具 + 3 个 `jira_panel_*` 绑定工具的全部 disposer 收进 `ctx.effect(...)`，停用或重载时逆序注销（C-04）。
- **调用方会话上下文（关键事实）**：`execute(args, exec: ToolRunContext)` 的第二参携带 **`exec.agent?.id`**，即调用方 dsh `sessionId`；AI 绑定工具据此执行两级工作区解析。
- **lossless-JSON 返回值约束（关键事实）**：`dsh-tools` 对 `execute` 返回值执行 `snapshotJsonValue` 校验，任何 `undefined`（对象属性值为 `undefined` 或 `void` 工具返回 `undefined`）都会抛 `value is not lossless JSON`。所有工具返回值须经统一 `asJson` 收口（对象剔除 `undefined` 键，根 `undefined` 归一为 `null` 或非空 JSON 对象）。

---

## 3. 凭据、会话、工作区、配置与路由 API 签名

- **Host `inject` 服务键**：`['tools', 'credentials', 'webServer', 'sessions', 'workspaceRegistry']`（不声明 `@deepseek-ai/dsh-llm`，也不注入未使用的 `agents` 服务，保持最小必需依赖面）。
  - HTTP 路由服务键实测为 **`webServer`**（非 `http`）。
  - `configEditor` 不进 `inject`，采用宽松读取；缺席时降级至 `$DSH_HOME/dsh-jira-panel/settings.json`（原子 `.tmp` + `rename`）。
- **Host HTTP 路由**：
  ```ts
  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'prefix',
        path: '/jira/api',
        auth: 'required',
        handler: (req, res, peer) => handleRequest(req, res, peer),
      }),
    'dsh-jira-panel: /jira/api routes',
  )
  ```
  - 必须显式声明 `auth: 'required'` 并透传 `peer`（DSH `0.3.x`/`0.4.x` 宿主 `webserver/authorize` 在未登录或跨站时直接返回纯文本 `401`/`403`/`503` + `Cache-Control: no-store`）；同样必须经 `ctx.effect` 托管 disposer，否则重载会抛 `duplicate prefix route "/jira/api"`。
- **Host 凭据**：`credentialRef(ref)`（`@deepseek-ai/dsh-credentials`）；ref 名按 `JIRA_TOKEN_<NAME>` 派生（连接名大写、`-` → `_`）；读明文用 `await ctx.credentials.resolve(credentialRef(ref))`（取 `.value`），判状态用 `await ctx.credentials.describe(credentialRef(ref))`（返回 `{ configured, source?, writable }`）。
- **Client 凭据**：`ctx.remote.credentials.{ describe(refs), set(ref, value), unset(ref) }`，返回 `RemoteResult<T>`（`{ ok, value?, error? }`）。
  - **延后迁移备忘（Cordis 分隔符）**：客户端 `inject` 当前保留 `'remote.credentials'`（`.` 分隔符）以兼容 DSH `0.3.x`（DSH `0.4.0-rc.1` 保持对 `.` 历史写法的兼容）；待后续版本放弃 `0.3.x` 兼容时，统一迁移至 Cordis `:` 分隔符写法（`'remote:credentials'`）。
- **Client 当前会话源**：DSH 0.2 起 `ctx.sessions.list.current` 已删除；官方唯一当前会话出口为 **`ctx.sidebarRight.mounted`**（`ObservableSnapshot<string | undefined>`，React 通过 `useSyncExternalStore` 订阅），并配合根级 `trackCurrentSession` 记忆最近有效会话 id，在 `main` 启动器短暂激活时兜底回退。
- **Host 工作区两级解析（适配 DSH 0.4+ 多目录工作区与 0.2/0.3 旧版）**：
  1. 会话归属索引（优先）：遍历 `ctx.workspaceRegistry.list()` 查找 `ws.sessionIds?.includes(sessionId)`（基于持久会话头投影，不依赖会话已在内存加载；在 0.4+ 多目录或共享目录场景下精确定位会话归属工作区，不被目录顺序首项误匹配）；
  2. 路径归属（兜底）：当 `sessionIds` 未命中或 `list()` 不可用时，读取 `const session = ctx.sessions.get(sessionId); const cwd = session?.cwd ?? session?.header?.cwd` → `await ctx.workspaceRegistry.resolveByPath(cwd)` → `{ id }`；两者均失败返回 `undefined`（无工作区调用绑定工具返回 `validation` 且不写入）；
  3. 工作区显示名回退链：优先 `title`，其次 `name`；两者均缺失时，0.2/0.3 单目录旧版取 `path` 末段目录名，0.4+ 多目录工作区经 `ctx.workspaceRegistry.environments?.mainDirectory?.(defaultEnvironmentId)`（全链路可选链与 `try/catch` 防御）取默认环境主目录末段名；仍为空时回退 `workspaceId`。

---

## 4. 面板刷新通知通道与降级方案

- **主通道（宿主原生实时事件监听）**：
  - 使用 `ctx.uiConversation.events.register({ kind: 'dsh-jira-panel-write-watch', match, start, update })`。
  - 监听 `event.type === 'tool/call'`（取 `data.callId` 与 `data.name`）和 `event.type === 'tool/result'`（仅消费 `surfaceOp === 'append'`，取 `data.message.toolCallId` 与 `data.message.isError === true`）。
  - 挂载后通过 `queueMicrotask` 武装（历史回放只记账不触发），命中 `jira_add_comment`、`jira_transition_issue`、`jira_assign_issue`、`jira_panel_bind`、`jira_panel_unbind` 成功结果时立即刷新面板（详情态同步重拉详情与评论并标脏列表）。
- **降级通道**：host 侧同时维护单调递增 `refreshToken`（写工具或绑定工具成功后递增）；若 `ctx.uiConversation?.events` 不可用，client 降级为轻量 `refreshToken` 探测轮询。

---

## 5. 快捷键

- 通过可选服务嵌套注入 `ctx.inject(['shortcuts'], (scope) => ...)` 注册命令 `id: 'jira.panel'`。
- 默认键位：`desktop:macos` / `desktop:windows` / `desktop:linux` 绑定 `{ code: 'KeyK', modifiers: ['primary', 'alt'] }`（Windows/Linux `Ctrl+Alt+K`，macOS `Cmd+Alt+K`，避免与系统 `Ctrl+K` 冲突）；`web:windows` / `web:macos` / `web:linux` 不设默认键位（实测 `web:windows` 的 `Ctrl+Alt+K` 与宿主内置 `session.search` 冲突，仍可在「设置 → 快捷键」中手动绑定）。
- 激活路径：`sidebarRight.commandTarget(context.target)` → 若 `isExpanded() && active()?.kind === 'dsh-jira-panel'` 则调用 `toggleExpanded()` 折叠收起右侧栏，否则调用 `sidebarRight.openTabFromTarget('dsh-jira-panel', target)`；带默认键位注册抛错时自动以 `defaults: {}` 重试一次（确保设置页仍保留改键入口），服务缺失或重试仍失败时记 `warn` 降级，不阻塞面板与开始页卡片。

---

## 6. 插件清单、构建产物与样式交付约定

- **插件清单（`dsh.plugin.json`）**：
  ```json
  {
    "id": "dsh-external/dsh-jira-panel",
    "main": "lib/index.js",
    "client": { "main": "lib/client.js" },
    "contributes": { "tools": [] }
  }
  ```
- **Profile 挂载补丁（`cordis.patch.yml`）**：
  ```yaml
  - insert:
      - id: '@dsh-external/dsh-jira-panel'
        name: 'dsh-jira-panel'
        config: {}
  ```
- **包元数据（`package.json` & `.npmrc`）**：
  - `"type": "module"`、`"main": "lib/index.js"`、`"exports": { ".": "./lib/index.js", "./client": "./lib/client.js", "./package.json": "./package.json" }`；
  - `engines.dsh` 与 6 个必需 `@deepseek-ai/dsh-*` `peerDependencies`（不含未使用的 `@deepseek-ai/dsh-llm`）统一兼容 DSH `^0.3.0-rc.1 || ^0.4.0-rc.1`（确保支持 HTTP 路由准入），React 兼容 `^18.0.0 || ^19.0.0`；
  - `dependencies` 精确依赖 `@jira-bridge/core` `0.1.3` 与 `@deepseek-ai/schemastery`；
  - `dsh.bundle.patch: "./cordis.patch.yml"`，`dsh.client: { platform: "web", inject: [...], external: ["react", "react-dom", "react/jsx-runtime", "react-dom/client"] }`；
  - `.npmrc` 配置 `auto-install-peers=true`；Client 侧宿主类型按公开 `.d.ts` 最小面本地镜像（避免拉起完整宿主依赖图）。
- **Host 构建**：`tsup` 编译 `src/index.ts` → `lib/index.js`（Node ESM，保持 Cordis/Schemastery/React external）。
- **Client 构建（关键事实）**：
  - 宿主 `client-modules` 拒绝直出 ESM，要求产出包裹为 `window.__ModuleLoader__.load({ id: 'dsh-jira-panel', factory: (require) => { var module = { exports: {} }; var exports = module.exports; ... return module.exports; } })`。
  - 由 `scripts/build-client.mjs` 使用 `esbuild` 打包 `src/client/index.tsx`（`format: 'cjs'`、`platform: 'browser'`、`jsx: 'automatic'`，`external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client']`）。
  - 宿主对外部插件无旁置 `.css` 加载通道：构建期用 esbuild plugin 将单文件 CSS 改写为自执行 JS 模块，幂等注入 `<style data-plugin="dsh-jira-panel" data-plugin-css="dsh-jira-panel/...">` 并通过 `textContent` 更新。
- **主题 Token 与命名隔离**：
  - 浅色主题定义在 `:root`，深色主题覆盖在 `body[data-ds-dark-theme]`；强调色采用 DSH 品牌蓝（浅 `#4176e6` / 深 `#679efe`）；
  - 类名统一 `jira_` 前缀，属性统一 `data-dsh-jira-panel-*`（C-11）。

## 7. 会话输入框写入 API 实测（DSH 0.4.0-rc.1）

- **实测环境**：本机 `DeepSeek Harness` 安装版本 `0.4.0-rc.1`（`app.asar` 内 `@deepseek-ai/dsh-client-ui-conversation` 源码核验）。
- **官方写入面**：`ctx.uiSession.provide({ hooks: ['conversation', 'input'], props: ['inputActions'], resolve })` 向所有 `scope: 'session'` 槽位组件注入 `inputActions: InputActions` 与 `useInput: SnapshotSelectorHook<InputState>`；`ctx.sidebarRight.mounted` 仍为当前会话唯一权威出口。
- **关键签名**：
  ```ts
  interface InputActions {
    captureInsertion(): TokenSpan; // { start, end, draftRev }，无选区时折叠于文档末尾（detect 坐标）
    insertText(text: string, span: TokenSpan): boolean; // 单次可撤销纯文本插入；rev 过期或提交锁定时返回 false
    setDraft(text: string): void; // 覆盖整段草稿并移除引用 chips（不用作追加）
    submit(): void; // 发送消息（本变更禁止调用）
  }
  interface InputState {
    draft: string; // clipboard-text 投影
    phase: 'plain' | 'adjudicating' | 'claimed' | 'submitting' | 'sending';
    draftRev: number;
  }
  ```
- **无公开 focus 动词**：`InputActions` 不含 `focus()`，编辑器聚焦由 `DraftEditorRuntime` 内部持有；追加文本后由宿主编辑器维持/更新光标，插件不强行抢占焦点。
- **右侧栏插件捕获路径**：`ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({ name: 'conversation.session.header.utilities', id: 'dsh-jira-panel-composer-capture' }, Capture))`。该槽位是 `kind: 'list'`、`scope: 'session'` 的会话头部工具区，捕获组件返回 `null` 不占布局，按 `sessionId` 保存 `inputActions` 与 `useInput`，随组件卸载清理。
- **版本差异与降级**：DSH `0.2.x` / `0.3.x` 无上述 session-scope `inputActions` 契约；槽位不可用时 `ctx.slots.inject` 按既有容错返回 no-op，点击星芒按钮确定性降级为 `navigator.clipboard.writeText` 并提示用户手动粘贴。
