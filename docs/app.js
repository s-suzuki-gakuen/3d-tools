/* 3D Tools / 部品複製 — いろいろな角度の写真から部品のSTLを作る Webアプリ
 * 流れ: 写真（向き・定規を記録） → AIに送る → AIの部品データを貼る → 大事な寸法だけ実測 → Bambu Studio設定 → STL
 * 依存: vendor.js（three.js, OrbitControls, JSCAD）, mesh.js, print-advice.js, ai-prompt.js
 */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const SPEC_FORMAT = '3d-tools/part@1';

  const state = {
    photos: [],        // { url, name, view, ruler }
    activePhoto: -1,
    spec: null,        // 現在の部品データ
    values: {},        // id -> 数値
    measured: new Set(), // ユーザーが値を入れた「要実測」の寸法
    geom: null         // 直近に作れた JSCAD geom3
  };

  // 撮影の向き（AIへの写真一覧にもこの名前を使う）
  const VIEWS = ['正面', '背面', '左側面', '右側面', '上面', '底面', '斜め', '細部のアップ', '取付相手', 'その他'];
  const MAIN_VIEWS = ['正面', '背面', '左側面', '右側面', '上面', '底面'];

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
      state.photos.push({ url: URL.createObjectURL(f), name: f.name, view: '', ruler: true });
    }
    if (state.activePhoto < 0 && state.photos.length) state.activePhoto = 0;
    renderPhotos();
  }

  function renderPhotos() {
    const box = $('#photos');
    box.innerHTML = '';
    state.photos.forEach((ph, i) => {
      const card = document.createElement('div');
      card.className = 'pcard' + (i === state.activePhoto ? ' active' : '');
      card.innerHTML = `<figure><img alt=""><span class="pno"></span><button class="del" title="削除">×</button></figure>
        <select aria-label="撮った向き"></select>
        <label class="ruler"><input type="checkbox"> 定規が写っている</label>`;
      card.querySelector('img').src = ph.url;
      card.querySelector('.pno').textContent = '写真' + (i + 1);
      const sel = card.querySelector('select');
      sel.innerHTML = '<option value="">向きを選ぶ</option>' + VIEWS.map(v => `<option>${v}</option>`).join('');
      sel.value = ph.view;
      sel.classList.toggle('unset', !ph.view);
      sel.addEventListener('change', () => { ph.view = sel.value; sel.classList.toggle('unset', !ph.view); renderCoverage(); renderPhotoRef(); });
      const cb = card.querySelector('input');
      cb.checked = ph.ruler;
      cb.addEventListener('change', () => { ph.ruler = cb.checked; renderCoverage(); });
      card.querySelector('.del').addEventListener('click', (e) => {
        e.stopPropagation();
        URL.revokeObjectURL(ph.url);
        state.photos.splice(i, 1);
        if (state.activePhoto >= state.photos.length) state.activePhoto = state.photos.length - 1;
        renderPhotos();
      });
      card.querySelector('figure').addEventListener('click', () => { state.activePhoto = i; renderPhotos(); });
      box.appendChild(card);
    });
    renderCoverage();
    renderPhotoRef();
  }

  // 写真の充実度（向きの種類と定規の有無で評価）
  function coverage() {
    const views = new Set(state.photos.map(p => p.view).filter(Boolean));
    const main = MAIN_VIEWS.filter(v => views.has(v));
    const sides = (views.has('左側面') || views.has('右側面')) ? 1 : 0;
    const ruler = state.photos.filter(p => p.ruler).length;
    let score = main.length + (views.has('斜め') ? 1 : 0) + (views.has('細部のアップ') ? 1 : 0) + (ruler >= 2 ? 1 : 0);
    if (!ruler) score = Math.min(score, 3);
    const want = [];
    const need = (v, why) => { if (!views.has(v)) want.push(`${v}（${why}）`); };
    need('正面', '全体の形');
    need('上面', '奥行きと穴の位置');
    if (!sides) want.push('側面（左右どちらか。高さと段差）');
    need('底面', '裏側・穴が貫通しているか');
    need('斜め', '立体のつながり');
    need('細部のアップ', '穴・爪・はめ合い部分');
    if (sides && !(views.has('左側面') && views.has('右側面'))) want.push('反対側の側面（左右で形が違うとき）');
    need('背面', '正面と形が違うとき');
    if (ruler < 2) want.unshift('定規を部品の横に置いた写真をあと' + (2 - ruler) + '枚以上（寸法の基準になります）');
    const unset = state.photos.filter(p => !p.view).length;
    return { score: Math.min(score, 9), views: [...views], ruler, want, unset };
  }

  function renderCoverage() {
    const el = $('#coverage');
    if (!state.photos.length) { el.innerHTML = ''; return; }
    const c = coverage();
    const level = c.score >= 7 ? ['十分', 'good'] : c.score >= 4 ? ['ふつう', 'mid'] : ['少ない', 'low'];
    el.innerHTML = `<div class="cov-head"><b>写真の充実度：<span class="lv"></span></b>
      <span class="meter"><i></i></span><span class="muted cov-sum"></span></div><ul class="cov-want"></ul>`;
    el.querySelector('.lv').textContent = level[0];
    el.querySelector('.lv').className = 'lv ' + level[1];
    el.querySelector('.meter i').style.width = (c.score / 9 * 100) + '%';
    el.querySelector('.meter i').className = level[1];
    el.querySelector('.cov-sum').textContent =
      `${state.photos.length}枚・向き ${c.views.filter(v => MAIN_VIEWS.includes(v)).length}/6 方向・定規あり ${c.ruler}枚` +
      (c.unset ? `（向き未選択 ${c.unset}枚）` : '');
    const ul = el.querySelector('.cov-want');
    const items = c.want.slice(0, 4);
    if (!items.length) { const li = document.createElement('li'); li.textContent = '主な向きがそろっています。はめ合い部分のアップがあればさらに確実です。'; ul.appendChild(li); }
    else {
      const li0 = document.createElement('li'); li0.className = 'lead'; li0.textContent = '次に撮ると精度が上がる写真:'; ul.appendChild(li0);
      for (const w of items) { const li = document.createElement('li'); li.textContent = w; ul.appendChild(li); }
    }
  }

  function renderPhotoRef() {
    const ref = $('#photoRef');
    if (!state.photos.length) { ref.innerHTML = ''; return; }
    ref.innerHTML = '<p class="panel-title">写真（クリックで切り替え）</p><div class="ref-strip"></div><img class="ref-big" alt="参考写真">';
    const strip = ref.querySelector('.ref-strip');
    state.photos.forEach((ph, i) => {
      const b = document.createElement('button');
      b.className = i === state.activePhoto ? 'on' : '';
      b.textContent = (i + 1) + (ph.view ? ' ' + ph.view : '');
      b.addEventListener('click', () => { state.activePhoto = i; renderPhotos(); });
      strip.appendChild(b);
    });
    ref.querySelector('.ref-big').src = state.photos[state.activePhoto].url;
  }

  // ---------------------------------------------------------------- AIへの依頼文
  function photoListText() {
    if (!state.photos.length) return '（写真の一覧：アプリで写真を登録していません。添付した順に写真1、写真2…と数えてください）';
    const lines = ['【写真の一覧】この順番で写真を添付しています。'];
    state.photos.forEach((ph, i) => lines.push(`写真${i + 1}: ${ph.view || '向き不明'}${ph.ruler ? '（定規あり）' : ''}`));
    const extra = $('#partMemo').value.trim();
    if (extra) lines.push('', '【部品について】' + extra);
    return lines.join('\n');
  }
  async function copyText(text, msgEl) {
    try { await navigator.clipboard.writeText(text); msgEl.textContent = 'コピーしました。AIのチャットに貼り付け、写真を番号順に添付して送ってください。'; }
    catch { $('#specText').value = text; msgEl.textContent = 'コピーできなかったので、手順3の欄に表示しました。全選択してコピーしてください。'; }
  }
  $('#copyFull').addEventListener('click', () =>
    copyText(window.TOOLS3D_AI_PROMPT.replace(/\n---\n[\s\S]*$/, '') + '\n\n---\n' + photoListText() + '\n\n上の手順で部品データJSONを作ってください。', $('#aiMsg')));
  $('#copyList').addEventListener('click', () =>
    copyText(photoListText() + '\n\nこの部品を3Dプリントで複製したいので、部品データJSONを作ってください。', $('#aiMsg')));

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
    for (const k of ['simplified', 'morePhotos', 'photos']) if (s[k] != null && !Array.isArray(s[k])) errs.push(`${k} は配列で書いてください`);
    return errs;
  }

  const isMeasure = (p) => p.source === 'measure' && !state.measured.has(p.id);
  const CONF = { high: '高', medium: '中', low: '低' };

  function loadSpec(spec) {
    state.spec = JSON.parse(JSON.stringify(spec));
    state.values = {};
    state.measured = new Set();
    for (const p of state.spec.params) state.values[p.id] = p.default;
    $('#partName').textContent = '寸法図 — ' + state.spec.name;
    $('#partDesc').textContent = (state.spec.description || '') +
      ' オレンジの「要実測」の寸法をノギスで測って入れてください。それ以外は写真からの推定値です（気になれば直せます）。';
    renderAiNotes();
    $('#fname').value = (state.spec.id || state.spec.name || 'part').replace(/[^\w぀-ヿ一-鿿-]+/g, '_');
    renderDrawing();
    renderParamTable();
    rebuild();
    $('#s4').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // AIのメモ（推定・簡略化・追加で撮るとよい写真）
  function renderAiNotes() {
    const s = state.spec, box = $('#aiNotes');
    box.innerHTML = '';
    const add = (title, items, cls) => {
      if (!items || !items.length) return;
      const d = document.createElement('div');
      d.className = 'ainote ' + (cls || '');
      d.innerHTML = '<b></b><ul></ul>';
      d.querySelector('b').textContent = title;
      for (const t of items) { const li = document.createElement('li'); li.textContent = t; d.querySelector('ul').appendChild(li); }
      box.appendChild(d);
    };
    add('AIのメモ', s.photosNote ? [s.photosNote] : []);
    add('使った写真', (s.photos || []).map(p => `写真${p.no}（${p.view || ''}）: ${p.used || ''}`));
    add('簡略化した部分', s.simplified);
    add('追加で撮ると精度が上がる写真', s.morePhotos, 'more');
    if (s.morePhotos && s.morePhotos.length) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = '写真を追加したら、手順2で依頼文をコピーし直して、全部の写真と一緒にAIに送ると部品データを作り直してくれます。';
      box.appendChild(p);
    }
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
      box.className = 'dimbox' + (isMeasure(p) ? ' measure' : '');
      box.dataset.id = p.id;
      box.style.left = ((pos[0] - vb[0]) / vb[2] * 100) + '%';
      box.style.top = ((pos[1] - vb[1]) / vb[3] * 100) + '%';
      box.title = p.label + (isMeasure(p) ? '【要実測】' : '') + (p.hint ? '：' + p.hint : '');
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
    t.innerHTML = '<tr><th></th><th>寸法</th><th>値</th><th>出どころ</th><th>測り方・推定の根拠</th></tr>';
    for (const p of state.spec.params) {
      const tr = document.createElement('tr');
      tr.dataset.id = p.id;
      tr.className = isMeasure(p) ? 'measure' : '';
      tr.innerHTML = `<td class="id"></td><td class="label"></td><td><input type="number" inputmode="decimal"> <span class="muted"></span></td><td class="src"></td><td class="hint"></td>`;
      tr.querySelector('.src').appendChild(sourceBadge(p));
      tr.querySelector('.id').textContent = p.id;
      tr.querySelector('.label').textContent = p.label;
      tr.querySelector('.muted').textContent = p.unit || 'mm';
      const range = (p.min != null || p.max != null) ? `（範囲 ${p.min ?? '−'}〜${p.max ?? '−'}）` : '';
      tr.querySelector('.hint').textContent = (p.hint || '') + range + (p.basis ? '　根拠: ' + p.basis : '');
      const inp = tr.querySelector('input');
      inp.step = p.step || 0.1;
      inp.value = state.values[p.id];
      inp.addEventListener('input', () => setValue(p.id, inp.value, inp));
      inp.addEventListener('focus', () => highlight(p.id, true));
      inp.addEventListener('blur', () => highlight(p.id, false));
      t.appendChild(tr);
    }
  }

  function sourceBadge(p) {
    const b = document.createElement('span');
    if (state.measured.has(p.id) || p.source === 'measured') { b.className = 'src-b done'; b.textContent = '実測済み'; }
    else if (p.source === 'measure') { b.className = 'src-b need'; b.textContent = '要実測'; }
    else { b.className = 'src-b est'; b.textContent = '写真から推定' + (p.confidence ? `（確度 ${CONF[p.confidence] || p.confidence}）` : ''); }
    return b;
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
    if (p.source === 'measure' && Number.isFinite(v) && !state.measured.has(id)) {
      state.measured.add(id);
      document.querySelectorAll(`[data-id="${id}"]`).forEach(el => el.classList.remove('measure'));
      const src = document.querySelector(`tr[data-id="${id}"] .src`);
      if (src) { src.innerHTML = ''; src.appendChild(sourceBadge(p)); }
    }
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
      const pending = state.spec.params.filter(isMeasure);
      if (badParams.length) msg('範囲外の寸法があります: ' + badParams.map(p => `${p.id}（${p.label}）`).join('、'), 'err');
      else if (pending.length) msg('まだ実測していない「要実測」の寸法があります: ' + pending.map(p => `${p.id}（${p.label}）`).join('、') + '。推定値のままでも書き出せますが、合わない可能性があります。', 'warn');
      else if (!window.tools3dMesh.isWatertight(triangles(g))) msg(`形を更新しました（${ms} ms）。メッシュに小さなすき間があります — 多くのスライサーは読み込み時に自動修復します`, 'ok');
      else msg(`形を更新しました（${ms} ms）`, 'ok');
      renderAdvice(g);
      setError('');
      $('#dlStl').disabled = false; $('#dlSpec').disabled = false; $('#dlMemo').disabled = false;
    } catch (e) {
      msg('形を作れませんでした: ' + e.message + '（手順3の「エラーをAIに伝える」でAIに直してもらえます）', 'err');
      setError(`形のプログラム(code)の実行エラー: ${e.message}\n寸法の値: ${Object.entries(state.values).map(([k, v]) => k + '=' + v).join(', ')}`);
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
      b.textContent = it.source === '部品データの指示' ? 'AIの指示' : '自動';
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
    out.params.forEach(p => { p.default = state.values[p.id]; if (state.measured.has(p.id)) p.source = 'measured'; });
    if (lastAdvice) out.bambuStudioMemo = memoText();
    download(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }), baseName() + '.json');
  });

  $('#dlMemo').addEventListener('click', () => {
    if (!lastAdvice) return;
    download(new Blob([memoText().replace(/\n/g, '\r\n')], { type: 'text/plain;charset=utf-8' }), baseName() + '_BambuStudio設定.txt');
  });

  // ---------------------------------------------------------------- AIの部品データを読み込む
  $('#specFile').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    $('#specText').value = await f.text(); e.target.value = '';
    loadFromText();
  });
  $('#loadSpec').addEventListener('click', loadFromText);

  // うまくいかなかったとき、AIに直してもらうための文をコピー
  let lastError = '';
  function setError(text) {
    lastError = text;
    $('#errBox').hidden = !text;
    $('#errText').textContent = text;
  }
  $('#copyError').addEventListener('click', async () => {
    const t = `3D Tools のWebアプリで部品データを読み込んだら、次のエラーが出ました。原因を直して、部品データJSONを全部出し直してください（省略しないでください）。\n\n${lastError}`;
    try { await navigator.clipboard.writeText(t); $('#errMsg').textContent = 'コピーしました。AIのチャットに貼り付けて送ってください。'; }
    catch { $('#errMsg').textContent = 'コピーできませんでした。上のエラー文を選択してコピーしてください。'; }
  });

  function loadFromText() {
    let txt = $('#specText').value.trim();
    // AIの返答をまるごと貼っても動くように、```json ... ``` や前後の文章を取り除く
    const fence = txt.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fence) txt = fence[1];
    const s = txt.indexOf('{'), e = txt.lastIndexOf('}');
    if (s >= 0 && e > s) txt = txt.slice(s, e + 1);
    let spec;
    try { spec = JSON.parse(txt); }
    catch (err) {
      $('#specMsg').textContent = 'JSONとして読めませんでした。AIの返事が途中で切れていないか確認してください。';
      setError('JSONとして読めませんでした: ' + err.message + '\n（JSONの途中が省略されたり、閉じかっこが足りなかったりする可能性があります）');
      return;
    }
    const errs = validateSpec(spec);
    if (errs.length) { $('#specMsg').textContent = '部品データの形式に問題があります。'; setError('部品データの形式エラー: ' + errs.join(' / ')); return; }
    setError('');
    $('#specMsg').textContent = '読み込みました: ' + spec.name;
    loadSpec(spec);
  }

  // ---------------------------------------------------------------- 起動
  if (!window.THREE || !window.jscad || !window.tools3dMesh || !window.tools3dPrint) {
    msg('ライブラリ（vendor.js / mesh.js / print-advice.js）を読み込めませんでした。', 'err');
    return;
  }
  init3D();
  renderPhotos();

  // テスト・他ツール用に公開
  window.tools3d = { state, runSpecCode, toBinarySTL, validateSpec, loadSpec, coverage };
})();
