/* AIが書いた「形のプログラム」を、画面から切り離して安全に動かすための仕組み
 *
 * 形のプログラム（部品データの code）は、Web Worker という別の実行環境で動かします。
 * Worker からは次のことができません:
 *   - 画面（DOM）や、読み込んだ写真に触る
 *   - ページを別のURLへ移動させる
 *   - 通信する（ページのCSP connect-src 'none' を引き継ぐうえ、通信用の機能も消してから実行）
 * また、10秒たっても終わらないプログラムは強制終了します（無限ループ対策）。
 *
 * Worker は blob: URL から作ります。こうすると Worker にもページと同じCSPがそのまま適用されます。
 */
(function (root) {
  'use strict';

  // ---- Worker の中で動く部分（文字列にして blob にする）
  function workerMain(baseUrl) {
    importScripts(baseUrl + 'vendor-jscad.js', baseUrl + 'mesh.js');
    const jscad = self.jscad, mesh = self.tools3dMesh;
    const post = self.postMessage.bind(self);

    // 通信・外部読み込みに使える機能を消す（CSPに加えた二重の対策）
    const BLOCK = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'Worker', 'SharedWorker',
      'BroadcastChannel', 'indexedDB', 'caches', 'WebTransport', 'RTCPeerConnection', 'Request', 'navigator'];
    const scopes = [self, Object.getPrototypeOf(self)];
    try { if (self.WorkerGlobalScope) scopes.push(self.WorkerGlobalScope.prototype); } catch (e) { /* なし */ }
    try { if (self.DedicatedWorkerGlobalScope) scopes.push(self.DedicatedWorkerGlobalScope.prototype); } catch (e) { /* なし */ }
    for (const s of scopes) for (const k of BLOCK) {
      try { delete s[k]; } catch (e) { /* 消せないものは次で上書き */ }
      try { Object.defineProperty(s, k, { value: undefined, writable: false, configurable: false }); } catch (e) { /* なし */ }
    }

    self.onmessage = (e) => {
      const { id, code, values } = e.data;
      try {
        const fn = new Function('p', 'jscad', '"use strict";\n' + code);
        let out = fn(Object.freeze(Object.assign({}, values)), jscad);
        if (Array.isArray(out)) {
          out = out.flat(Infinity);
          out = out.length === 1 ? out[0] : jscad.booleans.union(...out);
        }
        if (!out || !jscad.geometries.geom3.isA(out)) throw new Error('code が立体（geom3）を返しませんでした');
        const polys = jscad.geometries.geom3.toPolygons(out);
        if (!polys.length) throw new Error('形が空になりました（寸法の組み合わせを確認してください）');
        const tris = mesh.watertightTriangles(polys);
        const flat = new Float32Array(tris.length * 9);
        tris.forEach((t, i) => { for (let j = 0; j < 3; j++) flat.set(t[j], i * 9 + j * 3); });
        const bb = jscad.measurements.measureBoundingBox(out);
        post({
          id, ok: true, tris: flat,
          size: [bb[1][0] - bb[0][0], bb[1][1] - bb[0][1], bb[1][2] - bb[0][2]],
          volume: jscad.measurements.measureVolume(out),
          watertight: mesh.isWatertight(tris)
        }, [flat.buffer]);
      } catch (err) {
        post({ id, ok: false, error: String((err && err.message) || err) });
      }
    };
    post({ ready: true });
  }

  // ---- ページ側
  const TIMEOUT_MS = 10000;
  let worker = null, ready = null, seq = 0;
  const waiting = new Map();

  function start() {
    const base = new URL('.', location.href).href;
    const src = '(' + workerMain.toString() + ')(' + JSON.stringify(base) + ');';
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    worker = new Worker(url);
    URL.revokeObjectURL(url);
    ready = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('計算用の部品を準備できませんでした')), TIMEOUT_MS);
      worker.onmessage = (e) => {
        if (e.data && e.data.ready) { clearTimeout(t); resolve(); return; }
        const w = waiting.get(e.data.id);
        if (!w) return;
        waiting.delete(e.data.id); clearTimeout(w.timer);
        e.data.ok ? w.resolve(e.data) : w.reject(new Error(e.data.error));
      };
      worker.onerror = (e) => { clearTimeout(t); e.preventDefault(); reject(new Error('計算用の部品でエラーが起きました: ' + (e.message || ''))); };
    });
  }

  function restart() {
    if (worker) worker.terminate();
    for (const w of waiting.values()) { clearTimeout(w.timer); w.reject(new Error('計算を中止しました')); }
    waiting.clear();
    start();
  }

  /** 形を計算する。戻り値: { tris: [[a,b,c],...], size, volume, watertight } */
  async function compute(code, values) {
    if (!worker) start();
    await ready;
    const id = ++seq;
    const res = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting.delete(id);
        restart();
        reject(new Error(`形の計算が${TIMEOUT_MS / 1000}秒で終わらなかったので止めました（プログラムが終わらない作りになっている可能性があります）`));
      }, TIMEOUT_MS);
      waiting.set(id, { resolve, reject, timer });
      worker.postMessage({ id, code, values });
    });
    const f = res.tris, tris = [];
    for (let i = 0; i < f.length; i += 9) tris.push([[f[i], f[i + 1], f[i + 2]], [f[i + 3], f[i + 4], f[i + 5]], [f[i + 6], f[i + 7], f[i + 8]]]);
    return { tris, size: res.size, volume: res.volume, watertight: res.watertight };
  }

  root.tools3dGeom = { compute, restart };
})(window);
