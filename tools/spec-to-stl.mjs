#!/usr/bin/env node
// 部品データ(JSON)から STL を作るコマンド（ブラウザなしで使える）
//
// 使い方:
//   node tools/spec-to-stl.mjs part.json                 → part.stl
//   node tools/spec-to-stl.mjs part.json out.stl D=12 H=8 → 寸法を上書きして出力
// STLと一緒に「<名前>_BambuStudio設定.txt」（印刷設定メモ）も書き出します。
// STLには部品データ（寸法）が埋め込まれるので、Webアプリの手順3で開くと寸法が戻ります。
//
// 必要: npm install（@jscad/modeling）
import { readFileSync, writeFileSync } from 'node:fs';
import * as jscadNs from '@jscad/modeling';
const jscad = jscadNs.default ?? jscadNs;
// docs/mesh.js（ブラウザと共通の、すき間のないメッシュ化とSTL書き出し）
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const meshPath = ['../docs/mesh.js', './mesh.js'].map(p => new URL(p, import.meta.url)).find(u => existsSync(u));
const mesh = require(fileURLToPath(meshPath));
const advicePath = ['../docs/print-advice.js', './print-advice.js'].map(p => new URL(p, import.meta.url)).find(u => existsSync(u));
const printAdvice = require(fileURLToPath(advicePath));
const dataPath = ['../docs/stl-data.js', './stl-data.js'].map(p => new URL(p, import.meta.url)).find(u => existsSync(u));
const stlData = require(fileURLToPath(dataPath));

/** 部品データ入りのSTL（Webアプリと同じ形式。アプリで開くと寸法が戻る） */
export async function toBinarySTLWithData(geom, spec, values) {
  const out = JSON.parse(JSON.stringify(spec));
  out.params.forEach(p => { if (values && p.id in values) p.default = values[p.id]; });
  out.savedAt = new Date().toLocaleString('ja-JP');
  const buf = await stlData.encode(toTriangles(geom), JSON.stringify(out));
  return { buffer: Buffer.from(buf), triangles: new DataView(buf).getUint32(80, true) };
}

/** Bambu Studio の設定アドバイス（docs/print-advice.js と同じ判定） */
export function bambuAdvice(geom, spec) {
  return printAdvice.advise(toTriangles(geom), spec);
}
export const adviceText = (adv, name) => printAdvice.toText(adv, name);

export function buildGeometry(spec, overrides = {}) {
  const values = {};
  for (const p of spec.params) values[p.id] = p.default;
  Object.assign(values, overrides);
  const fn = new Function('p', 'jscad', '"use strict";\n' + spec.code);
  let out = fn(Object.freeze(values), jscad);
  if (Array.isArray(out)) {
    out = out.flat(Infinity);
    out = out.length === 1 ? out[0] : jscad.booleans.union(...out);
  }
  if (!out || !jscad.geometries.geom3.isA(out)) throw new Error('code が立体（geom3）を返しませんでした');
  return { geom: out, values };
}

export function toTriangles(geom) {
  return mesh.watertightTriangles(jscad.geometries.geom3.toPolygons(geom));
}

export function toBinarySTL(geom, name = 'part') {
  const tris = toTriangles(geom);
  return { buffer: Buffer.from(mesh.binarySTL(tris, name)), triangles: tris.length };
}

/** すべての辺がちょうど2つの三角形で共有されているか（＝すき間のない立体か） */
export const isWatertight = (tris) => mesh.isWatertight(tris);

export function describe(geom) {
  const [[x0, y0, z0], [x1, y1, z1]] = jscad.measurements.measureBoundingBox(geom);
  const r = (n) => Math.round(n * 100) / 100;
  return { size: [r(x1 - x0), r(y1 - y0), r(z1 - z0)], volume_cm3: r(jscad.measurements.measureVolume(geom) / 1000) };
}

// コマンドとして実行されたとき
if (import.meta.url === `file://${process.argv[1]}`) {
  const [, , specPath, ...rest] = process.argv;
  if (!specPath) { console.error('使い方: node tools/spec-to-stl.mjs part.json [out.stl] [ID=値 ...]'); process.exit(1); }
  const spec = JSON.parse(readFileSync(specPath, 'utf8'));
  let outPath = specPath.replace(/\.json$/i, '') + '.stl';
  const overrides = {};
  for (const a of rest) {
    const m = a.match(/^([A-Za-z_]\w*)=(-?[\d.]+)$/);
    if (m) overrides[m[1]] = parseFloat(m[2]); else outPath = a;
  }
  const { geom, values } = buildGeometry(spec, overrides);
  const { buffer, triangles } = await toBinarySTLWithData(geom, spec, values);
  writeFileSync(outPath, buffer);
  const d = describe(geom);
  console.log(`${spec.name}: ${outPath}`);
  console.log(`  寸法: ${Object.entries(values).map(([k, v]) => `${k}=${v}`).join(' ')}`);
  console.log(`  外形 ${d.size.join(' × ')} mm / 体積 ${d.volume_cm3} cm³ / 三角形 ${triangles}`);
  if (!isWatertight(toTriangles(geom))) console.log('  注意: メッシュにすき間があります（スライサーの自動修復を使ってください）');
  const adv = bambuAdvice(geom, spec);
  const memo = adviceText(adv, spec.name);
  const memoPath = outPath.replace(/\.stl$/i, '') + '_BambuStudio設定.txt';
  writeFileSync(memoPath, memo + '\n');
  console.log('\n' + memo + `\n\n（設定メモ: ${memoPath}）`);
}
