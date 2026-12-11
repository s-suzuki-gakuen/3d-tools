/* JSCAD の立体を、すき間のない（watertight な）三角形の集まりに変換する。
 *
 * JSCAD のブーリアン演算の結果には「T字接合」（ある面の辺の途中に、隣の面の頂点が乗っている状態）が残り、
 * そのままSTLにすると一部のスライサーで「穴の空いたメッシュ」と判定される。
 * ここでは辺の途中に乗っている頂点を見つけてその辺に挿入し、多角形を重心から三角形に分割して直す。
 *
 * ブラウザ（window.photo2stlMesh）と Node（require）の両方で使える。
 */
(function (root) {
  'use strict';
  const EPS = 1e-3;           // mm。これより近い点は同じ点、これより辺に近い点は辺の上とみなす（1µm）
  const key = (v) => v.id;    // 溶接後の頂点番号

  /** polygons: 凸多角形の配列（JSCADの {vertices} でも、頂点配列でも可） → 三角形 [[a,b,c], ...] */
  function watertightTriangles(polygons) {
    // 1. EPS より近い頂点をひとつにまとめる（溶接）
    const verts = [];
    const weldGrid = new Map();
    const wc = (x) => Math.floor(x / EPS);
    function weld(v) {
      const cx = wc(v[0]), cy = wc(v[1]), cz = wc(v[2]);
      for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) for (let z = cz - 1; z <= cz + 1; z++) {
        const list = weldGrid.get(x + ',' + y + ',' + z);
        if (list) for (const r of list) {
          if (Math.abs(r[0] - v[0]) < EPS && Math.abs(r[1] - v[1]) < EPS && Math.abs(r[2] - v[2]) < EPS) return r;
        }
      }
      const r = [v[0], v[1], v[2]];
      r.id = verts.length;
      verts.push(r);
      const k = cx + ',' + cy + ',' + cz;
      if (!weldGrid.has(k)) weldGrid.set(k, []);
      weldGrid.get(k).push(r);
      return r;
    }
    const polys = polygons.map(poly => (Array.isArray(poly) ? poly : poly.vertices).map(weld)
      .filter((v, i, arr) => v !== arr[(i + 1) % arr.length])).filter(p => p.length >= 3);

    // 2. 頂点を格子で分ける（近くの頂点だけ調べて速くする）
    let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const v of verts) for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], v[i]); max[i] = Math.max(max[i], v[i]); }
    const diag = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) || 1;
    const cell = diag / 48;
    const ci = (x, i) => Math.floor((x - min[i]) / cell);
    const grid = new Map();
    for (const v of verts) {
      const k = ci(v[0], 0) + ',' + ci(v[1], 1) + ',' + ci(v[2], 2);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(v);
    }

    // 3. 辺の途中に乗っている頂点を探す
    const edgeCache = new Map();
    function pointsOnEdge(a, b) {
      const ck = a.id < b.id ? a.id + '|' + b.id : b.id + '|' + a.id;
      let hit = edgeCache.get(ck);
      if (!hit) {
        hit = [];
        const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const len2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
        if (len2 > EPS * EPS) {
          const lo = [0, 1, 2].map(i => ci(Math.min(a[i], b[i]) - EPS, i));
          const hi = [0, 1, 2].map(i => ci(Math.max(a[i], b[i]) + EPS, i));
          for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
            const list = grid.get(x + ',' + y + ',' + z);
            if (!list) continue;
            for (const v of list) {
              if (v === a || v === b) continue;
              const t = ((v[0] - a[0]) * d[0] + (v[1] - a[1]) * d[1] + (v[2] - a[2]) * d[2]) / len2;
              if (t <= 1e-9 || t >= 1 - 1e-9) continue;
              const px = a[0] + d[0] * t - v[0], py = a[1] + d[1] * t - v[1], pz = a[2] + d[2] * t - v[2];
              if (px * px + py * py + pz * pz < EPS * EPS) hit.push({ v, t });
            }
          }
        }
        edgeCache.set(ck, hit);
      }
      // 向き a→b に合わせて並べる
      const len2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 + (b[2] - a[2]) ** 2;
      return hit.map(h => ({ v: h.v, t: ((h.v[0] - a[0]) * (b[0] - a[0]) + (h.v[1] - a[1]) * (b[1] - a[1]) + (h.v[2] - a[2]) * (b[2] - a[2])) / len2 }))
        .sort((p, q) => p.t - q.t).map(h => h.v);
    }

    // 4. 頂点を挿入して三角形に分ける
    const tris = [];
    for (const poly of polys) {
      const ring = [];
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length];
        ring.push(a, ...pointsOnEdge(a, b));
      }
      if (ring.length === 3) { tris.push([ring[0], ring[1], ring[2]]); continue; }
      // 重心から扇形に分割（一直線に並んだ頂点があっても潰れた三角形にならない）
      const c = [0, 0, 0];
      for (const v of ring) { c[0] += v[0]; c[1] += v[1]; c[2] += v[2]; }
      c[0] /= ring.length; c[1] /= ring.length; c[2] /= ring.length;
      for (let i = 0; i < ring.length; i++) tris.push([c, ring[i], ring[(i + 1) % ring.length]]);
    }
    return cleanup(tris);
  }

  // 面積ゼロの三角形と、同じ場所で向きが逆の三角形の組（薄い隙間の名残り）を取り除く
  function cleanup(tris) {
    const out = new Map();
    for (const t of tris) {
      const ux = t[1][0] - t[0][0], uy = t[1][1] - t[0][1], uz = t[1][2] - t[0][2];
      const vx = t[2][0] - t[0][0], vy = t[2][1] - t[0][1], vz = t[2][2] - t[0][2];
      const area2 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      if (area2 < 1e-10) continue;
      const ks = t.map(key);
      if (ks[0] === undefined) { out.set('c' + out.size, { t, orient: 0 }); continue; } // 重心点を含む三角形はそのまま
      const sorted = [...ks].sort((x, y) => x - y).join('|');
      // 頂点の巡回順で向きを判定
      const i0 = ks.indexOf(Math.min(...ks));
      const orient = ks[(i0 + 1) % 3] < ks[(i0 + 2) % 3] ? 1 : -1;
      const prev = out.get(sorted);
      if (prev && prev.orient === -orient) { out.delete(sorted); continue; }
      if (!prev) out.set(sorted, { t, orient });
    }
    return [...out.values()].map(o => o.t);
  }

  /** 三角形 → バイナリSTL（ArrayBuffer） */
  function binarySTL(tris, name) {
    const buf = new ArrayBuffer(84 + tris.length * 50);
    const dv = new DataView(buf);
    const header = ('photo2stl ' + (name || 'part')).replace(/[^\x20-\x7e]/g, '_').slice(0, 79);
    for (let i = 0; i < header.length; i++) dv.setUint8(i, header.charCodeAt(i));
    dv.setUint32(80, tris.length, true);
    let o = 84;
    for (const [a, b, c] of tris) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      for (const n of [nx / len, ny / len, nz / len]) { dv.setFloat32(o, n, true); o += 4; }
      for (const v of [a, b, c]) for (let k = 0; k < 3; k++) { dv.setFloat32(o, v[k], true); o += 4; }
      dv.setUint16(o, 0, true); o += 2;
    }
    return buf;
  }

  /** すべての辺がちょうど2つの三角形で共有されているか（＝すき間のない立体か） */
  function isWatertight(tris) {
    const k = (v) => Math.round(v[0] * 1e5) + ',' + Math.round(v[1] * 1e5) + ',' + Math.round(v[2] * 1e5);
    const edges = new Map();
    for (const t of tris) for (let i = 0; i < 3; i++) {
      const a = k(t[i]), b = k(t[(i + 1) % 3]);
      const e = a < b ? a + '|' + b : b + '|' + a;
      edges.set(e, (edges.get(e) || 0) + 1);
    }
    for (const n of edges.values()) if (n !== 2) return false;
    return true;
  }

  const api = { watertightTriangles, binarySTL, isWatertight };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.photo2stlMesh = api;
})(typeof window !== 'undefined' ? window : globalThis);
