# SonarCloud S1244 の確認と修正

実施日 2026-12-09

## 依頼

[SonarCloud の指摘 AaJbGwJx1z9pW8DhJcs8](https://sonarcloud.io/project/issues?id=teandt_STREAMDECK_FastCopy2&open=AaJbGwJx1z9pW8DhJcs8) の妥当性を確認し、必要な修正を行う。

## 確認と修正

`javascript:S1244` は [ヘルパーの結合テスト](../tests/helper.integration.mjs#L161) が進捗率 `42.9` を厳密に比較していた箇所を指摘していた。模擬 FastCopy が直上の表現可能な値 `42.900000000000006` を出力すると、修正前は結合テストが進捗率を待ってタイムアウトした。

有限の数値を対象に、42.9との差が `1e-9` パーセントポイント未満なら許容するよう修正した。模擬 FastCopy の出力は、表現上の微小な差を毎回検証できる値にした。変更箇所はテストと模擬実行ファイルに限られる。 [MDN の浮動小数点比較の説明](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Number/EPSILON#testing_equality)

## 結果

- 修正前は微小な差のある値を比較した箇所で失敗し、修正後は同じ値で成功した。
- `node --test tests/helper.integration.mjs` の2件、`node --test tests/plugin.integration.mjs` の1件、`node --test tests/*.test.ts` の5件が通過した。
- SonarCloud 上の解消は、変更が解析対象ブランチに入った後に確認できる。
