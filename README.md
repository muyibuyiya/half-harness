<div align="center">

<img src="./assets/icon.png" width="82" alt="Half Harness">
<h1>Half Harness</h1>
<p><strong>Many Models. One Workspace.</strong><br>A local AI workbench for Windows, Linux, and macOS (self-build) where multiple models plan, build, and review the same project together.</p>

<p><strong>English</strong> · <a href="./README.zh-CN.md">简体中文</a> · <a href="./README.zh-TW.md">繁體中文</a> · <a href="./README.ja-JP.md">日本語</a></p>

<a href="https://github.com/muyibuyiya/half-harness/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/muyibuyiya/half-harness?label=Release&color=2563eb&style=flat-square"></a>
<a href="https://github.com/muyibuyiya/half-harness/releases/latest"><img alt="Windows 10 / 11 x64" src="https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-334155?style=flat-square"></a>
<a href="https://github.com/muyibuyiya/half-harness/releases/latest"><img alt="Linux AppImage / .deb" src="https://img.shields.io/badge/Linux-AppImage%20%2F%20.deb-475569?style=flat-square"></a>
<a href="./docs/building.md"><img alt="macOS Self-Build" src="https://img.shields.io/badge/macOS-Self--Build-64748b?style=flat-square"></a>
<a href="./LICENSE"><img alt="Apache License 2.0" src="https://img.shields.io/badge/License-Apache%202.0-047857?style=flat-square"></a>

<p><a href="https://halfharness.cn/download/latest"><strong>↓ Download for Windows</strong></a>　·　<a href="https://github.com/muyibuyiya/half-harness/releases/latest">Linux AppImage / .deb</a>　·　<a href="./docs/building.md">macOS Self-Build</a>　·　<a href="https://halfharness.cn">Website</a>　·　<a href="https://github.com/muyibuyiya/half-harness/issues">Report an issue</a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/ensemble-en-dark.png">
  <img src="./docs/assets/ensemble-en-light.png" width="100%" alt="Three Half Harness panes planning, implementing and testing an offline reading list">
</picture>

<sub>Half Harness 1.1.5 · Real interface with sample conversations, tool calls and usage data from a fictional project, Lumen</sub>

<p><a href="#start">Get started</a> · <a href="#team">Team workflows</a> · <a href="#models">Model connections</a> · <a href="#faq">FAQ</a> · <a href="#dev">Build from source</a></p>
<p><a href="./CHANGELOG.md">Changelog</a> · <a href="./docs/plugins.md">Plugin development</a> · <a href="./CONTRIBUTING.md">Contributing</a> · <a href="./ROADMAP.md">Roadmap</a></p>
</div>

<a id="start"></a>

## Start with a question about your code

**Half Harness doesn’t provide models or charge for model calls.**

1. [Download the Windows installer](https://halfharness.cn/download/latest) (Windows 10 / 11 x64) or grab the Linux `AppImage` / `.deb` packages and SHA-256 checksums from [GitHub Releases](https://github.com/muyibuyiya/half-harness/releases/latest). macOS users can run one-command local packaging via `npm run package:mac` (no official notarized `.dmg` is published yet — see [Cross-Platform Packaging Guide](./docs/building.md)).
2. In **Settings → Models & API**, enter your endpoint and API key, or connect a CLI you’ve already configured. Select a model.
3. Open a project folder and choose **Read-only**. Try a question you can verify against the source.

> Trace one user action from the UI to where the data is saved. List the files, key functions, and tests along the way. Leave the code unchanged.

Check the file paths, then switch to **Ask** to review proposed changes.

<a id="team"></a>

## Three perspectives on one feature

Imagine saving an article offline and reconnecting twice. Should you see two copies? Write the acceptance criterion on the shared board so every pane can see it. **Keep one copy per article ID, with the newest edit.**

| Workflow | Who coordinates | Example |
| --- | --- | --- |
| **Ensemble** | You pick a model for each pane and send prompts individually or together | Have `@lead` specify the rule, `@build` implement it, and `@review` look for counterexamples |
| **Orchestrator** | A lead model breaks down the task and delegates to workers | Delegate implementation and testing with separate worker permissions |
| **Research subagent** | The lead model calls a read-only research agent | Search a large repository in a separate context and return the evidence |

Forward a review comment directly to the builder, or let the models hand off work with `send_to_pane`. Each conversation has its own shared board.

### Reuse a developer and reviewer pairing

Already discussing offline saves? Invite a reviewer from your approved model pool, preview the deduplication rule you want to share, then decide whether to send it. Save the pairing for your next feature.

[Get the build and review example](examples/build-review.ensemble.json) · [JSON](docs/tasks.md#preset-json)

Open the layers icon and choose **Ensemble presets → Import**. Check the local models and prompts for both seats. Both start read-only. Adjust the developer’s permissions before asking it to edit files.

![Reuse a developer and reviewer pairing](docs/assets/preset-en.png)

## See what ran and what filled the context window

| Trajectory | Context inspector |
| :--- | :--- |
| [![User messages, model steps and tool calls on three parallel lanes](./docs/assets/trace-en.png)](./docs/assets/trace-en.png) | [![Context breakdown, tool definitions and token growth across turns](./docs/assets/context-en.png)](./docs/assets/context-en.png) |
| Inspect a tool call, check the files it touched, and jump back to the original message. | See how much space the system prompt, tools and history take before deciding what to compact. |

### Review the file list before rolling back

Rewind a conversation on its own or include file changes after previewing them. If another session’s edits overlap or the files change after the preview, Half Harness stops the automatic restore.

<details>
<summary>See a rollback preview and checkpoint limits</summary>

![A rollback preview showing one modified file and one new file](./docs/assets/undo-en.png)

Git checkpoints use a temporary index scoped to the open workspace. Outside Git, Half Harness inventories scanned files and backs up the contents of up to 1,500 files of at most 2 MiB each. Ignored directories and symbolic links are excluded. Changes to unbacked files or missing scope information in older checkpoints can prevent restoration. Keep independent backups of important work.

</details>

<a id="models"></a>

## Connect the models you already use

| Connection | Target | Notes |
| --- | --- | --- |
| OpenAI Responses | `/v1/responses` | For models served through the Responses API |
| Chat Completions | DeepSeek or another OpenAI-compatible endpoint | Also works with compatible local inference servers |
| Anthropic Messages | `/v1/messages` | Supports Anthropic prompt caching |
| Local CLI | `codex` · `claude` · `dsh` | Use your existing CLI login and configuration, with native session resumption |

Tool calling, image input and reasoning controls depend on the model and endpoint. Start with a read-only task to check tool support.

## More ways to use the workspace

- **Check requirements.** Attach a PDF or DOCX specification and a spreadsheet of tests. Ask which requirements have no matching test. Supported tables include XLSX, XLS, ODS, CSV and TSV.
- **Run and inspect.** Search with `ripgrep`, run tests in a ConPTY terminal, preview a page in the built-in browser and review Git diffs in the same window.
- **Schedule recurring work.** Run tasks on weekdays, at intervals or with Cron. Group token usage by project and model, with optional estimates based on custom rates.
- **Extend the workbench.** Connect MCP servers and import Skills, Commands and Rules. Install Creator Mode to describe a custom tool or sidebar panel in plain language.

<details>
<summary>Appearance · The same code in four themes</summary>

![Light, Dark, Frosted Glass and Liquid Glass themes](./docs/assets/themes.png)

Choose English, 简体中文, 繁體中文 or 日本語 and customize fonts, text size and shortcuts.

</details>

<details>
<summary>Slash command reference</summary>

| Command | Action |
| --- | --- |
| `/plan` | Toggle read-only planning mode |
| `/mode read-only` · `/mode ask` | Switch to read-only or ask for approval |
| `/orchestrator` | Toggle the lead role for this pane |
| `/compact` | Summarize earlier conversation history |
| `/undo` | Undo a file change. To rewind a whole turn, use the revert action on the message |
| `/clear` | Clear the current pane’s conversation |
| `/settings` · `/mcp` | Open settings or reconnect MCP servers |

</details>

<details>
<summary>Under the hood · execution, plugins and Windows integration</summary>

- The agent loop retries HTTP 429 and 5xx responses with exponential backoff. It groups eligible read-only tools for parallel execution and limits a run to 60 steps. Repeated identical calls trigger a loop guard.
- The editor checks every replacement in an `edit_file` batch before writing. Background sessions can continue queued prompts in the original pane when you switch chats.
- Discover local extensions from Antigravity, Claude Code, Codex and Cursor. A `plugin.json` can register Node.js tools and an HTML panel using `window.halfHarnessPlugin`.
- The Windows installer offers a folder context menu entry. In-app updates verify the installer’s SHA-256 before launch.

</details>

<a id="faq"></a>

## FAQ and privacy

**Do I need to bring my own model?**

Yes. Connect your own API, a compatible local inference server or a configured CLI. Any fees for third-party services are settled directly with the provider. Amounts in the usage panel are estimates only.

**Can everything run locally?**

You can connect a local inference server. Offline operation depends on your models, CLIs, MCP servers and plugins. A remote service may receive prompts, file contents and tool results.

**Where are conversations and keys stored?**

The default data folder is `%AppData%\Half Harness\`. It contains `conversations/`, `attachments/` and `checkpoints/`. Half Harness uses Windows DPAPI for keys in `config-v3.json` when available. If encryption is unavailable or fails, keys may be stored in plain text. Keep the raw configuration private.

**How do I limit what an agent can do?**

Built-in tools support read-only, ask, automatic and unrestricted modes. Start with read-only. External CLIs and plugins can run their own code, so check their source and permissions separately.

<a id="dev"></a>

## Build from source

For development, use Windows x64, Node.js 24 and Git. The Windows installer includes the runtime.

```powershell
git clone https://github.com/muyibuyiya/half-harness.git
Set-Location half-harness
npm.cmd ci
npm.cmd run dev
```

<details>
<summary>Tests, packaging and source map</summary>

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
npm.cmd run package
npm.cmd run package:installer
```

`package` creates a portable directory. `package:installer` also builds the WPF installer using the .NET Framework 4.8 C# compiler. Both write to `release/`.

**Linux & macOS packaging:**
- Linux (`AppImage` / `.deb`): `npm run package:linux` (or download x64 packages from [GitHub Releases](https://github.com/muyibuyiya/half-harness/releases/latest)).
- macOS (Apple Silicon / Intel, local self-build with no Gatekeeper quarantine): `npm run package:mac` (add `-- --install` to copy into `/Applications`). See [Cross-Platform Packaging Guide](./docs/building.md).

- [`src/`](./src) · [`shared/types.ts`](./shared/types.ts) — React interface and shared types
- [`agent.ts`](./electron/core/agent.ts) · [`sessionManager.ts`](./electron/core/sessionManager.ts) — Agent loop, background sessions and pane coordination
- [`providers/`](./electron/core/providers) · [`tools.ts`](./electron/core/tools.ts) · [`policy.ts`](./electron/core/policy.ts) — Model adapters, tools and approval policies
- [`snapshots.ts`](./electron/core/snapshots.ts) · [`pluginRuntime.ts`](./electron/core/pluginRuntime.ts) — Workspace checkpoints and plugin runtime

</details>

---

Third-party assets · [MiSans](./public/fonts/MiSans-VF.ttf) is © Xiaomi and distributed under the MiSans font license. [Model icons](./src/assets/brand-icons) come from `@lobehub/icons`.

[Apache License 2.0](./LICENSE) · Copyright © 2026 sunset ([muyibuyiya](https://github.com/muyibuyiya))
