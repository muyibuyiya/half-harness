# Contributing · 贡献指南

[Issues](https://github.com/muyibuyiya/half-harness/issues) · [Roadmap / 路线图](./ROADMAP.md) · [Plugin guide / 插件开发](./docs/plugins.md)

## Pick a change · 选择任务

Search existing issues first. For a bug, include a minimal reproduction, app version, Windows build and the expected result. For a larger change, discuss the workflow and compatibility impact before implementation.

先搜索已有 Issue。反馈缺陷时请附最短复现步骤、应用与 Windows 版本以及预期结果。较大的改动建议先讨论使用场景和兼容性。翻译、文档、测试和插件示例都欢迎参与。

**Public reports / 公开反馈** — Remove keys, private URLs, paths, chats and customer files. Review diagnostics before attaching them. Keep sensitive vulnerability details out of public issues and PRs.
请移除密钥、私有地址、本机路径、对话和客户文件。上传前人工检查诊断内容，避免公开披露敏感漏洞细节。

## Run locally · 本地开发

Fork the repository, clone your fork and open PowerShell in the project root. Use Windows x64, Git and Node.js 24.
派生仓库并克隆自己的副本，在项目根目录打开 PowerShell，准备 Windows x64、Git 与 Node.js 24。

```powershell
git switch -c fix/short-description
npm.cmd ci
npm.cmd run dev
```

Use a disposable workspace for file edits and rollback tests. The app uses your own API, local service or CLI. The checks below need no model credentials.
测试写入和撤回时使用临时项目。应用由你自行接入 API、本地服务或 CLI。下列检查无需模型凭据。

## Verify · 验证

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

[Windows CI](./.github/workflows/ci.yml) runs these checks on pull requests and pushes to main. For a targeted run, try `npm.cmd test -- tests/pluginExample.test.ts`.
Windows 持续集成在 PR 和推送至 main 时执行以上检查。单独验证示例可运行上面的定向测试命令。

- **Core / 核心逻辑** — Add a regression test under [tests](./tests) for the failing case. 给修复补充能复现原问题的测试。
- **UI / 界面** — Check light and dark themes, narrow panes and the four locales in [i18n](./src/i18n/index.tsx). 检查深浅色、窄分屏和四种语言，附脱敏截图。
- **Docs / 文档** — Keep shared claims and links aligned across [EN](./README.md), [简中](./README.zh-CN.md), [繁中](./README.zh-TW.md) and [日本語](./README.ja-JP.md). 涉及共同功能的说明和链接请同步四份 README。

## Open a pull request · 提交合并请求

Use one branch per change. Review `git status --short` and `git diff --cached` before committing. Link the issue, explain behavior changes and list checks run or skipped. Mention effects on persisted data, permissions and upgrades. Keep local configuration and packaged binaries out of the diff.

每个分支聚焦一个改动。提交前检查文件清单和暂存差异，关联 Issue，列出已执行和跳过的验证，说明对数据、权限和升级的影响。请勿提交本机配置或打包产物。
