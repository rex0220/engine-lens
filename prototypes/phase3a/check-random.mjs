// でたらめな定義で、計算が壊れないか（ENG-07、10.3 の値の範囲）。使い方: CYCLE=1080 node --import ./hooks.mjs check-random.mjs 種 個数
import { restoreState } from '../../src/engine/restore.ts';
import { flankAt, housingAt, centerAt, middleOf, DEGREE, rotaryShape } from './shape.mjs';
import { advance, firstState, rotary } from './model.mjs';

let seed = Number(process.argv[2] ?? 1); const count = Number(process.argv[3] ?? 40);
const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = (a, b) => a + (b - a) * random(); const pickLog = (a, b) => a * (b / a) ** random();
/** 横腹の円弧の中心から、その部屋の壁の点までの距離が、円弧の半径より小さければ、当たる。10.3 の検査の決まり */
export function hits(shape) {
  if (!(shape.height >= 0)) return 'flat';
  const from = shape.R / 2 + shape.height - shape.flank.r;
  for (let theta = 0; theta <= 270; theta += 3) { const c = centerAt(shape, theta); const m = middleOf(theta); const o = { x: c.x + from * Math.sin(m * DEGREE), y: c.y + from * Math.cos(m * DEGREE) }; for (let t = -60; t <= 60; t += 1) { const p = housingAt(shape, m + t); if (Math.hypot(p.x - o.x, p.y - o.y) < shape.flank.r - 1e-9) return 'hits'; } }
  return null;
}
if (process.argv[2] === 'limit') { // 上限を、この検査で求めたもの（check-shape.mjs は、逆に横腹の点から求めている）
  for (const K of [5, 6, 7, 8, 9, 10, 11]) { let [low, high] = [2, 40]; for (let i = 0; i < 40; i += 1) { const ratio = (low + high) / 2; if (hits(rotaryShape({ e: 0.06 / K, R: 0.06, b: 0.045, ratio })) === 'hits') high = ratio; else low = ratio; } console.log(`R/e ${K}: ${low.toFixed(3)}`); }
  const begun = performance.now(); for (let i = 0; i < 100; i += 1) hits(rotaryShape({ e: 0.0086, R: 0.0602, b: 0.0465, ratio: 10 })); console.log(`1 回 ${((performance.now() - begun) / 100).toFixed(2)} ms`);
  process.exit();
}
void flankAt;
const ends = {}; let refused = 0; let worst = 0; let sections = 0; let rejected = 0; let shapeOut = 0;
for (let i = 0; i < count; i += 1) {
  const eccentricity = pickLog(3, 25); const radius = Math.min(250, Math.max(20, eccentricity * pick(5, 11)));
  const width = pickLog(15, 200); const face = Math.sqrt(3) * radius * width;
  const rotor = { eccentricity, radius, width, compressionRatio: pick(4, 16), mass: pickLog(0.01, 5) };
  if (radius / eccentricity < 5 || radius / eccentricity > 11 || hits(rotaryShape({ e: eccentricity / 1e3, R: radius / 1e3, b: width / 1e3, ratio: rotor.compressionRatio })) !== null) { shapeOut += 1; i -= 1; continue; }
  const open = Math.round(pick(640, 800)); const intake = { open: Math.round(pick(-60, 80)), close: Math.round(pick(250, 400)), area: face * pickLog(0.005, 0.15), throttleArea: face * pickLog(0.00005, 0.15) };
  const engine = rotary({ rotor, intake, exhaust: { open, close: open + Math.round(pick(365, 450)), area: face * pickLog(0.005, 0.15) }, inertia: pickLog(0.001, 10), friction: pickLog(0.1, 100), perSpeed: pickLog(0.0001, 0.1), start: { rpm: pickLog(100, 6000), throttle: random(), load: random() < 0.5 ? 0 : pickLog(0.1, 200), advance: Math.round(pick(-20, 60)), spark: random() < 0.9 } });
  let state = firstState(engine); if (state === null) { refused += 1; continue; }
  let end = 'runs';
  for (let n = 0; n < 160; n += 1) { const r = advance(engine, state); if (r.type !== 'moved') { end = r.type === 'failed' ? r.reason : r.type; break; } state = r.next; sections += 1; worst = Math.max(worst, Math.abs(r.balance.mechanical.error / r.balance.mechanical.scale), ...r.balance.chambers.map((c) => Math.abs(c.residual.error / c.residual.scale))); if (restoreState(engine, state) === null) rejected += 1; if (state.omega === 0 && r.events.at(-1).kind === 'reversed') ends.reversed = (ends.reversed ?? 0) + 1; }
  ends[end] = (ends[end] ?? 0) + 1;
}
console.log(`種 ${process.argv[2] ?? 1}: ${count} 個（ほかに、形で断った ${shapeOut}）、初めの状態を作れない ${refused}、終わり ${JSON.stringify(ends)}、区間 ${sections}、収支の残り ${worst.toExponential(1)}、検査で断られた状態 ${rejected}`);
