# Gemini（Gem）で使う

Gemini の **Gem**（カスタマイズしたGemini）に、写真から部品データJSONを作る係をやってもらいます。
STLの書き出しは 3D Tools のWebアプリ（部品複製）で行います。

## Gem の作り方

1. https://gemini.google.com を開き、左メニューの「Gem」→「Gem を作成」（または Gem マネージャー →「新しい Gem」）
2. 名前: `部品複製アシスタント（3D Tools）` など
3. 「カスタム指示」欄に [`gem-instructions.md`](gem-instructions.md) の中身を全部貼り付ける
   - 最初の `<!-- ... -->` の行は消してもOK
   - `https://<GitHubユーザー名>.github.io/3d-tools/` を自分のWebアプリのURLに書き換える
4. 保存

## 使い方

1. 作ったGemを開き、部品の写真（複数枚OK）を添付して「この部品を複製したい」と送る
2. 返ってきた ```json のブロックをコピー
3. Webアプリの手順2「AIで作った部品データを使う」に貼り付けて「読み込む」
4. 寸法図の青いボックスに実測値を入れて、STLをダウンロード

> Gem の指示文は Claude スキルと同じ元ファイル（`prompts/part-designer.md`）から作っています。
> 指示を直したいときは元ファイルを編集して `npm run build:prompt` を実行してください。
