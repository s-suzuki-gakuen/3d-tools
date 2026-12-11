# 部品データ（part spec）形式 `photo2stl/part@1`

Webアプリ・Claudeスキル・Gemini Gem の3つは、この **1つのJSON形式** でつながっています。

```
写真 ──(AI: Claude / Gemini)──▶ 部品データJSON ──(Webアプリ)──▶ 寸法入力 ──▶ STL
```

AIは「形の種類と、どこを測ればよいか」を考える係、Webアプリは「寸法を入れてSTLにする」係です。

## 全体の形

```json
{
  "format": "photo2stl/part@1",
  "name": "部品の名前",
  "description": "どんな部品か・何に使うか",
  "params": [
    { "id": "D", "label": "外径", "default": 12, "min": 1, "max": 300, "step": 0.1, "unit": "mm", "hint": "測り方のヒント" }
  ],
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
| `format` | ○ | 必ず `"photo2stl/part@1"` |
| `name` | ○ | 部品名（日本語でOK） |
| `description` | | 説明 |
| `params` | ○ | 測ってもらう寸法の一覧（下記） |
| `drawing` | ○ | 寸法図（下記） |
| `code` | ○ | 形を作るJavaScript（下記） |
| `photosNote` | | 写真から読み取ったこと・注意点のメモ |

### params（寸法）

- `id` … 英字で始まる短い名前（`D`, `L`, `h1` など）。図のラベルとコードの `p.id` に使う
- `label` … 日本語の名前（「外径」「穴の間隔」など）
- `default` … 写真から推定した値（mm）。分からなければそれらしい値
- `min` / `max` / `step` … 入力できる範囲と刻み（省略可。step の既定は 0.1）
- `unit` … 基本は `"mm"`。角度なら `"°"`
- `hint` … **測り方** を具体的に（「ノギスの内側ジョーで」「平らな面から反対側の丸まで」など）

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

## 3Dプリント用の設計の目安

- 壁の厚さは最低 1.2mm（ノズル0.4mmで3周）
- 穴は直径 +0.2〜0.3mm（プリントすると小さくなる）。`c`（すき間）パラメータを用意すると調整しやすい
- 45°より寝たオーバーハングは避け、平らな面を下にする
- 元が金属部品なら厚みを1.5〜2倍にするなど強度を補う
