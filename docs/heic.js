/* iPhone の写真（HEIC / HEIF 形式）を、ブラウザで表示できる JPEG に変換する
 *
 * Windows の Chrome や Edge は HEIC をそのまま表示できないので、このページの中で変換します。
 *   - 写真は外部に送りません（変換はすべてこのパソコンの中で行う）
 *   - 変換には libheif（docs/vendor-heif.js、約2MB）を使い、HEIC の写真を入れたときだけ読み込む
 *   - 形の計算（geom-worker.js）と同じく blob: の Web Worker で動かし、ページと同じ CSP を適用する
 *   - 変換後の JPEG には、撮影場所などの情報（Exif）は残らない
 */
(function (root) {
  'use strict';

  const MAX_SIDE = 4096;       // 長い辺の上限。「まとめた写真を保存」の大きさ（4096px）に合わせている
  const TIMEOUT_MS = 60000;

  // ---- Worker の中で動く部分（文字列にして blob にする）
  function workerMain(baseUrl, maxSide) {
    self.onmessage = async (e) => {
      try {
        importScripts(baseUrl + 'vendor-heif.js');
        const heif = await self.libheif();
        const images = new heif.HeifDecoder().decode(new Uint8Array(e.data));
        if (!images || !images.length) throw new Error('写真が入っていません');
        const image = images.find(im => im.is_primary()) || images[0];
        const width = image.get_width(), height = image.get_height();
        const full = new OffscreenCanvas(width, height);
        const g = full.getContext('2d');
        const pixels = g.createImageData(width, height);
        await new Promise((resolve, reject) => image.display(pixels, (r) => (r ? resolve() : reject(new Error('写真のデータが壊れています')))));
        g.putImageData(pixels, 0, 0);
        const sc = Math.min(1, maxSide / Math.max(width, height));
        let out = full;
        if (sc < 1) {
          out = new OffscreenCanvas(Math.round(width * sc), Math.round(height * sc));
          const o = out.getContext('2d');
          o.imageSmoothingQuality = 'high';
          o.drawImage(full, 0, 0, out.width, out.height);
        }
        self.postMessage({ ok: true, blob: await out.convertToBlob({ type: 'image/jpeg', quality: 0.95 }) });
      } catch (err) {
        self.postMessage({ ok: false, error: String((err && err.message) || err) });
      }
    };
  }

  // ---- ページ側
  /** HEIC / HEIF かどうか。Windows では種類（type）が空になることがあるので、拡張子でも判定する */
  const isHeic = (file) => /^image\/hei[cf]/i.test(file.type) || /\.(heic|heif)$/i.test(file.name);

  function canShow(file) {   // Safari など、HEIC をそのまま表示できるブラウザかどうか
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file), im = new Image();
      const done = (ok) => { URL.revokeObjectURL(url); resolve(ok); };
      im.onload = () => done(true);
      im.onerror = () => done(false);
      im.src = url;
    });
  }

  /** 表示できる形の画像（Blob）を返す。1枚ごとに Worker を終了して、使ったメモリーを空ける */
  async function toViewable(file) {
    if (await canShow(file)) return file;
    const buf = await file.arrayBuffer();
    const base = new URL('.', location.href).href;
    const src = '(' + workerMain.toString() + ')(' + JSON.stringify(base) + ',' + MAX_SIDE + ');';
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const worker = new Worker(url);
    URL.revokeObjectURL(url);
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('変換に時間がかかりすぎたので止めました')), TIMEOUT_MS);
        worker.onmessage = (e) => (e.data.ok ? resolve(e.data.blob) : reject(new Error(e.data.error)));
        worker.onerror = (e) => { e.preventDefault(); reject(new Error(e.message || '変換用の部品を準備できませんでした')); };
        worker.postMessage(buf, [buf]);
      });
    } finally {
      clearTimeout(timer);
      worker.terminate();
    }
  }

  root.tools3dHeic = { isHeic, toViewable };
})(window);
