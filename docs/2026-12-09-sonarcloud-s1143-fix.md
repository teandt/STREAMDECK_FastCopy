# SonarCloud S1143 の修正

実施日 2026-12-09

## 依頼

[調査済みの SonarCloud S1143](2026-12-09-sonarcloud-s1143-investigation.md) を修正する。

## 実施内容

[Windows ヘルパーの結合テスト](../tests/helper.integration.mjs) でテスト本体と後片付けを順に実行し、発生した例外を保持するようにした。一方だけが失敗した場合は元の例外を報告し、両方が失敗した場合は `AggregateError` で両方を報告する。模擬 FastCopy プロセスが既に終了していることを示す `ESRCH` は、従来どおり正常な後片付けとして扱う。

## 結果

- 例外が片方だけ、または両方で発生した場合の回帰テストを追加した。
- `node --test tests/helper.integration.mjs` の2件と `node --test tests/*.test.ts` の5件が通過した。Node.js の失敗レポートに2件の例外が出ることも確認した。
- SonarCloud 上の解消状態は、変更が解析対象ブランチに入った後に確認できる。
