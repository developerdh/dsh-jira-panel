# Spec Delta

## Purpose

Defines how the dsh shell attaches to the host runtime, including sidebar entry points, settings surfaces, keyboard shortcut, styling, and host-client communication.

## ADDED Requirements

### Requirement: 插件入口与侧栏注册
系统 SHALL 通过 dsh 插件清单声明 host 与 client 入口，并向右侧栏页签、全局侧栏入口与开始页注册独立标识的 Jira 面板入口。

#### Scenario: 打开侧栏面板
- **WHEN** 用户从全局入口或开始页卡片激活 Jira 面板
- **THEN** 右侧栏显示 Jira 面板页签，且不影响已安装的其它面板

#### Scenario: 槽位未就绪
- **WHEN** 全局入口依赖的某一宿主槽位尚未就绪
- **THEN** 系统等待所需槽位就绪后再注册，不产生运行错误

### Requirement: 快捷键
系统 SHALL 提供 `K` 快捷键打开或聚焦本面板，且标识与快捷键 MUST 与已安装插件隔离。

#### Scenario: 触发快捷键
- **WHEN** 用户按下面板快捷键
- **THEN** Jira 面板打开或获得焦点，不触发其它插件命令

### Requirement: 配置入口同源
系统 SHALL 在设置页、插件管理页与面板内齿轮提供同一套配置界面，读写同一份配置数据。

#### Scenario: 多入口修改配置
- **WHEN** 在任一入口修改连接或绑定配置并保存
- **THEN** 其它入口与面板读取到一致结果

### Requirement: 样式与主题隔离
系统 SHALL 以单文件样式注入并适配宿主浅色与深色主题，使用独立类名与 data 属性前缀，不污染宿主样式。

#### Scenario: 主题切换
- **WHEN** 宿主切换到深色主题
- **THEN** 面板与配置界面自动跟随深色 token，浮层保持不透明基底

### Requirement: host 与 client 通信
client SHALL 不直接 import host 运行时模块，只经自建 API 路由通信；凭据 token 走宿主凭据引用，不进入配置文件或前端可见配置。

#### Scenario: 客户端发起 Jira 请求
- **WHEN** 面板请求 Jira 数据
- **THEN** 请求经自建 API 路由转发，凭据在 host 侧解析
