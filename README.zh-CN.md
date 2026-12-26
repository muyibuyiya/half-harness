<div align="center">
  <h1>Half Harness</h1>
  <p><strong>面向 Windows 的现代本地多模型 AI 编程与知识工作台</strong></p>
  <p>
    <a href="./README.md">English</a> ·
    <strong>简体中文</strong> ·
    <a href="./README.zh-TW.md">繁體中文</a> ·
    <a href="./README.ja-JP.md">日本語</a>
  </p>
  <p>
    <a href="https://halfharness.cn">官方网站</a> ·
    <a href="https://halfharness.cn/download/latest">下载最新版安装包</a> ·
    <a href="./LICENSE">Apache-2.0 开源协议</a>
  </p>
</div>

---

## 项目简介

**Half Harness** 是一款基于 Electron + React + TypeScript 构建的开源本地 AI 智能体工作台，兼顾软件工程开发与知识文档处理场景。它融合了精致克制的桌面视觉体验与工程级底层能力：原生多协议模型支持、编排器与协奏多屏协作、持久化文件检查点回滚、真 ConPTY 终端、`ripgrep` 大仓极速搜索、多格式办公文档解析，以及可热加载的编程式插件 SDK。

---

## 核心特性

### 全协议多模型引擎与自动能力识别
- **多协议一等公民**：原生支持 OpenAI Responses API（`/v1/responses`）、OpenAI 兼容 Chat Completions（含 DeepSeek 思考链多轮透传）、Anthropic Messages API（自动注入 **Prompt Caching 缓存断点**），以及**本地 CLI 桥接**（`dsh` / `codex` / `claude`，支持原生会话 ID 持久化续接）。
- **思考强度与上下文自动匹配**：添加提供商后自动探测可用模型，并结合公开模型目录自动匹配思考档位（`关闭 / 极低 / 低 / 中 / 高 / 超高 / 最大`）与上下文窗口。
- **高可靠执行引擎**：HTTP 429 / 5xx 指数退避自动重试、60 步长任务循环与相同调用死循环熔断保护（Loop Guard）、多会话后台并发运行与独立工作区绑定，以及实时 TTFT / TPS / 缓存命中率遥测浮窗。

### Orchestrator 编排器与 Ensemble 协奏协作
- **Orchestrator 编排器**：主力规划模型拆解复杂任务并自动委派给轻量执行模型，支持独立配置执行子分屏权限。
- **Ensemble 协奏分屏**：在单次会话中同屏开启多个不同模型，通过共享黑板与接力总线（`send_to_pane`）协同评审或分工。
- **无头隔离调研子代理**：内置只读 `research_subagent`，在独立临时上下文中深度检索大仓库代码与资料，避免撑爆主对话上下文。

### 工程级工具管线、安全策略与检查点回滚
- **只读工具并发屏障**：模型单轮同时发起多个只读工具调用时自动 `Promise.all` 并发提速，写文件与命令调用在屏障处按序审批。
- **内置 `ripgrep`**：毫秒级大仓代码搜索（`grep_files`）与自动遵循 `.gitignore` 的 `@文件` 引用补全。
- **原子化多点编辑（`edit_file`）**：支持 `edits` 数组批量精确替换，全部预校验通过后一次性落盘，任一片段失败即整体回滚。
- **统一策略引擎 `PolicyEngine`**：
  - 四档审批模式（`仅只读` / `询问审批` / `自动执行` / `完全放行`）+ 只读 **规划模式（Plan Mode）**。
  - 链式命令拆分校验（识别 `;`、`&&`、`||`、`|` 与子命令替换），封堵白名单前缀绕过，同时避免对 `Format-List` 等 PowerShell 命令误报。
  - 文件系统沙箱边界保护：自动识别并提示工作区外写入、系统目录保护与敏感凭证路径（如 `~/.ssh`）。
- **持久化工作区检查点与撤回**：
  - 每轮对话执行前自动生成工作区检查点：Git 仓库使用独立临时 `GIT_INDEX_FILE` 影子树（**绝不污染 `git log` 或 `git stash`**）；非 Git 目录使用基于 SHA-1 内容寻址的增量快照。
  - 重启应用不丢失，完整覆盖 `write_file`、`edit_file`、`run_command` 与本地 CLI 造成的文件修改/新增/删除，撤回前可实时预览受影响文件列表。
- **真交互式 PTY 终端与后台进程管理**：内置 `@lydell/node-pty`（Windows ConPTY）+ `xterm.js` 真彩色交互终端；提供 `start_background_process` / `read_process_output` / `stop_background_process` 工具并在右侧抽屉实时展示与一键停止后台服务。
- **内置 Chromium 浏览器与多格式文档解析**：右侧抽屉内置浏览器与智能体页面操作工具；内置纯 JS 文档解析器，支持直接读取或附件上传 **PDF、DOCX、XLSX/XLS/ODS、CSV/TSV**。

### 跨端插件兼容与 Creator Mode 插件共创
- **兼容主流 Harness 生态**：一键发现并挂载 Antigravity、Claude Code、Codex、Cursor 或本地目录的 Skills、Commands、Rules 与 MCP 服务。
- **可编程插件 SDK**：支持在 `plugin.json` 中注册自定义 Node 工具（`tools/*.cjs`）、生命周期钩子（`beforeTool` / `afterTool` / `afterTurn`）以及沙箱隔离的 HTML/CSS/JS 自定义 UI 面板（自动注入主题 CSS 变量与 `window.halfHarnessPlugin` 桥接 SDK）。
- **Creator Mode 共创模式**：安装市场内置的「Creator Mode · 插件共创套件」后，直接用自然语言描述你想要的小工具或侧边栏面板，AI 会自动编写代码并热挂载到右侧「扩展」标签页中。

### 安全隐私与原生 Windows 体验
- **系统级 API 密钥加密**：通过 Windows DPAPI（Electron `safeStorage`）加密落盘，告别明文密钥。
- **分文件存储与图片去重**：每个会话独立 JSON 存储，截图附件按 SHA-1 去重外置，长对话流畅无卡顿。
- **脱敏诊断与配置备份**：一键导出隐去全部密钥的诊断报告，以及不含密钥的可分享配置/提示词方案包。
- **4 套主题 × 4 种语言**：浅色 / 深色 / 毛玻璃 / 液态玻璃；简体中文 / 繁體中文 / English / 日本語；内置 MiSans 可变字体调节与自定义快捷键。
- **高分矢量 Windows 安装器**：定制 Per-Monitor DPI v2 WPF 单文件 `Setup.exe`，自动跟随系统深浅色、支持「右键文件夹用 Half Harness 打开」与干净卸载。

---

## 快速开始

### 方式一：直接下载 Windows 安装包（推荐）
直接点击 [halfharness.cn/download/latest](https://halfharness.cn/download/latest) 或前往 [Releases 页面](https://github.com/muyibuyiya/half-harness/releases/latest) 下载最新版 **`Half-Harness-<version>-Setup.exe`**，双击即可完成高分安装（应用内置自动更新，后续版本可一键静默升级）。

### 方式二：从源码运行与构建

#### 环境要求
- Windows 10 / 11（x64）
- Node.js 20+（推荐 Node.js 22+）
- Git（可选，用于 Git 评审与 Git 影子树检查点）

#### 开发与测试
```powershell
git clone https://github.com/muyibuyiya/half-harness.git
cd half-harness
npm install

# 运行 Vitest 自动化单元测试
npm run test

# 运行 TypeScript 类型检查
npm run typecheck

# 启动开发模式
npm run dev
```

#### 构建便携版与单文件安装程序
```powershell
# 打包独立便携版目录：release/Half-Harness-<version>/
npm run package

# 打包便携版 + 高分矢量单文件安装包：release/Half-Harness-<version>-Setup.exe
npm run package:installer
```

---

## 目录结构

```text
half-harness/
├── shared/                     # 前后端共享的唯一 TypeScript 类型真相源
├── electron/
│   ├── main.ts                 # Electron 主进程入口与生命周期
│   ├── preload.ts              # 类型安全的 contextBridge API
│   ├── ipc/                    # 按领域拆分的 IPC 路由模块
│   └── core/
│       ├── agent.ts            # 智能体主循环、只读并发屏障与循环熔断
│       ├── policy.ts           # 统一策略引擎（FS 沙箱 + 链式命令拆分校验）
│       ├── tools.ts            # 内置工具集（ripgrep、原子多点编辑、文档、浏览器）
│       ├── toolRegistry.ts     # 可扩展插件工具与生命周期钩子注册表
│       ├── plugins.ts          # 跨端插件扫描与市场管理
│       ├── pluginRuntime.ts    # 可编程插件热加载引擎与共创脚手架
│       ├── snapshots.ts        # 持久化 Git 影子树与增量文件检查点
│       ├── store.ts            # 会话分文件存储与 SHA-1 附件去重
│       ├── secretStore.ts      # 系统级 DPAPI 密钥加解密封装
│       ├── terminal.ts         # ConPTY（@lydell/node-pty）真终端管理
│       ├── processManager.ts   # 后台常驻进程管理器
│       ├── documents.ts        # PDF / DOCX / XLSX / CSV 多格式解析器
│       ├── diagnostics.ts      # 脱敏诊断包与便携配置导入导出
│       └── providers/          # OpenAI Responses/Chat、Anthropic 缓存、本地 CLI、重试
├── src/                        # React 19 + Tailwind CSS v4 渲染端界面
│   ├── components/             # 对话工作台、xterm.js 终端、沙箱插件面板等组件
│   ├── i18n/                   # 四语言词典（zh-CN / zh-TW / en-US / ja-JP）
│   └── assets/                 # 模型品牌 SVG 图标
├── installer/HalfHarnessSetup/ # Per-Monitor DPI v2 WPF 矢量安装/卸载程序源码
├── scripts/                    # esbuild、便携打包与单文件安装器打包脚本
└── tests/                      # Vitest 自动化单元测试套件
```

---

## 配置与数据存储

无需手动配置 `.env` 文件，所有设置与加密密钥均可在应用界面中完成，并保存在 `%AppData%\Half Harness\`：
- `config-v3.json`：应用配置与经 DPAPI 加密的 API Key（`enc:v1:...`）
- `sessions-index.json` + `conversations/` + `attachments/`：分文件对话记录与去重图片附件
- `checkpoints/`：持久化文件回滚检查点

---

## 第三方资源声明

- **MiSans 字体**（`public/fonts/MiSans-VF.ttf`）：版权归小米科技有限责任公司所有，依据 MiSans 字体知识产权许可协议免费商用与随项目分发。
- **模型品牌图标**（`src/assets/brand-icons/`）：来源于 `@lobehub/icons`。

---

## 开源协议

本项目基于 [Apache License 2.0](./LICENSE) 开源。Copyright © 2026 sunset (`muyibuyiya`)。
