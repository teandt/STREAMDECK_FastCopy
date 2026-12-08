# Stream Deck FastCopy ジョブ実行

Stream Deck のキーから、同じ Windows ユーザーの FastCopy に登録したジョブを実行するプラグインです。

## 汎用化の設計

同じアクションを複数のキーに配置し、キー設定で実行する登録ジョブを選べるようにします。たとえば音楽用のキーに「musicのNASバックアップ」、写真用のキーに「写真のコピー」を割り当てます。同じ登録ジョブを複数のキーに割り当てると進捗と結果を共有し、二重起動を防ぎます。

設定ファイルには共通の `fcpPath` とジョブごとの登録名・表示名を保存し、キー設定には選択したジョブ ID を保存します。汎用化版への移行時は既存の `fcpPath` を引き継ぎ、ジョブを設定したうえで各キーに割り当てます。[設計仕様と設定例](spec.md#5-設定と-git-管理)

## 現行版のセットアップ

配布済みの v1.0.0.0 とこのリポジトリの現行コードは、登録名「musicのNASバックアップ」で動作します。以下は現行版の手順です。

### 利用環境

- Windows x64、Stream Deck 7.1 以降、.NET 10 ランタイム
- `fcp.exe` を含む FastCopy と、登録済みの「musicのNASバックアップ」ジョブ

### インストールと設定

1. FastCopy で登録ジョブのコピー元、NAS のコピー先、削除を伴うモードの有無、終了時処理を確認します。このプラグインは `/no_ui` を使うため、実行時の確認ダイアログは省略されます。
2. [現行版の設定例](config.example.json) を `%LOCALAPPDATA%\MusicNasBackup\config.json` にコピーし、`fcpPath` を登録ジョブと同じ FastCopy の `fcp.exe` の絶対パスに置き換えます。NAS には Stream Deck を実行する Windows ユーザーの資格情報でアクセスします。
3. 作成済みの `com.musicnas.backup.streamDeckPlugin` を開いてインストールします。ソースから作成する場合は下記のビルド手順を使用します。
4. Stream Deck のアクション一覧から「musicのNASバックアップ」をキーに配置します。プラグインが状態を表示できるよう、キーの画像とタイトルは既定の設定にします。

失敗が表示された場合は、`%LOCALAPPDATA%\MusicNasBackup\run-log.jsonl` の失敗区分と終了コード、FastCopy のローカルログで詳細を確認します。原因を解消してキーを押すと再実行できます。

### 実行中の進捗表示

設定例では経過時間を表示します。FastCopy 5.12.0 をローカルの検証用ジョブで実行した際は、実行中の進捗率を標準出力から取得できませんでした。

使用する FastCopy の標準出力から、検証用ジョブでジョブ全体の進捗を取得できることを確認した場合は、`progressPattern` に該当行を識別する .NET 正規表現を設定します。進捗率の名前付きグループ `percent`、または同じ単位の処理済み量と総量を示す `processed` と `total` を使用できます。数値の小数点はピリオドです。値が無効になった場合や有効な値を5秒間取得できない場合は経過時間を表示します。

## ビルドとテスト

Windows x64 上で Node.js 24、npm、.NET 10 SDK を使用します。

```powershell
npm ci
npm test
npm run test:helper
npm run build
npm run test:plugin
npx --package @elgato/cli streamdeck pack .\artifacts\com.musicnas.backup.sdPlugin --output .\artifacts
```

`npm run build` は `artifacts/com.musicnas.backup.sdPlugin/` にアプリとSVGをまとめます。Stream Deck の設定画面が要求するプラグインアイコンのPNG（256 px・512 px）は `icon/idle.svg` から生成します。[Elgatoのプラグインアイコン仕様](https://docs.elgato.com/streamdeck/sdk/references/manifest/#icon)

任意の場所に配置した .NET SDK を使う場合は、`MUSIC_NAS_DOTNET` にその `dotnet.exe` の絶対パスを指定できます。ヘルパーのテストは模擬 `fcp.exe` と専用の一時設定で実行します。プラグインの結合テストは、その模擬実行ファイルとビルド済みのプラグインを使用します。
