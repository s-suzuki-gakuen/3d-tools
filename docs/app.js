/* 3D Tools / 部品複製 — 写真と実測寸法から部品のSTLを作る Webアプリ
 * 流れ: 写真 → 形（テンプレート or AIの部品データ） → 寸法入力 → STL
 * 依存: vendor.js（three.js, OrbitControls, JSCAD をまとめたもの）, templates.js
 */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const SPEC_FORMAT = '3d-tools/part@1';

  const state = {
    photos: [],        // { url, name }
    activePhoto: -1,
    spec: null,        // 現在の部品データ
    values: {},        // id -> 数値
    geom: null,        // 直近に作れた JSCAD geom3
    templateId: null
  };

  // ---------------------------------------------------------------- 写真
  const drop = $('#drop'), fileInput = $('#file');
  drop.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => { addPhotos(fileInput.files); fileInput.value = ''; });
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => addPhotos(e.dataTransfer.files));

  function addPhotos(files) {
    for (const f of files) {
      if (!f.type.startsWith('image/')) continue;
      state.photos.push({ url: URL.createObjectURL(f), name: f.name });
    }
    if (state.activePhoto < 0 && state.photos.length) state.activePhoto = 0;
    renderPhotos();
  }
  function renderPhotos() {
    const box = $('#photos');
    box.innerHTML = '';
    state.photos.forEach((ph, i) => {
      const fig = document.createElement('figure');
      if (i === state.activePhoto) fig.className = 'active';
      fig.innerHTML = `<img alt="">`;
      fig.querySelector('img').src = ph.url;
      fig.title = ph.name;
      const del = document.createElement('button');
      del.className = 'del'; del.textContent = '×'; del.title = '削除';
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        URL.revokeObjectURL(ph.url);
        state.photos.splice(i, 1);
        if (state.activePhoto >= state.photos.length) state.activePhoto = state.photos.length - 1;
        renderPhotos();
      });
      fig.appendChild(del);
      fig.addEventListener('click', () => { state.activePhoto = i; renderPhotos(); });
      box.appendChild(fig);
    });
    const ref = $('#photoRef');
    if (state.activePhoto >= 0) {
      ref.innerHTML = '<p class="panel-title">参考写真（手順1で選んだもの）</p><img alt="参考写真">';
      ref.querySelector('img').src = state.photos[state.activePhoto].url;
    } else ref.innerHTML = '';
  }

  // ---------------------------------------------------------------- テンプレート
  function renderTemplates() {
    const box = $('#templates');
    box.innerHTML = '';
    for (const t of window.PART_TEMPLATES) {
      const b = document.createElement('button');
      b.className = 'tpl' + (state.templateId === t.id ? ' active' : '');
      b.innerHTML = `<b></b><small></small>`;
      b.querySelector('b').textContent = t.name;
      b.querySelector('small').textContent = t.description;
      b.addEventListener('click', () => { state.templateId = t.id; renderTemplates(); loadSpec(t); });
      box.appendChild(b);
    }
  }

  // ---------------------------------------------------------------- 部品データの検証と読み込み
  function validateSpec(s) {
    const errs = [];
    if (!s || typeof s !== 'object') return ['JSONのオブジェクトではありません'];
    if (s.format !== SPEC_FORMAT) errs.push(`format が "${SPEC_FORMAT}" ではありません`);
    if (!s.name) errs.push('name がありません');
    if (!Array.isArray(s.params) || !s.params.length) errs.push('params（寸法の一覧）がありません');
    else s.params.forEach((p, i) => {
      if (!p.id || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(p.id)) errs.push(`params[${i}] の id が不正です`);
      if (typeof p.default !== 'number') errs.push(`params[${i}] (${p.id}) の default が数値ではありません`);
    });
    if (!s.drawing || !s.drawing.svg) errs.push('drawing.svg（寸法図）がありません');
    if (typeof s.code !== 'string' || !s.code.trim()) errs.push('code（形を作るプログラム）がありません');
    if (s.print != null && typeof s.print !== 'object') errs.push('print（印刷設定）はオブジェクトで書いてください');
    return errs;
  }

  function loadSpec(spec) {
    state.spec = JSON.parse(JSON.stringify(spec));
    state.values = {};
    for (const p of state.spec.params) state.values[p.id] = p.default;
    $('#partName').textContent = '寸法図 — ' + state.spec.name;
    $('#partDesc').textContent = (state.spec.description || '') +
      (state.spec.photosNote ? '　［AIのメモ］' + state.spec.photosNote : '') +
      (Array.isArray(state.spec.simplified) && state.spec.simplified.length ? '　［簡略化した部分］' + state.spec.simplified.join('／') : '') +
      '　実測値を入れてください。';
    $('#fname').value = (state.spec.id || state.spec.name || 'part').replace(/[^\w぀-ヿ一-鿿-]+/g, '_');
    renderDrawing();
    renderParamTable();
    rebuild();
    $('#s3').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function sanitizeSvg(markup) {
    // AIが作った図を安全に表示するため、script と on*= 属性と外部参照を取り除く
    const doc = new DOMParser().parseFromString(
      `<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`, 'image/svg+xml');
    if (doc.querySelector('parsererror')) return null;
    doc.querySelectorAll('script, foreignObject, image, use, a').forEach(n => n.remove());
    doc.querySelectorAll('*').forEach(n => {
      for (const a of [...n.attributes]) {
        if (/^on/i.test(a.name) || /href/i.test(a.name)) n.removeAttribute(a.name);
      }
    });
    return doc.documentElement.innerHTML;
  }

  // ---------------------------------------------------------------- 寸法図と入力ボックス
  function renderDrawing() {
    const stage = $('#stage');
    const d = state.spec.drawing;
    const vb = (d.viewBox || '0 0 400 260').split(/[\s,]+/).map(Number);
    const inner = sanitizeSvg(d.svg);
    stage.innerHTML = `<svg viewBox="${vb.join(' ')}" xmlns="http://www.w3.org/2000/svg">
      <defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M0 1 L10 5 L0 9 z" fill="#1f5fa8"/></marker></defs>
      ${inner == null ? '<text x="10" y="30" fill="#b3261e">寸法図を表示できませんでした（SVGの書式エラー）</text>' : inner}
    </svg>`;
    const anchors = d.anchors || {};
    let fallbackY = 0;
    for (const p of state.spec.params) {
      let pos = anchors[p.id];
      if (!Array.isArray(pos)) { pos = [vb[0] + vb[2] + 10, vb[1] + 14 + fallbackY]; fallbackY += 30; }
      const box = document.createElement('div');
      box.className = 'dimbox';
      box.dataset.id = p.id;
      box.style.left = ((pos[0] - vb[0]) / vb[2] * 100) + '%';
      box.style.top = ((pos[1] - vb[1]) / vb[3] * 100) + '%';
      box.title = p.label + (p.hint ? '：' + p.hint : '');
      box.innerHTML = `<label></label><input type="number" inputmode="decimal"><span></span>`;
      box.querySelector('label').textContent = p.id;
      box.querySelector('span').textContent = p.unit || 'mm';
      const inp = box.querySelector('input');
      inp.step = p.step || 0.1;
      inp.value = state.values[p.id];
      inp.setAttribute('aria-label', p.label);
      inp.addEventListener('input', () => setValue(p.id, inp.value, inp));
      inp.addEventListener('focus', () => highlight(p.id, true));
      inp.addEventListener('blur', () => highlight(p.id, false));
      stage.appendChild(box);
    }
  }

  function renderParamTable() {
    const t = $('#paramTable');
    t.innerHTML = '<tr><th></th><th>寸法</th><th>値</th><th>測り方</th></tr>';
    for (const p of state.spec.params) {
      const tr = document.createElement('tr');
      tr.dataset.id = p.id;
      tr.innerHTML = `<td class="id"></td><td class="label"></td><td><input type="number" inputmode="decimal"> <span class="muted"></span></td><td class="hint"></td>`;
      tr.querySelector('.id').textContent = p.id;
      tr.querySelector('.label').textContent = p.label;
      tr.querySelector('.muted').textContent = p.unit || 'mm';
      const range = (p.min != null || p.max != null) ? `（範囲 ${p.min ?? '−'}〜${p.max ?? '−'}）` : '';
      tr.querySelector('.hint').textContent = (p.hint || '') + range;
      const inp = tr.querySelector('input');
      inp.step = p.step || 0.1;
      inp.value = state.values[p.id];
      inp.addEventListener('input', () => setValue(p.id, inp.value, inp));
      inp.addEventListener('focus', () => highlight(p.id, true));
      inp.addEventListener('blur', () => highlight(p.id, false));
      t.appendChild(tr);
    }
  }

  function highlight(id, on) {
    document.querySelectorAll(`.dimbox[data-id="${id}"]`).forEach(b => b.classList.toggle('hl', on));
  }

  let rebuildTimer = null;
  function setValue(id, raw, source) {
    const v = parseFloat(raw);
    const p = state.spec.params.find(q => q.id === id);
    const bad = !Number.isFinite(v) || (p.min != null && v < p.min) || (p.max != null && v > p.max);
    document.querySelectorAll(`[data-id="${id}"]`).forEach(el => {
      el.classList.toggle('bad', bad);
      const inp = el.querySelector('input');
      if (inp && inp !== source) inp.value = raw;
    });
    if (Number.isFinite(v)) state.values[id] = v;
    clearTimeout(rebuildTimer);
    rebuildTimer = setTimeout(rebuild, 250);
  }

  // ---------------------------------------------------------------- 形の生成
  function runSpecCode(spec, values) {
    // eslint-disable-next-line no-new-func
    const fn = new Function('p', 'jscad', '"use strict";\n' + spec.code);
    let out = fn(Object.freeze({ ...values }), window.jscad);
    if (Array.isArray(out)) {
      out = out.flat(Infinity);
      out = out.length === 1 ? out[0] : window.jscad.booleans.union(...out);
    }
    if (!out || !window.jscad.geometries.geom3.isA(out)) throw new Error('code が立体（geom3）を返しませんでした');
    return out;
  }

  function msg(text, cls) { const m = $('#msg'); m.textContent = text; m.className = cls || ''; }

  function rebuild() {
    if (!state.spec) return;
    const badParams = state.spec.params.filter(p => {
      const v = state.values[p.id];
      return (p.min != null && v < p.min) || (p.max != null && v > p.max);
    });
    try {
      const t0 = performance.now();
      const g = runSpecCode(state.spec, state.values);
      const polys = window.jscad.geometries.geom3.toPolygons(g);
      if (!polys.length) throw new Error('形が空になりました（寸法の組み合わせを確認してください）');
      state.geom = g;
      showGeometry(g);
      const [[x0, y0, z0], [x1, y1, z1]] = window.jscad.measurements.measureBoundingBox(g);
      const vol = window.jscad.measurements.measureVolume(g);
      $('#bbox').innerHTML = `外形サイズ <b>${fmt(x1 - x0)} × ${fmt(y1 - y0)} × ${fmt(z1 - z0)}</b> mm ・ 体積 ${fmt(vol / 1000)} cm³`;
      const ms = Math.round(performance.now() - t0);
      if (badParams.length) msg('範囲外の寸法があります: ' + badParams.map(p => `${p.id}（${p.label}）`).join('、'), 'err');
      else if (!window.tools3dMesh.isWatertight(triangles(g))) msg(`形を更新しました（${ms} ms）。メッシュに小さなすき間があります — 多くのスライサーは読み込み時に自動修復します`, 'ok');
      else msg(`形を更新しました（${ms} ms）`, 'ok');
      renderAdvice(g);
      $('#dlStl').disabled = false; $('#dlSpec').disabled = false; $('#dlMemo').disabled = false;
    } catch (e) {
      msg('形を作れませんでした: ' + e.message, 'err');
      $('#dlStl').disabled = true; $('#dlMemo').disabled = true;
    }
  }
  // ---------------------------------------------------------------- Bambu Studio の設定アドバイス
  let lastAdvice = null;
  function renderAdvice(g) {
    const adv = window.tools3dPrint.advise(triangles(g), state.spec);
    lastAdvice = adv;
    const t = $('#adviceTable');
    t.innerHTML = '<tr><th>場所</th><th>設定</th><th>おすすめ</th><th>理由</th></tr>';
    for (const it of adv.items) {
      const tr = document.createElement('tr');
      tr.innerHTML = '<td class="tab"></td><td class="set"></td><td class="val"></td><td class="why"></td>';
      tr.querySelector('.tab').textContent = it.tab;
      tr.querySelector('.set').textContent = it.setting;
      tr.querySelector('.val').textContent = it.value;
      tr.querySelector('.why').textContent = it.reason;
      const b = document.createElement('span');
      b.className = 'badge' + (it.source === '部品データの指示' ? ' spec' : '');
      b.textContent = it.source === '部品データの指示' ? 'AI・テンプレート' : '自動';
      tr.querySelector('.set').appendChild(b);
      t.appendChild(tr);
    }
    const ul = $('#adviceNotes');
    ul.innerHTML = '';
    for (const n of adv.notes) { const li = document.createElement('li'); li.textContent = n; ul.appendChild(li); }
  }
  const memoText = () => window.tools3dPrint.toText(lastAdvice, state.spec ? state.spec.name : '');
  $('#copyAdvice').addEventListener('click', async () => {
    if (!lastAdvice) return;
    try { await navigator.clipboard.writeText(memoText()); $('#adviceMsg').textContent = 'コピーしました'; }
    catch { $('#adviceMsg').textContent = 'コピーできませんでした。「設定メモ(.txt)を保存」を使ってください'; }
  });

  const fmt = (n) => (Math.round(n * 100) / 100).toString();

  // 立体 → すき間のない三角形の配列（docs/mesh.js）
  function triangles(g) {
    return window.tools3dMesh.watertightTriangles(window.jscad.geometries.geom3.toPolygons(g));
  }

  // ---------------------------------------------------------------- 3D表示
  let renderer, scene, camera, controls, mesh, grid;
  function init3D() {
    const el = $('#view3d');
    const THREE = window.THREE;
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    el.prepend(renderer.domElement);
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x20262d);
    camera = new THREE.PerspectiveCamera(40, 4 / 3, 0.1, 5000);
    camera.up.set(0, 0, 1);
    camera.position.set(80, -100, 70);
    controls = new window.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x404850, 1.1));
    const dl = new THREE.DirectionalLight(0xffffff, 1.6); dl.position.set(60, -80, 120); scene.add(dl);
    const dl2 = new THREE.DirectionalLight(0xffffff, 0.5); dl2.position.set(-80, 60, 40); scene.add(dl2);
    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight;
      renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    };
    new ResizeObserver(resize).observe(el); resize();
    (function loop() { requestAnimationFrame(loop); controls.update(); renderer.render(scene, camera); })();
  }

  let lastSize = 0;
  function showGeometry(g) {
    const THREE = window.THREE;
    const tris = triangles(g);
    const pos = new Float32Array(tris.length * 9);
    tris.forEach((t, i) => t.forEach((v, j) => pos.set(v, i * 9 + j * 3)));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    if (mesh) { scene.remove(mesh); mesh.geometry.dispose(); }
    mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xe0753a, roughness: 0.55, metalness: 0.05, flatShading: true }));
    scene.add(mesh);
    geo.computeBoundingBox();
    const bb = geo.boundingBox, size = new THREE.Vector3(), center = new THREE.Vector3();
    bb.getSize(size); bb.getCenter(center);
    const maxDim = Math.max(size.x, size.y, size.z, 1);
    // 造形台のグリッド（10mm刻み）
    if (grid) scene.remove(grid);
    const gsize = Math.ceil(maxDim * 2 / 10) * 10;
    grid = new THREE.GridHelper(gsize, gsize / 10, 0x56606b, 0x343b43);
    grid.rotation.x = Math.PI / 2; grid.position.set(center.x, center.y, bb.min.z);
    scene.add(grid);
    // 大きさが大きく変わった時だけカメラを合わせ直す
    if (Math.abs(maxDim - lastSize) / Math.max(lastSize, 1) > 0.5) {
      controls.target.copy(center);
      camera.position.copy(center).add(new THREE.Vector3(1.1, -1.4, 1.0).multiplyScalar(maxDim * 1.3));
      lastSize = maxDim;
    }
  }

  // ---------------------------------------------------------------- STL出力（バイナリ）
  function toBinarySTL(g, name) { return window.tools3dMesh.binarySTL(triangles(g), name); }

  function download(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const baseName = () => ($('#fname').value.trim() || 'part').replace(/[\\/:*?"<>|]+/g, '_');

  $('#dlStl').addEventListener('click', () => {
    if (!state.geom) return;
    download(new Blob([toBinarySTL(state.geom, baseName())], { type: 'model/stl' }), baseName() + '.stl');
  });
  $('#dlSpec').addEventListener('click', () => {
    const out = JSON.parse(JSON.stringify(state.spec));
    out.params.forEach(p => { p.default = state.values[p.id]; });
    if (lastAdvice) out.bambuStudioMemo = memoText();
    download(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }), baseName() + '.json');
  });

  $('#dlMemo').addEventListener('click', () => {
    if (!lastAdvice) return;
    download(new Blob([memoText().replace(/\n/g, '\r\n')], { type: 'text/plain;charset=utf-8' }), baseName() + '_BambuStudio設定.txt');
  });

  // ---------------------------------------------------------------- AI連携
  $('#copyPrompt').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(window.TOOLS3D_AI_PROMPT); $('#specMsg').textContent = 'コピーしました。AIに貼り付けて写真を添付してください。'; }
    catch { $('#specText').value = window.TOOLS3D_AI_PROMPT; $('#specMsg').textContent = 'コピーできなかったので下の欄に表示しました。全選択してコピーしてください。'; }
  });
  $('#specFile').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    $('#specText').value = await f.text(); e.target.value = '';
    loadFromText();
  });
  $('#loadSpec').addEventListener('click', loadFromText);

  function loadFromText() {
    let txt = $('#specText').value.trim();
    // AIの返答をまるごと貼っても動くように、```json ... ``` や前後の文章を取り除く
    const fence = txt.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fence) txt = fence[1];
    const s = txt.indexOf('{'), e = txt.lastIndexOf('}');
    if (s >= 0 && e > s) txt = txt.slice(s, e + 1);
    let spec;
    try { spec = JSON.parse(txt); }
    catch (err) { $('#specMsg').textContent = 'JSONとして読めませんでした: ' + err.message; return; }
    const errs = validateSpec(spec);
    if (errs.length) { $('#specMsg').textContent = '部品データの形式エラー: ' + errs.join(' / '); return; }
    state.templateId = null; renderTemplates();
    $('#specMsg').textContent = '読み込みました: ' + spec.name;
    loadSpec(spec);
  }

  // ---------------------------------------------------------------- 起動
  if (!window.THREE || !window.jscad || !window.tools3dMesh || !window.tools3dPrint) {
    msg('ライブラリ（vendor.js / mesh.js / print-advice.js）を読み込めませんでした。', 'err');
    return;
  }
  init3D();
  renderTemplates();
  // 起動時は最初のテンプレートを表示（スクロールはしない）
  (function first() {
    const t = window.PART_TEMPLATES[0];
    state.templateId = t.id; renderTemplates();
    const scroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function () {};
    loadSpec(t);
    Element.prototype.scrollIntoView = scroll;
  })();

  // テスト・他ツール用に公開
  window.tools3d = { state, runSpecCode, toBinarySTL, validateSpec, loadSpec };
})();
