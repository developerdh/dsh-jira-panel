# Proposal

## Why

deepseek-harness（dsh）需要一个基于 Jira 的侧边栏面板，使用户按工作区查看绑定项目的 Issue 并执行评论、流转、指派；同时以 `@jira-bridge/core` 为唯一业务核心，避免 dsh 侧重复实现 Jira 访问逻辑。

## What Changes

- 建立 dsh 插件 host + client 入口，覆盖侧栏两段式注册、全局入口图标与启动器、开始页卡片、配置页三入口同源设置卡、面板齿轮覆盖层与单文件 CSS token 体系（D-16、D-23）。
- 快捷键 `K` 打开本面板，插件 ID、槽位 key 与数据属性独立（D-17）。
- 配置页管理连接与工作区绑定；token 走 credential-ref（D-18、D-22）。
- 工作区绑定仅属本壳：有绑定才查询展示，未绑定不展示记录；面板内提供内联绑定/编辑/解绑入口，与配置页共用读写函数（D-18）。
- 提供 `jira_panel_bind/get/unbind` 工具供 AI 对话配置绑定并触发面板刷新（D-19）。
- 页签式紧凑 tab 条、轻量 tab 列表与共享查询上下文；首期仅 `issues` tab，展示 Issue 列表并支持钻取详情与相关操作（D-20、D-21）。

## Capabilities

### New Capabilities

- `dsh-integration`: dsh 插件入口、侧栏与配置页槽位注入、快捷键、样式 token 与 host/client 通信
- `dsh-config`: 连接配置、凭据引用、工作区绑定存储与面板配置
- `workspace-binding`: 工作区解析、绑定生效与未绑定空态、面板内联绑定与 AI 绑定工具
- `panel-issues`: 页签式面板骨架、Issue 列表与详情钻取、依赖只读查询与写操作入口

### Modified Capabilities

None.

## Impact

- 仅依赖 `@jira-bridge/core`；core 不感知工作区/分组/会话等概念（D-06、D-18）。
- 跨仓共享决策通过 `D-xx` 引用，不复制 `jira-bridge` 仓文档（D-24）。
- 与已装 `dsh-jenkins-panel`、`dsh-jira-tasks` 的槽位与快捷键保持隔离。
