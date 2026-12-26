<div align="center">

<img src="./assets/icon.png" width="82" alt="Half Harness">
<h1>Half Harness</h1>
<p><strong>Many Models. One Workspace.</strong><br>支持 Windows、Linux 与 macOS（本机一键打包）的本地多模型工作台，让多个模型在同一个项目里分工写代码、查资料、做评审。</p>

<p><a href="./README.md">English</a> · <strong>简体中文</strong> · <a href="./README.zh-TW.md">繁體中文</a> · <a href="./README.ja-JP.md">日本語</a></p>

<a href="https://github.com/muyibuyiya/half-harness/releases/latest"><img alt="最新版本" src="https://img.shields.io/github/v/release/muyibuyiya/half-harness?label=Release&color=2563eb&style=flat-square"></a>
<a href="https://github.com/muyibuyiya/half-harness/releases/latest"><img alt="Windows 10 / 11 x64" src="https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-334155?style=flat-square"></a>
<a href="https://github.com/muyibuyiya/half-harness/releases/latest"><img alt="Linux AppImage / .deb" src="https://img.shields.io/badge/Linux-AppImage%20%2F%20.deb-475569?style=flat-square"></a>
<a href="./docs/building.md"><img alt="macOS 本机打包" src="https://img.shields.io/badge/macOS-Self--Build-64748b?style=flat-square"></a>
<a href="./LICENSE"><img alt="Apache License 2.0" src="https://img.shields.io/badge/License-Apache%202.0-047857?style=flat-square"></a>

<p><a href="https://halfharness.cn/download/latest"><strong>↓ 下载 Windows 安装包</strong></a>　·　<a href="https://github.com/muyibuyiya/half-harness/releases/latest">Linux AppImage / .deb</a>　·　<a href="./docs/building.md">macOS 本机打包</a>　·　<a href="https://halfharness.cn">官网</a>　·　<a href="https://github.com/muyibuyiya/half-harness/issues">反馈问题</a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/ensemble-zh-dark.png">
  <img src="./docs/assets/ensemble-zh-light.png" width="100%" alt="三个分屏分别规划离线收藏、实现合并逻辑、评审重复收藏">
</picture>

<sub>Half Harness 1.1.5 实机界面 · Lumen 示例项目 · 对话、执行记录和用量均为演示数据</sub>

<p><a href="#start">快速开始</a> · <a href="#team">多模型协作</a> · <a href="#models">模型接入</a> · <a href="#faq">常见问题</a> · <a href="#dev">源码构建</a></p>
<p><a href="./CHANGELOG.md">更新日志</a> · <a href="./docs/plugins.md">插件开发</a> · <a href="./CONTRIBUTING.md">贡献指南</a> · <a href="./ROADMAP.md">路线图</a></p>
</div>

<a id="start"></a>

## 第一次使用，先让模型读懂项目

**Half Harness 不提供模型，也不收取模型调用费。**

1. [下载 Windows 安装包](https://halfharness.cn/download/latest)（Windows 10 / 11 x64），或从 [GitHub Releases](https://github.com/muyibuyiya/half-harness/releases/latest) 获取 Windows / Linux（`AppImage`、`.deb`）安装包及对应 SHA-256 校验和；macOS 暂未提供官方签名 `.dmg`，可通过 `npm run package:mac` 一键本机打包（详见 [跨平台构建指南](./docs/building.md)）。
2. 打开 **设置 → 模型与 API**。添加自己的 API 端点与密钥，或者连接已在本机配置好的 CLI，再选择模型。
3. 打开项目文件夹，选择**仅只读**。试着发出这条请求，看看模型能否找到正确的代码和测试。

> 请沿着一次用户操作，从界面追踪到数据保存的位置。列出经过的文件、关键函数和现有测试，先不要改代码。

核对文件路径后，切换到**询问审批**再让它实现改动。

<a id="team"></a>

## 一个需求，三种分工

以首图的离线阅读列表为例。用户离线时收藏了一篇文章，重新联网两次，列表里应该有几条？把“只保留一条，且保留最新编辑”写进共享黑板，三个分屏就能围绕同一个验收条件工作。

| 协作方式 | 谁来分工 | 适合做什么 |
| --- | --- | --- |
| **Ensemble** | 你选择各分屏的模型，可统一群发，也可单独提问 | 让 `@lead` 定规则、`@build` 写代码、`@review` 找反例 |
| **Orchestrator** | 主控模型拆解任务并委派给执行分屏 | 把实现和测试交给工作模型，单独设置它的权限 |
| **Research subagent** | 主模型调用只读调研子代理 | 在独立上下文中检索代码，带回结论和依据 |

想把评审意见交给实现者？直接转发给对应分屏，或由模型通过 `send_to_pane` 接力。共享黑板按会话隔离。

### 把开发和审查保存为组合

已经在讨论离线收藏？从授权模型池邀请评审，预览要分享的去重规则，再决定是否发送。下次可以直接复用这套分工。

[下载开发与审查示例](examples/build-review.ensemble.json) · [JSON](docs/tasks.md#preset-json)

打开顶部图层图标，选择 **协奏组合 → 导入**。核对两个席位的本地模型和提示词。导入时均为只读，确认后再调整开发席位权限。

![把开发和审查保存为组合](docs/assets/preset-zh.png)

## 从执行轨迹看到上下文占用

| 执行轨迹 · Trajectory | 上下文分析 · Context |
| :--- | :--- |
| [![用户、模型和工具三条泳道中的调用顺序](./docs/assets/trace-zh.png)](./docs/assets/trace-zh.png) | [![上下文组成、工具定义和逐轮增长](./docs/assets/context-zh.png)](./docs/assets/context-zh.png) |
| 查看每一步读了哪些文件、调用了什么工具，再跳回原消息核对结果。 | 检查系统提示词、工具定义和历史消息各占多少空间，再决定是否压缩。 |

### 撤回前，先看清会影响哪些文件

撤回一轮对话时，可以只撤回消息，也可以预览文件清单后一起还原。若其他会话的改动混在同一目录里，或预览后文件发生变化，程序会停止自动还原。

<details>
<summary>查看撤回预览与备份范围</summary>

![撤回对话时预览一个修改文件和一个新增文件](./docs/assets/undo-zh.png)

Git 项目使用独立临时索引，范围限定在打开的工作区。非 Git 项目记录扫描到的文件元数据，最多备份 1,500 个文件的内容，每个不超过 2 MiB。忽略目录和符号链接不在备份范围内。未备份文件发生变化、旧检查点缺少范围信息等情况可能阻止还原。重要文件请另行备份。

</details>

<a id="models"></a>

## 接入你已有的模型和工具

| 接入方式 | 连接目标 | 使用提示 |
| --- | --- | --- |
| OpenAI Responses | `/v1/responses` | 使用 Responses 接口的模型 |
| Chat Completions | DeepSeek 或其他 OpenAI 兼容端点 | 也能连接提供兼容接口的本地推理服务 |
| Anthropic Messages | `/v1/messages` | 支持 Anthropic 提示词缓存 |
| 本地 CLI | `codex` · `claude` · `dsh` | 使用本机已有的登录与配置，支持原生会话续接 |

工具调用、图片输入和思考强度取决于具体模型与端点。接入后可先用只读任务验证工具调用。

## 除了写代码，还可以做什么？

- **核对资料** · 将 PDF、DOCX、XLSX/XLS/ODS、CSV/TSV 作为附件，让模型对照需求文档和测试表，列出没有覆盖的条目。
- **运行与检查** · 在同一窗口用 `ripgrep` 检索项目、用 ConPTY 终端运行测试，在内置浏览器查看页面并审阅 Git 差异。
- **安排例行工作** · 按工作日、间隔或 Cron 调度任务。用量页按项目和模型汇总 Token，可按自定义单价估算用量金额。
- **扩展工作台** · 连接 MCP 服务，导入 Skills、Commands 与 Rules。安装 Creator Mode 后，可以用自然语言描述并生成自定义工具或侧栏面板。

<details>
<summary>外观 · 同一段代码在四种主题下的效果</summary>

![浅色、深色、毛玻璃与液态玻璃主题](./docs/assets/themes.png)

支持简体中文、繁體中文、English 和日本語，可调整字体、字号与快捷键。

</details>

<details>
<summary>常用斜杠命令</summary>

| 命令 | 作用 |
| --- | --- |
| `/plan` | 切换只读规划模式 |
| `/mode read-only` · `/mode ask` | 切换到仅只读或询问审批 |
| `/orchestrator` | 切换当前分屏的主控角色 |
| `/compact` | 将较早的对话压缩为摘要 |
| `/undo` | 撤销文件修改。若要按对话轮次撤回，请使用消息上的撤回按钮 |
| `/clear` | 清空当前分屏的对话 |
| `/settings` · `/mcp` | 打开设置或重新连接 MCP 服务 |

</details>

<details>
<summary>技术细节 · 执行引擎、插件与 Windows 集成</summary>

- 智能体对 HTTP 429 和 5xx 响应使用指数退避重试。符合条件的只读工具可并发执行，每轮最多 60 步，连续重复调用相同工具和参数时触发保护。
- `edit_file` 在写入前逐一校验全部替换项。切换会话后，排队的消息仍由原分屏继续处理。
- 可以发现 Antigravity、Claude Code、Codex 和 Cursor 的本地扩展。通过 `plugin.json` 注册 Node.js 工具和使用 `window.halfHarnessPlugin` 的 HTML 面板。
- Windows 安装器可添加文件夹右键菜单。应用内更新在启动安装器前复核 SHA-256。

</details>

<a id="faq"></a>

## 常见问题与数据隐私

**需要自己准备模型吗？**

需要。你可以使用自己的 API、兼容的本地推理服务或已配置的 CLI。第三方服务如有费用，由你与服务商直接结算。用量页显示的金额仅供估算。

**可以完全在本机运行吗？**

可以接入本地推理服务。是否离线取决于模型、CLI、MCP 和插件的配置。选择远程服务时，提示词、文件内容和工具结果可能发送给该服务。

**会话与密钥保存在哪里？**

默认目录为 `%AppData%\Half Harness\`。`conversations/` 保存会话，`attachments/` 保存附件，`checkpoints/` 保存检查点。密钥写入 `config-v3.json` 时优先使用 Windows DPAPI。若系统加密不可用或失败，可能以明文保存，请勿分享原始配置文件。

**怎样限制模型能做的事？**

内置工具有仅只读、询问审批、自动执行、完全放行四档。建议从只读开始。外部 CLI 和插件可以运行自己的代码，请单独检查它们的权限和来源。

<a id="dev"></a>

## 从源码运行

开发环境推荐 Windows x64、Node.js 24 和 Git。普通安装不需要 Node.js。

```powershell
git clone https://github.com/muyibuyiya/half-harness.git
Set-Location half-harness
npm.cmd ci
npm.cmd run dev
```

<details>
<summary>测试、打包与源码导航</summary>

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
npm.cmd run package
npm.cmd run package:installer
```

`package` 生成便携目录，`package:installer` 另生成 WPF 安装包。产物在 `release/`，构建安装器需要 .NET Framework 4.8 的 C# 编译器。

**Linux 与 macOS 打包：**
- Linux（`AppImage` / `.deb`）：运行 `npm run package:linux`（或在 [GitHub Releases](https://github.com/muyibuyiya/half-harness/releases/latest) 获取 CI 构建的 x64 产物）。
- macOS（Apple Silicon / Intel，本机一键构建且无 Gatekeeper 隔离拦截）：运行 `npm run package:mac`（加 `-- --install` 可直接安装至 `/Applications`）。详见 [跨平台构建与打包指南](./docs/building.md)。

- [`src/`](./src) · [`shared/types.ts`](./shared/types.ts) — React 界面与共享类型
- [`agent.ts`](./electron/core/agent.ts) · [`sessionManager.ts`](./electron/core/sessionManager.ts) — 智能体执行循环、后台会话与分屏调度
- [`providers/`](./electron/core/providers) · [`tools.ts`](./electron/core/tools.ts) · [`policy.ts`](./electron/core/policy.ts) — 模型适配、工具调用与审批策略
- [`snapshots.ts`](./electron/core/snapshots.ts) · [`pluginRuntime.ts`](./electron/core/pluginRuntime.ts) — 工作区检查点与插件运行时

</details>

---

第三方资源 · [MiSans](./public/fonts/MiSans-VF.ttf) 字体归小米所有，适用 MiSans 字体许可协议。[模型品牌图标](./src/assets/brand-icons) 来自 `@lobehub/icons`。

[Apache License 2.0](./LICENSE) · Copyright © 2026 sunset ([muyibuyiya](https://github.com/muyibuyiya))
