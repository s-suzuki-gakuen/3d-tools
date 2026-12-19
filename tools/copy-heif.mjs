// HEIC（iPhoneの写真）を変換するライブラリ libheif を docs/ にコピーする
// 実行: npm run build:vendor（中身は変えずにコピーし、ライセンス文も一緒に置く）
import { copyFileSync } from 'node:fs';

const from = (p) => new URL('../node_modules/libheif-js/libheif-wasm/' + p, import.meta.url);
const to = (p) => new URL('../docs/' + p, import.meta.url);
copyFileSync(from('libheif-bundle.js'), to('vendor-heif.js'));
copyFileSync(from('LICENSE'), to('vendor-heif.LICENSE.txt'));
console.log('更新: docs/vendor-heif.js, docs/vendor-heif.LICENSE.txt');
