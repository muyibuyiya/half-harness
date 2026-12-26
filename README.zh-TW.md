<div align="center">
  <h1>Half Harness</h1>
  <p><strong>專為 Windows 打造的現代本地多模型 AI 程式開發與知識工作台</strong></p>
  <p>
    <a href="./README.md">English</a> ·
    <a href="./README.zh-CN.md">简体中文</a> ·
    <strong>繁體中文</strong> ·
    <a href="./README.ja-JP.md">日本語</a>
  </p>
  <p>
    <a href="https://halfharness.cn">官方網站</a> ·
    <a href="https://halfharness.cn/download/latest">下載最新版安裝包</a> ·
    <a href="./LICENSE">Apache-2.0 授權條款</a>
  </p>
</div>

---

## 專案簡介

**Half Harness** 是一款基於 Electron + React + TypeScript 打造的開源本地 AI 代理工作台，同時涵蓋軟體工程與知識文件處理場景。它結合極簡細緻的桌面視覺體驗與工程級底層能力：原生多協定模型支援、編排器與協奏多畫面協作、持久化檔案檢查點還原、真 ConPTY 終端機、`ripgrep` 大型專案極速搜尋、多格式辦公文件解析，以及可熱載入的程式化外掛 SDK。

---

## 核心功能

### 全協定多模型引擎與自動能力辨識
- **多協定原生支援**：支援 OpenAI Responses API（`/v1/responses`）、OpenAI 相容 Chat Completions（含 DeepSeek 思考鏈透傳）、Anthropic Messages API（自動注入 **Prompt Caching 快取斷點**），以及**本機 CLI 橋接**（`dsh` / `codex` / `claude`，支援原生工作階段持久化續接）。
- **思考強度與上下文自動對應**：自動探索供應商模型並對應思考等級（`關閉 / 極低 / 低 / 中 / 高 / 超高 / 最大`）與上下文容量。
- **高可靠執行**：HTTP 429 / 5xx 指數退避自動重試、60 步長任務循環與重複呼叫熔斷保護（Loop Guard）、多對話背景並行執行、即時 TTFT / TPS / 快取命中率遙測。

### Orchestrator 編排器與 Ensemble 協奏協作
- **Orchestrator 編排器**：主力規劃模型拆解任務並自動委派給輕量執行子畫面。
- **Ensemble 協奏分屏**：單一對話同畫面開啟多個模型，透過共享黑板與傳遞匯流排（`send_to_pane`）即時協作。
- **隔離唯讀研究子代理**：內建無頭 `research_subagent`，於獨立臨時上下文深度檢索程式碼庫，不佔用主對話脈絡。

### 工程級工具、安全邊界與檢查點還原
- **唯讀工具並行屏障**：單輪多個唯讀工具自動 `Promise.all` 並行加速，寫入與指令於屏障處依序審批。
- **內建 `ripgrep`**：毫秒級程式碼搜尋與自動遵循 `.gitignore` 的 `@檔案` 參照索引。
- **原子化多點編輯（`edit_file`）**：支援 `edits` 陣列批次修改，全數預檢通過後一次落盤，失敗即完整回滾。
- **統一策略引擎 `PolicyEngine`**：四級權限（`僅唯讀` / `詢問審批` / `自動執行` / `完全放行`）+ 唯讀 **規劃模式**；支援鏈式 Shell 指令拆段校驗與工作區外寫入 / 敏感路徑防護。
- **持久化檢查點與撤回**：每輪對話前自動建立 Git 隔離影樹（不污染 `git log` / `git stash`）或非 Git 增量快照，重啟後仍可預覽並精準還原檔案異動。
- **真互動式 PTY 終端機與背景程序管理**：Windows ConPTY（`@lydell/node-pty`）+ `xterm.js`，搭配背景服務管理工具與即時狀態面板。
- **內建 Chromium 瀏覽器與多格式文件解析**：原生純 JS 解析 **PDF、DOCX、XLSX/XLS/ODS、CSV/TSV**。

### 跨平台外掛相容與 Creator Mode 共創
- 一鍵匯入 Antigravity、Claude Code、Codex、Cursor 或本機目錄的 Skills、Commands、Rules 與 MCP 服務。
- 透過程式化外掛 SDK 自訂 Node 工具、生命週期鉤子與沙盒隔離 HTML/CSS/JS 面板，亦可使用 **Creator Mode** 以自然語言即時生成並熱掛載外掛。

### 安全隱私與 Windows 原生體驗
- Windows DPAPI 系統金鑰庫加密儲存 API Key；對話分檔儲存與 SHA-1 圖片附件去重。
- 支援脫敏診斷報告匯出、不含金鑰之設定檔匯入匯出。
- 4 套主題（淺色 / 深色 / 毛玻璃 / 液態玻璃）× 4 種語言（簡 / 繁 / 英 / 日），並附帶 Per-Monitor DPI v2 高分向量 Windows 單檔安裝器（自動跟隨系統深淺色與資料夾右鍵開啟）。

---

## 快速開始

### 方式一：下載 Windows 安裝包（推薦）
直接點擊 [halfharness.cn/download/latest](https://halfharness.cn/download/latest) 或至 [Releases](https://github.com/muyibuyiya/half-harness/releases/latest) 下載最新版 **`Half-Harness-<version>-Setup.exe`** 並直接執行安裝。

### 方式二：從原始碼建置與開發
```powershell
git clone https://github.com/muyibuyiya/half-harness.git
cd half-harness
npm install

# 執行 Vitest 單元測試
npm run test

# TypeScript 型別檢查
npm run typecheck

# 開發模式啟動
npm run dev

# 建置可攜版與單檔高分安裝器
npm run package:installer
```

---

## 第三方授權聲明

- **MiSans 字型**（`public/fonts/MiSans-VF.ttf`）：版權歸小米科技有限責任公司所有，依 MiSans 字型授權條款免費商用與隨專案分發。
- **模型品牌圖示**（`src/assets/brand-icons/`）：來源為 `@lobehub/icons`。

---

## 授權條款

本專案採用 [Apache License 2.0](./LICENSE) 授權。Copyright © 2026 sunset (`muyibuyiya`)。
