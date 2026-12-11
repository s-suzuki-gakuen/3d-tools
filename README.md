# 3D Tools

3Dプリントまわりの自作ツール集です。最初のツールは **部品複製**：壊れた部品・なくしたパーツを、**写真と実測寸法** から3Dプリント用の **STL** にし、**Bambu Studio の印刷設定メモ** も出します。

```
① 写真を入れる → ② 形を選ぶ（テンプレート or AI） → ③ 寸法図に実測値を入力 → ④ Bambu Studio の設定を確認 → ⑤ STLをダウンロード
```

- **Webアプリ**（`docs/`）… ブラウザだけで動く。インストール不要、写真は外部に送信しない
- **Claudeスキル**（`skills/photo-to-stl/`）… Claude に写真を見せると、部品データと寸法図を作り、STLと設定メモまで出せる
- **Gemini Gem**（`gemini/`）… Gemini に写真を見せると部品データを作る（STLはWebアプリで書き出す）

3つは共通の **部品データ（JSON）形式** でつながっています → [spec/part-spec.md](spec/part-spec.md)

## 使い方（Webアプリ）

1. `docs/index.html` をブラウザで開く（GitHub Pages で公開した場合はそのURL）
2. 部品の写真を入れる（参考表示用）
3. 近い形のテンプレートを選ぶ。なければ「AIで作った部品データを使う」から、Claude / Gemini が作ったJSONを貼り付け
4. 寸法図の青いボックスに、ノギスで測った値（mm）を入れる。右の3Dプレビューと外形サイズで確認
5. 手順4で Bambu Studio の設定（積層ピッチ・サポート・ブリム・壁・充填・素材）と理由を確認。「設定メモをコピー」や .txt 保存もできる
6. 「STLをダウンロード」→ Bambu Studio に読み込み、設定メモのとおりにしてスライス・印刷

### Bambu Studio の設定メモ

形から自動で判断し、部品データに `print` 欄（AIやテンプレートの指示）があればそれを優先します。

| 判断材料 | 出す設定 |
|---|---|
| 部品の大きさ | 積層ピッチ（0.08 Extra Fine 〜 0.20 Standard のどのプリセットか） |
| 45°より寝た下向きの面の広さ | サポートの有効化・タイプ（tree(auto)）。小さな穴の天井や短い橋渡しはサポートなし |
| 造形台に付く面積・背の高さ | ブリムの要否 |
| 大きさ・体積 | 壁のループ数、充填密度（ジャイロイド） |
| 用途（AIが判断） | 素材（PLA / PETG / ASA / TPU） |

前提はノズル0.4mm・Bambu Lab のプリンター（X1 / P1 / A1）です。判定ルールは [spec/part-spec.md](spec/part-spec.md) にあります。

### 組み込みテンプレート

| テンプレート | 用途の例 |
|---|---|
| スペーサー・カラー | ネジのスペーサー、軸のカラー、ブッシュ |
| L字ブラケット | 棚受け、補強金具、取付ステー |
| つまみ（Dカット軸用） | 家電・ボリュームのつまみ |
| 穴あきプレート | ステー、補修板 |
| パイプのキャップ | 椅子の脚キャップ、パイプ端の保護 |

## フォルダ構成

```
3d-tools/
├── docs/                    Webアプリ本体（GitHub Pages で公開するフォルダ）
│   ├── index.html           画面
│   ├── app.js               写真・寸法入力・3D表示・STL出力の処理
│   ├── templates.js         組み込みテンプレート（部品データ形式）
│   ├── mesh.js              すき間のないメッシュ化とSTL書き出し（Nodeと共通）
│   ├── print-advice.js      Bambu Studio の設定アドバイス（Nodeと共通）
│   ├── ai-prompt.js         「AIへの依頼文」（自動生成）
│   └── vendor.js            three.js + JSCAD をまとめたもの（自動生成）
├── prompts/part-designer.md AIへの指示の元データ（ここを直す）
├── skills/photo-to-stl/     Claudeスキル
├── gemini/                  Gemini Gem 用の指示文と作り方
├── spec/part-spec.md        部品データ形式の説明
├── examples/                部品データの見本
└── tools/                   ビルド・テスト・コマンド版STL出力
```

## 開発

```bash
npm install          # ライブラリを入れる
npm test             # 全テンプレートと見本が正しい立体になるか確認
npm run build        # vendor.js と AI用指示ファイルを作り直す
node tools/spec-to-stl.mjs examples/cable-clip.json clip.stl d=10   # コマンドでSTL＋設定メモを出力
```

- AIへの指示を変えたいとき → `prompts/part-designer.md` を直して `npm run build:prompt`
  （Webアプリ・Claudeスキル・Gem 用のファイルがまとめて更新されます）
- テンプレートを増やしたいとき → `docs/templates.js` に追加して `npm test`

### GitHub Pages で公開する

リポジトリの Settings → Pages → Branch を `main`、フォルダを `/docs` にして保存。
数分後に `https://<ユーザー名>.github.io/3d-tools/` で開けます（スマホからも使えます）。

## Claudeスキルとして使う

`skills/photo-to-stl/` フォルダを zip にして、Claude の「設定 → 機能 → スキル」からアップロードします。
その後、Claude に部品の写真を送って「この部品を3Dプリントで複製したい」と頼むと使われます。

## 今後やりたいこと（ロードマップ）

- [ ] テンプレートを増やす（フック、クリップ、ブッシュ、ギア、ネジ付きノブ など）
- [ ] 写真に定規が写っているとき、写真上で2点をクリックしておおよその寸法を測る機能
- [ ] Webアプリから Gemini API / Claude API を直接呼んで、写真→部品データを自動化
- [ ] 設定入りの 3MF（Bambu Studio のプロジェクト）での書き出し — 読み込むだけで積層ピッチやサポートが設定済みになる
- [ ] 3D Tools に別のツールを追加（例: 収納トレイ・工具ホルダーの生成）
- [ ] まれに残るメッシュの小さなすき間（ブーリアン演算由来）を完全になくす

## ライセンス

MIT
