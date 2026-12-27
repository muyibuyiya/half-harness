# Roadmap · 路线图

[Released changes / 已发布内容](./CHANGELOG.md) · [Contribute / 参与贡献](./CONTRIBUTING.md)

These are proposals for discussion. Scope, order and release dates are open.
以下是待讨论的方向，范围、顺序和发布时间尚未确定。

## Recently Shipped · 近期已落地

- **Codex-style interleaved timeline, real context meter & deep runtime hardening / 交错过程时间线、实测上下文环与底层防崩加固** (`v1.3.2`) — Live interleaved milestone narrations + auto-collapse on finish, real server `inputTokens` context ring, clear API error diagnostics, mid-run compaction sync with `runtime.ts`, Windows CRLF/`$&` safe `edit_file`, UTF-8 `run_command` streaming, and stale R2 mirror auto-fallback.
- **Compaction 2.0, browser test tools & AI auto-title / 上下文压缩 2.0、浏览器诊断与 AI 自动标题** (`v1.3.1`) — Two-stage lossless pruning + safe-boundary mid-run compaction, `browser_console` + visual `browser_screenshot`, docked mid-task Q&A cards, and New Tab Launcher.
- **HalfSky desktop control, VS Code companion extension & R2 fast mirror / HalfSky 桌面操控毕业、VS Code 伴侣扩展与 R2 高速镜像** (`v1.3.0`) — Graduated HalfSky into formal Windows releases, added dynamic multi-tab outward-expanding RightDrawer, VS Code-family companion extension, Gemini/OpenCode/custom CLI templates, and 8-thread Cloudflare R2 mirror updates.
- **Zero-advisory spreadsheet parser / 零依赖安全表格解析** (`v1.2.5`) — Replaced `xlsx@0.18.5` with a built-in ZIP/XML + RFC-4180 parser (`electron/core/spreadsheet.ts`); `npm audit --omit=dev` is now **0 vulnerabilities**.
- **Core & UI modularization (Phases A–C) / 核心与界面模块化拆分** (`v1.2.5`) — Split `SettingsModal.tsx` (-80%), `electron/main.ts` (-67%), and extracted `useAgentEvents` / `useUpdaterFlow` / `useRevertFlow` / `useThemeCssVars` from `src/App.tsx`.
- **Plugin hooks / 插件钩子** (`v1.2.0`) — `beforeTool` / `afterTool` / `afterTurn` dispatched in the main agent loop ([docs/plugins.md](./docs/plugins.md)).
- **Tasks, isolated Git worktrees & Ensemble presets / 任务系统、隔离工作树与协奏组合** (`v1.2.0`) — Per-conversation DAG task board, opt-in Git worktrees with review-before-apply, and JSON-shareable presets ([docs/tasks.md](./docs/tasks.md)).
- **Linux packages & macOS self-packaging / Linux 安装包与 macOS 一键本机打包** (`v1.2.1`) — Automated Linux `AppImage`/`.deb` releases and `npm run package:mac` ([docs/building.md](./docs/building.md)).

## Reliability & Security · 可靠性与安全

| Proposal / 方向 | How to evaluate it / 验证目标 |
| --- | --- |
| Further `App.tsx` session hooks / `App.tsx` 会话层进一步瘦身 | Extract conversation loading/switching and keyboard shortcut bindings into dedicated hooks while preserving drafts and approvals across pane switches. 进一步抽离会话切换与快捷键 Hook，保持分屏草稿与审批零回归。 |
| Windows & macOS code signing / 代码签名与公证 | Evaluate publisher signing for Windows installers/updates and notarized macOS `.dmg` builds. 评估 Windows 安装包签名与 macOS 公证 `.dmg` 发布方案。 |

## Collaboration & Ecosystem · 多模型协作与生态

- **Remote control / 远程控制** — Explore viewing progress and responding to approvals from a second device. Define pairing, revocation and approval boundaries before enabling remote actions. 探索从另一台设备查看进度与审批，先明确配对、撤销访问与审批边界。
- **Plugin ecosystem & permission clarity / 插件生态与权限分级** — Extend the [working example](./docs/plugins.md) with compatibility checks and clearer permission declarations before enabling a plugin. 补充兼容性检查和权限声明，让用户启用前清楚判断插件能力边界。

[Suggest a workflow / 提交使用场景](https://github.com/muyibuyiya/half-harness/issues/new?template=feature_request.yml)

Include one task, your current workaround and the result you would expect.
请提供一项具体任务、当前做法和希望得到的结果。
