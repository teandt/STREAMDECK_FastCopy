# SonarCloud S1143 の修正要否

実施日 2026-12-09

## 依頼

[SonarCloud の指摘 AaJbGwJx1z9pW8DhJctA](https://sonarcloud.io/project/issues?id=teandt_STREAMDECK_FastCopy2&open=AaJbGwJx1z9pW8DhJctA) について、修正が必要か調査する。

## 確認結果

- SonarCloud の公開 API で、ルール `javascript:S1143`、状態 `OPEN`、信頼性への影響 `HIGH` を確認した。指摘箇所は [Windows ヘルパーの結合テスト](../tests/helper.integration.mjs#L215) の後片付けで、`main` と作業ツリーで該当コードは一致していた。
- テスト本体のアサーションに失敗し、模擬 FastCopy プロセスの終了にも失敗すると、`finally` 内で後片付けの例外を再スローするため、元のアサーション失敗が見えなくなる。Node.js の最小再現で、終了操作が `EPERM` の場合は後片付けエラーだけが伝わり、既にプロセスが終了したことを示す `ESRCH` の場合は元の失敗が残ることを確認した。 [JavaScript の finally の動作](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/try...catch#the_finally_block)
- 対象は結合テストのエラー報告に限られる。配布パッケージには対象テストを収録しない。SonarCloud の `main` の Quality Gate は調査時点で `OK` だった。

## 判断

失敗の原因を追えるように修正する価値がある。緊急の配布対応は不要。プロセスの後片付けは維持し、想定外のエラーをテスト本体の失敗とともに報告できるようにする。
