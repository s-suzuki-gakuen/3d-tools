/* Bambu Studio 向けの印刷設定アドバイス
 *
 * 1) 形から自動で判断する（大きさ → 積層ピッチ、下向きの面 → サポート、接地面積 → ブリム など）
 * 2) 部品データの "print" 欄（AIやテンプレートが書いた指示）があれば、そちらを優先する
 *
 * 前提: ノズル 0.4mm、Bambu Lab のプリンター（X1 / P1 / A1 シリーズ）と Bambu Studio の標準プリセット。
 * ブラウザ（window.tools3dPrint）と Node（require）の両方で使える。
 */
(function (root) {
  'use strict';

  // Bambu Studio の標準プロセスプリセット（0.4mmノズル）
  const PRESETS = [
    { h: 0.08, name: '0.08mm Extra Fine' },
    { h: 0.12, name: '0.12mm Fine' },
    { h: 0.16, name: '0.16mm Optimal' },
    { h: 0.20, name: '0.20mm Standard' }
  ];
  const presetName = (h) => (PRESETS.find(p => Math.abs(p.h - h) < 1e-6) || { name: h + 'mm' }).name;
  const r1 = (n) => Math.round(n * 10) / 10;

  /** 三角形の配列から、印刷に関係する形の特徴を測る */
  function analyze(tris) {
    let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const t of tris) for (const v of t) for (let i = 0; i < 3; i++) {
      if (v[i] < min[i]) min[i] = v[i];
      if (v[i] > max[i]) max[i] = v[i];
    }
    const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
    const COS = Math.cos(45 * Math.PI / 180) + 0.03;  // 45°ちょうどの面取りは対象外にする
    let bedArea = 0, totalArea = 0, volume = 0;
    const over = [];                                     // オーバーハングの三角形
    for (const [a, b, c] of tris) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz);
      if (!len) continue;
      const area = len / 2, z = nz / len;
      totalArea += area;
      volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
      const zc = (a[2] + b[2] + c[2]) / 3;
      if (z < -0.99 && Math.max(a[2], b[2], c[2]) < min[2] + 0.05) bedArea += area;
      else if (z < -COS && zc > min[2] + 0.2) over.push({ t: [a, b, c], area });
    }

    // オーバーハングを、つながっている塊ごとに分ける
    const key = (v) => Math.round(v[0] * 1e3) + ',' + Math.round(v[1] * 1e3) + ',' + Math.round(v[2] * 1e3);
    const parent = over.map((_, i) => i);
    const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const owner = new Map();
    over.forEach((o, i) => o.t.forEach(v => {
      const k = key(v);
      if (owner.has(k)) parent[find(i)] = find(owner.get(k)); else owner.set(k, i);
    }));
    const groups = new Map();
    over.forEach((o, i) => {
      const g = find(i);
      if (!groups.has(g)) groups.set(g, { area: 0, min: [Infinity, Infinity], max: [-Infinity, -Infinity] });
      const G = groups.get(g);
      G.area += o.area;
      for (const v of o.t) for (let j = 0; j < 2; j++) { G.min[j] = Math.min(G.min[j], v[j]); G.max[j] = Math.max(G.max[j], v[j]); }
    });
    const overhangs = [...groups.values()]
      .map(G => ({ area: G.area, span: Math.min(G.max[0] - G.min[0], G.max[1] - G.min[1]), extent: Math.hypot(G.max[0] - G.min[0], G.max[1] - G.min[1]) }))
      .filter(G => G.area > 0.5)
      .sort((p, q) => q.area - p.area);

    return { size, maxDim: Math.max(...size), bedArea, totalArea, volume: Math.abs(volume), overhangs };
  }

  /**
   * 印刷設定のおすすめを作る
   * @param tris  三角形の配列
   * @param spec  部品データ（print 欄・params を参照）
   * @returns { items: [{ tab, setting, value, reason, source }], notes: [...], metrics }
   */
  function advise(tris, spec) {
    const m = analyze(tris);
    const P = (spec && spec.print) || {};
    const items = [], notes = [];
    const add = (tab, setting, value, reason, fromSpec) =>
      items.push({ tab, setting, value, reason, source: fromSpec ? '部品データの指示' : '形から自動判定' });

    // --- 積層ピッチ
    let h, why;
    if (m.maxDim <= 12) { h = 0.08; why = `最大 ${r1(m.maxDim)}mm のとても小さい部品なので、細かく積むと形と寸法が正確になる`; }
    else if (m.maxDim <= 40) { h = 0.12; why = `最大 ${r1(m.maxDim)}mm の小さい部品。0.12mm にすると穴やカーブがきれいに出る`; }
    else if (m.maxDim <= 100) { h = 0.16; why = `最大 ${r1(m.maxDim)}mm。精度と時間のバランスがよい`; }
    else { h = 0.20; why = `最大 ${r1(m.maxDim)}mm の大きめの部品。標準設定で時間を短く`; }
    if (P.layerHeight) add('プリセット', '積層ピッチ（Layer height）', `${P.layerHeight} mm（${presetName(P.layerHeight)}）`, P.layerHeightReason || why, true);
    else add('プリセット', '積層ピッチ（Layer height）', `${h} mm（プロセス「${presetName(h)}」を選ぶ）`, why);

    // --- サポート
    const big = m.overhangs.filter(o => o.span > 6 || o.area > 40);
    const small = m.overhangs.filter(o => !big.includes(o));
    let sup, supWhy;
    if (big.length) {
      sup = '有効にする（Enable support）・タイプ: tree(auto)・しきい値角度 45°';
      supWhy = `下向きの面（45°より寝た面）が ${big.length} か所、合計約 ${Math.round(big.reduce((s, o) => s + o.area, 0))}mm² あり、宙に浮いて垂れるため`;
    } else if (small.length) {
      sup = 'なし';
      supWhy = `下向きの面は小さな穴の天井や短い橋渡し（幅 ${r1(Math.max(...small.map(o => o.span)))}mm 以下）だけなので、サポートなしで印刷できる`;
    } else {
      sup = 'なし';
      supWhy = '宙に浮く面がない（底面から真っすぐ積める形）';
    }
    if (P.supports) {
      const label = { none: 'なし', tree: '有効にする・タイプ: tree(auto)', normal: '有効にする・タイプ: normal(auto)', 'build-plate-only': '有効にする・「ビルドプレート上のみ（On build plate only）」' }[P.supports] || P.supports;
      add('サポート', 'サポート（Support）', label, P.supportNote || supWhy, true);
    } else add('サポート', 'サポート（Support）', sup, supWhy);

    // --- ブリム
    const tall = m.size[2] / Math.sqrt(Math.max(m.bedArea, 0.01));
    let brim = false, brimWhy;
    if (m.bedArea < 30) { brim = true; brimWhy = `造形台に付く面積が約 ${Math.round(m.bedArea)}mm² と小さく、印刷中にはがれやすい`; }
    else if (tall > 2.5) { brim = true; brimWhy = `底面のわりに背が高く（高さ ${r1(m.size[2])}mm）、倒れやすい`; }
    else brimWhy = `底面が約 ${Math.round(m.bedArea)}mm² あり、しっかり付く`;
    if (typeof P.brim === 'boolean') add('その他', 'ブリム（Brim type）', P.brim ? '外側のみ（Outer brim only）・幅 3mm' : 'なし（No-brim）', P.brimNote || brimWhy, true);
    else add('その他', 'ブリム（Brim type）', brim ? '外側のみ（Outer brim only）・幅 3mm' : 'auto のまま（付けなくてよい）', brimWhy);

    // --- 強度（壁・充填）
    const smallPart = m.maxDim <= 40;
    const walls = P.wallLoops || (smallPart ? 4 : 3);
    add('強度', '壁のループ数（Wall loops）', `${walls}`, P.wallLoops ? (P.strengthNote || '') :
      (smallPart ? '小さい部品は壁を厚くするとほぼ中身が詰まり、ネジ穴まわりも丈夫になる' : '部品として使うので標準(2)より1本多く'), !!P.wallLoops);
    const infill = P.infill || (m.volume < 2000 ? 40 : 25);
    add('強度', '充填密度（Sparse infill density）', `${infill}%・パターン: ジャイロイド（Gyroid）`, P.infill ? (P.strengthNote || '') :
      'ジャイロイドはどの方向の力にも強い。機能部品なので標準(15%)より多め', !!P.infill);

    // --- 素材
    if (P.material) add('フィラメント', '素材', P.material, P.materialNote || '', true);
    else add('フィラメント', '素材', 'PLA（屋外・車内・熱いところで使うなら PETG か ASA）', 'PLA は 50〜60℃ で柔らかくなるため、使う場所で選ぶ');

    // --- 注意点
    if (big.length && !P.supports) notes.push('サポートが必要な形です。サポートを外した面は少し荒れるので、見える面・はめ合う面にかかる場合は、部品の向きを変える・2つに分けて接着するなどでサポートなしにできないか、AIに相談してください。');
    notes.push('STLは印刷する向きで作ってあります。Bambu Studio に読み込んだら向きはそのまま（回転・「面で配置」は不要）。');
    const hasFit = spec && spec.params && spec.params.some(p => p.id === 'c');
    if (hasFit) notes.push('はめ合い部分があります。まず1個試し刷りして、きつい／ゆるいときはすき間 c を 0.05mm ずつ変えて作り直すのが近道です。');
    if (m.volume < 1500) notes.push('小さい部品は1層が早く終わって冷え切らず、形がだれることがあります。同じ部品を2〜3個並べて印刷すると冷却時間が取れてきれいに仕上がります（予備にもなります）。');
    if (m.bedArea > 0 && hasFit) notes.push('底面の穴が小さくなる「象の足」を防ぐため、品質タブの「象の足補正（Elephant foot compensation）」は初期値（0.15mm前後）のまま使ってください。');
    if (P.notes) for (const n of P.notes) notes.push(n);

    return { items, notes, metrics: m, layerHeight: P.layerHeight || h };
  }

  /** 人が読む・コピーするためのテキスト */
  function toText(adv, partName) {
    const lines = [`【Bambu Studio 設定メモ】${partName || ''}`.trim()];
    for (const it of adv.items) lines.push(`・${it.setting}: ${it.value}${it.reason ? `\n    理由: ${it.reason}` : ''}${it.source === '部品データの指示' ? '（部品データの指示）' : ''}`);
    if (adv.notes.length) { lines.push('', '【注意点】'); for (const n of adv.notes) lines.push('・' + n); }
    return lines.join('\n');
  }

  const api = { analyze, advise, toText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.tools3dPrint = api;
})(typeof window !== 'undefined' ? window : globalThis);
