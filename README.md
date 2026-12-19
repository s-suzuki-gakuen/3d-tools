# 3D Tools

**Webアプリ（部品複製）: https://s-suzuki-gakuen.github.io/3d-tools/**

職員向けの使い方ガイド（画面の画像つき）: https://s-suzuki-gakuen.github.io/3d-tools/guide.html

3Dプリントまわりの自作ツール集です。最初のツールは **部品複製**：壊れた部品・なくしたパーツを **いろいろな角度から撮った写真** からAIが形と寸法を読み取り、3Dプリント用の **STL** と **Bambu Studio の印刷設定メモ** にします。

**写真が多く、角度がそろっているほど正確になります。** 寸法は写真に写した定規から推定し、穴やはめ合いなど大事な寸法だけ実測します。

```
① 写真を撮る（向き・定規を記録） → ② AIに送る → ③ AIの部品データを貼る → ④ 要実測の寸法だけ測る → ⑤ Bambu Studio の設定を確認 → ⑥ STLをダウンロード
```

- **Webアプリ**（`docs/`）… ブラウザだけで動く。インストール不要、写真はアプリから外部に送信しない
- **Gemini スキル／Gem**（`gemini/`）… Gemini に写真を送ると部品データを作る（学内の Gemini だけで使える。API不要）
- **Claudeスキル**（`skills/photo-to-stl/`）… Claude に写真を送ると、部品データを作り、STLと設定メモまで出せる

3つは共通の **部品データ（JSON）形式** でつながっています → [spec/part-spec.md](spec/part-spec.md)

## 使い方（Webアプリ）

1. https://s-suzuki-gakuen.github.io/3d-tools/ をブラウザで開く
2. **写真を撮って入れる**：正面・上面・側面・底面・斜め・細部のアップなど。定規を部品の横に同じ高さで置く。
   JPEG・PNG のほか、iPhone の標準形式（**HEIC**）もそのまま入れられます（ページの中で JPEG に変換します。数秒かかります）
   写真ごとに向きと「定規が写っている」を選ぶと、**写真の充実度**と、次に撮ると精度が上がる角度が出ます
3. **AIに送る**：①「依頼文をコピー」（スキル／Gem なら「写真の一覧をコピー」）→ AIのチャットに貼る → ②「写真1をコピー」「写真2をコピー」…と1枚ずつコピーして貼る → 送る
4. **AIの返事を貼る**：返事をまるごと貼って「読み込む」。エラーが出たら「エラーをAIに伝える文をコピー」でAIに直してもらう
5. **大事な寸法を測る**：オレンジの「要実測」だけノギスで測って入れる。ほかは写真からの推定値（確度と根拠つき）。AIが「追加で撮るとよい写真」を出したら、撮り足して2〜3をやり直すと精度が上がる
6. **Bambu Studio の設定を確認**して、**STLをダウンロード** → Bambu Studio で印刷

### 印刷後の微調整（逆引き）

ダウンロードしたSTLの中には、そのときの部品データと寸法が入っています。ページを閉じた後でも、
**そのSTLを手順3の「保存したSTL・JSONを開く」で開く（またはページに落とす）と、保存したときの寸法で続きから直せます。**
写真の貼り直しや測り直しは要りません。

- 埋め込みには、バイナリSTLの三角形ごとの予備欄（2バイト）を使います。Bambu Studio はこの欄を読み飛ばすので、形や読み込みに影響しません（`docs/stl-data.js`）
- Bambu Studio など別のソフトで「STLとして保存し直した」ファイルには残りません。ダウンロードしたSTLそのものを保管してください

### Bambu Studio の設定メモ

形から自動で判断し、部品データに `print` 欄（AIの指示）があればそれを優先します。

| 判断材料 | 出す設定 |
|---|---|
| 部品の大きさ | 積層ピッチ（0.08 Extra Fine 〜 0.20 Standard のどのプリセットか） |
| 45°より寝た下向きの面の広さ | サポートの有効化・タイプ（tree(auto)）。小さな穴の天井や短い橋渡しはサポートなし |
| 造形台に付く面積・背の高さ | ブリムの要否 |
| 大きさ・体積 | 壁のループ数、充填密度（ジャイロイド） |
| 用途（AIが判断） | 素材（PLA / PETG / ASA / TPU） |

前提はノズル0.4mm・Bambu Lab のプリンター（X1 / P1 / A1）です。判定ルールは [spec/part-spec.md](spec/part-spec.md) にあります。

## フォルダ構成

```
3d-tools/
├── docs/                    Webアプリ本体（GitHub Pages で公開するフォルダ）
│   ├── index.html           画面
│   ├── guide.html           職員向けの使い方ガイド（画像は guide-img/）
│   ├── app.js               写真・寸法入力・3D表示・STL出力の処理
│   ├── geom-worker.js       AIの形のプログラムを画面から切り離して動かす仕組み（Web Worker）
│   ├── mesh.js              すき間のないメッシュ化とSTL書き出し（Nodeと共通）
│   ├── heic.js              iPhoneの写真（HEIC）をJPEGに変換する仕組み（Web Worker）
│   ├── stl-data.js          STLへの部品データの埋め込み・取り出し（逆引き。Nodeと共通）
│   ├── print-advice.js      Bambu Studio の設定アドバイス（Nodeと共通）
│   ├── ai-prompt.js         「AIへの依頼文」（自動生成）
│   ├── vendor.js            three.js をまとめたもの（自動生成）
│   ├── vendor-heif.js       libheif（HEICの変換）。HEICの写真を入れたときだけ読み込む（自動生成）
│   ├── vendor-heif.LICENSE.txt  libheif のライセンス文（自動生成）
│   └── vendor-jscad.js      JSCAD（形の計算）をまとめたもの。Worker 内だけで使う（自動生成）
├── prompts/part-designer.md AIへの指示の元データ（ここを直す）
├── skills/photo-to-stl/     Claudeスキル
├── gemini/                  Gemini Gem 用の指示文と作り方
├── spec/part-spec.md        部品データ形式の説明
├── examples/                部品データの見本（AIの出力例・テスト用）
└── tools/                   ビルド・テスト・コマンド版STL出力
```

## 開発

### 手元で動かす
安全のため形の計算を Web Worker で動かしているので、`docs/index.html` をダブルクリックで開くと計算できません。簡易サーバーで開きます。

```bash
cd docs && python3 -m http.server 8000   # → ブラウザで http://localhost:8000/
```

### コマンド

```bash
npm install          # ライブラリを入れる
npm test             # 見本の部品データが正しい立体になるか確認
npm run build        # vendor.js と AI用指示ファイルを作り直す
node tools/spec-to-stl.mjs examples/cable-clip.json clip.stl d=10   # コマンドでSTL＋設定メモを出力
```

- AIへの指示を変えたいとき → `prompts/part-designer.md` を直して `npm run build:prompt`
  （Webアプリ・Claudeスキル・Gem 用のファイルがまとめて更新されます）
- 見本を増やしたいとき → `examples/` にJSONを追加して `npm test`

### GitHub Pages で公開する

リポジトリの Settings → Pages → Branch を `main`、フォルダを `/docs` にして保存。

数分後に `https://<ユーザー名>.github.io/3d-tools/` で開けます（スマホからも使えます）。

## Claudeスキルとして使う

`skills/photo-to-stl/` フォルダを zip にして、Claude の「設定 → 機能 → スキル」からアップロードします。
その後、Claude に部品の写真を送って「この部品を3Dプリントで複製したい」と頼むと使われます。

## 今後やりたいこと（ロードマップ）

- [ ] 写真の上で定規の2点と部品の2点をクリックして、寸法をその場で測る機能（AIの推定の確認用）
- [ ] 学内の Gemini で実際の部品写真を使った精度の検証
- [ ] Webアプリから Gemini API / Claude API を直接呼んで、写真→部品データを自動化
- [ ] 設定入りの 3MF（Bambu Studio のプロジェクト）での書き出し — 読み込むだけで積層ピッチやサポートが設定済みになる
- [ ] 3D Tools に別のツールを追加（例: 収納トレイ・工具ホルダーの生成）
- [ ] まれに残るメッシュの小さなすき間（ブーリアン演算由来）を完全になくす

## セキュリティ

- 静的なページで、写真・寸法・作ったデータをどこにも送信しません。外部のサイトから何も読み込みません
- CSP（Content-Security-Policy）で、ページ自身のファイル以外の読み込みと、すべての通信を禁止しています
- AIが書いた「形のプログラム」は Web Worker の中で動かし、画面・写真・通信・ページ移動に触れられないようにしています。10秒で終わらないものは止めます

詳しくは `docs/index.html` 先頭のCSPと `docs/geom-worker.js` のコメントを見てください。

## ライセンス

MIT（`docs/vendor-heif.js` は [libheif](https://github.com/strukturag/libheif) を [libheif-js](https://github.com/catdad-experiments/libheif-js) 1.23.7 から変更せずに入れたもので、LGPL-3.0 です）
