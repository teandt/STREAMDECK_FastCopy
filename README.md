# Stream Deck FastCopy ジョブ実行

Stream Deck のキーから、同じ Windows ユーザーの FastCopy に登録したジョブを実行するプラグインです。

## キーごとのジョブ選択

FastCopy に登録したジョブが、Stream Deck のキー設定に自動で表示されます。同じアクションを複数のキーに配置して、それぞれ実行するジョブを選べます。同じ登録ジョブを複数のキーに割り当てると進捗と結果を共有し、二重起動を防ぎます。

## セットアップ

### 1. 必要なソフトとファイルを用意する

| 必要なもの | 確認すること |
| --- | --- |
| Windows と Stream Deck | Windows x64 で、Stream Deck デスクトップアプリ 7.1 以降を使用します。 [Elgato のダウンロード](https://www.elgato.com/us/en/s/downloads?product=Stream+Deck) |
| .NET 10 Runtime | Microsoft のページで「.NET Runtime 10.0」の Windows x64 インストーラーを選びます。PowerShell の `dotnet --list-runtimes` に `Microsoft.NETCore.App 10.0.x` があれば、.NET 10 ランタイムは導入済みです。 [Microsoft のダウンロード](https://dotnet.microsoft.com/en-us/download/dotnet/10.0) |
| FastCopy | `FastCopy.exe` と、コマンドライン実行用の `fcp.exe` が入っている構成を用意します。 [FastCopy のダウンロード](https://fastcopy.jp/) |
| プラグイン | v1.2.1.0 の `com.musicnas.backup.streamDeckPlugin` を用意します。このリポジトリで作成したパッケージは `artifacts/v1.2.1/` に出力されます。手元にファイルがない場合は [ビルド手順](#ビルドとテスト) を参照してください。 |

### 2. FastCopy でジョブを登録する

1. Stream Deck を使う Windows ユーザーで、FastCopy を開きます。既存ジョブを使う場合は、FastCopy のジョブ一覧に表示されることを確認します。
2. 新規登録する場合は、`Source` にコピー元、`DestDir` にコピー先を指定し、操作モードと必要な検証設定を選びます。**ジョブ管理 → ジョブ登録/更新/削除**で名前を付けて保存します。 [FastCopy 公式ヘルプ](https://fastcopy.jp/help/fastcopy.htm)
3. コピー元とコピー先、削除を伴うモードの有無、終了時処理を確認します。プラグインは `/no_ui` を付けて起動するため、実行時の確認ダイアログは省略されます。初回の動作確認には、既存データのない検証用フォルダーをコピー先にしたジョブを用意します。 [FastCopy のコマンドライン仕様](https://fastcopy.jp/help/fastcopy.htm#cmdline)
4. ジョブを登録した FastCopy と同じ配置にある `fcp.exe` の絶対パスを控えます。コピー先が NAS やネットワーク共有の場合は、同じ Windows ユーザーがコピー先を開いて書き込めることを先に確認します。

### 3. プラグインの設定ファイルを作成する

保存先は `%LOCALAPPDATA%\MusicNasBackup\config.json` です。リポジトリのルートで以下を実行すると、初回だけ [設定例](config.example.json) をコピーし、メモ帳で開きます。既存のファイルはそのまま開きます。

```powershell
$fastCopySettingsDir = Join-Path $env:LOCALAPPDATA 'MusicNasBackup'
$fastCopySettingsPath = Join-Path $fastCopySettingsDir 'config.json'
New-Item -ItemType Directory -Path $fastCopySettingsDir -Force | Out-Null
if (-not (Test-Path -LiteralPath $fastCopySettingsPath)) {
    Copy-Item -LiteralPath .\config.example.json -Destination $fastCopySettingsPath
}
notepad.exe $fastCopySettingsPath
```

設定ファイルを UTF-8（BOM なし）で保存します。必須項目は、手順2で控えた `fcp.exe` の絶対パスを指定する `fcpPath` です。JSON 内の Windows パスでは、区切りのバックスラッシュ1文字を `\\` と書きます。

```json
{
  "fcpPath": "C:\\Program Files\\FastCopy\\fcp.exe"
}
```

プラグインは `FastCopy2.ini` から登録名を読み取ります。`fcp.exe` が Program Files 配下にある場合は `%APPDATA%\FastCopy\FastCopy2.ini`、それ以外は `fcp.exe` と同じフォルダーを参照します。 [FastCopy 公式ヘルプ](https://fastcopy.jp/help/fastcopy.htm)

### 4. プラグインをインストールしてキーに割り当てる

1. Stream Deck を起動し、エクスプローラーで `com.musicnas.backup.streamDeckPlugin` をダブルクリックします。確認画面が表示されたらインストールを続行します。 [Elgato のインストールファイル仕様](https://docs.elgato.com/streamdeck/sdk/v1/introduction/distribution/#package)
2. Stream Deck のアクション一覧にある **FastCopy ジョブ実行**を、使いたいキーにドラッグします。
3. 配置したキーを選択し、設定画面の **FastCopy ジョブ**から対象を選びます。選択が保存されるとキーに表示名が出ます。FastCopy でジョブを追加・改名・削除した後は **再読み込み**で候補を更新します。割り当て済みのジョブを改名・削除した場合は、キーで対象を選び直します。
4. 状態表示に使うキーの画像とタイトルは既定値にします。別のジョブも使う場合は、同じアクションを別のキーに配置して対象を選びます。

### 5. 初回の動作を確認する

1. 検証用ジョブを割り当てたキーを1回押します。「準備中」から「処理中」に切り替わり、実行中は経過時間または進捗率が表示されます。短いジョブでは表示の切り替わりがすぐに進む場合があります。
2. 「成功」が表示されたら、約5秒後にジョブの表示名に戻ることと、検証用ファイルが指定したコピー先にあることを確認します。FastCopy の画面を開いていても、ジョブの結果を取得できた時点でキーの表示が切り替わります。
3. 「失敗」の場合は下記の確認項目を参照し、原因を解消してからキーを押し直します。確認できたら、使用するジョブを各キーに割り当てます。

### v1.1 系と v1.2.0.0 からの移行

既存の `config.json` を残したまま v1.2.1.0 をインストールします。キーの割り当て、表示名、進捗設定を引き継ぎます。

### v1.0.0.0 からの移行

1. 旧版のジョブが完了したことを確認し、既存の `config.json` を別名でバックアップします。
2. 既存の `fcpPath` を維持します。旧版で設定していた `progressPattern` を引き継ぐ場合は、[ジョブごとの表示設定](#ジョブごとの表示設定) に従って設定します。
3. v1.2.1.0 のパッケージを開いて更新します。既存のキーを選択し、**FastCopy ジョブ**から実行するジョブを選びます。

### うまくいかないとき

| 症状 | 確認すること |
| --- | --- |
| アクション一覧に表示されない | Stream Deck のバージョンと、v1.2.1.0 のパッケージのインストールが完了したかを確認します。 |
| 設定画面にジョブが出ない | `%LOCALAPPDATA%\MusicNasBackup\config.json` の `fcpPath` が、ジョブを登録した FastCopy の `fcp.exe` を指しているか確認します。同じ Windows ユーザーで FastCopy のジョブを保存してから、キー設定の **再読み込み**を押します。 |
| ジョブを選ぶと「応答がありません」と出る | v1.1.0.0 を使用中の場合は v1.2.1.0 に更新し、ジョブを選び直します。既存の `config.json` を引き継げます。 |
| キーに「未設定」または「設定を確認」と出る | キー設定で対象ジョブを選び直します。設定ファイルのジョブ ID を変更した場合にも再選択が必要です。 |
| キーを押すと失敗する | `fcpPath` のファイルが存在すること、.NET 10 Runtime が導入済みであること、割り当てたジョブが FastCopy に登録されていることを確認します。NAS のジョブではコピー先への書き込み権限も確認します。 |
| キーの画像またはタイトルが切り替わらない | キーのカスタム画像とタイトルをリセットし、アクションの既定値を使います。 [Elgato のキー表示仕様](https://docs.elgato.com/streamdeck/sdk/guides/keys/) |

次のコマンドで設定ファイルと `fcp.exe` のパスを確認できます。`Test-Path` が `True` を返せば、`fcpPath` のファイルが存在します。

```powershell
$fastCopySettingsPath = Join-Path $env:LOCALAPPDATA 'MusicNasBackup\config.json'
$fastCopySettings = Get-Content -LiteralPath $fastCopySettingsPath -Raw -Encoding utf8 | ConvertFrom-Json -ErrorAction Stop
Test-Path -LiteralPath $fastCopySettings.fcpPath -PathType Leaf
```

ヘルパーの実行記録は `%LOCALAPPDATA%\MusicNasBackup\jobs\` 内のジョブごとの `run-log.jsonl` にあります。`jobId` で対象を見つけ、`failureKind` と `exitCode` を確認します。`configuration` は実行ファイル設定の不備、`fastcopy-exit` は FastCopy の非ゼロ終了、`fastcopy-result` はプロセスが開いたままの状態で確認したジョブのエラーまたは中止を示します。FastCopy の概要ログは `%LOCALAPPDATA%\MusicNasBackup\fastcopy\` に実行 ID を先頭にした名前で保存し、コピー元やコピー先の情報を含みます。 [FastCopy 公式ヘルプ](https://fastcopy.jp/help/fastcopy.htm#cmdline)

### ジョブごとの表示設定

表示名や進捗率の取得方法を指定する場合は、`config.json` に任意の `jobs` を追加します。`jobs` のキーは Stream Deck が割り当てを保存する ID です。割り当て済みの ID を変更した場合はキーで選び直します。`jobName` は FastCopy の登録名、`label` は選択一覧と待機中のキーに表示する名前です。`label` を省略すると登録名が表示されます。

```json
{
  "fcpPath": "C:\\Program Files\\FastCopy\\fcp.exe",
  "jobs": {
    "photo-copy": {
      "jobName": "写真のコピー",
      "label": "写真",
      "progressPattern": null
    }
  }
}
```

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
New-Item -ItemType Directory -Force .\artifacts\v1.2.1 | Out-Null
npx --package @elgato/cli streamdeck pack .\artifacts\com.musicnas.backup.sdPlugin --output .\artifacts\v1.2.1
```

`npm run build` は `artifacts/com.musicnas.backup.sdPlugin/` にアプリとSVGをまとめます。Stream Deck の設定画面が要求するプラグインアイコンのPNG（256 px・512 px）は `icon/idle.svg` から生成します。[Elgatoのプラグインアイコン仕様](https://docs.elgato.com/streamdeck/sdk/references/manifest/#icon)

任意の場所に配置した .NET SDK を使う場合は、`MUSIC_NAS_DOTNET` にその `dotnet.exe` の絶対パスを指定できます。ヘルパーのテストは模擬 `fcp.exe` と専用の一時設定で実行します。プラグインの結合テストは、その模擬実行ファイルとビルド済みのプラグインを使用します。
