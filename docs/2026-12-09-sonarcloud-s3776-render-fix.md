# SonarCloud S3776 の確認と修正

実施日 2026-12-09

## 依頼

[SonarCloud の指摘 AaJbGwJ21z9pW8DhJctF](https://sonarcloud.io/project/issues?id=teandt_STREAMDECK_FastCopy2&open=AaJbGwJ21z9pW8DhJctF) の妥当性を確認し、必要な修正を行う。

## 確認と修正

`typescript:S3776` は [FastCopyJobAction.render](../src/plugin.ts#L146) の認知的複雑度が16で、設定された上限の15を超えていると報告していた。ジョブ状態の定期取得とキーの表示更新が同じメソッドにあり、取得対象を調べるループが条件内に入れ子になっていた。

表示中のキーから対象ジョブを重複なく選び、状態を取得する処理を `refreshActiveJobs` に移した。構文木を使って、元の取得条件、最終取得時刻の更新、対象ジョブの取得処理、キーの描画ループが修正前と一致することを確認した。

## 検証

同じジョブを共有するキーで、処理後にそれぞれの表示名へ戻ることと、同じ進捗タイトルを重複送信しないことを Stream Deck の結合テストに追加した。

`npm test`、`npm run test:helper`、`npm run build`、`npm run test:plugin` はすべて成功した。テストは計8件。SonarCloud 上の解消は、変更が解析対象ブランチに入った後に確認できる。
