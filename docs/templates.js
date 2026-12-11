// 組み込みの部品テンプレート。
// どれも「部品データ(part spec)」形式で書かれていて、AIが作るJSONと同じ構造です。
// 形式の説明は spec/part-spec.md を見てください。
window.PART_TEMPLATES = [
  {
    format: '3d-tools/part@1',
    id: 'spacer',
    name: 'スペーサー・カラー（筒）',
    description: '穴の空いた円筒。ネジのスペーサー、軸のカラー、ブッシュなど。',
    print: { notes: ['高さが小さく内径が細いスペーサーは、穴が小さめに出やすいので、試し刷りでネジが通るか確認してください。'] },
    params: [
      { id: 'D', label: '外径', default: 12, min: 1, max: 300, unit: 'mm', hint: 'ノギスの外側ジョーで一番太いところ' },
      { id: 'd', label: '内径（穴）', default: 5, min: 0, max: 290, unit: 'mm', hint: 'ノギスの内側ジョー。0にすると穴なし' },
      { id: 'H', label: '高さ', default: 10, min: 0.4, max: 300, unit: 'mm', hint: '端面から端面まで' },
      { id: 'c', label: '穴のすき間', default: 0.2, min: 0, max: 1, step: 0.05, unit: 'mm', hint: '3Dプリンタは穴が小さめに出るので少し足す（0.1〜0.3）' }
    ],
    drawing: {
      viewBox: '0 0 400 260',
      svg: `
<rect class="part" x="130" y="60" width="140" height="150"/>
<line class="hidden" x1="175" y1="60" x2="175" y2="210"/>
<line class="hidden" x1="225" y1="60" x2="225" y2="210"/>
<line class="center" x1="200" y1="45" x2="200" y2="225"/>
<line class="ext" x1="130" y1="60" x2="130" y2="28"/><line class="ext" x1="270" y1="60" x2="270" y2="28"/>
<line class="dim" x1="130" y1="35" x2="270" y2="35"/>
<line class="dim" x1="175" y1="235" x2="225" y2="235"/>
<line class="ext" x1="175" y1="210" x2="175" y2="242"/><line class="ext" x1="225" y1="210" x2="225" y2="242"/>
<line class="ext" x1="270" y1="60" x2="320" y2="60"/><line class="ext" x1="270" y1="210" x2="320" y2="210"/>
<line class="dim" x1="312" y1="60" x2="312" y2="210"/>
<text class="lbl" x="200" y="28">D</text><text class="lbl" x="200" y="254">d</text><text class="lbl" x="330" y="140">H</text>`,
      anchors: { D: [200, 22], d: [262, 247], H: [350, 135], c: [60, 240] }
    },
    code: `
const { cylinder } = jscad.primitives;
const { subtract } = jscad.booleans;
const outer = cylinder({ radius: p.D / 2, height: p.H, center: [0, 0, p.H / 2], segments: 128 });
if (p.d <= 0) return outer;
const hole = cylinder({ radius: (p.d + p.c) / 2, height: p.H + 2, center: [0, 0, p.H / 2], segments: 96 });
return subtract(outer, hole);`
  },

  {
    format: '3d-tools/part@1',
    id: 'l-bracket',
    name: 'L字ブラケット',
    description: 'L字に曲がった金具。棚受け、補強金具、取付ステーなど。各面の中央に穴1つ。',
    print: { notes: ['L字の角に力がかかる使い方では、層と層の間で割れやすくなります。棚受けなど荷重がかかるなら壁のループ数を5に増やし、素材は PETG がおすすめです。'] },
    params: [
      { id: 'W', label: '幅（奥行き）', default: 20, min: 2, max: 300, unit: 'mm', hint: 'L字の帯の幅' },
      { id: 'A', label: '縦の長さ', default: 30, min: 2, max: 300, unit: 'mm', hint: '底面から上端まで（厚み込み）' },
      { id: 'B', label: '横の長さ', default: 30, min: 2, max: 300, unit: 'mm', hint: '背面から先端まで（厚み込み）' },
      { id: 'T', label: '板の厚み', default: 3, min: 0.8, max: 50, unit: 'mm', hint: '金属の場合はプリントでは1.5〜2倍に厚くすると安心' },
      { id: 'h', label: '穴の直径', default: 4.5, min: 0, max: 50, unit: 'mm', hint: 'ネジ径＋0.3〜0.5。0で穴なし' }
    ],
    drawing: {
      viewBox: '0 0 400 260',
      svg: `
<path class="part" d="M120 40 L140 40 L140 190 L290 190 L290 210 L120 210 Z"/>
<circle class="hidden" cx="215" cy="200" r="0"/>
<line class="center" x1="215" y1="182" x2="215" y2="218"/>
<line class="center" x1="112" y1="115" x2="148" y2="115"/>
<line class="ext" x1="120" y1="40" x2="80" y2="40"/><line class="ext" x1="120" y1="210" x2="80" y2="210"/>
<line class="dim" x1="88" y1="40" x2="88" y2="210"/>
<line class="ext" x1="120" y1="210" x2="120" y2="245"/><line class="ext" x1="290" y1="210" x2="290" y2="245"/>
<line class="dim" x1="120" y1="238" x2="290" y2="238"/>
<line class="ext" x1="140" y1="40" x2="140" y2="20"/>
<line class="dim" x1="120" y1="26" x2="140" y2="26"/>
<line class="ext" x1="290" y1="190" x2="320" y2="190"/><line class="ext" x1="290" y1="210" x2="320" y2="210"/>
<text class="lbl" x="72" y="128">A</text><text class="lbl" x="205" y="254">B</text><text class="lbl" x="130" y="16">T</text>
<text class="note" x="230" y="80">W = 紙面の奥行き方向の幅</text>
<text class="note" x="230" y="100">h = 各面中央の穴（一点鎖線）</text>`,
      anchors: { A: [45, 125], B: [250, 252], T: [178, 22], W: [300, 125], h: [300, 160] }
    },
    code: `
const { cuboid, cylinder } = jscad.primitives;
const { union, subtract } = jscad.booleans;
const { rotateY, translate } = jscad.transforms;
const base = cuboid({ size: [p.B, p.W, p.T], center: [p.B / 2, p.W / 2, p.T / 2] });
const wall = cuboid({ size: [p.T, p.W, p.A], center: [p.T / 2, p.W / 2, p.A / 2] });
let body = union(base, wall);
if (p.h > 0) {
  const r = p.h / 2;
  const h1 = cylinder({ radius: r, height: p.T * 3, center: [p.T + (p.B - p.T) / 2, p.W / 2, p.T / 2], segments: 64 });
  const h2 = translate([p.T / 2, p.W / 2, p.T + (p.A - p.T) / 2],
    rotateY(Math.PI / 2, cylinder({ radius: r, height: p.T * 3, segments: 64 })));
  body = subtract(body, h1, h2);
}
return body;`
  },

  {
    format: '3d-tools/part@1',
    id: 'd-knob',
    name: 'つまみ（Dカット軸用）',
    description: '家電やボリュームのつまみ。片側が平らな「Dカット」の軸に差し込むタイプ。',
    print: { notes: ['Dカット穴は底面側に開いています。上面（指で触る面）が最後に積まれるので、きれいに仕上がります。'] },
    params: [
      { id: 'D', label: 'つまみの外径', default: 20, min: 4, max: 120, unit: 'mm', hint: '一番太いところ' },
      { id: 'H', label: 'つまみの高さ', default: 14, min: 2, max: 100, unit: 'mm', hint: '' },
      { id: 's', label: '軸の直径', default: 6, min: 1, max: 40, unit: 'mm', hint: '機械側に残っている軸の丸い部分を測る' },
      { id: 'f', label: 'Dカット面の厚み', default: 4.5, min: 0.5, max: 40, unit: 'mm', hint: '平らな面から反対側の丸までの距離。軸径と同じにすると丸穴' },
      { id: 'k', label: '穴の深さ', default: 10, min: 1, max: 100, unit: 'mm', hint: '軸が刺さる長さ（高さより小さく）' },
      { id: 'c', label: '穴のすき間', default: 0.15, min: 0, max: 1, step: 0.05, unit: 'mm', hint: 'きつければ増やす、ゆるければ減らす' }
    ],
    drawing: {
      viewBox: '0 0 400 260',
      svg: `
<rect class="part" x="40" y="70" width="140" height="120" rx="8"/>
<rect class="hidden" x="92" y="105" width="36" height="85"/>
<line class="center" x1="110" y1="55" x2="110" y2="205"/>
<line class="ext" x1="40" y1="70" x2="40" y2="40"/><line class="ext" x1="180" y1="70" x2="180" y2="40"/>
<line class="dim" x1="40" y1="47" x2="180" y2="47"/>
<line class="ext" x1="40" y1="70" x2="14" y2="70"/><line class="ext" x1="40" y1="190" x2="14" y2="190"/>
<line class="dim" x1="22" y1="70" x2="22" y2="190"/>
<line class="ext" x1="128" y1="105" x2="200" y2="105"/><line class="ext" x1="180" y1="190" x2="200" y2="190"/>
<line class="dim" x1="194" y1="105" x2="194" y2="190"/>
<text class="lbl" x="110" y="40">D</text><text class="lbl" x="12" y="134">H</text><text class="lbl" x="206" y="152">k</text>
<text class="note" x="70" y="222">横から見た図</text>
<path class="part" d="M340 98.54 A40 40 0 1 0 340 151.46 Z"/>
<path class="hidden" d="M340 98.54 A40 40 0 0 1 340 151.46"/>
<line class="center" x1="310" y1="75" x2="310" y2="175"/><line class="center" x1="260" y1="125" x2="360" y2="125"/>
<line class="ext" x1="270" y1="125" x2="270" y2="56"/><line class="ext" x1="340" y1="98" x2="340" y2="56"/>
<line class="dim" x1="270" y1="64" x2="340" y2="64"/>
<line class="ext" x1="270" y1="125" x2="270" y2="196"/><line class="ext" x1="350" y1="125" x2="350" y2="196"/>
<line class="dim" x1="270" y1="190" x2="350" y2="190"/>
<text class="lbl" x="300" y="57">f</text><text class="lbl" x="304" y="208">s</text>
<text class="note" x="262" y="232">軸の断面（上から見た図）</text>`,
      anchors: { D: [110, 36], H: [22, 130], k: [226, 148], f: [362, 50], s: [362, 208], c: [150, 248] }
    },
    code: `
const { cylinder, circle, rectangle } = jscad.primitives;
const { subtract, intersect } = jscad.booleans;
const { extrudeLinear } = jscad.extrusions;
const { translate } = jscad.transforms;
const body = cylinder({ radius: p.D / 2, height: p.H, center: [0, 0, p.H / 2], segments: 128 });
// 外周の滑り止めの溝
const n = Math.max(8, Math.round(p.D * Math.PI / 4));
const grooves = [];
for (let i = 0; i < n; i++) {
  const a = (i / n) * Math.PI * 2;
  grooves.push(cylinder({ radius: 0.8, height: p.H + 2, center: [Math.cos(a) * p.D / 2, Math.sin(a) * p.D / 2, p.H / 2], segments: 16 }));
}
// Dカット穴（底面から深さkまで）
const s = p.s + p.c, f = p.f + p.c;
const round = circle({ radius: s / 2, segments: 64 });
// f が軸径以上なら Dカットなしの丸穴
const dShape = f >= s - 0.05 ? round : intersect(round, rectangle({ size: [f, s + 2], center: [(f - s) / 2, 0] }));
const hole = translate([0, 0, -1], extrudeLinear({ height: p.k + 1 }, dShape));
return subtract(body, ...grooves, hole);`
  },

  {
    format: '3d-tools/part@1',
    id: 'plate-2holes',
    name: '穴あきプレート',
    description: '角の丸い板に穴が2つ。ステー、補修板、取付けプレートなど。',
    params: [
      { id: 'L', label: '長さ', default: 60, min: 2, max: 300, unit: 'mm', hint: '' },
      { id: 'W', label: '幅', default: 20, min: 2, max: 300, unit: 'mm', hint: '' },
      { id: 'T', label: '厚み', default: 3, min: 0.4, max: 50, unit: 'mm', hint: '' },
      { id: 'P', label: '穴の間隔（中心〜中心）', default: 44, min: 0, max: 300, unit: 'mm', hint: '穴の外側どうし − 穴径 で求めると測りやすい' },
      { id: 'h', label: '穴の直径', default: 4.5, min: 0, max: 50, unit: 'mm', hint: '0で穴なし' },
      { id: 'R', label: '角の丸み（半径）', default: 4, min: 0, max: 100, unit: 'mm', hint: '角が四角なら0' }
    ],
    drawing: {
      viewBox: '0 0 400 260',
      svg: `
<rect class="part" x="60" y="80" width="280" height="100" rx="20"/>
<circle class="part" cx="105" cy="130" r="14"/><circle class="part" cx="295" cy="130" r="14"/>
<line class="center" x1="105" y1="105" x2="105" y2="155"/><line class="center" x1="295" y1="105" x2="295" y2="155"/>
<line class="ext" x1="60" y1="80" x2="60" y2="40"/><line class="ext" x1="340" y1="80" x2="340" y2="40"/>
<line class="dim" x1="60" y1="47" x2="340" y2="47"/>
<line class="ext" x1="105" y1="155" x2="105" y2="215"/><line class="ext" x1="295" y1="155" x2="295" y2="215"/>
<line class="dim" x1="105" y1="208" x2="295" y2="208"/>
<line class="ext" x1="340" y1="80" x2="372" y2="80"/><line class="ext" x1="340" y1="180" x2="372" y2="180"/>
<line class="dim" x1="365" y1="80" x2="365" y2="180"/>
<line class="dim" x1="115" y1="120" x2="135" y2="100"/>
<line class="dim" x1="74" y1="94" x2="62" y2="82"/>
<text class="lbl" x="200" y="40">L</text><text class="lbl" x="200" y="228">P</text><text class="lbl" x="382" y="135">W</text>
<text class="lbl" x="142" y="98">h</text><text class="lbl" x="60" y="74">R</text>
<text class="note" x="20" y="252">T = 板の厚み（奥行き）</text>`,
      anchors: { L: [255, 30], P: [255, 228], W: [370, 210], h: [175, 95], R: [22, 72], T: [185, 248] }
    },
    code: `
const { roundedRectangle, rectangle, cylinder } = jscad.primitives;
const { extrudeLinear } = jscad.extrusions;
const { subtract } = jscad.booleans;
const r = Math.min(p.R, p.W / 2 - 0.01, p.L / 2 - 0.01);
const outline = r > 0.05
  ? roundedRectangle({ size: [p.L, p.W], roundRadius: r, segments: 64 })
  : rectangle({ size: [p.L, p.W] });
let plate = extrudeLinear({ height: p.T }, outline);
if (p.h > 0) {
  const holes = [-p.P / 2, p.P / 2].map(x =>
    cylinder({ radius: p.h / 2, height: p.T + 2, center: [x, 0, p.T / 2], segments: 64 }));
  plate = subtract(plate, ...holes);
}
return plate;`
  },

  {
    format: '3d-tools/part@1',
    id: 'tube-cap',
    name: 'パイプのキャップ（差し込み式）',
    description: 'パイプや椅子の脚の先に差し込むフタ。家具の脚キャップ、パイプ端の保護など。',
    print: { notes: ['差し込み部は少ししなる方が抜けにくくなります。PETG（さらに柔らかくしたいなら TPU）がおすすめです。'] },
    params: [
      { id: 'D', label: 'パイプの外径', default: 25, min: 2, max: 200, unit: 'mm', hint: 'フタの丸い部分の大きさになる' },
      { id: 'd', label: 'パイプの内径', default: 22, min: 1, max: 199, unit: 'mm', hint: 'ここに差し込む部分の太さになる' },
      { id: 'T', label: 'フタの厚み', default: 3, min: 0.6, max: 50, unit: 'mm', hint: '' },
      { id: 'L', label: '差し込む深さ', default: 12, min: 1, max: 100, unit: 'mm', hint: '' },
      { id: 'w', label: '差し込み部の肉厚', default: 1.6, min: 0.8, max: 20, unit: 'mm', hint: '中を空洞にして少しだけしなるようにする' },
      { id: 'c', label: 'はめあい調整', default: 0.1, min: -0.5, max: 1, step: 0.05, unit: 'mm', hint: '＋で細く（ゆるく）、−で太く（きつく）' }
    ],
    drawing: {
      viewBox: '0 0 400 260',
      svg: `
<rect class="part" x="110" y="60" width="180" height="26"/>
<path class="part" d="M128 86 L128 200 L272 200 L272 86"/>
<path class="hidden" d="M144 86 L144 186 L256 186 L256 86"/>
<line class="center" x1="200" y1="45" x2="200" y2="215"/>
<line class="ext" x1="110" y1="60" x2="110" y2="30"/><line class="ext" x1="290" y1="60" x2="290" y2="30"/>
<line class="dim" x1="110" y1="37" x2="290" y2="37"/>
<line class="ext" x1="128" y1="200" x2="128" y2="235"/><line class="ext" x1="272" y1="200" x2="272" y2="235"/>
<line class="dim" x1="128" y1="228" x2="272" y2="228"/>
<line class="ext" x1="290" y1="60" x2="330" y2="60"/><line class="ext" x1="290" y1="86" x2="330" y2="86"/>
<line class="dim" x1="322" y1="60" x2="322" y2="86"/>
<line class="ext" x1="272" y1="200" x2="330" y2="200"/>
<line class="dim" x1="322" y1="86" x2="322" y2="200"/>
<text class="lbl" x="200" y="30">D</text><text class="lbl" x="200" y="248">d</text>
<text class="lbl" x="334" y="78">T</text><text class="lbl" x="334" y="148">L</text>
<text class="note" x="14" y="150">w = 差し込み部の肉厚</text>`,
      anchors: { D: [255, 22], d: [255, 248], T: [370, 72], L: [370, 145], w: [60, 175], c: [60, 215] }
    },
    code: `
const { cylinder } = jscad.primitives;
const { union, subtract } = jscad.booleans;
const plugR = (p.d - p.c) / 2;
const cap = cylinder({ radius: p.D / 2, height: p.T, center: [0, 0, p.T / 2], segments: 128 });
const plug = cylinder({ radius: plugR, height: p.L, center: [0, 0, p.T + p.L / 2], segments: 128 });
const innerR = plugR - p.w;
let body = union(cap, plug);
if (innerR > 0.5) {
  body = subtract(body, cylinder({ radius: innerR, height: p.L + 1, center: [0, 0, p.T + (p.L + 1) / 2], segments: 96 }));
}
return body;`
  }
];
