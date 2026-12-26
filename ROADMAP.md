# Roadmap · 路线图

[Released changes / 已发布内容](./CHANGELOG.md) · [Contribute / 参与贡献](./CONTRIBUTING.md)

These are proposals for discussion. Scope, order and release dates are open.
以下是待讨论的方向，范围、顺序和发布时间尚未确定。

## Recently Shipped · 近期已落地

- **Plugin hooks / 插件钩子** (`v1.2.0`) — `beforeTool` / `afterTool` / `afterTurn` dispatched in the main agent loop ([docs/plugins.md](./docs/plugins.md)).
- **Tasks, isolated Git worktrees & Ensemble presets / 任务系统、隔离工作树与协奏组合** (`v1.2.0`) — Per-conversation DAG task board, opt-in Git worktrees with review-before-apply, and JSON-shareable presets ([docs/tasks.md](./docs/tasks.md)).
- **Linux packages & macOS self-packaging / Linux 安装包与 macOS 一键本机打包** (`v1.2.1`) — Automated Linux `AppImage`/`.deb` releases and `npm run package:mac` ([docs/building.md](./docs/building.md)).

## Reliability & Security · 可靠性与安全

| Proposal / 方向 | How to evaluate it / 验证目标 |
| --- | --- |
| Spreadsheet parser replacement / 表格解析依赖替换 | Replace `xlsx@0.18.5` (flagged by `npm audit`) with a maintained zero-advisory parser for `.xlsx`/`.ods`/`.csv` without regressing document extraction. 替换存在已知安全公告的 `xlsx@0.18.5`，使 `npm audit --omit=dev` 归零且不破坏表格提取测试。 |
| Smaller core & UI modules / 核心与界面模块拆分 | Split `src/App.tsx`, `src/components/SettingsModal.tsx`, and `electron/main.ts` into domain hooks, tab components, and IPC routers while preserving drafts, approvals, and pane state. 渐进拆分超大入口文件，降低单人维护与回归成本。 |
| Windows & macOS code signing / 代码签名与公证 | Evaluate publisher signing for Windows installers/updates and notarized macOS `.dmg` builds. 评估 Windows 安装包签名与 macOS 公证 `.dmg` 发布方案。 |

## Collaboration & Ecosystem · 多模型协作与生态

- **Remote control / 远程控制** — Explore viewing progress and responding to approvals from a second device. Define pairing, revocation and approval boundaries before enabling remote actions. 探索从另一台设备查看进度与审批，先明确配对、撤销访问与审批边界。
- **Plugin ecosystem & permission clarity / 插件生态与权限分级** — Extend the [working example](./docs/plugins.md) with compatibility checks and clearer permission declarations before enabling a plugin. 补充兼容性检查和权限声明，让用户启用前清楚判断插件能力边界。

[Suggest a workflow / 提交使用场景](https://github.com/muyibuyiya/half-harness/issues/new?template=feature_request.yml)

Include one task, your current workaround and the result you would expect.
请提供一项具体任务、当前做法和希望得到的结果。
