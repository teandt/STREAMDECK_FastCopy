# Stream Deck バックアップの状態別アイコン

この記録は v1.0.0.0 の音楽バックアップ用アイコンを扱う。v1.1.0.0 の待機表示では、汎用のジョブ実行アイコンとジョブの表示名を組み合わせる。[spec.md のキー表示](../spec.md#2-キーの表示と操作)

## 2026-12-08 フラットなSVGへの変更

- 基本デザインを保ったままフラット化する指示を受け、[`icon/`](../icon/) のアイコンを単色の塗りと線によるSVGに描き直した。実行中のリングは共通の中心で90度ずつ回転する4枚にし、状態名と経過時間を表示する余白を下部に確保した。
- 公式SDKでキー画像と `setImage` の両方がSVGを使えることを確認し、[spec.md](../spec.md#2-キーの表示と操作) に反映した。アイコンのフォルダーはSVGに揃え、初版のPNGを作業プレビュー用領域に退避した。[キー画像のガイドライン](https://docs.elgato.com/streamdeck/sdk/style-guide/plugin-guidelines/#key-icons) [キー画像の更新方法](https://docs.elgato.com/streamdeck/sdk/guides/keys/#images)
- 8枚すべてのSVGの構造、共通の表示範囲、実行中の回転角を確認した。72 × 72 px のキーを模したプレビューで、図柄と文字が重ならず、状態を識別できることを確認した。

| 状態 | ファイル | 図柄 |
| --- | --- | --- |
| 待機 | [`idle.svg`](../icon/idle.svg) | 水色の音符と2段のNAS |
| 準備中 | [`preparing.svg`](../icon/preparing.svg) | 琥珀色の砂時計 |
| 実行中 | [`running-01.svg`](../icon/running-01.svg)、[`running-02.svg`](../icon/running-02.svg)、[`running-03.svg`](../icon/running-03.svg)、[`running-04.svg`](../icon/running-04.svg) | 水色のリング。ファイル名順に切り替えて繰り返す。 |
| 成功 | [`success.svg`](../icon/success.svg) | 緑の円と白いチェックマーク |
| 失敗 | [`failure.svg`](../icon/failure.svg) | 赤い三角形と白い警告マーク |

## 2026-12-08 初版の作成

- [spec.md](../spec.md#2-キーの表示と操作) に定義した状態に合わせ、ImageGen の内蔵ツールで5種類の図柄を生成した。144 × 144 px の透過PNGとして、実行中の4フレームを含む8枚を書き出した。画像形式、寸法、透過とフレームの違いを確認し、72 × 72 px 相当のプレビューで視認性を確認した。

### ImageGen に渡したプロンプト

各図柄は同じ基本指示に、下表の `Subject` を1つずつ加えて生成した。

```text
Use case: ui-mockup. Produce a single polished app icon glyph for a physical Elgato Stream Deck LCD backup key, as a standalone square PNG asset. Real transparency everywhere except the glyph, no tile, panel, square border, solid background or glow. Frontal orthographic 2D glyph, modern minimal interface symbol with a very subtle internal gradient for clarity, thick rounded strokes, large clear silhouette, precise symmetry where appropriate. Designed to be recognizable at 72x72 CSS pixels on an almost black key. One centered graphic, ample clear margins, crisp silhouette. The graphic occupies around 64% of the square width. Leave the lower band empty for the application’s own text labels. No letters, words, numbers, captions, extra graphics, shadows, scenery, watermark, or mockup.
```

| 状態 | Subject |
| --- | --- |
| 待機 | Idle backup symbol. An immediately recognizable white-to-ice-blue two-bay NAS unit made of two substantial stacked horizontal rounded rack drawers, each with a single tiny cool-cyan status light. Above the unit a bright cyan music eighth note indicates a music library. Use a dark negative space between the two rack drawers. Very tight simple single pictogram, centered overall. |
| 準備中 | Preparation symbol. One bold amber hourglass outline with rounded outer corners and simple sand at the top and bottom. The hourglass is upright, centered and clearly recognizable. Warm amber (#ffca67) and warm ivory edges. A unified single symbol. |
| 実行中 | Execution symbol. An exactly centered circular cyan activity spinner around the precise mathematical center of the square. A single thick ring arc has rounded ends and spans about 255 degrees, with a completely empty gap over the remaining 105 degrees, a bright ice-cyan leading tip and slightly dimmer rich teal trailing tip. The center is empty and transparent. Make the arc circular and constant width. This exact centered ring will be phase rotated for animation, so the same outer radius around the midpoint is important. For this one variant do not offset the glyph upward; the ring remains perfectly centered on the square. A single ring only, no inner markings. |
| 成功 | Successful backup symbol. A single vivid mint green circular medallion with a bold high-contrast pale white checkmark centered inside. Minimal arcade dashboard finish, smooth disc edge, a clear narrow and subtle inner highlight. The checkmark feels solid and friendly and is immediately recognizable at thumbnail size. One unified icon. |
| 失敗 | Backup failure symbol. A single warm coral-red rounded warning triangle with a bold high-contrast pale ivory exclamation mark centered inside. Minimal arcade dashboard finish with a subtle highlight under the upper edge. The warning triangle and exclamation are large and clear at thumbnail size. One unified icon. |
