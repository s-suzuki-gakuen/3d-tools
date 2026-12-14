/* STLファイルに「部品データ（寸法・形のプログラム）」を埋め込む／取り出す
 *
 * なぜ必要か: Webページは閉じると入力した寸法が消える。ダウンロードしたSTLをページに戻せば、
 * そのときの部品データと寸法がそのまま戻るようにする（逆引き）。
 *
 * しくみ:
 * - バイナリSTLは三角形1枚ごとに 2バイトの予備欄（attribute byte count）を持つ。
 *   Bambu Studio（と元になった PrusaSlicer の admesh）はこの欄を読み飛ばすので、形にも読み込みにも影響しない。
 * - その下位15ビットに、圧縮した部品データを順に詰める（最上位ビットは0のまま。
 *   一部のソフトが「色あり」の印として使うビットなので触らない）。
 * - 三角形が足りないときは、辺を中点で分割して三角形を増やす（形は変わらず、すき間もできない）。
 * - 先頭80バイトのヘッダには目印 "3d-tools part-data v1" を書く（"solid" では始めない）。
 *
 * ※ STLを別のソフトで保存し直すと、予備欄は消えて部品データは失われます。
 *
 * ブラウザ（window.tools3dStlData）と Node（require）の両方で使える。
 */
(function (root) {
  'use strict';
  const HEADER = '3d-tools part-data v1';
  const MAGIC = [0x33, 0x44, 0x54, 0x31];     // "3DT1"
  const BITS = 15;

  // ---- 圧縮（CompressionStream はブラウザと Node 18 以降の両方にある）
  async function streamBytes(bytes, Stream, kind) {
    const s = new Blob([bytes]).stream().pipeThrough(new Stream(kind));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  const deflate = (b) => streamBytes(b, CompressionStream, 'deflate-raw');
  const inflate = (b) => streamBytes(b, DecompressionStream, 'deflate-raw');

  // ---- CRC32（データが壊れていないかの確認用）
  const CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

  // ---- 三角形を増やす（辺を中点で分割。隣の三角形も一緒に分けるので、すき間はできない）
  const vkey = (v) => Math.round(v[0] * 1e4) + ',' + Math.round(v[1] * 1e4) + ',' + Math.round(v[2] * 1e4);
  function refine(tris, need) {
    while (tris.length < need) {
      const edges = new Map();
      tris.forEach((t, i) => {
        for (let k = 0; k < 3; k++) {
          const a = vkey(t[k]), b = vkey(t[(k + 1) % 3]);
          const key = a < b ? a + '|' + b : b + '|' + a;
          if (!edges.has(key)) edges.set(key, []);
          edges.get(key).push([i, k]);
        }
      });
      const used = new Uint8Array(tris.length), out = [];
      const split = new Map();   // 三角形番号 → 分割する辺の番号
      // 長い辺から順に、まだ使っていない2枚の組を分割する
      const cand = [...edges.values()].filter(e => e.length === 2).map(e => {
        const [i, k] = e[0], t = tris[i], a = t[k], b = t[(k + 1) % 3];
        return { e, len: Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) };
      }).sort((p, q) => q.len - p.len);
      let added = 0;
      for (const { e } of cand) {
        if (tris.length + added >= need) break;
        if (used[e[0][0]] || used[e[1][0]]) continue;
        used[e[0][0]] = used[e[1][0]] = 1;
        split.set(e[0][0], e[0][1]); split.set(e[1][0], e[1][1]);
        added += 2;
      }
      if (!added) break;
      tris.forEach((t, i) => {
        if (!split.has(i)) { out.push(t); return; }
        const k = split.get(i), a = t[k], b = t[(k + 1) % 3], c = t[(k + 2) % 3];
        const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
        out.push([a, m, c], [m, b, c]);
      });
      tris = out;
    }
    return tris;
  }

  /** 三角形と部品データ（JSON文字列）から、データ入りのバイナリSTL（ArrayBuffer）を作る */
  async function encode(tris, jsonText) {
    const z = await deflate(new TextEncoder().encode(jsonText));
    const payload = new Uint8Array(12 + z.length);
    payload.set(MAGIC, 0);
    new DataView(payload.buffer).setUint32(4, z.length, true);
    new DataView(payload.buffer).setUint32(8, crc32(z), true);
    payload.set(z, 12);
    const need = Math.ceil(payload.length * 8 / BITS);
    if (tris.length < need) tris = refine(tris.slice(), need);
    if (tris.length < need) throw new Error('部品データを入れる場所が足りません');

    const n = tris.length;
    const buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf);
    for (let i = 0; i < 80; i++) dv.setUint8(i, i < HEADER.length ? HEADER.charCodeAt(i) : 0x20);
    dv.setUint32(80, n, true);
    let bit = 0;   // payload を先頭ビットから15ビットずつ読む
    const take = () => {
      let w = 0;
      for (let j = 0; j < BITS; j++, bit++) {
        const byte = bit >> 3;
        const v = byte < payload.length ? (payload[byte] >> (7 - (bit & 7))) & 1 : 0;
        w = (w << 1) | v;
      }
      return w;
    };
    let o = 84;
    for (const [a, b, c] of tris) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      for (const x of [nx / len, ny / len, nz / len]) { dv.setFloat32(o, x, true); o += 4; }
      for (const v of [a, b, c]) for (let k = 0; k < 3; k++) { dv.setFloat32(o, v[k], true); o += 4; }
      dv.setUint16(o, bit < payload.length * 8 ? take() : 0, true); o += 2;
    }
    return buf;
  }

  /** STL（ArrayBuffer）から部品データ（JSON文字列）を取り出す。入っていなければ null */
  async function decode(buf) {
    const dv = new DataView(buf);
    if (buf.byteLength < 84) return null;
    const n = dv.getUint32(80, true);
    if (buf.byteLength !== 84 + n * 50) return null;           // バイナリSTLではない（ASCII等）
    let head = '';
    for (let i = 0; i < HEADER.length; i++) head += String.fromCharCode(dv.getUint8(i));
    if (head !== HEADER) return null;                           // 3D Tools で作ったSTLではない
    const words = new Uint16Array(n);
    for (let i = 0; i < n; i++) words[i] = dv.getUint16(84 + i * 50 + 48, true) & 0x7FFF;
    const readBytes = (start, count) => {
      const out = new Uint8Array(count);
      for (let j = 0; j < count * 8; j++) {
        const bit = start * 8 + j, w = Math.floor(bit / BITS), r = BITS - 1 - (bit % BITS);
        if (w >= n) return null;
        if ((words[w] >> r) & 1) out[j >> 3] |= 1 << (7 - (j & 7));
      }
      return out;
    };
    const h = readBytes(0, 12);
    if (!h || MAGIC.some((m, i) => h[i] !== m)) return null;
    const len = new DataView(h.buffer).getUint32(4, true), crc = new DataView(h.buffer).getUint32(8, true);
    const z = readBytes(12, len);
    if (!z || crc32(z) !== crc) throw new Error('STLの中の部品データが壊れています（別のソフトで保存し直した可能性があります）');
    return new TextDecoder().decode(await inflate(z));
  }

  const api = { encode, decode, HEADER };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.tools3dStlData = api;
})(typeof window !== 'undefined' ? window : globalThis);
