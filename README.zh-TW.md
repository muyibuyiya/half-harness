<div align="center">

<img src="./assets/icon.png" width="82" alt="Half Harness">
<h1>Half Harness</h1>
<p><strong>Many Models. One Workspace.</strong><br>支援 Windows、Linux 與 macOS（本機一鍵封裝）的本機多模型工作台，讓多個模型在同一個專案裡分工寫程式、查資料、做審查。</p>

<p><a href="./README.md">English</a> · <a href="./README.zh-CN.md">简体中文</a> · <strong>繁體中文</strong> · <a href="./README.ja-JP.md">日本語</a></p>

<a href="https://github.com/muyibuyiya/half-harness/releases/latest"><img alt="最新版本" src="https://img.shields.io/github/v/release/muyibuyiya/half-harness?label=Release&color=2563eb&style=flat-square"></a>
<a href="https://github.com/muyibuyiya/half-harness/releases/latest"><img alt="Windows 10 / 11 x64" src="https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-334155?style=flat-square"></a>
<a href="https://github.com/muyibuyiya/half-harness/releases/latest"><img alt="Linux AppImage / .deb" src="https://img.shields.io/badge/Linux-AppImage%20%2F%20.deb-475569?style=flat-square"></a>
<a href="./docs/building.md"><img alt="macOS 本機封裝" src="https://img.shields.io/badge/macOS-Self--Build-64748b?style=flat-square"></a>
<a href="./LICENSE"><img alt="Apache License 2.0" src="https://img.shields.io/badge/License-Apache%202.0-047857?style=flat-square"></a>

<p><a href="https://halfharness.cn/download/latest"><strong>↓ 下載 Windows 安裝程式</strong></a>　·　<a href="https://github.com/muyibuyiya/half-harness/releases/latest">Linux AppImage / .deb</a>　·　<a href="./docs/building.md">macOS 本機封裝</a>　·　<a href="https://halfharness.cn">官方網站</a>　·　<a href="https://github.com/muyibuyiya/half-harness/issues">回報問題</a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/ensemble-tw-dark.png">
  <img src="./docs/assets/ensemble-tw-light.png" width="100%" alt="三個分割窗格分別規劃離線收藏、實作合併邏輯、審查重複收藏">
</picture>

<sub>Half Harness 1.1.5 實機畫面 · Lumen 範例專案 · 對話、執行紀錄與用量均為示範資料</sub>

<p><a href="#start">快速入門</a> · <a href="#team">多模型協作</a> · <a href="#models">連接模型</a> · <a href="#faq">常見問題</a> · <a href="#dev">從原始碼建置</a></p>
<p><a href="./CHANGELOG.md">更新紀錄</a> · <a href="./docs/plugins.md">外掛開發</a> · <a href="./CONTRIBUTING.md">貢獻指南</a> · <a href="./ROADMAP.md">路線圖</a></p>
</div>

<a id="start"></a>

## 第一次使用，先讓模型讀懂專案

**Half Harness 不提供模型，也不收取模型呼叫費用。**

1. [下載 Windows 安裝程式](https://halfharness.cn/download/latest)（Windows 10 / 11 x64），或從 [GitHub Releases](https://github.com/muyibuyiya/half-harness/releases/latest) 取得 Windows / Linux（`AppImage`、`.deb`）套件與 SHA-256 校驗碼；macOS 目前未提供官方簽章 `.dmg`，可執行 `npm run package:mac` 本機一鍵封裝（詳見 [跨平台建置指南](./docs/building.md)）。
2. 開啟 **設定 → 模型與 API**。填入自己的 API 端點與金鑰，或連接已在本機設定好的 CLI，再選擇模型。
3. 開啟專案資料夾，選擇**唯讀**。先問一個可以直接查閱原始碼來驗證的問題。

> 請從介面上的一次操作開始，追蹤到資料儲存的位置。列出經過的檔案、關鍵函式與現有測試，先不要修改程式碼。

核對檔案路徑後，再切換為**詢問核准**來檢視變更。

<a id="team"></a>

## 一項需求，三種分工

以首圖的離線閱讀清單為例。離線收藏一篇文章，重新連線兩次，清單裡應該有幾筆？把「同一篇文章只保留一筆，並保留最新編輯」寫在共用白板上，三個窗格就能依照同一套條件驗收。

| 協作方式 | 誰來分工 | 使用情境 |
| --- | --- | --- |
| **Ensemble** | 由你選擇各窗格的模型，可統一發送或個別提問 | 讓 `@lead` 訂規則、`@build` 實作、`@review` 尋找反例 |
| **Orchestrator** | 由主控模型拆解工作，委派給執行窗格 | 分派實作與測試，個別設定執行者的權限 |
| **Research subagent** | 主模型呼叫唯讀研究子代理 | 在獨立的上下文中搜尋程式碼，帶回結論與依據 |

想把審查意見交給負責實作的模型？直接轉傳到該窗格，或讓模型透過 `send_to_pane` 接手。每個對話都有獨立的共用白板。

### 儲存開發與審查組合

正在討論離線收藏？從已授權的模型池邀請審查者，預覽要分享的去重規則，再決定是否傳送。下次可以直接重用這套分工。

[取得開發與審查範例](examples/build-review.ensemble.json) · [JSON](docs/tasks.md#preset-json)

按頂端的圖層圖示，選擇 **協奏組合 → 匯入**。核對兩個席位的本機模型和提示詞。匯入時均為唯讀，確認後再調整開發席位的權限。

![儲存開發與審查組合](docs/assets/preset-tw.png)

## 檢視執行過程與上下文用量

| 執行軌跡 · Trajectory | 上下文分析 · Context |
| :--- | :--- |
| [![使用者、模型與工具三條泳道中的呼叫順序](./docs/assets/trace-zh.png)](./docs/assets/trace-zh.png) | [![上下文組成、工具定義與各輪用量變化](./docs/assets/context-zh.png)](./docs/assets/context-zh.png) |
| 查看每一步讀了哪些檔案、呼叫了哪些工具，再跳回原訊息核對結果。 | 確認系統提示詞、工具定義和對話紀錄各占多少空間，再決定是否壓縮。 |

### 撤回前，先確認會影響哪些檔案

可以只撤回對話，也可以預覽清單後一併還原檔案。若同一目錄混有其他對話的變更，或檔案在預覽後有異動，程式會停止自動還原。

<details>
<summary>查看撤回畫面與備份範圍</summary>

![撤回前預覽一個修改過的檔案和一個新增的檔案](./docs/assets/undo-zh.png)

Git 專案使用獨立的暫存索引，範圍限於開啟的工作區。非 Git 專案會記錄掃描到的檔案資訊，最多備份 1,500 個檔案的內容，每個不超過 2 MiB。略過的目錄與符號連結不在備份範圍內。未備份檔案異動、舊檢查點缺少範圍資訊等情況都可能阻止還原。重要檔案請另行備份。

</details>

<a id="models"></a>

## 連接你正在使用的模型與工具

| 連接方式 | 連接目標 | 使用提示 |
| --- | --- | --- |
| OpenAI Responses | `/v1/responses` | 適用於提供 Responses API 的模型 |
| Chat Completions | DeepSeek 或其他相容於 OpenAI 的端點 | 也能連接提供相容介面的本機推論服務 |
| Anthropic Messages | `/v1/messages` | 支援 Anthropic 提示詞快取 |
| 本機 CLI | `codex` · `claude` · `dsh` | 沿用本機的登入與設定，可接續原生工作階段 |

工具呼叫、圖片輸入與推理強度取決於模型和端點。建議先用唯讀任務確認工具能否正常運作。

## 除了寫程式，還能做什麼？

- **核對資料** · 附上 PDF、DOCX 需求文件與測試表，請模型找出沒有對應測試的需求。支援 XLSX、XLS、ODS、CSV 和 TSV。
- **執行與檢查** · 用 `ripgrep` 搜尋專案、用 ConPTY 終端機執行測試，在內建瀏覽器預覽網頁並檢視 Git 差異。
- **安排例行工作** · 依平日、固定間隔或 Cron 排程。用量頁可依專案和模型彙整 Token，並按自訂單價估算金額。
- **擴充工作台** · 連接 MCP 伺服器，匯入 Skills、Commands 與 Rules。安裝 Creator Mode 後，可以用自然語言描述並產生自訂工具或側欄面板。

<details>
<summary>外觀 · 比較四種佈景主題</summary>

![淺色、深色、毛玻璃與液態玻璃主題](./docs/assets/themes.png)

支援繁體中文、简体中文、English 和日本語，可調整字型、字級與快速鍵。

</details>

<details>
<summary>常用斜線指令</summary>

| 指令 | 用途 |
| --- | --- |
| `/plan` | 切換唯讀規劃模式 |
| `/mode read-only` · `/mode ask` | 切換為唯讀或詢問核准 |
| `/orchestrator` | 切換目前窗格的主控角色 |
| `/compact` | 將較早的對話壓縮為摘要 |
| `/undo` | 復原檔案修改。如要撤回整輪對話，請使用訊息上的撤回按鈕 |
| `/clear` | 清空目前窗格的對話 |
| `/settings` · `/mcp` | 開啟設定或重新連接 MCP 伺服器 |

</details>

<details>
<summary>技術細節 · 執行引擎、外掛與 Windows 整合</summary>

- 遇到 HTTP 429 或 5xx 回應時，代理會逐次延長等待時間再重試。符合條件的唯讀工具可並行執行，每輪最多 60 步，連續重複相同呼叫時會觸發保護。
- `edit_file` 寫入前會先驗證所有取代項目。切換對話後，佇列中的訊息仍由原窗格繼續處理。
- 可偵測 Antigravity、Claude Code、Codex 和 Cursor 的本機擴充功能。在 `plugin.json` 註冊 Node.js 工具和使用 `window.halfHarnessPlugin` 的 HTML 面板。
- Windows 安裝程式可加入資料夾右鍵選單。應用程式內更新會在啟動安裝程式前再次驗證 SHA-256。

</details>

<a id="faq"></a>

## 常見問題與資料隱私

**需要自行準備模型嗎？**

需要。你可以使用自己的 API、相容的本機推論服務或已設定的 CLI。若使用第三方服務產生費用，由你與服務商直接結算。用量頁顯示的金額僅供估算。

**能完全在本機執行嗎？**

可以連接本機推論服務。能否離線使用取決於模型、CLI、MCP 與外掛的設定。使用遠端服務時，提示詞、檔案內容與工具結果可能傳送給該服務。

**對話與金鑰存放在哪裡？**

預設目錄為 `%AppData%\Half Harness\`。`conversations/` 儲存對話，`attachments/` 儲存附件，`checkpoints/` 儲存檢查點。寫入 `config-v3.json` 時優先使用 Windows DPAPI 加密金鑰。若系統加密無法使用或失敗，金鑰可能以明文儲存，請勿分享原始設定檔。

**如何限制模型能執行的操作？**

內建工具有唯讀、詢問核准、自動執行與完全放行四種模式。建議從唯讀開始。外部 CLI 與外掛能執行自己的程式碼，請另外確認來源與權限。

<a id="dev"></a>

## 從原始碼建置

開發環境建議使用 Windows x64、Node.js 24 和 Git。一般使用者透過安裝程式安裝即可，無須另裝 Node.js。

```powershell
git clone https://github.com/muyibuyiya/half-harness.git
Set-Location half-harness
npm.cmd ci
npm.cmd run dev
```

<details>
<summary>測試、封裝與原始碼導覽</summary>

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
npm.cmd run package
npm.cmd run package:installer
```

`package` 產生可攜版目錄。`package:installer` 另使用 .NET Framework 4.8 的 C# 編譯器建置 WPF 安裝程式。輸出目錄為 `release/`。

**Linux 與 macOS 封裝：**
- Linux（`AppImage` / `.deb`）：執行 `npm run package:linux`（或從 [GitHub Releases](https://github.com/muyibuyiya/half-harness/releases/latest) 取得 CI 建置的 x64 套件）。
- macOS（Apple Silicon / Intel，本機一鍵封裝且無 Gatekeeper 隔離提示）：執行 `npm run package:mac`（加 `-- --install` 可直接複製至 `/Applications`）。詳見 [跨平台建置指南](./docs/building.md)。

- [`src/`](./src) · [`shared/types.ts`](./shared/types.ts) — React 介面與共用型別
- [`agent.ts`](./electron/core/agent.ts) · [`sessionManager.ts`](./electron/core/sessionManager.ts) — 代理執行迴圈、背景對話與窗格調度
- [`providers/`](./electron/core/providers) · [`tools.ts`](./electron/core/tools.ts) · [`policy.ts`](./electron/core/policy.ts) — 模型介面、工具呼叫與核准規則
- [`snapshots.ts`](./electron/core/snapshots.ts) · [`pluginRuntime.ts`](./electron/core/pluginRuntime.ts) — 工作區檢查點與外掛執行環境

</details>

---

第三方資源 · [MiSans](./public/fonts/MiSans-VF.ttf) 字型版權歸小米所有，適用 MiSans 字型授權條款。[模型品牌圖示](./src/assets/brand-icons) 來自 `@lobehub/icons`。

[Apache License 2.0](./LICENSE) · Copyright © 2026 sunset ([muyibuyiya](https://github.com/muyibuyiya))
