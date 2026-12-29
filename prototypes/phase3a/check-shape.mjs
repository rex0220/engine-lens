// 図形: 容積・弧の長さ・横腹とハウジングのすき間・圧縮比の上限（TST-08、PHY-18）
// 使い方: node --import ./hooks.mjs check-shape.mjs [limit]。limit は、横腹の上限の式（AD-54）を、総当たりと比べる
import { arcBetween, areaBetween, centerAt, DEGREE, flankAt, flawOf, highestOf, housingAt, insideBy, middleOf, rotaryShape, sizedShape } from './shape.mjs';

const f = (value, digits = 3) => value.toFixed(digits);
if (process.argv[2] === 'limit') { limit(); process.exit(); }
const shape = sizedShape();
console.log(`125 cc、R/e 7、幅/R 80/105: e ${f(shape.e * 1e3)} R ${f(shape.R * 1e3)} b ${f(shape.b * 1e3)} mm、横腹の高さ ${f(shape.height * 1e3)} mm`);
const round = rotaryShape({ e: 8.6e-3, R: 60.2e-3, b: 46.5e-3, ratio: 10 });
console.log(`丸めた寸法 8.6・60.2・46.5: ${f(round.swept * 1e6)} cc、横腹の高さ ${f(round.height * 1e3)} mm`);
const mazda = rotaryShape({ e: 15e-3, R: 105e-3, b: 80e-3, ratio: 9.4 });
console.log(`13B の寸法 15・105・80: ${f(mazda.swept * 1e6, 1)} cc`);

let worst = 0;
for (const each of [round, mazda, rotaryShape({ e: 10e-3, R: 100e-3, b: 60e-3, ratio: 8 })]) for (let theta = 0; theta < 1080; theta += 7) for (const which of [0, 1, 2]) {
  const area = areaBetween(each, theta, which);
  worst = Math.max(worst, Math.abs((area * each.b) / each.shapeAt((theta - which * 360 + 1080) % 1080).volume - 1));
}
console.log(`容積と、図形の面積 × 幅の差（割合）の最大 ${worst.toExponential(1)}`);

// 弧の長さ: 細かい折れ線との差
const arcOf = (each, theta, N = 40000) => { const m = middleOf(theta); let sum = 0; let p = housingAt(each, m - 60); for (let i = 1; i <= N; i += 1) { const q = housingAt(each, m - 60 + (120 * i) / N); sum += Math.hypot(q.x - p.x, q.y - p.y); p = q; } return sum; };
for (const terms of [1, 2, 4, 5, 7, 8]) {
  const each = rotaryShape({ e: 8.6e-3, R: 60.2e-3, b: 46.5e-3, ratio: 10, terms }); let off = 0;
  for (let theta = 0; theta <= 540; theta += 20) off = Math.max(off, Math.abs(each.arcAt(theta) / arcOf(each, theta) - 1));
  console.log(`弧の長さ: ${terms} 項まで → 差 ${off.toExponential(1)}`);
}
// 8 項のときの、形ごとの差。弧の長さと、それを使った壁の面積（いちばん狭い容積のとき、弧の割合が大きい）
for (const K of [5, 5.5, 6, 6.5, 7, 8, 9, 10, 11]) {
  let [off, wall] = [0, 0];
  for (const ratio of [5.8, 10]) { const each = sizedShape({ K, ratio }); if (!(each.height >= 0)) continue; for (let theta = 0; theta <= 540; theta += 1) { const m = middleOf(theta); const real = arcBetween(each, m - 60, m + 60, 2000); off = Math.max(off, Math.abs(each.arcAt(theta) / real - 1)); const { wallArea } = each.shapeAt(theta); wall = Math.max(wall, Math.abs(wallArea / (wallArea + each.b * (real - each.arcAt(theta))) - 1)); } }
  console.log(`R/e ${K}: 弧の長さの差 ${off.toExponential(2)}、壁の面積の差 ${wall.toExponential(2)}`);
}
console.log('弧の係数（mm）', round.arc.map((a) => f(a * 1e3, 4)).join(' '));
for (const theta of [0, 135, 270]) { const { volume, wallArea } = round.shapeAt(theta); console.log(`θ ${theta}: 容積 ${f(volume * 1e6, 2)} cc、壁 ${f(wallArea * 1e4, 1)} cm²`); }

/** 横腹とハウジングのすき間。頂点は触れているので、そのまわりは除く */
function gapOf(each, step = 3) {
  let least = { gap: Infinity };
  for (let theta = 0; theta < 540; theta += step) for (let i = -48; i <= 48; i += 1) {
    const s = i / 50; const gap = insideBy(each, flankAt(each, theta, 0, s));
    if (gap < least.gap) least = { gap, theta, s };
  }
  return least;
}
const least = gapOf(round, 1); console.log(`すき間の最小 ${f(least.gap * 1e3)} mm（θ ${least.theta}、s ${least.s}）`);
/** 上限の式（h = R/2 − 2e）と、総当たりの 2 つを比べる */
function limit() {
  /** ふくらみが、ちょうど上限になる圧縮比。R = 1 として、面積だけで決まる */
  const ratioOf = (K) => { const each = { R: 1, e: 1 / K }; const h = highestOf(each); const c = Math.sqrt(3); const r = (c * c / 4 + h * h) / (2 * h); const half = 2 * Math.atan((2 * h) / c); const bow = r * r * (half - Math.sin(half) * Math.cos(half)); return 1 + (3 * c * each.e) / (rotaryShape({ ...each, b: 1, ratio: 10 }).smallest - bow); };
  // 1. 横腹の点から、ハウジングまで（上限のそばの圧縮比を、二分法で）
  for (const K of [5, 6, 7, 8, 9, 10, 11]) {
    let [low, high] = [2, 60];
    for (let i = 0; i < 24; i += 1) { const ratio = (low + high) / 2; const each = sizedShape({ K, ratio }); const isFree = !(each.height > 0) || gapOf(each, 6).gap > -1e-9; if (isFree) low = ratio; else high = ratio; }
    const each = sizedShape({ K }); console.log(`R/e ${K}: 圧縮比の上限 式 ${f(ratioOf(K), 5)}、横腹の点から ${f(low, 2)}、横腹が平らになる圧縮比 ${f(1 + each.swept / (each.smallest * each.b), 2)}`);
  }
  // 下限（平ら）と上限の、手前・ちょうど・先（3aR-02）。断るなら、その向き
  for (const K of [5, 7, 11]) { const each = { e: 60.2e-3 / K, R: 60.2e-3, b: 46.5e-3 }; const flat = rotaryShape({ ...each, ratio: 10 }); const lowest = 1 + flat.swept / (flat.smallest * each.b); console.log(`R/e ${K}: ${[['下限', lowest], ['上限', ratioOf(K)]].map(([name, at]) => `${name} ${[-1e-6, 0, 1e-6].map((d) => { const shape = rotaryShape({ ...each, ratio: at + d }); return `${d === 0 ? 'ちょうど' : d} ${flawOf(shape) ?? '通す'}${flawOf(shape) === 'low' ? '' : `（壁 ${f(shape.shapeAt(0).wallArea * 1e4, 1)} cm²）`}`; }).join('、')}`).join('。')}`); }
  // 2. ハウジングの点から、横腹の円弧の中心まで。ふくらみが上限ちょうどのときの、すき間のいちばん小さい値（R = 1）
  let least = { gap: Infinity };
  for (let K = 5; K <= 11.0001; K += 0.25) {
    const each = { R: 1, e: 1 / K }; const h = highestOf(each); const r = (3 / 4 + h * h) / (2 * h); const from = 1 / 2 + h - r;
    for (let theta = 0; theta <= 270; theta += 1) { const c = centerAt(each, theta); const m = middleOf(theta); const o = { x: c.x + from * Math.sin(m * DEGREE), y: c.y + from * Math.cos(m * DEGREE) }; for (let t = -60; t <= 60; t += 0.25) { const q = housingAt(each, m + t); const gap = Math.hypot(q.x - o.x, q.y - o.y) - r; if (gap < least.gap) least = { gap, K, theta, t }; } }
  }
  console.log(`ふくらみが上限ちょうどのときの、すき間のいちばん小さい値 ${least.gap.toExponential(1)}（R の割合。R/e ${least.K}、θ ${least.theta}、t ${least.t}）`);
}
