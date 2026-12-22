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
    tris: null         // 直近に作れた形（三角形の配列）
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

  // 写真を続けて入れても番号が入れ替わらないように、前の追加が終わってから次を処理する
  let photoQueue = Promise.resolve();
  function addPhotos(files) {
    const list = [...files];   // 選択欄を空にすると files も空になるので、先に控えておく
    if (!list.length) {
      // ZIP の中を開いたままドラッグしたときなどは、ブラウザにファイルが渡らない
      $('#photoMsg').textContent = 'ファイルを受け取れませんでした。ZIPの中の写真は「すべて展開」してから、ほかの写真は一度デスクトップなどに保存してから入れてください。';
      return;
    }
    photoQueue = photoQueue.then(() => addPhotosNow(list));
  }

  async function addPhotosNow(files) {
    const heic = tools3dHeic, msgEl = $('#photoMsg');
    const total = files.filter(heic.isHeic).length;
    const added = [], failed = [], skipped = [];
    let done = 0;
    for (const f of files) {
      let img = f;
      if (heic.isHeic(f)) {
        // iPhone の写真（HEIC）は、表示できる JPEG に変換してから入れる
        msgEl.textContent = `iPhoneの写真（HEIC）を変換しています…（${++done}/${total}枚目）`;
        try { img = await heic.toViewable(f); } catch (e) { console.warn(f.name, e); failed.push(`${f.name}（${e.message}）`); continue; }
      } else if (!f.type.startsWith('image/')) { skipped.push(f.name); continue; }
      added.push({ url: URL.createObjectURL(img), name: f.name, view: '', ruler: true });
    }
    state.photos.push(...added);
    if (state.activePhoto < 0 && state.photos.length) state.activePhoto = 0;
    const notes = [];
    if (failed.length) notes.push(`変換できなかった写真があります: ${failed.join('、')}。JPEGにした写真を入れてください。`);
    // Google フォトで複数の写真をまとめてダウンロードすると ZIP になる
    if (skipped.some(n => /\.zip$/i.test(n))) notes.push('ZIPファイルはそのままでは入れられません。ZIPを右クリック→「すべて展開」をしてから、中の写真を入れてください。');
    if (skipped.length) notes.push(`写真ではないので入れなかったファイル: ${skipped.join('、')}`);
    msgEl.textContent = notes.join(' ');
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
        <label class="ruler"><input type="checkbox"> 定規が写っている</label>
        <button class="pcopy">この写真をコピー</button>`;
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
      card.querySelector('.pcopy').addEventListener('click', () => copyPhoto(i, $('#aiMsg')));
      box.appendChild(card);
    });
    renderCoverage();
    renderPhotoRef();
    renderNextButton();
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
    need('斜め', '立体のつながり。★おすすめ：あると完成度が上がります');
    need('正面', '全体の形');
    need('上面', '奥行きと穴の位置');
    if (!sides) want.push('側面（左右どちらか。高さと段差）');
    need('底面', '裏側・穴が貫通しているか');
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
      for (const w of items) { const li = document.createElement('li'); li.textContent = w; if (w.startsWith('斜め')) li.className = 'reco'; ul.appendChild(li); }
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

  // ---------------------------------------------------------------- AIへの依頼文と写真
  // ブラウザのコピー機能は1回に画像1枚までなので、写真は番号と向きを書き込んだ1枚の画像（まとめ画像）にする
  function photoListText(withSheet) {
    if (!state.photos.length) return '（写真の一覧：アプリで写真を登録していません。添付した順に写真1、写真2…と数えてください）';
    const lines = [withSheet
      ? '【写真の一覧】写真は1枚の画像にまとめてあり、それぞれの左上に「写真番号・向き」を書いています。'
      : '【写真の一覧】この順番で写真を添付しています。'];
    state.photos.forEach((ph, i) => lines.push(`写真${i + 1}: ${ph.view || '向き不明'}${ph.ruler ? '（定規あり）' : ''}`));
    const extra = $('#partMemo').value.trim();
    if (extra) lines.push('', '【部品について】' + extra);
    return lines.join('\n');
  }
  const fullPrompt = (withSheet) => window.TOOLS3D_AI_PROMPT.replace(/\n---\n[\s\S]*$/, '') + '\n\n---\n' + photoListText(withSheet) + '\n\n上の手順で部品データJSONを作ってください。';
  const shortPrompt = (withSheet) => photoListText(withSheet) + '\n\nこの部品を3Dプリントで複製したいので、部品データJSONを作ってください。';

  const loadImg = (url) => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('写真を読み込めませんでした')); im.src = url; });

  /** 写真を格子状に並べた1枚の画像（各写真に番号・向き・定規の有無を書き込む） */
  async function makeSheet(maxSide) {
    const imgs = await Promise.all(state.photos.map(p => loadImg(p.url)));
    const n = imgs.length, cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols);
    const cell = Math.floor(maxSide / Math.max(cols, rows)), gap = Math.max(6, Math.round(cell / 80));
    const W = cols * cell + (cols + 1) * gap, H = rows * cell + (rows + 1) * gap;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
    const fs = Math.max(18, Math.round(cell / 18)), band = Math.round(fs * 1.6);   // 写真の上のラベル帯（写真に重ねない）
    imgs.forEach((im, i) => {
      const cx = gap + (i % cols) * (cell + gap), cy = gap + Math.floor(i / cols) * (cell + gap);
      const ph = state.photos[i];
      const label = `写真${i + 1}  ${ph.view || '向き不明'}${ph.ruler ? '・定規あり' : ''}`;
      g.fillStyle = '#2b2b2b';
      g.fillRect(cx, cy, cell, band);
      g.fillStyle = '#ffffff';
      g.font = `bold ${fs}px sans-serif`;
      g.fillText(label, cx + fs / 2, cy + band / 2 + fs * 0.36);
      const ah = cell - band;
      const sc = Math.min(cell / im.naturalWidth, ah / im.naturalHeight);
      const w = Math.round(im.naturalWidth * sc), h = Math.round(im.naturalHeight * sc);
      g.drawImage(im, cx + (cell - w) / 2, cy + band + (ah - h) / 2, w, h);
    });
    return cv;
  }
  const canvasBlob = (cv, type, q) => new Promise((res, rej) => cv.toBlob(b => (b ? res(b) : rej(new Error('画像を作れませんでした'))), type, q));
  const SHEET_COPY_SIDE = 3000;   // コピー用（PNG）。大きすぎると貼り付け先で受け付けないことがある
  const SHEET_SAVE_SIDE = 4096;   // 保存用（JPEG）

  async function copyWithSheet(text, msgEl) {
    if (!state.photos.length) { msgEl.textContent = '手順1で写真を入れてください。'; return; }
    // ClipboardItem に Promise を渡すと、クリック直後の許可を保ったまま画像を作れる
    const png = makeSheet(SHEET_COPY_SIDE).then(cv => canvasBlob(cv, 'image/png'));
    const items = { 'image/png': png };
    if (text != null) items['text/plain'] = new Blob([text], { type: 'text/plain' });
    try {
      await navigator.clipboard.write([new ClipboardItem(items)]);
      msgEl.textContent = text != null
        ? `依頼文と写真（${state.photos.length}枚を1枚にまとめた画像）をコピーしました。AIのチャットに貼り付けて送ってください。文字か写真のどちらかしか入らなかったときは、「写真だけコピー」を押してもう一度貼り付けてください。`
        : `写真（${state.photos.length}枚を1枚にまとめた画像）をコピーしました。AIのチャットに貼り付けてください。`;
    } catch (e) {
      // 画像のコピーに対応していないブラウザ → 文字だけでもコピーする
      if (text != null) await copyText(text, msgEl);
      msgEl.textContent += '（このブラウザでは写真をコピーできませんでした。「まとめた写真を保存」で保存した画像を添付してください）';
    }
  }

  async function copyText(text, msgEl) {
    try { await navigator.clipboard.writeText(text); msgEl.textContent = 'コピーしました。AIのチャットに貼り付け、写真を番号の順に添付して送ってください。'; return true; }
    catch { $('#specText').value = text; msgEl.textContent = 'コピーできなかったので、手順3の欄に表示しました。全選択してコピーしてください。'; }
  }

  // 写真を1枚ずつコピー（元の解像度に近いまま渡せる）
  const PHOTO_COPY_SIDE = 3072;
  async function photoPng(i) {
    const im = await loadImg(state.photos[i].url);
    const sc = Math.min(1, PHOTO_COPY_SIDE / Math.max(im.naturalWidth, im.naturalHeight));
    const cv = document.createElement('canvas');
    cv.width = Math.round(im.naturalWidth * sc); cv.height = Math.round(im.naturalHeight * sc);
    cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height);
    return canvasBlob(cv, 'image/png');
  }
  async function copyPhoto(i, msgEl) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': photoPng(i) })]);
      msgEl.textContent = `写真${i + 1}（${state.photos[i].view || '向き不明'}）をコピーしました。AIのチャットに貼り付けてください。`;
      return true;
    } catch (e) {
      msgEl.textContent = 'このブラウザでは写真をコピーできませんでした。写真ファイルを番号の順に添付してください。';
      return false;
    }
  }
  let nextPhoto = 0;
  function renderNextButton() {
    const b = $('#copyNext'), n = state.photos.length;
    if (nextPhoto >= n) nextPhoto = n ? n : 0;
    b.disabled = !n;
    b.textContent = !n ? '② 写真をコピー（手順1で写真を入れてください）'
      : nextPhoto >= n ? `② 全${n}枚コピーしました（もう一度押すと写真1から）`
      : `② 写真${nextPhoto + 1}をコピー（${nextPhoto + 1}/${n}枚目）`;
  }
  $('#copyNext').addEventListener('click', async () => {
    if (nextPhoto >= state.photos.length) nextPhoto = 0;
    if (await copyPhoto(nextPhoto, $('#aiMsg'))) nextPhoto++;
    renderNextButton();
  });
  $('#copyFull').addEventListener('click', () => { nextPhoto = 0; renderNextButton(); copyText(fullPrompt(false), $('#aiMsg')).then(() => { $('#aiMsg').textContent = '依頼文をコピーしました。AIのチャットに貼り付けたら、②で写真を1枚ずつコピーして貼り付けてください。'; }); });
  $('#copyList').addEventListener('click', () => { nextPhoto = 0; renderNextButton(); copyText(shortPrompt(false), $('#aiMsg')).then(() => { $('#aiMsg').textContent = '写真の一覧をコピーしました。スキル（Gem）のチャットに貼り付けたら、②で写真を1枚ずつコピーして貼り付けてください。'; }); });
  $('#copySheetAll').addEventListener('click', () => copyWithSheet(fullPrompt(true), $('#aiMsg')));
  $('#copyPhotos').addEventListener('click', () => copyWithSheet(null, $('#aiMsg')));
  $('#saveSheet').addEventListener('click', async () => {
    if (!state.photos.length) { $('#aiMsg').textContent = '手順1で写真を入れてください。'; return; }
    const blob = await canvasBlob(await makeSheet(SHEET_SAVE_SIDE), 'image/jpeg', 0.92);
    download(blob, baseName() + '_写真まとめ.jpg');
    $('#aiMsg').textContent = 'まとめた写真を保存しました。AIのチャットにこの画像を添付してください。';
  });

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
    // 手で入れた値はすべて「実測済み」として記録（STLに保存すると次回もそう表示される）
    if (Number.isFinite(v) && !state.measured.has(id)) {
      state.measured.add(id);
      document.querySelectorAll(`[data-id="${id}"]`).forEach(el => el.classList.remove('measure'));
      const src = document.querySelector(`tr[data-id="${id}"] .src`);
      if (src) { src.innerHTML = ''; src.appendChild(sourceBadge(p)); }
    }
    clearTimeout(rebuildTimer);
    $('#dlStl').disabled = true;                // 古い形のまま保存されないよう、計算し直すまで押せなくする
    rebuildTimer = setTimeout(rebuild, 250);
  }

  // ---------------------------------------------------------------- 形の生成
  // 形のプログラムは geom-worker.js（画面から切り離した Worker）で動かす
  function msg(text, cls) { const m = $('#msg'); m.textContent = text; m.className = cls || ''; }

  let buildSeq = 0;
  async function rebuild() {
    if (!state.spec) return;
    const my = ++buildSeq;
    const badParams = state.spec.params.filter(p => {
      const v = state.values[p.id];
      return (p.min != null && v < p.min) || (p.max != null && v > p.max);
    });
    $('#dlStl').disabled = true; $('#dlMemo').disabled = true;
    msg('形を計算しています…', '');
    try {
      const t0 = performance.now();
      const res = await window.tools3dGeom.compute(state.spec.code, state.values);
      if (my !== buildSeq) return;              // もっと新しい入力がある
      state.tris = res.tris;
      showGeometry(res.tris);
      const [sx, sy, sz] = res.size;
      $('#bbox').innerHTML = `外形サイズ <b>${fmt(sx)} × ${fmt(sy)} × ${fmt(sz)}</b> mm ・ 体積 ${fmt(res.volume / 1000)} cm³`;
      const ms = Math.round(performance.now() - t0);
      const pending = state.spec.params.filter(isMeasure);
      if (badParams.length) msg('範囲外の寸法があります: ' + badParams.map(p => `${p.id}（${p.label}）`).join('、'), 'err');
      else if (pending.length) msg('まだ実測していない「要実測」の寸法があります: ' + pending.map(p => `${p.id}（${p.label}）`).join('、') + '。推定値のままでも書き出せますが、合わない可能性があります。', 'warn');
      else if (!res.watertight) msg(`形を更新しました（${ms} ms）。メッシュに小さなすき間があります — 多くのスライサーは読み込み時に自動修復します`, 'ok');
      else msg(`形を更新しました（${ms} ms）`, 'ok');
      renderAdvice(res.tris);
      setError('');
      $('#dlStl').disabled = false; $('#dlSpec').disabled = false; $('#dlMemo').disabled = false;
    } catch (e) {
      if (my !== buildSeq) return;
      state.tris = null;
      msg('形を作れませんでした: ' + e.message + '（手順3の「エラーをAIに伝える」でAIに直してもらえます）', 'err');
      setError(`形のプログラム(code)の実行エラー: ${e.message}\n寸法の値: ${Object.entries(state.values).map(([k, v]) => k + '=' + v).join(', ')}`);
    }
  }
  // ---------------------------------------------------------------- Bambu Studio の設定アドバイス
  let lastAdvice = null;
  function renderAdvice(tris) {
    const adv = window.tools3dPrint.advise(tris, state.spec);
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
  function showGeometry(tris) {
    const THREE = window.THREE;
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
  function toBinarySTL(tris, name) { return window.tools3dMesh.binarySTL(tris, name); }

  function download(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const baseName = () => ($('#fname').value.trim() || 'part').replace(/[\\/:*?"<>|]+/g, '_');

  // 今の寸法を default に入れた部品データ（STLへの埋め込み・JSON保存の両方で使う）
  function currentSpec() {
    const out = JSON.parse(JSON.stringify(state.spec));
    out.params.forEach(p => { p.default = state.values[p.id]; if (state.measured.has(p.id)) p.source = 'measured'; });
    out.savedAt = new Date().toLocaleString('ja-JP');
    out.photoViews = state.photos.map((ph, i) => `写真${i + 1}: ${ph.view || '向き不明'}${ph.ruler ? '（定規あり）' : ''}`);
    return out;
  }

  // STLには部品データ（寸法・形のプログラム）を埋め込む → あとでSTLを開けば寸法が戻る（stl-data.js）
  $('#dlStl').addEventListener('click', async () => {
    if (!state.tris) return;
    let buf, note = '';
    try { buf = await window.tools3dStlData.encode(state.tris, JSON.stringify(currentSpec())); }
    catch (e) { buf = toBinarySTL(state.tris, baseName()); note = '（部品データは埋め込めませんでした: ' + e.message + '）'; }
    download(new Blob([buf], { type: 'model/stl' }), baseName() + '.stl');
    $('#dlMsg').textContent = 'STLを保存しました。寸法も中に入っているので、あとでこのSTLを手順3で開けば続きから直せます。' + note;
  });
  $('#dlSpec').addEventListener('click', () => {
    const out = currentSpec();
    if (lastAdvice) out.bambuStudioMemo = memoText();
    download(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }), baseName() + '.json');
  });

  $('#dlMemo').addEventListener('click', () => {
    if (!lastAdvice) return;
    download(new Blob([memoText().replace(/\n/g, '\r\n')], { type: 'text/plain;charset=utf-8' }), baseName() + '_BambuStudio設定.txt');
  });

  // ---------------------------------------------------------------- AIの部品データを読み込む
  // 保存したSTL（部品データ入り）か JSON を開く
  async function openSavedFile(f) {
    if (!f) return;
    if (/\.stl$/i.test(f.name)) {
      let text = null;
      try { text = await window.tools3dStlData.decode(await f.arrayBuffer()); }
      catch (e) { $('#specMsg').textContent = e.message; return; }
      if (!text) {
        $('#specMsg').textContent = 'このSTLには部品データが入っていません（3D Tools v0.6 より前に作ったSTLか、別のソフトで保存し直したSTLです）。同じときに保存したJSONがあれば、そちらを開いてください。';
        return;
      }
      $('#specText').value = text;
      loadFromText(true);
      return;
    }
    $('#specText').value = await f.text();
    loadFromText(true);
  }
  $('#specFile').addEventListener('change', async (e) => { const f = e.target.files[0]; e.target.value = ''; openSavedFile(f); });
  // ページのどこに STL / JSON を落としても開ける（写真の欄は除く）
  document.addEventListener('dragover', (e) => { if (!e.target.closest('#drop')) e.preventDefault(); });
  document.addEventListener('drop', (e) => {
    if (e.target.closest('#drop')) return;
    const f = [...(e.dataTransfer.files || [])].find(x => /\.(stl|json)$/i.test(x.name));
    if (!f) return;
    e.preventDefault();
    openSavedFile(f);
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

  function loadFromText(fromSaved) {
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
    $('#specMsg').textContent = fromSaved && spec.savedAt
      ? `${spec.name}（${spec.savedAt} に保存）を開きました。保存したときの寸法が入っています。`
      : '読み込みました: ' + spec.name;
    loadSpec(spec);
  }

  // ---------------------------------------------------------------- 起動
  if (!window.THREE || !window.tools3dGeom || !window.tools3dMesh || !window.tools3dPrint) {
    msg('ライブラリ（vendor.js / geom-worker.js / mesh.js / print-advice.js）を読み込めませんでした。', 'err');
    return;
  }
  init3D();
  renderPhotos();
  if (location.protocol === 'file:') {
    // 安全のため形の計算を Worker で動かしているので、HTMLファイルを直接開くと計算できない
    msg('このページはファイルを直接開いても形を計算できません。公開URL（https://s-suzuki-gakuen.github.io/3d-tools/）か、README の「手元で動かす」の方法で開いてください。', 'err');
  }

  // テスト・他ツール用に公開
  window.tools3d = { state, toBinarySTL, validateSpec, loadSpec, coverage };
})();
