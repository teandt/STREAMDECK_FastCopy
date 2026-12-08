# Stream Deck FastCopy ジョブ実行

Stream Deck のキーから、同じ Windows ユーザーの FastCopy に登録したジョブを実行するプラグインです。

## キーごとのジョブ選択

同じアクションを複数のキーに配置し、キー設定で実行する登録ジョブを選べます。たとえば音楽用のキーに「musicのNASバックアップ」、写真用のキーに「写真のコピー」を割り当てられます。同じ登録ジョブを複数のキーに割り当てると進捗と結果を共有し、二重起動を防ぎます。

## セットアップ

### 利用環境

- Windows x64、Stream Deck 7.1 以降、.NET 10 ランタイム
- `fcp.exe` を含む FastCopy と、実行したい登録ジョブ

### インストールと設定

1. FastCopy で登録ジョブのコピー元、コピー先、削除を伴うモードの有無、終了時処理を確認します。このプラグインは `/no_ui` を使うため、実行時の確認ダイアログは省略されます。
2. [設定例](config.example.json) を `%LOCALAPPDATA%\MusicNasBackup\config.json` にコピーし、`fcpPath` を FastCopy の `fcp.exe` の絶対パスに置き換えます。`jobs` の各項目に、FastCopy に登録済みの `jobName` と、キーに表示する `label` を設定します。ネットワーク共有には Stream Deck を実行する Windows ユーザーの資格情報でアクセスします。
3. v1.1.0.0 の `com.musicnas.backup.streamDeckPlugin` を開いてインストールします。ソースから作成する場合は下記のビルド手順を使用します。
4. Stream Deck のアクション一覧から「FastCopy ジョブ実行」をキーに配置し、キーの設定画面で対象のジョブを選択します。設定ファイルを変更した後は「再読み込み」で一覧を更新できます。プラグインが状態を表示できるよう、キーの画像とタイトルは既定の設定にします。

実行後の失敗は、`%LOCALAPPDATA%\MusicNasBackup\jobs\` 内のジョブごとの `run-log.jsonl` で `jobId`、失敗区分、終了コードを確認できます。詳細は FastCopy のローカルログに記録されます。

### v1.0.0.0 からの移行

旧版の実行が完了してから更新します。既存の `config.json` は `fcpPath` を維持し、`jobs` を追加します。旧版で `progressPattern` を設定していた場合は、対応するジョブの項目に移します。更新後、既存のキーを選択してジョブを割り当てます。以前と同じ動作には、FastCopy の登録名を「musicのNASバックアップ」に設定したジョブを選択します。

### 実行中の進捗表示

設定例では経過時間を表示します。FastCopy 5.12.0 をローカルの検証用ジョブで実行した際は、実行中の進捗率を標準出力から取得できませんでした。

使用する FastCopy の標準出力から、検証用ジョブでジョブ全体の進捗を取得できることを確認した場合は、該当ジョブの `progressPattern` に .NET 正規表現を設定します。進捗率の名前付きグループ `percent`、または同じ単位の処理済み量と総量を示す `processed` と `total` を使用できます。数値の小数点はピリオドです。値が無効になった場合や有効な値を5秒間取得できない場合は経過時間を表示します。

## ビルドとテスト

Windows x64 上で Node.js 24、npm、.NET 10 SDK を使用します。

```powershell
npm ci
npm test
npm run test:helper
npm run build
npm run test:plugin
New-Item -ItemType Directory -Force .\artifacts\v1.1.0 | Out-Null
npx --package @elgato/cli streamdeck pack .\artifacts\com.musicnas.backup.sdPlugin --output .\artifacts\v1.1.0
```

`npm run build` は `artifacts/com.musicnas.backup.sdPlugin/` にアプリとSVGをまとめます。Stream Deck の設定画面が要求するプラグインアイコンのPNG（256 px・512 px）は `icon/idle.svg` から生成します。[Elgatoのプラグインアイコン仕様](https://docs.elgato.com/streamdeck/sdk/references/manifest/#icon)

任意の場所に配置した .NET SDK を使う場合は、`MUSIC_NAS_DOTNET` にその `dotnet.exe` の絶対パスを指定できます。ヘルパーのテストは模擬 `fcp.exe` と専用の一時設定で実行します。プラグインの結合テストは、その模擬実行ファイルとビルド済みのプラグインを使用します。
