# Bob Shell Desktop — SDD開発仕様書 v1.1

- 文書種別: Software Design Document (SDD)
- 対象: Windows 11 向け Electron デスクトップアプリ
- 技術: Electron / React / TypeScript / Node.js 24 / SQLite
- AI エージェント: IBM Bob Shell（ユーザーが別途正規インストール）
- 想定利用者: 主に非プログラマー・一般業務担当者
- 状態: 実装ベースライン（Bob CLIの環境依存事項はM0で検証）
- 更新日: 2026-11-13

## 0. 実装エージェントへの必須指示

1. この仕様書を唯一の機能・受け入れ基準の基準とし、`AGENTS.md` に従う。
2. **UIは別途提供される確定UI参照画像に忠実に実装する**。画像がリポジトリ内に存在しない場合、独自デザインを確定版とみなさず、レイアウトの骨格とデザイントークンを先に実装して参照画像待ちの状態を明示する。
3. 既定表示は一般ユーザー向け。ターミナル、Git、コードエディタは「詳細モード」にのみ置く。
4. IBMのロゴ・商標画像はUIに含めない。製品表示名は暫定「Bob Shell Desktop」。IBM提供・公認製品であると誤認させない。
5. IBM Bob Shellそのものを模倣・再実装しない。CLIアダプタを介して外部実行する。
6. CLIが未導入または認証未設定でもUIを起動でき、セットアップ導線・診断・説明可能なエラーを出す。
7. 外部ツールやコードを安全だと決めつけない。自動実行・ファイル書き換えは最小権限の設計を守る。
8. この仕様書にない実装詳細は合理的な既定値で決定し、`docs/decisions/` にADRとして残す。根拠のないCLI機能を捏造しない。

## 1. 製品概要

### 1.1 目的
ユーザーが日常言語で「データを分析して」「報告書を作って」等の依頼を行い、Bob Shellの作業進捗を理解し、成果物を視覚的に確認し、修正依頼・保存・エクスポートできるWindows用GUIアプリを提供する。

### 1.2 初期範囲
- ホーム、チャット/新規依頼、プロジェクト、履歴、テンプレート管理、データ分析実行フォーム、分析結果、報告書プレビュー、処理進捗、設定。
- 初期標準テンプレートは「データ分析」「報告書作成」のみ。
- 標準以外のテンプレートはユーザーがGUIまたはJSONインポートで後から追加できる。
- テンプレートなしの自由入力を常時利用可能にする。
- 初期成果物はユーザー指定のローカルフォルダに生成する。GUIが認識可能な生成物を一覧に集約する。

### 1.3 初期範囲外
- 複数ユーザー認証、クラウド同期、オンラインテンプレート市場、共有ワークスペース、スケジュール自動実行。
- GUIによるBob実行中の個々のツール承認を保証すること。
- Bob Shellを同梱した再配布、IBMロゴ利用。
- 専用の高度なIDEの実装（Monaco/Git/Terminalは段階的拡張対象）。

## 2. 技術スタック

| 領域 | 採用技術 | 備考 |
|---|---|---|
| OS | Windows 11 x64 | 初期対象 |
| GUI | Electron（サポート中の安定版） | main/renderer/preloadを分離 |
| 言語 | TypeScript（strict） | UI・IPC・アダプタ共通型 |
| Node | Node.js 24（開発・ビルド） | Electron同梱Nodeの実行互換性は別途検証 |
| UI | React + Vite | Tailwind CSS、Lucide Icons |
| 状態管理 | Zustand等の小規模ストア | 永続状態と画面状態を分離 |
| 永続化 | SQLite | マイグレーション必須 |
| CLI起動 | `child_process.spawn` | 引数配列・shell:falseを原則 |
| バリデーション | Zod | IPC、JSON、イベント |
| 図表 | Recharts等 | 実データからのみ表示 |
| プレビュー | PDF.js等 | 信頼できないHTMLを分離 |
| テスト | Vitest + Playwright | Windows実環境E2E含む |
| 配布 | electron-builder | NSISインストーラー、未署名時の注意表示 |

## 3. UI/UX設計

### 3.1 基本思想
- 「何を作るか」「進んでいるか」「成果物は何か」に集中した一般ユーザー向け操作系。
- 標準の左サイドバー: ホーム / 新しい依頼 / プロジェクト / 履歴 / テンプレート / 設定。
- 横幅の広いデスクトップ向けメイン領域、自然言語入力カード、右側の成果物または実行ログペイン。
- 依頼の実行は**依頼内容確認 → 実行 → 結果確認**の流れで統一。
- 進捗パーセンテージをBobが提供しないときは「実行中」「完了した手順N件」等、観測可能な情報だけを表示する。
- エラーは平易な日本語で説明し、「再試行」「設定を確認」「詳細ログを見る」を提供。

### 3.2 デザイントークン（参照画像優先）
- ベース: 白・非常に薄いラベンダー。
- 主要アクセント: 紫系（例: `#6943D5`）、補助背景: `#F3F0FF`。
- 文字: ほぼ黒のネイビー（例: `#17152B`）、補足: グレー。
- カード角丸: 12〜16px、ボタン角丸: 10〜12px。
- 控えめな境界線とシャドウ、Lucide風のシンプルなアイコン。
- 日本語テキストを優先、ファイル名や技術語は英語を保持。
- マスコットは参照画像に従う。アプリ独自に権利処理された資産を利用し、IBM商標や公式キャラクターと混同させない。
- 1280×800を最低設計解像度として、横幅不足で右ペインを折りたたむ。
- キーボード操作、フォーカス表示、スクリーンリーダー用ラベル、ズーム対応。

### 3.3 画面ID一覧・画像対応
| ID | 画面 | 目的 | 参照画像（推奨ファイル名） |
|---|---|---|---|
| SCR-01 | ホーム | 新規依頼、標準テンプレート、最近のプロジェクト | `ui/01-home.png` |
| SCR-02 | 新しい依頼・チャット | 自然言語入力、添付、Bob応答、成果物 | `ui/02-chat.png` |
| SCR-03 | プロジェクト一覧 | 一覧、検索、状態、追加・削除 | `ui/03-projects.png` |
| SCR-04 | データ分析実行 | ファイル・依頼内容・出力形式 | `ui/04-analysis-input.png` |
| SCR-05 | 分析結果 | サマリー・グラフ・レポート・ファイル | `ui/05-analysis-result.png` |
| SCR-06 | 報告書プレビュー | ページ表示、編集依頼、保存 | `ui/06-report-preview.png` |
| SCR-07 | テンプレート管理 | 標準2件、追加・編集・入出力 | `ui/07-template-management.png` |
| SCR-08 | 設定/Bob Shell連携 | CLIパス、認証、接続診断 | `ui/08-settings.png` |
| SCR-09 | 処理進捗・ログ | 状態、イベント、キャンセル | `ui/09-progress.png` |

参照画像は別途ユーザーから提供されるアセット。現状画像が未配置でもコード実装を進められるよう画面IDで紐付ける。画像の「数値・パス・バージョン」はモック値とし、機能仕様として扱わない。

### 3.4 画面別要件

**SCR-01 ホーム**: データ分析・報告書作成の2カードのみ、自由入力、ファイル添付、最近のプロジェクト、接続状態。汎用アプリ生成等のテンプレートカードは置かない。

**SCR-02 チャット**: メッセージ履歴、ドラッグ&ドロップ添付、依頼確認、ストリーム表示、作業ステップ、エラー、成果物、再依頼。Ask/Plan/Agentは一般表示では相談/計画/実行にする。

**SCR-03 プロジェクト**: 検索/並び替え/状態フィルタ、新規作成、フォルダを開く、名前変更、複製（推奨）、登録解除。登録解除時はファイルを削除しない。

**SCR-04 データ分析**: CSV/XLSX選択、自然言語分析指示、希望する成果物（Excel/PDF/PNG）、確認画面、開始。ファイル内容はBobによる読み取り前にユーザーへ対象を明示。

**SCR-05 分析結果**: 指標カード、グラフ、説明文、実ファイル一覧、各成果物のプレビュー/エクスポート。見本数値を実データのように表示しない。

**SCR-06 報告書プレビュー**: PDFを内蔵表示、WordはPDF化プレビュー等の変換機構が導入済みの場合のみ対応。ページ移動、ズーム、ファイル保存、修正依頼。Word/PDF変換失敗時はファイルを開く等へフォールバック。

**SCR-07 テンプレート管理**: 標準2件（標準は削除不可/無効化可能）、ユーザー定義の作成/編集/複製/削除、有効無効切替、JSON入出力、入力フォームプレビュー。ユーザー定義テンプレートがゼロでも標準2件は表示。

**SCR-08 設定**: Bob実行パス検出・手動参照、CLIバージョン、`BOB_API_KEY`安全保存、接続診断、ワークスペース保存先、言語/テーマ、上限、詳細ログ・診断出力。GUIの認証表示は診断実施結果と未検証を区別。

**SCR-09 進捗**: 実行ステップの観測状態、Bob NDJSONからのイベント、経過時間、キャンセル、エラー回復、ログ・成果物への移動。割合と残り時間は推定を明示するか非表示。

## 4. 機能要件（FR）

### FR-CORE 基本操作
- FR-CORE-01: 初回起動ウィザードでBob検出・APIキー案内・作業フォルダ設定。
- FR-CORE-02: Bob未設定でもUIは起動し、設定またはデモ空状態を表示。
- FR-CORE-03: 日本語を既定言語とし英語切替を可能にする。
- FR-CORE-04: テーマはライトを既定とし、ダークを任意選択。
- FR-CORE-05: 保存先フォルダの明示とExplorer起動。

### FR-CHAT Bobとの対話
- FR-CHAT-01: 添付ファイルと自然言語プロンプトの送信。
- FR-CHAT-02: Ask / Plan / Agentモードの選択（利用者表示は相談/計画/実行）。
- FR-CHAT-03: 非対話実行による応答・ツールイベントの逐次表示。
- FR-CHAT-04: BobタスクIDを紐付け、既存セッションへ追加指示で再開。
- FR-CHAT-05: 実行前に対象ワークスペース、指示、添付、モード、実行権限を表示。
- FR-CHAT-06: キャンセルはプロセス停止として取り扱い、強制終了時の状態はunknown/interruptedとして記録し再診断する。
- FR-CHAT-07: メッセージと作業結果の履歴表示・検索。

### FR-PROJ プロジェクト
- FR-PROJ-01: 新規ディレクトリ作成、既存ディレクトリ登録、プロジェクト名称設定。
- FR-PROJ-02: プロジェクト毎の作業パス、会話、成果物、実行履歴の管理。
- FR-PROJ-03: プロジェクト登録解除はファイルの物理削除と分離する。
- FR-PROJ-04: 別プロジェクトに同じBob task IDを誤結合しない。
- FR-PROJ-05: 同一ワークスペースの書込Agent実行は同時1件を既定とし、並列開始をブロック。

### FR-TPL テンプレート（初期から拡張可能）
- FR-TPL-01: 出荷時のテンプレートは `data-analysis` / `report-creation` の2つのみ。
- FR-TPL-02: ユーザー定義テンプレートの新規作成・編集・複製・削除。
- FR-TPL-03: 標準の削除不可。標準の無効化・複製・使用は可。
- FR-TPL-04: 有効無効、カテゴリ、名称、説明、アイコン、入力定義、出力形式の設定。
- FR-TPL-05: JSONスキーマとバージョンによるインポート・エクスポート。
- FR-TPL-06: 添付ファイル、単一行、複数行、選択、チェックボックスの入力をスキーマ駆動生成。
- FR-TPL-07: 入力の必須・型・ファイル拡張子・ファイルサイズの検証。
- FR-TPL-08: 変数埋め込みの安全化（データをコマンド引数に直結せず、テンプレート内容を作業指示として構成）。
- FR-TPL-09: テンプレートなしの自由チャットは常に使用できる。
- FR-TPL-10: 不正JSON、未知フィールド、重複ID、互換性のないスキーマは理由を示して拒否。
- FR-TPL-11: ユーザーテンプレートはアプリ更新時に維持される。

### FR-ANALYSIS データ分析
- FR-ANALYSIS-01: CSV/XLSXを主な入力とする。
- FR-ANALYSIS-02: 入力の内容（分析条件）を日本語で指定。
- FR-ANALYSIS-03: 分析に必要な依存ツールが不足する場合、導入案内または制約を示す。
- FR-ANALYSIS-04: CSV集計、グラフ、PDFレポート、Excel集計結果の生成を作業としてBobに指示する。
- FR-ANALYSIS-05: 結果ビューに生成済みファイルのみ掲載、存在・更新時刻等を確認。
- FR-ANALYSIS-06: グラフや指標の算出元を明らかにし、架空数値を生成しない。

### FR-REPORT 報告書作成
- FR-REPORT-01: 会議メモ、テキスト、Markdown、DOCX、PDF等を添付可能（読み込み可能かは実行環境による）。
- FR-REPORT-02: 目的、対象読者、文体、出力形式、タイトルを任意設定。
- FR-REPORT-03: DOCX/PDFを期待成果物として指定できる（環境に必要ツールがあることを確認）。
- FR-REPORT-04: プレビュー、修正指示、再生成、保存、Explorerで開く。
- FR-REPORT-05: プレビュー失敗時も生成済みファイルのダウンロード・外部アプリ起動を保持。

### FR-RESULT 成果物
- FR-RESULT-01: プロジェクトに紐付いた成果物ファイル一覧。
- FR-RESULT-02: ファイルの存在・実パス・MIME/拡張子・サイズ・作成/更新日時を表示。
- FR-RESULT-03: 許可された保存先へのコピーと個別保存、成果物単位のZIPエクスポート。
- FR-RESULT-04: Markdown/PDF/PNG等の安全なプレビュー。HTML/JSの実行を既定で無効。
- FR-RESULT-05: 同名ファイルの上書き前に確認。

### FR-ADV 詳細モード（一般向け既定画面には出さない）
- FR-ADV-01: 設定で詳細モードを有効化。
- FR-ADV-02: 詳細ログ/コマンド実行情報の表示。
- FR-ADV-03: ファイルツリー、Git差分、Monacoエディタ、ターミナルは後続マイルストーンで実装可能な拡張ポイントとして設計。

## 5. Bob Shell Adapter 仕様

### 5.1 現行公式情報（2026-11時点で参照）
公式参照: https://bob.ibm.com/docs/shell/getting-started/start-bobshell-non-interactive
- `bob run --format stream-json --mode agent --workspace <path> "..."` で非対話実行。
- `BOB_API_KEY` が必要。`bob chat` の対話SSOとは独立。
- `bob run --resume <task-id> "..."` でタスク再開。
- `bob --list-tasks` は非TTYでNDJSON行を返す。
- `stream-json` のイベント種別: `message` / `tool_use` / `tool_result` / `error` / `result`。
- 非対話モードはツールが事前承認される。GUIによる個別承認ダイアログで権限制御できると主張しない。
- `--max-cost` の単位は Bobcoins とされる。アプリ内でUSD等へ勝手に換算しない。
- `--max-turns`, `--disable-tool-groups`, `--command-security` 等は環境で検証して利用。

### 5.2 インターフェース
```ts
interface BobAdapter {
  detect(): Promise<{found:boolean; path?:string; version?:string}>;
  diagnose(): Promise<{ok:boolean; errors:string[]; capabilities:string[]}>;
  listTasks(workspace:string): Promise<BobTask[]>;
  execute(req: BobRequest, onEvent:(event:BobEvent)=>void): Promise<BobRunResult>;
  cancel(runId:string): Promise<void>;
}

type BobRequest = {
  projectId: string;
  workspace: string;
  prompt: string;
  mode: 'ask'|'plan'|'agent';
  resumeTaskId?: string;
  maxTurns?: number;
  maxCostBobcoins?: number;
};
```

### 5.3 プロセス実行
- `bob` または正規検出した実行ファイルを引数配列で起動。Windowsの`.cmd`等が必要な環境は検出・検証して専用処理を適用、ユーザー入力をシェルへ連結しない。
- stdoutを行バッファで逐次処理。分割チャンク、複数行、CRLF、UTF-8、壊れたJSONを処理。
- stderrは構造化イベントとは分けて診断ログへ（秘密情報除去）。
- タイムアウト、プロセス異常、ユーザー中断、`result.status`, exitCodeを組み合わせて状態確定。
- BobタスクIDは結果またはタスク一覧で確認できた場合にだけ確定。
- プロンプトと添付のファイルはワークスペース内で参照できるよう必要なら安全にステージングし、元ファイルを変更しない。
- UI画面は生NDJSONに依存せず `BobEvent` に正規化する。

### 5.4 正規化イベント例
`run.started`, `message.delta`, `message.complete`, `tool.started`, `tool.completed`, `tool.failed`, `run.warning`, `run.completed`, `run.failed`, `run.cancelled`。NDJSONの `message` がデルタか完全メッセージかは現物検証で判断し、重複表示を防ぐ。

### 5.5 制約とエラー
認証未設定、ライセンス未受諾、CLI未導入、実行制限超過、ネットワーク障害、ワークスペースアクセス拒否、JSON解析エラー、ユーザー中断、成果物生成失敗を区別する。ライセンスの自動同意・`--trust` の無条件付与を行わない。

## 6. テンプレート仕様

### 6.1 JSONスキーマ v1（例）
```json
{
  "schemaVersion": 1,
  "id": "data-analysis",
  "name": "データ分析",
  "description": "CSV・Excelから集計と分析レポートを作成",
  "category": "analysis",
  "icon": "chart-column",
  "enabled": true,
  "mode": "agent",
  "inputs": [
    {"key":"dataFile","label":"分析対象ファイル","type":"file","accept":[".csv",".xlsx"],"required":true},
    {"key":"instruction","label":"分析したい内容","type":"textarea","required":true}
  ],
  "promptTemplate": "入力された {{dataFile}} を、次の目的で分析してください: {{instruction}}。",
  "outputs": ["xlsx", "pdf", "png"]
}
```
- `{{...}}` の対象は定義済み入力キーのみ。未定義変数は拒否。
- `promptTemplate` は自然言語プロンプトであり、OSコマンド・コード断片として直接実行しない。
- インポートはサイズ上限、スキーマ、文字長、許可アイコンID、出力形式、重複IDを検証。JSONにJavaScriptや任意の実行可能式を認めない。
- 標準テンプレートはアプリ資産として読込、個人設定の有効状態のみ保存。
- ユーザー定義は `%APPDATA%/BobShellDesktop/templates/` または `app.getPath('userData')/templates` に格納。
- 標準テンプレートの入力は、分析ファイルと分析内容、報告書の資料添付と作成指示を中心にシンプルにする。

### 6.2 実行時フロー
テンプレート選択 → 動的フォーム → 入力検証 → 確認画面 → Bob実行 → 実ファイルの成果物確認 → プレビュー/保存。

## 7. データ設計（SQLite）

### 7.1 テーブル
- `projects(id PK, name, root_path UNIQUE, created_at, updated_at, archived_at)`
- `sessions(id PK, project_id FK, bob_task_id NULL, title, mode, status, created_at, updated_at)`
- `messages(id PK, session_id FK, role, content, created_at)`
- `runs(id PK, session_id FK, pid NULL, mode, status, started_at, ended_at, exit_code NULL, cost_bobcoins NULL)`
- `run_events(id PK, run_id FK, seq, type, payload_json, created_at, UNIQUE(run_id,seq))`
- `artifacts(id PK, project_id FK, run_id FK NULL, absolute_path, mime, size_bytes, created_at)`
- `user_templates(id PK, schema_version, json, enabled, updated_at)`
- `app_settings(key PK, value_json)`（秘密情報を含めない）
- `schema_migrations(version PK, applied_at)`

### 7.2 永続化方針
- 保存先は `app.getPath('userData')`。
- APIキーはOS保護ストア（例: Electron safeStorageの利用可否を検証）へ分離保存、SQLiteに平文保存しない。
- タスク履歴をBob側NDJSON一覧と照合、未同期・削除済みタスクを検出。
- 保存するイベントはログからキー、認証ヘッダー、シークレットを除去。機密入力全体の保存最小化オプションを設ける。

## 8. IPC契約

`window.bobDesktop` の許可されたメソッドのみをcontextBridge経由で公開する。

| Namespace | Methods |
|---|---|
| `system` | `getStatus`, `getVersion`, `getSettings`, `updateSettings`, `testConnection` |
| `projects` | `list`, `create`, `registerFolder`, `rename`, `unregister`, `openFolder` |
| `sessions` | `list`, `get`, `create`, `resume` |
| `runs` | `start`, `cancel`, `subscribeEvents` |
| `templates` | `list`, `create`, `update`, `duplicate`, `remove`, `setEnabled`, `importJson`, `exportJson` |
| `artifacts` | `list`, `preview`, `saveAs`, `revealInExplorer`, `exportZip` |

- すべてのIPCペイロードをZodで検証。
- senderとウィンドウIDを確認。任意イベント名・任意シェルコマンド・無制限ファイルパスをRendererから渡させない。
- ファイルアクセスはプロジェクトまたはユーザーが明示的に選択したパスに限定し、正規化後のディレクトリトラバーサルを拒否。
- subscriptionはunsubscribeを返し、画面破棄時に解除。

## 9. セキュリティ

- Electron: `contextIsolation:true`, `nodeIntegration:false`, `sandbox:true`、限定IPC、厳格CSP、外部URL制限、リモートコンテンツ分離。
- アプリのHTMLをNode権限で描画しない。ユーザーファイルのHTMLプレビューはスクリプト無効、別のサンドボックス閲覧領域。
- プロンプト注入の可能性を考慮し、添付ファイルの指示文はユーザーの直接指示として扱わない。Bob側Agentの実行は実際のユーザー権限で行われるため、完全な封じ込めを保証しない。
- Bobの非対話ツールは自動承認されるため、「実行前確認」はツール単位の安全承認に代わらないことをUIで明確にする。
- ワークスペースの権限、バックアップ、Git初期化（選択可能）、実行上限、危険な操作への警告を設計。
- `.env` は開発用の非秘密な初期設定に限定し、キー本体はソース・配布物・ログに含めない。
- 参照: https://www.electronjs.org/docs/latest/tutorial/security/

## 10. 非機能要件

| ID | 要求 | 検証 |
|---|---|---|
| NFR-01 | Windows 11 x64で起動 | 実機E2E |
| NFR-02 | UI表示とIPCで致命的なブロックを起こさない | 大量ログ負荷試験 |
| NFR-03 | アプリ終了・クラッシュ後の履歴復元 | 再起動テスト |
| NFR-04 | Bob未インストールでもセットアップへ遷移 | 未導入環境テスト |
| NFR-05 | 正しいファイルアクセス境界 | IPC侵入テスト |
| NFR-06 | 秘密情報を平文保存/表示しない | ログ・DB検査 |
| NFR-07 | 大きいNDJSON出力でもUIフリーズしない | ストリーム試験 |
| NFR-08 | 日本語を既定、英語切替 | i18nテスト |
| NFR-09 | 設定とテンプレートが更新で残る | アップデートテスト |
| NFR-10 | 障害時に詳細診断と一般向け説明を区別 | エラーシナリオ |

## 11. テスト戦略・受け入れ条件

### 11.1 単体試験
- テンプレートスキーマと変数展開、Bob NDJSONパーサ（分割行/複数行/壊れたJSON）、ファイルパス検証、実行状態遷移、ログマスキング。

### 11.2 結合試験
- `FakeBobAdapter` を使い、認証なしで全画面と実行状態をテストできる。
- Windows実環境Bob Shellで `detect`, `run`, `listTasks`, `resume`, `cancel` の挙動を確認。
- SQLiteマイグレーションとデータ復旧を検証。

### 11.3 E2E主要シナリオ
1. Bob未導入で起動 → セットアップへ案内され、異常終了しない。
2. CLIパスを設定 → バージョン表示 → 資格情報設定 → 診断実施。
3. 「データ分析」テンプレートを選択 → ファイル選択 → 指示入力 → 確認 → 実行 → 成果物表示。
4. 「報告書作成」テンプレート → 資料添付 → 実行 → PDFプレビュー → 保存。
5. テンプレートの新規作成 → 動的フォーム生成 → 保存 → 再起動後も保持。
6. JSONエクスポート → インポート → 同一機能の確認。
7. 標準テンプレートを無効化 → 表示から除外 → 再有効化。
8. 新規プロジェクト → Bob実行 → 再起動 → 履歴表示 → 続きの依頼。
9. Bob実行中にキャンセル → 正しい状態と復旧案内。
10. 秘密情報を含む診断ログが保存・表示されない。
11. UI参照画像との外観チェック（主な配置、間隔、配色、状態、文言）。
12. 同一プロジェクトへ同時Agent実行を試みても競合を防ぐ。

## 12. ディレクトリ構造

```text
bob-shell-desktop/
├─ README.md
├─ AGENTS.md
├─ package.json
├─ electron-builder.yml
├─ docs/
│  ├─ SDD_Bob_Shell_Desktop_v1.1.md
│  ├─ decisions/
│  ├─ test-plan.md
│  └─ ui-reference.md
├─ ui/                  # 確定参照画像。別途ユーザーが配置
├─ src/
│  ├─ main/
│  │  ├─ app.ts
│  │  ├─ ipc/
│  │  ├─ bob/
│  │  ├─ projects/
│  │  ├─ templates/
│  │  ├─ artifacts/
│  │  ├─ database/
│  │  └─ security/
│  ├─ preload/
│  ├─ renderer/
│  │  ├─ app/
│  │  ├─ screens/
│  │  ├─ components/
│  │  ├─ features/
│  │  └─ styles/
│  └─ shared/
│     ├─ types/
│     └─ schemas/
├─ assets/
│  └─ templates/builtin/
├─ tests/
│  ├─ unit/
│  ├─ integration/
│  └─ e2e/
└─ scripts/
```

## 13. マイルストーン / 実装順序

- **M0 互換性スパイク**: CLI検出・認証/タスク/ストリーム/キャンセルをWindows実機で検証。`docs/decisions/bob-cli-compatibility.md` に結果を記録。
- **M1 アプリ基盤**: Electron基本構成、型付きIPC、SQLite、設定、共通UI、ナビゲーション、FakeBobAdapter。
- **M2 Bob統合**: 実CLI Adapter、プロジェクト、セッション、依頼・履歴・進捗。
- **M3 テンプレート**: 2標準テンプレート、ユーザー追加・編集・複製・無効化・JSON入出力、動的フォーム。
- **M4 成果物**: データ分析・報告書フロー、プレビュー、保存、エクスポート。
- **M5 ハードニング**: E2E、診断、ログマスキング、UI参照画像比較、Windows NSISパッケージ。
- **M6 後続拡張**: IDE/ターミナル/Git、外部連携、スケジュール処理（本版の初期完成条件外）。

各マイルストーンで `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` を実行し、結果を記録する。E2EはWindows GUI環境が必要なら実行不可の理由と手順を残す。

## 14. 実装完了定義

- 全初期画面が相互遷移し、標準テンプレート2種が実データ/実ファイルで動作する。
- ユーザーテンプレートの追加・編集・複製・無効化・入出力が再起動後も保持される。
- 自由入力のチャットはテンプレートを使わず動作する。
- Bob側CLIが未設定のときは説明可能な失敗状態になる。
- 生成物は実体が存在する場合のみダウンロード・プレビュー可能。
- Windows用のインストーラーを生成できる（署名・公開配布のライセンス条件は別途確認）。
- 認証キー漏洩、任意IPC実行、未検証パスアクセスなどの重大な問題がない。
- 参照画像と統一したUIが実装されている。

## 15. 外部依存 / 検証事項

1. IBM Bob Shellの利用権・APIキーの契約、二次配布条件、製品名称・商標の扱い。
2. Bob実行ファイルの実際のWindowsパス、`.exe`/`.cmd`/ラッパー起動形式。
3. 接続診断の実用方式（簡易プロンプトによる実API呼び出しはコストと権限に注意）。
4. NDJSONイベントの完全性、タスク再開時の履歴反映、キャンセル後の状態。
5. DOCX/PDF/XLSX/PNG生成に必要な依存ツールとユーザー環境差。
6. 実画面参照画像はリポジトリへ配置して初めてピクセル単位の詳細比較が可能。

## 16. 参考資料
- IBM Bob Shell非対話実行: https://bob.ibm.com/docs/shell/getting-started/start-bobshell-non-interactive
- Electron Security: https://www.electronjs.org/docs/latest/tutorial/security/
- Electron Context Isolation: https://www.electronjs.org/docs/latest/tutorial/context-isolation

