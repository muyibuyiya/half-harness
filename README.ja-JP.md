<div align="center">

<img src="./assets/icon.png" width="82" alt="Half Harness">
<h1>Half Harness</h1>
<p><strong>Many Models. One Workspace.</strong><br>Windows・Linux・macOS（ローカルビルド）対応。複数のモデルで、ひとつのプロジェクトを設計・実装・レビューできるローカル作業環境。</p>

<p><a href="./README.md">English</a> · <a href="./README.zh-CN.md">简体中文</a> · <a href="./README.zh-TW.md">繁體中文</a> · <strong>日本語</strong></p>

<a href="https://github.com/muyibuyiya/half-harness/releases/latest"><img alt="最新リリース" src="https://img.shields.io/github/v/release/muyibuyiya/half-harness?label=Release&color=2563eb&style=flat-square"></a>
<a href="https://github.com/muyibuyiya/half-harness/releases/latest"><img alt="Windows 10 / 11 x64" src="https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-334155?style=flat-square"></a>
<a href="https://github.com/muyibuyiya/half-harness/releases/latest"><img alt="Linux AppImage / .deb" src="https://img.shields.io/badge/Linux-AppImage%20%2F%20.deb-475569?style=flat-square"></a>
<a href="./docs/building.md"><img alt="macOS Self-Build" src="https://img.shields.io/badge/macOS-Self--Build-64748b?style=flat-square"></a>
<a href="./LICENSE"><img alt="Apache License 2.0" src="https://img.shields.io/badge/License-Apache%202.0-047857?style=flat-square"></a>

<p><a href="https://halfharness.cn/download/latest"><strong>↓ Windows 版をダウンロード</strong></a>　·　<a href="https://github.com/muyibuyiya/half-harness/releases/latest">Linux AppImage / .deb</a>　·　<a href="./docs/building.md">macOS ビルド手順</a>　·　<a href="https://halfharness.cn">公式サイト</a>　·　<a href="https://github.com/muyibuyiya/half-harness/issues">問題を報告</a></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/ensemble-jp-dark.png">
  <img src="./docs/assets/ensemble-jp-light.png" width="100%" alt="オフライン保存の設計、実装、レビューを並行して進める 3 つのペイン">
</picture>

<sub>Half Harness 1.1.5 の実際の画面です。架空のプロジェクト Lumen の会話、実行履歴、使用量はデモ用のデータです。</sub>

<p><a href="#start">はじめに</a> · <a href="#team">モデルの連携</a> · <a href="#models">接続方法</a> · <a href="#faq">よくある質問</a> · <a href="#dev">ビルド</a></p>
<p><a href="./CHANGELOG.md">変更履歴</a> · <a href="./docs/plugins.md">プラグイン開発</a> · <a href="./CONTRIBUTING.md">貢献ガイド</a> · <a href="./ROADMAP.md">ロードマップ</a></p>
</div>

<a id="start"></a>

## まずはコードの流れを質問してみましょう

**Half Harness はモデルを提供しておらず、モデルの呼び出しに対する課金も行いません。**

1. Windows 10 / 11（x64）用の[インストーラー](https://halfharness.cn/download/latest)をダウンロードするか、[GitHub Releases](https://github.com/muyibuyiya/half-harness/releases/latest) から Windows / Linux（`AppImage`・`.deb`）パッケージと SHA-256 チェックサムを入手します。macOS 向け公式 `.dmg` は未配布のため、`npm run package:mac` によるローカルビルドをご利用ください（詳細は[クロスプラットフォームビルドガイド](./docs/building.md)）。
2. **設定 → モデル & API** で、利用する API のエンドポイントとキーを入力するか、設定済みの CLI を接続し、モデルを選びます。
3. プロジェクトのフォルダーを開き、**読み取り専用**にします。コードを見て答え合わせができる質問から始めましょう。

> 画面での操作をひとつ選び、データが保存されるまでの処理を追ってください。関連するファイル、主要な関数、既存のテストを挙げてください。コードはまだ変更しないでください。

ファイルの場所を確認したら、変更のたびに承認を求めるモードに切り替えて実装を依頼できます。

<a id="team"></a>

## ひとつの機能を 3 つの視点から検討する

冒頭の例では、オフラインで保存した記事を扱います。再接続を 2 回繰り返すと、記事は何件になるでしょうか。「記事 ID ごとに 1 件だけ残し、最新の編集を優先する」と共有ボードに書けば、全員が同じ条件で動作を確認できます。

| 連携方法 | 役割の決め方 | 使用例 |
| --- | --- | --- |
| **Ensemble** | ペインごとにモデルを選び、一斉にも個別にも指示を送れます | `@lead` が仕様を決め、`@build` が実装し、`@review` が例外を探します |
| **Orchestrator** | 主担当のモデルがタスクを分けて各ペインに割り当てます | 実装とテストを委任し、担当ごとに権限を設定します |
| **Research subagent** | 主担当が読み取り専用の調査エージェントを呼び出します | 独立したコンテキストでリポジトリを検索し、根拠と結論を返します |

レビュー結果は実装担当のペインに転送できます。モデル同士で作業を引き継ぐには `send_to_pane` を使います。共有ボードは会話ごとに独立しています。

### 開発とレビューの組み合わせを再利用する

オフライン保存について相談中なら、許可済みのモデルからレビュー担当を招待できます。共有する重複排除のルールを確認してから送信し、次回のために組み合わせを保存できます。

[開発とレビューのサンプル](examples/build-review.ensemble.json) · [JSON](docs/tasks.md#preset-json)

上部のレイヤーアイコンから **協奏プリセット → インポート** を選び、各席のモデルとプロンプトを確認します。両方とも最初は読み取り専用です。編集を依頼する前に開発担当の権限を調整してください。

![開発とレビューの組み合わせを再利用する](docs/assets/preset-jp.png)

## 実行履歴とコンテキストの内訳を確認する

| 実行の軌跡 · Trajectory | コンテキスト分析 · Context |
| :--- | :--- |
| [![ユーザー、モデル、ツールの動きを示す 3 本のレーン](./docs/assets/trace-en.png)](./docs/assets/trace-en.png) | [![コンテキストの内訳、ツール定義、ターンごとのトークン数](./docs/assets/context-en.png)](./docs/assets/context-en.png) |
| 呼び出したツールや対象ファイルを調べ、元のメッセージに戻って結果を確認できます。 | システムプロンプト、ツール定義、履歴の占有率を見てから、圧縮するかどうかを判断できます。 |

### 取り消す前に、対象のファイルを確認

会話だけを巻き戻すか、変更一覧を確認してファイルも復元するかを選べます。別の会話の変更が混在する場合や、プレビュー後にファイルが変わった場合は、自動復元を中止します。

<details>
<summary>復元プレビューとバックアップの範囲</summary>

![変更されたファイルと新規ファイルを各 1 件表示した復元画面](./docs/assets/undo-en.png)

Git では開いている作業フォルダーを対象に一時インデックスを使います。Git 以外では検出したファイルの情報を記録し、各 2 MiB 以下のファイルを最大 1,500 件までバックアップします。除外ディレクトリとシンボリックリンクは対象外です。未保存のファイルに変更がある場合や古いチェックポイントに範囲情報がない場合は、復元できないことがあります。重要なデータは別途バックアップしてください。

</details>

<a id="models"></a>

## お使いのモデルやツールを接続する

| 接続方法 | 接続先 | 補足 |
| --- | --- | --- |
| OpenAI Responses | `/v1/responses` | Responses API を提供するモデル向け |
| Chat Completions | DeepSeek などの OpenAI 互換エンドポイント | 互換 API を備えたローカル推論サーバーにも接続可能 |
| Anthropic Messages | `/v1/messages` | Anthropic のプロンプトキャッシュに対応 |
| ローカル CLI | `codex` · `claude` · `dsh` | 既存のログイン情報と設定を利用し、CLI のセッションを再開できます |

ツール呼び出し、画像入力、推論強度の設定はモデルと接続先によって異なります。まずは読み取り専用のタスクでツールの動作を確認してください。

## コードを書く以外の使い方

- **仕様とテストを照合する** · PDF や DOCX の仕様書とテスト一覧を添付して、未検証の要件を探せます。表形式のファイルは XLSX、XLS、ODS、CSV、TSV に対応しています。
- **実行して確認する** · `ripgrep` で検索し、ConPTY ターミナルでテストを実行。内蔵ブラウザーで画面を確認し、同じウィンドウで Git の差分をレビューできます。
- **定期作業を予約する** · 平日、一定間隔、Cron でタスクを実行できます。使用量はプロジェクト別・モデル別に集計し、任意の単価で概算額を表示できます。
- **機能を拡張する** · MCP サーバーを接続し、Skills、Commands、Rules を取り込めます。Creator Mode を導入すると、独自ツール、サイドパネルを自然言語で指定して生成できます。

<details>
<summary>外観 · 同じコードを 4 つのテーマで比較</summary>

![ライト、ダーク、すりガラス、リキッドガラスの各テーマ](./docs/assets/themes.png)

日本語、English、简体中文、繁體中文に対応。フォント、文字サイズ、ショートカットも変更できます。

</details>

<details>
<summary>スラッシュコマンド一覧</summary>

| コマンド | 操作 |
| --- | --- |
| `/plan` | 読み取り専用の計画モードを切り替える |
| `/mode read-only` · `/mode ask` | 読み取り専用または承認を求めるモードに切り替える |
| `/orchestrator` | 現在のペインを主担当にする、または解除する |
| `/compact` | 過去の会話を要約する |
| `/undo` | ファイル変更を元に戻す。ターン全体を取り消すにはメッセージ上の取り消し操作を使う |
| `/clear` | 現在のペインの会話を消去する |
| `/settings` · `/mcp` | 設定を開く、または MCP サーバーに再接続する |

</details>

<details>
<summary>技術情報 · 実行エンジン、プラグイン、Windows との連携</summary>

- HTTP 429 や 5xx の応答には待ち時間を段階的に延ばして再試行します。条件を満たす読み取り専用ツールは並行実行できます。1 ターンは最大 60 ステップで、同一の呼び出しが続くとループ防止機能が働きます。
- `edit_file` はすべての置換箇所を検証してから書き込みます。会話を切り替えても、待機中のメッセージは元のペインで処理されます。
- Antigravity、Claude Code、Codex、Cursor のローカル拡張を検出できます。`plugin.json` で Node.js ツール、`window.halfHarnessPlugin` を使った HTML パネルを登録できます。
- Windows のフォルダーの右クリックメニューに起動項目を追加できます。アプリ内更新ではインストーラーの起動前に SHA-256 を再確認します。

</details>

<a id="faq"></a>

## よくある質問とプライバシー

**モデルは自分で用意する必要がありますか？**

はい。ご自身の API、互換性のあるローカル推論サーバー、設定済みの CLI のいずれかを接続してください。外部サービスの利用料が発生する場合は、契約先に直接お支払いください。使用量画面の金額は概算です。

**すべてローカルで実行できますか？**

ローカル推論サーバーを利用できます。オフラインで動作するかは、モデル、CLI、MCP、プラグインの設定次第です。リモートサービスにはプロンプト、ファイルの内容、ツールの結果が送信されることがあります。

**会話や API キーはどこに保存されますか？**

既定の保存先は `%AppData%\Half Harness\` です。会話は `conversations/`、添付ファイルは `attachments/`、チェックポイントは `checkpoints/` に保存されます。`config-v3.json` のキーは Windows DPAPI での暗号化を優先します。暗号化が使えない場合や失敗した場合は平文で保存される可能性があるため、設定ファイルをそのまま共有しないでください。

**エージェントの操作を制限できますか？**

内蔵ツールには読み取り専用、承認制、自動実行、制限なしの 4 段階があります。まずは読み取り専用をお勧めします。外部 CLI やプラグインは独自のコードを実行できるため、配布元と権限を別途確認してください。

<a id="dev"></a>

## ソースからビルドする

開発には Windows x64、Node.js 24、Git を推奨します。インストーラーを使用する場合、Node.js を別途用意する必要はありません。

```powershell
git clone https://github.com/muyibuyiya/half-harness.git
Set-Location half-harness
npm.cmd ci
npm.cmd run dev
```

<details>
<summary>テスト、パッケージ作成、主要なソースファイル</summary>

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
npm.cmd run package
npm.cmd run package:installer
```

`package` でポータブル版を作成します。`package:installer` では .NET Framework 4.8 の C# コンパイラを使って WPF インストーラーも作成します。出力先は `release/` です。

**Linux・macOS 向けパッケージ：**
- Linux（`AppImage` / `.deb`）：`npm run package:linux` を実行するか、[GitHub Releases](https://github.com/muyibuyiya/half-harness/releases/latest) から x64 版を入手できます。
- macOS（Apple Silicon / Intel、ローカルワンクリックビルド・Gatekeeper 検疫なし）：`npm run package:mac`（`-- --install` で `/Applications` へコピー）。詳細は [クロスプラットフォームビルドガイド](./docs/building.md) を参照してください。

- [`src/`](./src) · [`shared/types.ts`](./shared/types.ts) — React の画面と共有型
- [`agent.ts`](./electron/core/agent.ts) · [`sessionManager.ts`](./electron/core/sessionManager.ts) — エージェントの実行ループ、バックグラウンドセッション、ペイン管理
- [`providers/`](./electron/core/providers) · [`tools.ts`](./electron/core/tools.ts) · [`policy.ts`](./electron/core/policy.ts) — モデル接続、ツール、承認ポリシー
- [`snapshots.ts`](./electron/core/snapshots.ts) · [`pluginRuntime.ts`](./electron/core/pluginRuntime.ts) — ワークスペースのチェックポイントとプラグイン実行環境

</details>

---

第三者の素材 · [MiSans](./public/fonts/MiSans-VF.ttf) の著作権は Xiaomi に帰属し、MiSans フォントライセンスが適用されます。[モデルのアイコン](./src/assets/brand-icons) は `@lobehub/icons` に由来します。

[Apache License 2.0](./LICENSE) · Copyright © 2026 sunset ([muyibuyiya](https://github.com/muyibuyiya))
