// ロータリーの図と、計算のずれ（3aR-01、設計書 11.6、付録 I.3）。でたらめな定義で、吸気口の縁が見え始める角度の遅れと、歯車がローターからはみ出す形の割合を測る。
// 使い方: node --import ./hooks.mjs check-port.mjs 種 個数
import { middleOf, rotorCenterAt } from '../../src/engine/index.ts';
import { rotaryBodyOf } from '../../src/ui/model/rotary.ts';
import { definitionOf, randomOf, sampleJson } from './random.mjs';
import { parseEngine } from '../../src/engine/index.ts';

const RADIANS = Math.PI / 180;
/** その角度で、A 室に見える点か。src/ui/model/rotary.ts の isSeen と同じ式 */
function seenAt(rotor, theta, { x, y }) {
  const { radius, flank } = rotor;
  const center = rotorCenterAt(rotor, theta);
  const out = radius / 2 + flank.height - flank.radius;
  const directionOf = (turn) => { const angle = (middleOf(theta) + turn) * RADIANS; return { x: Math.sin(angle), y: Math.cos(angle) }; };
  if ([0, 120, 240].map(directionOf).every((d) => Math.hypot(x - center.x - out * d.x, y - center.y - out * d.y) <= flank.radius)) return false;
  const middle = directionOf(0); const [dx, dy] = [x - center.x, y - center.y];
  return dx * middle.x + dy * middle.y > Math.hypot(dx, dy) / 2;
}
export function lagOf(engine) {
  const { intake } = rotaryBodyOf(engine);
  if (intake === null) return null;
  const points = [...intake.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => ({ x: Number(x) / 1000, y: -Number(y) / 1000 }));
  const { open, close } = engine.definition.intake;
  let first = open; while (first < close && !points.some((point) => seenAt(engine.rotor, first, point))) first += 0.25;
  let last = close; while (last > open && !points.some((point) => seenAt(engine.rotor, last, point))) last -= 0.25;
  return { late: first - open, early: close - last };
}
const [first, count] = [Number(process.argv[2] ?? 1), Number(process.argv[3] ?? 200)];
const tools = randomOf(first * 104729 + 3);
const [lates, earlies] = [[], []]; let none = 0; let wide = 0; let tipped = 0; const took = [];
for (let i = 0; i < count; i += 1) {
  const { engine } = definitionOf('rotary', tools);
  const { rotor } = engine;
  // 図は、頂点までを 60.2 mm に拡大し、歯先を、基準の円より 0.9 mm 外に描く（3bA-11）
  const [near, flank] = [3 * rotor.eccentricity, rotor.radius / 2 + rotor.flank.height];
  if (near > flank) wide += 1;
  if (near + 0.0009 * (rotor.radius / 0.0602) > flank) tipped += 1;
  const from = performance.now(); const lag = lagOf(engine); took.push(performance.now() - from);
  if (lag === null) none += 1; else { lates.push(lag.late); earlies.push(lag.early); }
}
const over = (list, limit) => list.filter((each) => each > limit).length;
console.log(`種 ${first}: ${count} 個。口を置けない ${none}。見え始めの遅れ > 1° ${over(lates, 1)}、> 5° ${over(lates, 5)}、> 15° ${over(lates, 15)}、最大 ${Math.max(...lates)}°。見え終わりの早まり > 1° ${over(earlies, 1)}、最大 ${Math.max(...earlies)}°。歯車の基準の円がはみ出す ${wide}、歯先がはみ出す ${tipped}。1 個 ${(took.reduce((a, b) => a + b) / count).toFixed(1)} ミリ秒`);
if (first === 1) { const { engine } = parseEngine(sampleJson('rotary-1')); console.log('見本', JSON.stringify(lagOf(engine))); }
