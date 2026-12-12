// 形の計算用ライブラリ JSCAD を docs/vendor-jscad.js にまとめるための入口。
// geom-worker.js の Worker の中だけで読み込む（画面側では使わない）。
// ビルド: npm run build:vendor
import * as jscad from '@jscad/modeling';

self.jscad = jscad;
