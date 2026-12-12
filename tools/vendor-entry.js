// 画面用のライブラリを docs/vendor.js にまとめるための入口（three.js と操作用のOrbitControls）。
// 形の計算用ライブラリ（JSCAD）は Worker 用に別ファイル docs/vendor-jscad.js にしている。
// ビルド: npm run build:vendor
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

window.THREE = THREE;
window.OrbitControls = OrbitControls;
