# SonarCloud S7727 の確認と修正

実施日 2026-12-09

## 依頼

[SonarCloud の指摘 AaJbGwH21z9pW8DhJcs4](https://sonarcloud.io/project/issues?id=teandt_STREAMDECK_FastCopy2&open=AaJbGwH21z9pW8DhJcs4) の妥当性を確認し、必要な修正を行う。

## 確認と修正

ルール `javascript:S7727` は、[プラグイン結合テスト](../tests/plugin.integration.mjs#L73) で `Array.prototype.some` に受信メッセージの判定関数を直接渡していた箇所を指摘していた。`some` は要素、添字、配列をコールバックに渡す。現行の判定関数は先頭の引数だけを使っていたが、判定関数が受信メッセージだけを受け取るインターフェースを明確にするため、ラッパーからメッセージ1件を渡すようにした。 [MDN の some の仕様](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/some#parameters)

## 結果

- 判定関数が余分な引数を受け取らないことを確かめるアサーションを追加した。修正前の実行では添字と配列の2件が渡って失敗し、修正後は通過した。
- `node --test tests/plugin.integration.mjs` の1件と `node --test tests/*.test.ts` の5件が通過した。
- SonarCloud 上の解消は、変更が解析対象ブランチに入った後に確認できる。
