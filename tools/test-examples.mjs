// examples/ の部品データ（見本）が正しい立体になるかを確かめるテスト
// 実行: npm test
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { buildGeometry, toBinarySTL, toTriangles, isWatertight, describe } from './spec-to-stl.mjs';

const specs = [];
const exDir = new URL('../examples/', import.meta.url);
if (existsSync(exDir)) for (const f of readdirSync(exDir).filter(f => f.endsWith('.json'))) {
  specs.push({ src: 'examples/' + f, spec: JSON.parse(readFileSync(new URL(f, exDir), 'utf8')) });
}

let fail = 0;
for (const { src, spec } of specs) {
  try {
    if (spec.format !== '3d-tools/part@1') throw new Error('format が違います');
    for (const p of spec.params) if (!['photo', 'measure', 'measured'].includes(p.source)) throw new Error(`${p.id} の source がありません`);
    for (const p of spec.params) if (!(p.id in (spec.drawing.anchors || {}))) console.warn(`  ! ${src}: ${p.id} の入力ボックス位置(anchors)がありません`);
    const { geom } = buildGeometry(spec);
    const { triangles } = toBinarySTL(geom);
    const d = describe(geom);
    if (!triangles || d.volume_cm3 <= 0) throw new Error('形が空です');
    if (!isWatertight(toTriangles(geom))) throw new Error('メッシュにすき間があります（watertightではない）');
    console.log(`OK  ${src.padEnd(28)} ${d.size.join('×')} mm  ${d.volume_cm3} cm³  ${triangles} tris`);
  } catch (e) { fail++; console.log(`NG  ${src}: ${e.message}`); }
}
process.exit(fail ? 1 : 0);
