# 部品データ（part spec）形式 `3d-tools/part@1`

3D Tools（部品複製）の Webアプリ・Claudeスキル・Gemini Gem の3つは、この **1つのJSON形式** でつながっています。

```
いろいろな角度の写真 ──(AI: Gemini / Claude)──▶ 部品データJSON ──(Webアプリ)──▶ 大事な寸法だけ実測 ──▶ STL ＋ Bambu Studio 設定メモ
```

AIは「全部の写真を見比べて形と寸法を推定し、どこを実測すべきか決める」係、Webアプリは「寸法を確かめてSTLにする」係です。写真が多く角度がそろっているほど、AIの推定は正確になります。

## 全体の形

```json
{
  "format": "3d-tools/part@1",
  "name": "部品の名前",
  "description": "どんな部品か・何に使うか",
  "params": [
    { "id": "D", "label": "外径", "default": 12.4, "min": 1, "max": 300, "step": 0.1, "unit": "mm",
      "source": "photo", "confidence": "high", "basis": "写真1と写真3の定規で約12.4mm", "hint": "測り方のヒント" }
  ],
  "photos": [ { "no": 1, "view": "正面", "used": "外径・高さ" } ],
  "morePhotos": [ "底面を真下から定規と一緒に（穴が貫通しているか確認するため）" ],
  "drawing": {
    "viewBox": "0 0 400 260",
    "svg": "<rect class=\"part\" x=\"130\" y=\"60\" width=\"140\" height=\"150\"/> ...",
    "anchors": { "D": [200, 22] }
  },
  "code": "const { cylinder } = jscad.primitives; return cylinder({ radius: p.D / 2, height: 10, center: [0,0,5] });"
}
```

## 各項目

| 項目 | 必須 | 説明 |
|---|---|---|
| `format` | ○ | 必ず `"3d-tools/part@1"` |
| `name` | ○ | 部品名（日本語でOK） |
| `description` | | 説明 |
| `params` | ○ | 測ってもらう寸法の一覧（下記） |
| `drawing` | ○ | 寸法図（下記） |
| `code` | ○ | 形を作るJavaScript（下記） |
| `photosNote` | | 写真から読み取ったこと・注意点のメモ |
| `photos` | | 使った写真ごとの `{ no, view, used }`（番号・向き・読み取ったこと） |
| `morePhotos` | | 追加で撮ると精度が上がる写真の指示（文字列の配列）。アプリに表示される |
| `simplified` | | 雰囲気で作った・省略した部分の一覧（文字列の配列）。機能部分は正確に、模様や刻印など細かい見た目は簡略化してよい |
| `print` | | Bambu Studio での印刷設定の指示（下記）。省略した項目は形から自動判定 |

### params（寸法）

- `id` … 英字で始まる短い名前（`D`, `L`, `h1` など）。図のラベルとコードの `p.id` に使う
- `label` … 日本語の名前（「外径」「穴の間隔」など）
- `default` … 写真から推定した値（mm）
- `min` / `max` / `step` … 入力できる範囲と刻み（省略可。step の既定は 0.1）
- `unit` … 基本は `"mm"`。角度なら `"°"`
- `hint` … **測り方** を具体的に（「ノギスの内側ジョーで」「平らな面から反対側の丸まで」など）
- `source` … 値の出どころ。`"photo"`＝写真からの推定でよい／`"measure"`＝機能に関わるので実測してほしい（アプリでオレンジの「要実測」になる）／`"measured"`＝実測済み
- `confidence` … 写真からの推定の確かさ `"high"`（定規と同じ面で正面から、±0.5mm程度）／`"medium"`（±1〜2mm）／`"low"`
- `basis` … 推定の根拠（どの写真の何を基準に、約何mmか）

### drawing（寸法図）

- `viewBox` は `"0 0 400 260"` を推奨（横長）
- `svg` は `<svg>` タグの **中身だけ**。使えるクラス:
  - `part` … 部品の外形線（太線）
  - `hidden` … 隠れ線（破線）。穴の内側など
  - `center` … 中心線（一点鎖線）
  - `dim` … 寸法線（両端に矢印が付く）
  - `ext` … 寸法補助線（細線）
  - `lbl` … 寸法記号の文字（`D`, `L` など）
  - `note` … 注記の文字
- `anchors` … 各 `id` の **入力ボックスを置く位置**（viewBox座標）。ラベル文字のすぐ近くに置く

### code（形を作るプログラム）

- 関数の **中身だけ** を書く。`p`（寸法の値、単位mm）と `jscad`（[@jscad/modeling v2](https://openjscad.xyz/docs/)）が使える
- 最後に `return` で立体（geom3）か、その配列を返す（配列は自動で合体）
- 座標は mm、**Z が上**。プリントする向きで置き、底面を Z=0 にする
- 使えるのは `jscad` だけ（画面操作や通信は禁止）

よく使う関数:

```js
const { cuboid, cylinder, sphere, roundedCuboid, circle, rectangle, roundedRectangle, polygon } = jscad.primitives;
const { union, subtract, intersect } = jscad.booleans;
const { translate, rotateX, rotateY, rotateZ, mirrorX, scale } = jscad.transforms;
const { extrudeLinear, extrudeRotate } = jscad.extrusions;
const { hull } = jscad.hulls;
```

- `cuboid({ size: [x, y, z], center: [cx, cy, cz] })`
- `cylinder({ radius, height, center, segments: 64 })`（Z方向の円柱）
- `extrudeLinear({ height }, 2D形状)` … 2Dの形を上に伸ばす
- `extrudeRotate({ segments: 64 }, 2D形状)` … 2Dの形をZ軸回りに回す（つまみ・キャップ向き）

### print（Bambu Studio の印刷設定）

すべて省略可。書いた項目は自動判定より優先され、Webアプリで「AIの指示」のラベルが付きます。

```json
"print": {
  "layerHeight": 0.12, "layerHeightReason": "小さい部品なので穴をきれいに",
  "supports": "none", "supportNote": "宙に浮く面がない",
  "brim": false, "brimNote": "",
  "wallLoops": 4, "infill": 40, "strengthNote": "小さい機能部品なので中まで詰める",
  "material": "PETG", "materialNote": "車内で使うため熱に強い素材",
  "notes": ["試し刷りでネジが通るか確認する"]
}
```

| 項目 | 値 | 自動判定のルール（省略時） |
|---|---|---|
| `layerHeight` | 0.08 / 0.12 / 0.16 / 0.20（Bambu Studio 標準プリセット） | 最大寸法 ≤12mm→0.08、≤40→0.12、≤100→0.16、それ以上→0.20 |
| `supports` | `none` / `tree` / `normal` / `build-plate-only` | 45°より寝た下向きの面のうち、幅6mm超または40mm²超の塊があれば tree(auto) |
| `brim` | true / false | 接地面積 < 30mm²、または 高さ ÷ √接地面積 > 2.5 なら外側ブリム3mm |
| `wallLoops` | 整数 | 最大寸法 ≤40mm→4、それ以上→3 |
| `infill` | % | 体積 < 2cm³→40%、それ以上→25%（ジャイロイド） |
| `material` | 文字列 | PLA（熱・屋外なら PETG/ASA と注記） |
| `notes` | 文字列の配列 | 向き・試し刷り・冷却などの注意は自動でも追加される |

判定の実装は `docs/print-advice.js`（Webアプリとコマンド版で共通）。

## 3Dプリント用の設計の目安

- 壁の厚さは最低 1.2mm（ノズル0.4mmで3周）
- 穴は直径 +0.2〜0.3mm（プリントすると小さくなる）。`c`（すき間）パラメータを用意すると調整しやすい
- 45°より寝たオーバーハングは避け、平らな面を下にする
- 元が金属部品なら厚みを1.5〜2倍にするなど強度を補う
