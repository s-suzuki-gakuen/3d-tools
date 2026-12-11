// ブラウザ用ライブラリをひとつのファイル(docs/vendor.js)にまとめるための入口。
// ビルド: npm run build:vendor
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import * as jscad from '@jscad/modeling';

window.THREE = THREE;
window.OrbitControls = OrbitControls;
window.jscad = jscad;
