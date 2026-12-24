# Spec Delta

## Purpose

Defines the tabbed dsh panel skeleton and the initial read-only issues view, including issue list fields, detail drill-down, wiki rendering, attachment links, input protection, immediate refresh, and process feedback behavior.

## ADDED Requirements

### Requirement: 页签式面板骨架
系统 SHALL 在右侧栏面板内使用紧凑页签式 tab 条与轻量 tab 列表；每个 tab 共享当前查询上下文并自主决定展示形态，首期仅提供 `issues` tab（D-20）。

#### Scenario: 扩展其它展示形态
- **WHEN** 后续新增一个非列表形态的 tab
- **THEN** 只需增加 tab 项并复用共享查询上下文，不改变面板骨架

### Requirement: Issue 列表展示
系统 SHALL 在列表行展示状态点、Key、Summary、状态、类型、优先级、指派人与更新时间，顶部显示当前绑定来源与刷新/会话切换；状态点按 `statusCategory` 着色（`UNKNOWN` 为中性色），自定义字段经字段字典映射，MUST NOT 写死自定义字段 ID（D-21、D-48）。

#### Scenario: 展示绑定结果
- **WHEN** 工作区已绑定且查询成功
- **THEN** 列表按绑定范围展示 Issue 记录，顶部显示工作区与绑定来源

#### Scenario: 自定义字段展示
- **WHEN** 列表需要展示自定义字段
- **THEN** 通过字段字典解析其可读名称，不在代码中固定字段 ID

#### Scenario: 未知状态类别展示
- **WHEN** Issue 的 `statusCategory` 为 `UNKNOWN`
- **THEN** 状态点以中性色显示，状态名称按原值展示

### Requirement: 只读详情钻取与 wiki 渲染
系统 SHALL 支持点击 Issue 记录进入只读详情，展示经自研轻量 wiki→受限 HTML 转换 + 固定白名单渲染的描述（`descriptionFormat`）与评论（`bodyFormat`）；允许标签限 `p`/`br`/`h1`~`h6`/`strong`/`em`/`del`/`code`/`pre`/`ul`/`ol`/`li`/`blockquote`/`a`，仅允许 `a[href]` 且协议限 `http`/`https` 并附 `target="_blank"` 与 `rel="noopener noreferrer"`；MUST 禁止 `<img>`、`script`/`style`/`iframe`、`on*` 事件属性、`style`/`class`、`javascript:`/`data:`/`vbscript:`/`file:`；未识别 wiki 语法按转义纯文本输出；面板 MUST NOT 提供评论输入、流转或指派写操作入口（D-38、D-41、D-43、D-58、C-14）。

#### Scenario: 查看描述与评论
- **WHEN** 用户打开某 Issue 详情
- **THEN** 描述与评论按白名单渲染，脚本、内联事件与 `<img>` 均不生效或不出现在输出中

#### Scenario: 链接协议过滤
- **WHEN** 描述中包含 `href` 为 `javascript:` 或 `data:` 的链接语法
- **THEN** 该链接降级为纯文本，不生成可点击 `a[href]`

### Requirement: 附件链接与跳转
系统 SHALL 展示 `Issue.attachments` 附件清单（图片与非图片均提供完整 `content` URL 链接）与 `<baseUrl>/browse/<key>` 跳转链接；wiki `[^filename]` 与 `!filename!` MUST 按 `Issue.attachments[].filename` 精确匹配首条并输出完整链接，未命中时 MUST 保留转义纯文本且不拼接链接，MUST NOT 内联加载图片（D-43、D-58）。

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
系统 SHALL 对列表与详情统一处理加载、空态、错误与刷新；工作区或会话变化时重新解析绑定并拉取；面板可见时按配置间隔轮询，轮询只刷新列表数据、不重置或关闭内联绑定表单及未提交输入；绑定变更或 AI 经 core 写工具成功后立即刷新；仅工作区或会话切换时按新工作区重新初始化内联表单（D-20、D-38、D-47、D-57）。

#### Scenario: 工作区切换
- **WHEN** 面板保持打开且当前工作区发生变化
- **THEN** 面板按新工作区绑定重新查询并刷新展示，内联绑定表单按新工作区重新初始化

#### Scenario: 轮询刷新保留输入
- **WHEN** 内联绑定表单存在未提交输入且面板轮询刷新触发
- **THEN** 列表数据刷新完成，表单内容与输入状态保持不变

#### Scenario: AI 写工具成功后刷新
- **WHEN** AI 经已注册的 core 写工具（评论、流转、指派）成功返回
- **THEN** host 递增面板刷新令牌并通知 client 立即重拉当前 tab 数据，不等待刷新间隔

#### Scenario: 请求失败
- **WHEN** Jira 请求返回错误
- **THEN** 面板展示错误信息与重试入口，不影响其它 tab 与配置入口
