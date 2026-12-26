<div align="center">
  <h1>Half Harness</h1>
  <p><strong>Windows 向けのモダンなローカル・マルチモデル AI コーディング＆ナレッジワークベンチ</strong></p>
  <p>
    <a href="./README.md">English</a> ·
    <a href="./README.zh-CN.md">简体中文</a> ·
    <a href="./README.zh-TW.md">繁體中文</a> ·
    <strong>日本語</strong>
  </p>
  <p>
    <a href="https://halfharness.cn">公式サイト</a> ·
    <a href="https://halfharness.cn/download/latest">最新インストーラーをダウンロード</a> ·
    <a href="./LICENSE">Apache-2.0 ライセンス</a>
  </p>
</div>

---

## 概要

**Half Harness** は Electron + React + TypeScript で構築されたオープンソースのローカル AI エージェント・ワークベンチです。洗練されたデスクトップ UI に加え、マルチプロトコル API ファーストクラス対応、オーケストレーター／アンサンブル分割ペイン協働、永続ファイルチェックポイント復元、ConPTY ターミナル、`ripgrep` 高速コード検索、ドキュメント解析、そしてホットリロード可能なプログラマブル・プラグイン SDK を備えています。

---

## 主な機能

### マルチプロトコル・エンジンと能力自動判別
- **ネイティブ対応プロトコル**：OpenAI Responses API (`/v1/responses`)、OpenAI 互換 Chat Completions（DeepSeek 思考チェーン保持対応）、Anthropic Messages API（**Prompt Caching ブレークポイント自動注入**）、ローカル CLI ブリッジ（`dsh` / `codex` / `claude`、ネイティブセッション永続化対応）。
- **思考レベルとコンテキスト容量の自動マッチング**：モデル一覧を自動取得し、推論強度（`オフ / 極低 / 低 / 中 / 高 / 超高 / 最大`）とコンテキスト上限を自動設定。
- **高い信頼性**：HTTP 429 / 5xx の指数バックオフ自動リトライ、60 ステップ対応＆無限ループ検出（Loop Guard）、複数会話のバックグラウンド並列実行、TTFT / TPS / キャッシュヒット率のリアルタイム計測。

### Orchestrator ＆ Ensemble マルチモデル協働
- **Orchestrator（編排器）**：主力プランナーモデルがタスクを分解し、軽量ワーカーペインへ自動委譲。
- **Ensemble（協奏）**：1 画面に複数モデルを並べて起動し、共有ボードとメッセージバス（`send_to_pane`）で協働。
- **分離リサーチ・サブエージェント**：読み取り専用のヘッドレス `research_subagent` が独立コンテキストで大規模コードベースを調査。

### エンジニアリング向けツール・セキュリティ・チェックポイント
- **読み取り並列実行バリア**：連続する読み取り専用ツールを `Promise.all` で並列実行し、書き込みやコマンドは安全に直列制御。
- **同梱 `ripgrep`**：`.gitignore` 対応の超高速コード検索と `@ファイル` 参照。
- **アトミック複数編集（`edit_file`）**：複数箇所の変更を事前検証し、失敗時は一切の部分書き込みを残さずロールバック。
- **統合 `PolicyEngine`**：4 段階権限（`読み取り専用` / `承認確認` / `自動実行` / `完全許可`）＋ **Plan Mode**、連鎖シェルコマンド分割検証、ワークスペース外書き込み／機密パス（`~/.ssh` 等）保護。
- **永続チェックポイント復元**：各ターン前に Git 独立シャドウツリー（`git log` / `git stash` を汚さない）または SHA-1 差分スナップショットを保存。アプリ再起動後も変更ファイルをプレビュー付きで正確に復元可能。
- **真の PTY ターミナル＆バックグラウンドプロセス管理**：Windows ConPTY（`@lydell/node-pty`）+ `xterm.js` と、エージェント起動サーバーのログ閲覧・ワンクリック停止パネル。
- **内蔵 Chromium ブラウザ＆ドキュメント解析**：**PDF / DOCX / XLSX / XLS / ODS / CSV / TSV** を純粋 JS で直接読み取り・添付可能。

### クロスハーネス・プラグイン互換 ＆ Creator Mode
- Antigravity / Claude Code / Codex / Cursor やローカルフォルダの Skills・Commands・Rules・MCP サーバーをそのままマウント可能。
- プログラマブル・プラグイン SDK によりカスタム Node ツール・ライフサイクルフック・サンドボックス UI パネルを追加でき、**Creator Mode** で自然言語からリアルタイムにプラグインを作成・ホットマウントできます。

### セキュリティ・Windows ネイティブ体験
- Windows DPAPI（`Electron safeStorage`）による API キー暗号化保存、会話ごとのファイル分割＋SHA-1 画像重複排除。
- 機密情報を自動マスクする診断レポート出力と、安全な設定エクスポート／インポート。
- 4 テーマ（ライト / ダーク / フロストガラス / リキッドガラス）× 4 言語対応、システム配色に追従する Per-Monitor DPI v2 ベクター WPF 単一ファイルインストーラー付属。

---

## クイックスタート

### 方法 1：Windows インストーラーをダウンロード（推奨）
[halfharness.cn/download/latest](https://halfharness.cn/download/latest) または [Releases](https://github.com/muyibuyiya/half-harness/releases/latest) から最新の **`Half-Harness-<version>-Setup.exe`** をダウンロードして実行してください。

### 方法 2：ソースからビルド・起動
```powershell
git clone https://github.com/muyibuyiya/half-harness.git
cd half-harness
npm install

# Vitest ユニットテスト実行
npm run test

# TypeScript 型チェック
npm run typecheck

# 開発モード起動
npm run dev

# ポータブル版＋単一ファイル HiDPI インストーラーをビルド
npm run package:installer
```

---

## サードパーティ表記

- **MiSans フォント**（`public/fonts/MiSans-VF.ttf`）：Copyright © Xiaomi Inc. MiSans フォントライセンスに基づき商用・再配布可能です。
- **モデルブランドアイコン**（`src/assets/brand-icons/`）：`@lobehub/icons` より収録。

---

## ライセンス

[Apache License 2.0](./LICENSE) の下で公開されています。Copyright © 2026 sunset (`muyibuyiya`).
