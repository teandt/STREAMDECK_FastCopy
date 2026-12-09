# SonarCloud S7721 の確認と修正

実施日 2026-12-10

## 依頼

[SonarCloud の指摘 AaJbYkD7OtthioaiVHgQ](https://sonarcloud.io/project/issues?id=teandt_STREAMDECK_FastCopy2&open=AaJbYkD7OtthioaiVHgQ) に対処が必要か確認する。

## 確認と修正

`javascript:S7721` は、[ヘルパー結合テスト](../tests/helper.integration.mjs)で検証用 INI を生成する `fixtureIni` を外側のスコープへ移す指摘だった。この関数は引数のジョブ名だけを使って文字列を生成するため、テストファイルの直下に移動した。

## 検証

空の一覧、日本語と空白を含む名前、引用符とバックスラッシュを含む名前、登録順を入れ替えた一覧の4入力で、移動前後の INI の内容が同じことを確認した。

ヘルパー結合テスト2件と単体テスト5件が通過した。SonarCloud 上の解消は、変更が解析対象ブランチに入った後に確認できる。
