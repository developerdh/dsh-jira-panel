# panel-issues Specification

## Purpose

Defines the tabbed dsh panel skeleton and the initial read-only issues view, including issue list fields, detail drill-down, wiki rendering, attachment links, input protection, immediate refresh, and process feedback behavior.

## Requirements

### Requirement: 页签式面板骨架
系统 SHALL 在右侧栏面板内使用紧凑页签式 tab 条，固定按 `Issues` → `发布版本` → `活动日志` 顺序展示三个页签；各页签首次访问时懒挂载，切换页签时通过显隐保活不卸载（保留筛选、钻取与滚动位置）并暂停非激活页签的定时轮询；切回已挂载页签且距上次成功同步达到配置轮询间隔时执行一次静默后台探测；工作区、绑定或连接变更时全量重置各页签状态。

#### Scenario: 扩展其它展示形态
- **WHEN** 后续新增一个非列表形态的 tab
- **THEN** 只需增加 tab 项并复用共享查询上下文，不改变面板骨架

#### Scenario: 切页保活与超时静默探测
- **WHEN** 用户在已滚动或已筛选的页签切换至其它页签，并在超过配置轮询间隔后切回
- **THEN** 原页签组件未被卸载、筛选与滚动位置保持不变，同时在后台发起一次静默刷新探测且不显示全屏加载骨架

#### Scenario: 工作区或绑定切换全量重置
- **WHEN** 当前工作区、绑定规则或连接发生变更
- **THEN** 三个页签的列表、钻取层级与内存分页状态全部重置并按新上下文重新加载

### Requirement: Issue 列表展示
系统 SHALL 在列表行展示状态点、Key、Summary、状态、类型、优先级、系统字段 `fixVersions`（修复版本）、指派人与更新时间，顶部显示当前绑定来源与刷新/会话切换；`fixVersions` 徽章紧跟状态/类型/优先级徽章之后，空值不渲染，多值折叠为首个版本与 `+N` 并在提示中列出完整版本，MUST NOT 猜测或硬编码自定义版本字段；列表默认按 `updated` 降序、每页 30 条并提供总数、翻页与页大小控制，状态点按 `statusCategory` 着色（`UNKNOWN` 中性色），自定义字段经字段字典映射（C-07）。

#### Scenario: 展示绑定结果与可调分页
- **WHEN** 工作区已绑定且查询成功，返回的 `Page.total` 大于当前页 `items.length`
- **THEN** 列表按 `updated` 降序展示当前页（默认 30 条），顶部显示工作区与绑定来源，底部提供总条数、翻页及页大小调整控件；用户切换页码或页大小时按新分页参数重新查询

#### Scenario: 展示与折叠修复版本系统字段徽章
- **WHEN** 列表中的 Issue 含 1 个或多个系统字段 `fixVersions` 值
- **THEN** 单值在基础徽章后展示对应版本徽章；多值展示首个版本与 `+N` 徽章并在悬浮提示中展示全部版本；无修复版本时不渲染占位徽章

#### Scenario: 自定义字段展示
- **WHEN** 列表需要展示自定义字段
- **THEN** 通过字段字典解析其可读名称，不在代码中固定字段 ID

#### Scenario: 未知状态类别展示
- **WHEN** Issue 的 `statusCategory` 为 `UNKNOWN`
- **THEN** 状态点以中性色显示，状态名称按原值展示

### Requirement: 只读详情钻取与 wiki 渲染
系统 SHALL 支持点击 Issue 记录进入只读详情，展示描述（`descriptionFormat`）、评论（`bodyFormat`）及 `Issue.fields` 中的扩展与自定义字段（直接消费自描述 `IssueFieldValue`，超长文本默认折叠并提供展开/收起）；文本类字段均经自研轻量 wiki→受限 HTML + 固定白名单渲染（限 `p`/`br`/`h1`~`h6`/`strong`/`em`/`del`/`code`/`pre`/`ul`/`ol`/`li`/`blockquote`/`a`，仅 `a[href]` 的 `http`/`https` 并附 `target="_blank"`/`rel="noopener noreferrer"`，禁 `<img>`/脚本/样式/事件属性/`style`/`class`）；面板 MUST NOT 提供写操作入口（C-14）。

#### Scenario: 查看描述、评论与自定义字段
- **WHEN** 用户打开含非空自定义字段与超长文本字段的 Issue 详情
- **THEN** 描述、评论与文本类自定义字段均按白名单渲染（脚本、内联事件与 `<img>` 不生效），超长文本字段默认折叠并可手动展开/收起，未识别复杂对象值安全转义截断展示

#### Scenario: 链接协议过滤
- **WHEN** 描述中包含 `href` 为 `javascript:` 或 `data:` 的链接语法
- **THEN** 该链接降级为纯文本，不生成可点击 `a[href]`

### Requirement: 附件链接与跳转
系统 SHALL 展示 `Issue.attachments` 附件清单（图片与非图片均提供完整 `content` URL 链接）与 `<baseUrl>/browse/<key>` 跳转链接；wiki `[^filename]` 与 `!filename!` MUST 按 `Issue.attachments[].filename` 精确匹配首条并输出完整链接，未命中时 MUST 保留转义纯文本且不拼接链接，MUST NOT 内联加载图片。

#### Scenario: 查看附件与跳转
- **WHEN** Issue 含附件且描述中包含命中附件文件名的 `[^file]` 或 `!image!` 语法
- **THEN** 附件清单与匹配语法均输出完整 `content` URL 链接可供浏览器打开，不输出 `<img>`，并显示 Issue 页跳转链接

#### Scenario: 附件语法未命中
- **WHEN** 描述中的 `[^file]` 或 `!image!` 文件名不存在于当前 `Issue.attachments`
- **THEN** 该语法按转义纯文本展示，不生成链接

#### Scenario: 返回列表
- **WHEN** 用户从详情返回
- **THEN** 回到 Issue 列表并保留当前列表状态

### Requirement: 加载、空态、错误与刷新
系统 SHALL 对列表与详情统一处理加载、空态、错误与刷新；client 侧 MUST 为列表与详情维护递增请求序号（`requestSeq`）并配合 `AbortController`，工作区/会话切换或新拉取触发时中止同通道在途请求并丢弃过期响应；工作区或会话变化时重新解析绑定并拉取；面板可见时按配置间隔轮询，列表态仅刷新列表数据且不重置或关闭内联绑定表单及未提交输入，详情态不自动重绘打断阅读；绑定变更或 AI 经 core 写工具成功后立即刷新（详情态同时重拉当前 Issue 详情与评论并标记列表脏状态，宿主不支持推送时降级为轻量 `refreshToken` 探测轮询）；仅工作区或会话切换时按新工作区重新初始化内联表单。

#### Scenario: 工作区快速切换丢弃过期响应
- **WHEN** 面板保持打开且工作区由 A 快速切换至 B，而工作区 A 的在途请求晚于 B 返回
- **THEN** 工作区 A 的请求被中止或因请求序号过期被丢弃，面板仅展示工作区 B 的数据且内联表单按 B 重新初始化

#### Scenario: 轮询刷新保留输入
- **WHEN** 内联绑定表单存在未提交输入且列表态轮询刷新触发
- **THEN** 列表数据刷新完成，表单内容与输入状态保持不变

#### Scenario: 详情态不因定时轮询打断阅读
- **WHEN** 用户停留在某 Issue 只读详情页且到达定时轮询间隔
- **THEN** 详情视图不被自动重绘打断

#### Scenario: AI 写工具成功后刷新（含详情态）
- **WHEN** AI 经已注册的 core 写工具（评论、流转、指派）成功返回且面板正处于某 Issue 详情页
- **THEN** host 递增面板刷新令牌并通知 client 立即重拉当前 Issue 详情与评论，同时标记列表脏状态待返回列表时同步更新

#### Scenario: 请求失败
- **WHEN** Jira 请求返回错误
- **THEN** 面板展示错误信息与重试入口，不影响其它 tab 与配置入口

### Requirement: 一键将 Issue 添加到当前会话
系统 SHALL 在 `IssueListView`（覆盖 `Issues` 页签与 `发布版本` L2 列表）每条 Issue 行的操作区及 `IssueDetailView`（覆盖全部只读详情页）顶部操作栏提供「添加到当前会话」纯图标按钮（采用四角星芒 Sparkles 线性图标并配 `JiraTooltip`）；`活动日志` 列表条目 MUST NOT 渲染该按钮。点击该按钮 MUST 以无感同步方式（不发起额外网络请求、不展示加载遮罩或旋转加载态）将脱敏后的精炼 Issue 上下文引用块填入当前 dsh 会话输入框并聚焦，且 MUST NOT 自动发送消息；若面板仍保持严格只读约束（C-14），该操作 MUST NOT 触发任何 Jira 写请求。

#### Scenario: 从 Issue 列表行无感添加到当前会话
- **WHEN** 用户在 `Issues` 列表或 `发布版本` L2 列表点击某条 Issue 行的星芒图标按钮，且当前存在活跃会话与可用的宿主输入框写入接口
- **THEN** 事件不冒泡触发详情钻取，页面不出现加载遮罩或按钮转圈；系统同步生成包含 Key、标题、类型、状态、优先级、修复版本、指派人、更新时间与工具调用引导的精炼引用块并追加至当前会话输入框（不自动发送），按钮图标短暂呈现完成反馈态后复原

#### Scenario: 从 Issue 详情页添加更丰富的精炼上下文
- **WHEN** 用户在 `IssueDetailView` 点击顶部的星芒图标按钮，且详情数据已就绪
- **THEN** 系统同步生成包含基础元数据、父任务与关联 Issue 摘要、模块/标签/环境、截断并脱敏后的描述摘要、评论条数提示及工具引导的精炼引用块（总长度受控于精炼预算上限，避免撑爆输入框），追加至当前会话输入框且不自动发送

#### Scenario: 连续添加多个 Issue 不覆盖已有输入
- **WHEN** 当前会话输入框内已存在用户输入的文本或先前添加的 Issue 引用块，用户再次点击另一条 Issue 的星芒图标按钮
- **THEN** 系统在现有文本末尾以空行分隔追加新的引用块，保留原有输入内容且不自动发送

#### Scenario: 宿主输入框接口不可用或无活跃会话时降级剪贴板
- **WHEN** 目标 DSH 宿主未提供会话输入框写入能力或当前无活跃会话，用户点击星芒图标按钮
- **THEN** 系统将同样的脱敏精炼引用块写入系统剪贴板，并在按钮提示中展示已复制至剪贴板的轻量反馈，不抛出未捕获异常

### Requirement: 会话引用块敏感信息脱敏与字段裁剪
系统 SHALL 在拼装会话引用块前对全部自由文本字段（包括标题、描述摘要、环境、关联标题与自定义文本摘要）执行同步敏感信息脱敏（覆盖 PEM 私钥、`Authorization` 头、JWT、URI/JDBC 内嵌密码、常见平台密钥前缀及高置信度中英文键值凭据）；引用块 MUST NOT 包含附件下载 URL 与用户邮箱地址；若字段名命中敏感关键词（如 `password`、`secret`、`token`、`密码`、`口令`、`密钥`、`秘钥`），其值 MUST 整值替换为脱敏占位标记。

#### Scenario: 标题或描述包含凭据时自动脱敏
- **WHEN** 待添加的 Issue 描述或标题中包含明文密码键值、JWT、URI 内嵌密码或平台密钥前缀
- **THEN** 注入会话输入框（或降级写入剪贴板）的文本中对应敏感片段被替换为 `[REDACTED:...]` 占位标记，而面板内原有只读展示文本保持不变

#### Scenario: 剥离附件下载链接与邮箱信息
- **WHEN** 待添加的 Issue 包含附件清单与带邮箱字段的用户对象
- **THEN** 生成的引用块仅保留用户显示名与附件数量/文件名概要（不含 `content` 下载 URL 与邮箱地址）


### Requirement: 客户端 `environment` 字段结构化 Mock 脱敏
系统 SHALL 在「添加到当前会话」精炼引用块中对 Jira 标准字段 `environment` 执行与 `@jira-bridge/core` 一致的结构化 Mock 脱敏：高置信度密钥（PEM 私钥、`Authorization` 头、JWT、平台固定前缀密钥、高确定性键值凭据）全屏蔽为 `[REDACTED:...]` 且不留首尾；URL/域名/IPv4/IPv6/端口/邮箱/账密对/非白名单英文或混合串及 `>= 6` 位纯数字串打码为固定 `***` 或 `首***尾`（长度 `< 5` 全屏蔽为 `***`）；安全环境词白名单与短版本号（如 `v2.3.1`、`128`、`2026`）原样保留。该处理仅作用于 AI 出口与会话引用块，面板 UI 只读详情页 MUST 保持展示原始 `environment` 文本。所有正则 MUST 线性无回溯。

#### Scenario: 会话引用块对 `environment` 执行结构化 Mock
- **WHEN** Issue 的 `environment` 包含中文描述、安全环境词、带端口的 URL、内网 IPv4/IPv6、裸域名或账密对，用户点击「添加到当前会话」
- **THEN** 引用块保留安全环境词，地址与凭据被打码为 `***` / `首***尾`，不包含原始完整 URL、域名、IP、端口或密码；详情只读页仍展示原文

#### Scenario: 高置信度密钥与短串全屏蔽
- **WHEN** `environment` 包含 JWT、云密钥、`密码: A!9b` 或长度 `< 5` 的非白名单 token
- **THEN** 对应片段替换为 `[REDACTED:...]` 或 `***`，不保留首尾字符

#### Scenario: 全角与空格拆分绕过防护
- **WHEN** `environment` 包含全角 ASCII 形式的 URL/IP/账密或空格拆分的 IPv4（如 `10 . 12 . 34 . 56`）
- **THEN** 归一化与匹配规则将其识别并打码，输出中不包含原始地址与凭据
