# Bob Shell Desktop v1 実装計画

対象は Windows 11 x64。SDD §11 のシナリオ番号を以下の検証欄で使用する。

## 要件と構成

- 一般ユーザーの導線はホーム → 自由入力またはテンプレート → 対象・権限の確認 → 実行 → 結果・保存。初期標準はデータ分析と報告書作成の2件。追加分は管理画面で作成・編集・複製・無効化・削除・JSON入出力でき、同じスキーマでフォームを生成する。
- 参照画像9枚の白とラベンダー、紫の主操作、左ナビ、余白、カード、表示順を使用する。画像の説明見出しと枠外はアプリに含めない。進捗率・売上・接続成功などは観測値がある場合のみ表示する。マスコットの利用権は未確認。
- Node.js 24、Electron 45系、React、Vite、strict TypeScript、Tailwind CSS、Lucide、Zod、Vitest、Playwright、electron-builder/NSISを使用する。画面の一時状態はReactで管理。SQLiteはElectron同梱Nodeの `node:sqlite` を起動テストで確認し、追加のネイティブビルド依存を避ける。グラフはRecharts、PDFはPDF.jsを候補とする。
- `src/main/` はCLI、SQLite、設定、プロジェクト、テンプレート、成果物とファイル選択を所有する。`src/preload/` は限定IPC、`src/renderer/` は画面・共通部品・デザイントークン、`src/shared/` は型とZodスキーマを置く。`assets/templates/builtin/` に標準JSON、`tests/{unit,integration,e2e}/` に自動試験、`scripts/` に診断手順の実行ツールを置く。
- データはuserData配下。秘密はElectron safeStorageで暗号化し、SQLiteと診断出力から除外する。ファイルはユーザー選択と正規化済みプロジェクトパスに限定する。MainでIPC送信元と入力を検証する。

## マイルストーン

| 段階 | 実装順序 | 受け入れ検証・主なリスク |
|---|---|---|
| M0 | CLIヘルプと公式資料を照合し、Windows起動形式、認証なし実行、非TTYタスク一覧、NDJSON・再開・中断を確認する。結果をADRへ記録 | 実機検出と未認証エラー。分割・破損NDJSONと中断を模擬。キーがなければ認証成功経路は未検証として追跡 |
| M1 | Electron、サンドボックス付きPreload、型付きIPC、SQLiteマイグレーション、設定と初回起動、共通UI、FakeBobAdapter | SDD #1–2、#11の基盤。Windows起動、設定の再起動保持、キー暗号化、許可外IPC拒否。Electron同梱SQLiteを確認 |
| M2 | プロジェクト作成・登録と履歴、依頼確認、実CLI・タスク再開、進捗、キャンセル | #8–9、#12。異なるプロジェクト間のID分離、正規パスによる競合防止、終了状態復旧、Bob未導入時の案内 |
| M3 | 標準2件、動的フォーム、管理CRUD・複製、バージョン付きJSON入出力 | #5–7。必須・型・拡張子・容量、未知フィールド・重複ID拒否、再起動と更新後の保持 |
| M4 | 分析・報告書、生成物検出と結果画面、PDF・画像・Markdown、保存・ZIP・Explorer・再依頼 | #3–4。CSV/XLSXと資料を使う。生成物の実在・アクセス境界・上書き確認、Word変換なしの代替動線、グラフと指標の出所 |
| M5 | 結合・Windows E2E、参照9画面との比較、負荷・復旧・秘密漏洩検査、NSIS x64 | #1–12とSDD §10。未署名と配布条件をREADMEに明記。実Bobの成功・再開・中断を資格情報があるWindows環境で再検証 |
| M6 | IDE・Git等の後続拡張 | 初期リリース範囲外 |

各段階で `npm run lint`、`npm run typecheck`、`npm test`、`npm run build` を実行し、E2EはFakeと実CLIの結果を記録する。

## 参照画面と実装順

| ID | 実ファイル | 主な段階 |
|---|---|---|
| SCR-01 | `01_home.png` | M1–M3 |
| SCR-02 | `02_chat_execution.png` | M1–M2 |
| SCR-03 | `03_projects.png` | M1–M2 |
| SCR-04 | `04_data_analysis_template.png` | M3–M4 |
| SCR-05 | `05_analysis_results.png` | M4 |
| SCR-06 | `06_report_preview.png` | M4 |
| SCR-07 | `07_template_management.png` | M1・M3 |
| SCR-08 | `08_settings.png` | M1–M2 |
| SCR-09 | `09_progress_logs.png` | M2 |

履歴は参照の左ナビとプロジェクト一覧の部品を使用する。初回セットアップは設定画面の配置を使用する。

M0では開発機でBob Shell 2.1.0とnpmランチャーを確認した。Windowsでの実行形式と認証なしの診断結果は [CLI互換性記録](decisions/bob-cli-compatibility.md) に残す。依頼本文は公式に対応する標準入力を使用する。設定画面は参照の設定専用ナビ、進捗画面は手順とログの2ペイン、結果画面はタブとプレビュー領域を採用する。

## 検証記録

- M4: 実行前後の作業フォルダ比較による成果物検出、結果タブ、PDFのページ切替・ズーム、画像・Markdownのプレビュー、個別保存、ZIP、Explorer、修正依頼を実装。PDF.jsとfflateを追加。分析結果は生成済み画像と、UTF-8のCSVから算出した行数・列数・数値列の平均・最小・最大・件数を表示。Windowsで集計元の表示と実測値、テストPDFの描画・同一内容の保存・ZIP生成を確認。lint、型検査、テスト11件、ビルド、Windowsスモークテストを通過。Wordは外部アプリで開く方式。認証済み実CLIからの成果物生成と参照画像との最終照合は未検証。

- M3: 標準2件、ユーザーテンプレートの作成・編集・複製・削除・有効切替、JSON入出力、5種類の入力を使ったフォーム生成とプレビューを実装。Windowsで報告書フォームから確認画面への遷移、JSONのファイル往復、無効化のホーム反映を確認。結合テストでSQLiteを閉じて再度開いた後の保持、重複ID・未知フィールド・未定義変数の拒否を確認。lint、型検査、テスト8件、ビルド、Windowsスモークテストを通過。

- M0: `npm run diagnose` でBob Shell 2.1.0、ストリーム・再開オプション、認証なしエラーを確認。タスク一覧は終了コード1。NDJSONの分割・破損・上限は単体テストで確認。
- M1: lint、型検査、4件の単体・結合テスト、ビルドを通過。Windows Electron 45.3.2で初回セットアップからホームへの遷移、標準2カード、IPC入力検証、テスト用キーの暗号化保存を確認。全画面の外観照合は未完了。
- M2: プロジェクト管理、添付・実行前確認、CLIへの標準入力、SQLite履歴と検索、タスクIDによる再開、中断、進捗・ログ画面を実装。進捗は観測イベントと処理時間を表示し、UIは700ms間隔で取得する。Windowsで添付の選択、キー未設定時の失敗、履歴からのログ表示を確認。Fakeと結合テストで同時実行防止・再開・中断・キー除去、添付のコピーと元ファイルの保持を確認。lint、型検査、単体・結合テスト6件、ビルド、Windowsスモークテストを通過。認証済み実CLIの完了・再開・タスク一覧照合・子孫プロセス停止は実機検証待ち。
- M1のスタイルは共有CSS変数で実装。Tailwind導入は未実施。Electron同梱SQLiteをスモークテストで確認。マスコットは権利確認済み資産が未提供のため省略。

[IBM Bob Shell 非対話実行](https://bob.ibm.com/docs/shell/getting-started/start-bobshell-non-interactive) · [Electron セキュリティ](https://www.electronjs.org/docs/latest/tutorial/security/) · [Electron 安定版](https://releases.electronjs.org/)
