<div align="center">
  <h1>Half Harness</h1>
  <p><strong>A modern local multi-model AI coding &amp; knowledge workbench for Windows</strong></p>
  <p>
    <strong>English</strong> ·
    <a href="./README.zh-CN.md">简体中文</a> ·
    <a href="./README.zh-TW.md">繁體中文</a> ·
    <a href="./README.ja-JP.md">日本語</a>
  </p>
  <p>
    <a href="https://halfharness.cn">Official Website</a> ·
    <a href="https://halfharness.cn/download/latest">Download Latest Installer</a> ·
    <a href="./LICENSE">Apache-2.0 License</a>
  </p>
</div>

---

## Overview

**Half Harness** is an open-source Electron + React + TypeScript desktop AI agent workbench designed for real-world software engineering and knowledge workflows. It combines clean visual polish with first-class multi-protocol model support, parallel multi-pane collaboration, persistent file checkpoints, a real ConPTY terminal, ripgrep codebase search, multi-format document reading, and a hot-reloadable programmable plugin SDK.

---

## Key Features

### Multi-Protocol Model Engine & Automatic Capability Discovery
- **First-class protocols**: Native OpenAI Responses API (`/v1/responses`), OpenAI-compatible Chat Completions (including DeepSeek reasoning preservation), Anthropic Messages API with **ephemeral Prompt Caching breakpoints**, and **Local CLI Bridge** (`dsh`, `codex`, `claude`) with persistent native session resumption.
- **Automatic reasoning effort & context matching**: Discovers provider models automatically and matches reasoning effort tiers (`Off / Minimal / Low / Medium / High / XHigh / Max`) and context windows.
- **Resilient execution**: Exponential-backoff auto-retry on HTTP 429/5xx, 60-step agent loop with identical-call Loop Guard, concurrent background multi-conversation execution with per-conversation pinned workspaces, and real-time TTFT / TPS / Prompt Cache telemetry.

### Orchestrator & Ensemble Multi-Model Collaboration
- **Orchestrator**: Lead planner model decomposes tasks and delegates subtasks to lightweight worker panes with independent approval policies.
- **Ensemble (Split Panes)**: Run multiple models side-by-side in one conversation with a shared scratchpad board and peer handoff bus (`send_to_pane`).
- **Isolated Research Subagent**: Built-in headless read-only `research_subagent` explores large codebases in a disposable context without bloating the main thread.

### Engineering-Grade Tools, Security & Checkpoints
- **Read-parallel execution barrier**: Batches consecutive policy-allowed read-only tools via `Promise.all`, while serializing writes and shell executions behind policy gates.
- **Bundled `ripgrep`**: Fast `.gitignore`-aware `grep_files` search and `@file` workspace indexing.
- **Atomic multi-edit `edit_file`**: Validates all target segments before writing; rolls back cleanly if any segment misses.
- **Unified `PolicyEngine`**:
  - 4-tier permissions (`Read-Only` / `Ask` / `Auto` / `Unrestricted`) + read-only **Plan Mode**.
  - Chained shell command parser (`;`, `&&`, `||`, `|`, subshell detection) preventing allowlist bypasses while avoiding PowerShell cmdlet false positives (e.g. `Format-List`).
  - Filesystem sandbox guard flagging out-of-workspace writes and sensitive paths (`~/.ssh`, system directories, config).
- **Persistent Workspace Checkpoints & Revert**:
  - Automatically snapshots workspace state before each turn (Git isolated `GIT_INDEX_FILE` shadow trees that never pollute `git log` / `git stash`, or SHA-1 deduplicated manifests for non-Git folders).
  - Survives app restarts and covers `write_file`, `edit_file`, `run_command`, and local CLI edits with live revert preview.
- **Real Interactive Terminal & Background Processes**: Windows ConPTY (`@lydell/node-pty`) + `xterm.js` with resize, colors, and `Ctrl+C`, plus Agent-managed background processes (`start_background_process` / `read_process_output` / `stop_background_process`) with live drawer controls.
- **Built-in Chromium Browser & Multi-Format Document Parsing**: Embedded `<webview>` browser with agent tools and per-site cookie management; native pure-JS parsing for **PDF**, **DOCX**, **XLSX/XLS/ODS**, and **CSV/TSV**.

### Cross-Harness Plugins & Programmable Creator Mode
- **Cross-harness compatible**: Discover and mount Skills, Commands, Rules, and MCP servers from Antigravity, Claude Code, Codex, Cursor, or local folders.
- **Programmable Plugin SDK**: Plugins can register custom Node.js tools (`tools/*.cjs`), lifecycle hooks (`beforeTool` / `afterTool` / `afterTurn`), and sandboxed HTML/CSS/JS UI panels mounted in the RightDrawer with live theme tokens and `window.halfHarnessPlugin` bridge SDK.
- **Creator Mode**: Install the built-in **Creator Mode Studio** plugin and describe custom tools or UI widgets in natural language — the agent writes, registers, and hot-mounts them live.

### Security, Privacy & Native Windows Polish
- **OS Keystore Encryption**: API keys are encrypted at rest via Windows DPAPI (`Electron safeStorage`).
- **Split Per-Conversation Storage**: Separate conversation JSON files + SHA-1 deduplicated binary image attachments.
- **Sanitized Diagnostics & Portable Config**: One-click redacted diagnostic export and secret-free config/prompt profile import & export.
- **4 Themes & 4 Locales**: Paper Light, Onyx Dark, Frosted Glass, Liquid Glass; `zh-CN`, `zh-TW`, `en-US`, `ja-JP`; customizable MiSans typography & shortcuts.
- **Per-Monitor DPI v2 Windows Installer**: Custom vector WPF single-file `Setup.exe` that follows Windows Light/Dark mode, adds optional Explorer "Open with Half Harness" context menu, and installs a clean `Uninstall.exe`.

---

## Quick Start

### Option 1: Download Windows Installer (Recommended)
Download the latest **`Half-Harness-<version>-Setup.exe`** directly from [halfharness.cn/download/latest](https://halfharness.cn/download/latest) or the [Releases](https://github.com/muyibuyiya/half-harness/releases/latest) page and run it directly. No administrator privileges required.

### Option 2: Run or Build from Source

#### Requirements
- Windows 10 / 11 (x64)
- Node.js 20+ (22+ recommended)
- Git (optional, for Git review & shadow checkpoints)

#### Development & Testing
```powershell
git clone https://github.com/muyibuyiya/half-harness.git
cd half-harness
npm install

# Run automated unit tests (Vitest)
npm run test

# TypeScript check
npm run typecheck

# Start in development mode
npm run dev
```

#### Packaging Portable & Single-File Windows Installer
```powershell
# Build standalone portable folder: release/Half-Harness-<version>/
npm run package

# Build portable + single-file HiDPI WPF installer: release/Half-Harness-<version>-Setup.exe
npm run package:installer
```

---

## Project Structure

```text
half-harness/
├── shared/                     # Single source of truth for shared TypeScript types
├── electron/
│   ├── main.ts                 # Electron main process entry & lifecycle
│   ├── preload.ts              # Typed contextBridge API
│   ├── ipc/                    # Modular IPC domain handlers
│   └── core/
│       ├── agent.ts            # Agent loop, read-parallel barrier, loop guard
│       ├── policy.ts           # Unified PolicyEngine (FS sandbox + shell chain guard)
│       ├── tools.ts            # Built-in tools (ripgrep, atomic multi-edit, docs, browser)
│       ├── toolRegistry.ts     # Dynamic plugin tool & lifecycle hook registry
│       ├── plugins.ts          # Cross-harness plugin scanner & Marketplace
│       ├── pluginRuntime.ts    # Programmable plugin loader & Creator Mode scaffold
│       ├── snapshots.ts        # Persistent Git shadow-tree & FS manifest checkpoints
│       ├── store.ts            # Split per-conversation store & SHA-1 blob storage
│       ├── secretStore.ts      # OS-level DPAPI encryption wrapper
│       ├── terminal.ts         # ConPTY (@lydell/node-pty) interactive shell
│       ├── processManager.ts   # Background daemon process manager
│       ├── documents.ts        # PDF / DOCX / XLSX / CSV parser
│       ├── diagnostics.ts      # Redacted diagnostic bundle & portable config export
│       └── providers/          # OpenAI Responses/Chat, Anthropic Caching, Local CLI, Retry
├── src/                        # React 19 + Tailwind CSS v4 renderer UI
│   ├── components/             # Workbench panes, xterm.js terminal, sandboxed plugin frame
│   ├── i18n/                   # 4-locale dictionaries (zh-CN, zh-TW, en-US, ja-JP)
│   └── assets/                 # Official model brand SVG icons
├── installer/HalfHarnessSetup/ # Per-Monitor DPI v2 WPF Vector Windows Installer & Uninstaller
├── scripts/                    # esbuild, standalone packager & single-file installer scripts
└── tests/                      # Vitest automated test suites
```

---

## Configuration & Storage

Half Harness requires **no `.env` file**. All settings and encrypted credentials are managed in the UI and stored locally under `%AppData%\Half Harness\`:
- `config-v3.json` — Preferences & DPAPI-encrypted API keys (`enc:v1:...`)
- `sessions-index.json` + `conversations/` + `attachments/` — Split conversation records & deduplicated images
- `checkpoints/` — Persistent turn checkpoints

---

## Third-Party Notices

- **MiSans Font** (`public/fonts/MiSans-VF.ttf`): Copyright © Xiaomi Inc. Free for personal and commercial use under the MiSans Font Intellectual Property License.
- **Model Brand Icons** (`src/assets/brand-icons/`): Sourced from `@lobehub/icons`.

---

## License

Licensed under the [Apache License 2.0](./LICENSE). Copyright © 2026 sunset (`muyibuyiya`).
