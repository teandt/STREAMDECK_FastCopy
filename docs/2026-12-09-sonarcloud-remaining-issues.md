# SonarCloud の未解決指摘の確認

実施日 2026-12-09〜2026-12-10

## 依頼

[SonarCloud の未解決項目](https://sonarcloud.io/project/issues?id=teandt_STREAMDECK_FastCopy2&issueStatuses=OPEN%2CCONFIRMED) を確認し、作業ツリーで対応済みの項目を除いて修正する。

## 修正した6件

| ルール | 箇所 | 対応 |
| --- | --- | --- |
| `javascript:S3358` | [設定画面の状態メッセージ](../inspector/settings.js) | 割り当て先のジョブが見つからない場合を独立した分岐にした。 |
| `Web:S6819` | [設定画面のHTML](../inspector/index.html) | 状態メッセージに暗黙の `status` ロールを持つ `output` 要素を使用した。余白や文字色はメッセージのCSSに引き継いだ。 |
| `typescript:S2933` | [ジョブ一覧](../src/job-catalog.ts) | カタログのマップに `readonly` を付け、同じマップの内容を更新することを明示した。 |
| `javascript:S7750` | [プラグイン結合テスト](../tests/plugin.integration.mjs) | キーの最後のタイトル更新を `findLast` で取得する。 |
| `javascript:S9382` | [ビルドのPNG出力](../scripts/build.mjs) | 保存先が異なる256pxと512pxのPNGを生成し、2件の書き込みをまとめて待つ。 |
| `javascript:S9382` | [ヘルパー結合テストの後片付け](../tests/helper.integration.mjs) | 独立したテスト用プロセスにそれぞれ終了を指示し、全プロセスの終了を待ってから一時フォルダーを削除する。 |

## 既存の修正を確認した6件

`S1143`、`S7727`、`S1244`、`S3776` はそれぞれ `470aa7f`、`79501ed`、`8eafcf4`、`5eb1b4d` で修正済み。GUI残存の結合テストで報告された `S9382` のうち、終了待ちと完了状態の読み取り（`AaJbGwJx1z9pW8DhJcs-`、`AaJbGwJx1z9pW8DhJcs_`）も、`470aa7f` でループ内のコールバックに移っている。ルールのループ判定は関数の境界で止まる。 [SonarJS のルール実装](https://github.com/SonarSource/SonarJS/blob/master/packages/analysis/src/jsts/rules/S9382/decorator.ts)

## 順序が必要な4件

| 指摘ID | 逐次実行の理由 |
| --- | --- |
| `AaJbGwJx1z9pW8DhJcs7`、`AaJbGwH21z9pW8DhJcs5` | 状態ファイルやSDKメッセージを確認し、所定の間隔を空けてから次の確認を行うポーリング。 |
| `AaJbGwJx1z9pW8DhJcs9` | 同じジョブの状態ファイルと排他ロックを使い、GUIが残るエラー・中止・成功を1件ずつ確認する結合テスト。 |
| `AaJbGwJx1z9pW8DhJctB` | 同じ `config.json` に実行ファイルのパスを書いてからカタログを読む検証。対象のフォルダーごとに書き込みと読み取りの順序を保つ。 |

## 検証

設定画面のテストに、登録ジョブが空の場合、保存済みジョブが削除されている場合、登録ジョブが再び取得できた場合のメッセージと選択状態の確認を追加した。

進捗率が無効になった区間を、ヘルパーとプラグインの両方のポーリングで観測できるよう、模擬 FastCopy がその値を保持する時間を延ばした。

`npm test`、`npm run build`、`npm run test:plugin`、`npm run test:helper` が成功し、生成した256px・512pxのPNGと、ビルド済みの設定画面に `output` 要素が入ることを確認した。プラグイン結合テストは調整後に2回連続で通過した。ヘルパー結合テストの状態待ちは途中で断続的にタイムアウトした。診断用のコピーと通常のテストの最終実行は通過し、タイムアウトの原因は確定していない。

SonarCloud 上の解消は、変更が解析対象ブランチに入った後に確認できる。
