# Stream Deck バックアップの実装

この記録は、「musicのNASバックアップ」を固定で起動する v1.0.0.0 の実装と検証を対象とする。キーごとに登録ジョブを選ぶ設計は [spec.md](../spec.md) を参照する。

- 2026-12-08、[spec.md](../spec.md) に基づき、`feat/streamdeck-nas-backup` で実装した。作業開始時の作業ツリーはクリーンだった。
- TypeScript のプラグインで、各状態のSVG表示、進捗率と経過時間の切り替え、成功表示の5秒後の復帰を実装した。
- C# のヘルパーで、登録済み FastCopy ジョブの起動、Windows ユーザー単位の排他制御、終了コードの判定、実行中断の復旧、状態と実行結果の保存を実装した。
- [設定例](../config.example.json)、[セットアップとビルド手順](../README.md)、ローカル設定と成果物を対象にした `.gitignore` のルールを追加した。状態表示はSVGを使い、Stream Deck の設定画面で必須になるPNGだけをビルド時にSVGから生成する。[Elgatoのプラグインアイコン仕様](https://docs.elgato.com/streamdeck/sdk/references/manifest/#icon)

## 検証結果

| 確認項目 | 結果 |
| --- | --- |
| `npm test` | 4件成功。進捗率と経過時間、二重押下、成功後の復帰、失敗後の再実行を確認した。 |
| `npm run test:helper` | 成功。模擬 `fcp.exe` で進捗の取得・無効化・再取得、設定不備、非ゼロ終了、二重起動防止、ヘルパー異常終了時の復旧を確認した。 |
| `npm run build` と `npm run test:plugin` | 成功。模擬 Stream Deck ホストと接続し、複数キーでの連打防止、実行中の表示の復元、進捗の切り替え、成功後の復帰を確認した。 |
| FastCopy 5.12.0 | 展開版とローカルの検証用フォルダーで、登録ジョブによるコピーと終了コード `0`、存在しないジョブの非ゼロ終了を確認した。標準出力からは進捗率を取得できず、既定では経過時間を表示する。 |
| Elgato CLI | マニフェストの検証と `artifacts/com.musicnas.backup.streamDeckPlugin` の作成に成功した。パッケージにヘルパー、状態別SVG、256 px と512 px の設定画面用PNGが含まれることを確認した。 |
| Git 除外 | `git check-ignore` でローカル設定、ログ、資格情報ファイル、ビルド出力の除外を確認した。 |

Stream Deck 実機と実運用の NAS は導入時の確認対象とした。ローカルの検証ではテスト用ファイルを使用した。
