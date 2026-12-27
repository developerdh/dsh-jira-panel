# 贡献指南

本仓库是 DeepSeek Harness（dsh）的 Jira 面板插件，依赖 [`@jira-bridge/core`](https://github.com/developerdh/jira-bridge)。欢迎提交 Issue 与 PR。

## 环境

- Node.js ≥ 22.0.0
- pnpm ≥ 10（建议开启 `corepack enable`，版本以 `package.json` 的 `packageManager` 为准）

```sh
pnpm install
```

## 常用命令

| 命令 | 作用 |
|---|---|
| `pnpm verify` | 提交前全量校验（`typecheck` + `build` + `check:boundary` + `check:contract` + `test`） |
| `pnpm build` | 构建 host 半（tsup）与 client 半（esbuild → dsh ModuleLoader 协议产物） |
| `pnpm typecheck` | 双 tsconfig 类型检查（host 与 client） |
| `pnpm check:boundary` | 依赖方向与边界约束检查 |
| `pnpm check:contract` | 核对 `@jira-bridge/core` 随包发布的契约与硬约束 |
| `pnpm test` | vitest 单测 |

提交 PR 前请确保本地跑通 `pnpm verify`。

## 工程结构

```
src/
├─ index.ts           # host 入口：配置校验、core 实例化、14+3 工具与 /jira/api/* 路由注册
├─ client/            # 浏览器半：右侧栏面板、工作区绑定表单、配置卡片、全局侧栏入口
└─ ...
scripts/              # client 构建、依赖边界与契约校验脚本
tests/                # 单测与契约测试
docs/                 # 设计文档、环境说明与宿主实测事实
openspec/             # 能力规格与变更清单
```

面向贡献者的设计文档：

- [`docs/design.md`](docs/design.md)
- [`docs/ui-guidelines.md`](docs/ui-guidelines.md)
- [`docs/environment.md`](docs/environment.md)
- [`docs/reference-facts.md`](docs/reference-facts.md)

核心 Jira API 与 17 工具的契约归属 [`jira-bridge`](https://github.com/developerdh/jira-bridge) 仓库；若改动涉及工具入参、DTO 或错误码，请先在 `jira-bridge` 完成变更并发布新版本 `@jira-bridge/core`，再在本仓更新精确依赖版本。

## 提交信息

采用 Conventional Commits，标题建议使用中文描述：

```
feat: 面板详情页支持折叠超长自定义字段
fix: 工作区切换时中止过期列表请求
docs: 补充本地联调与安装说明
chore: 升级 @jira-bridge/core 至 0.1.2
```

- 一个提交只做一件事；重构与行为变更分开；
- 不要提交构建产物（`lib/`、`*.tgz`）与本地 profile / 凭据数据。

## PR 流程

1. 从 `main` 切分支（`feat/xxx`、`fix/xxx`、`docs/xxx`）；
2. 保证 `pnpm verify` 全部通过；
3. 按 PR 模板写清改动内容、动机、影响面与验证方式；涉及界面改动请附截图或录屏；
4. 涉及架构或行为变更时，同步更新 `docs/design.md` 与 `CHANGELOG.md`。

## 版本与发布（维护者）

1. 先确保上游 [`jira-bridge`](https://github.com/developerdh/jira-bridge) 已发布目标版本的 `@jira-bridge/core`，并在本仓 `package.json` 锁定精确版本；
   发布前本地联调与发布后锁文件切换方式见 [`docs/environment.md`](docs/environment.md)（dev-only `file:` override → 移除后 `pnpm install --lockfile-only`）；
2. 更新 `CHANGELOG.md`（将 `[Unreleased]` 归档为 `## [x.y.z] - YYYY-MM-DD`，面向使用者说明变更）；
3. 更新 `package.json` 的 `version`，运行 `pnpm install --frozen-lockfile && pnpm verify` 确认通过（含 `prepare` 生成 `lib/` 与 `npm pack` 产物核对）；
4. 提交发布变更并打 tag（`git tag -a vx.y.z -m "vx.y.z"`），推送 `main` 与 tag。
