// 図形: 容積・弧の長さ・横腹とハウジングのすき間・圧縮比の上限（TST-08、PHY-18）
import { areaBetween, DEGREE, flankAt, housingAt, insideBy, middleOf, rotaryShape, sizedShape } from './shape.mjs';

const f = (value, digits = 3) => value.toFixed(digits);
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
console.log('弧の係数（mm）', round.arc.map((a) => f(a * 1e3, 4)).join(' '));
for (const theta of [0, 135, 270]) { const { volume, wallArea } = round.shapeAt(theta); console.log(`θ ${theta}: 容積 ${f(volume * 1e6, 2)} cc、壁 ${f(wallArea * 1e4, 1)} cm²`); }

/** 横腹とハウジングのすき間。頂点は触れているので、そのまわりは除く */
export function gapOf(each, step = 3) {
  let least = { gap: Infinity };
  for (let theta = 0; theta < 540; theta += step) for (let i = -48; i <= 48; i += 1) {
    const s = i / 50; const gap = insideBy(each, flankAt(each, theta, 0, s));
    if (gap < least.gap) least = { gap, theta, s };
  }
  return least;
}
const least = gapOf(round, 1); console.log(`すき間の最小 ${f(least.gap * 1e3)} mm（θ ${least.theta}、s ${least.s}）`);
// 圧縮比の上限。R/e ごとに、すき間が 0 になるところ
for (const K of [5, 5.5, 6, 6.5, 7, 7.5, 8, 9, 10, 11]) {
  let [low, high] = [2, 60];
  for (let i = 0; i < 24; i += 1) { const ratio = (low + high) / 2; const each = sizedShape({ K, ratio }); const isFree = each.height > 0 && gapOf(each, 6).gap > -1e-9; if (isFree || !(each.height > 0)) low = ratio; else high = ratio; }
  const flat = (() => { const each = sizedShape({ K }); return 1 + each.swept / (each.smallest * each.b); })();
  console.log(`R/e ${K}: 圧縮比の上限 ${f(low, 2)}、横腹が平らになる圧縮比 ${f(flat, 2)}`);
}
