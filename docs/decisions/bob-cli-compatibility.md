# Bob Shell CLI互換性

- Windows開発機のBob Shellは2.1.0（8afc0007b）。npmのWindowsランチャーはNodeで `@ibm/bob/dist/bob.js` を起動する。アプリでは確認済みパッケージ構造を解決するか、ユーザーが選択したネイティブ実行ファイルを利用する。
- 実機で `--version` と `run --help` を確認した。環境変数を子プロセスから外した `run --format stream-json` はキー未設定を報告した。非TTYの `--list-tasks` はこの環境でデータベースを開けなかった。
- 公式資料に標準入力、非TTYのタスク一覧、タスクIDによる再開、イベントのフィールドが記載されている。認証成功、実イベント、タスク再開、Windowsでの子孫プロセスの終了は実機で再検証する。
- 非対話実行ではツールが事前承認される。ライセンス同意とフォルダの信頼設定は利用者がBob側で行う。

[IBM Bob Shell 非対話実行](https://bob.ibm.com/docs/shell/getting-started/start-bobshell-non-interactive)
