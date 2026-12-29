// ポートの場所: 外周の排気口は、時期と頂点の通る所から決まる。横の壁の吸気口は、開いている間だけ A 室に見える所（UI-20）
import { flankAt, housingAt, insideBy, isInRotor, middleOf, roomOf, rotaryShape } from './shape.mjs';
import { peripheral, PORTS, ROTOR } from './model.mjs';
import { openingAt } from '../../src/engine/gas.ts';

const MM = 1e-3;
const shape = rotaryShape({ e: ROTOR.eccentricity * MM, R: ROTOR.radius * MM, b: ROTOR.width * MM, ratio: 10 });
const { intake, exhaust } = PORTS;
const [from, to] = [middleOf(exhaust.open) + 60, middleOf(exhaust.close) - 60];
const [p, q] = [housingAt(shape, from), housingAt(shape, to)];
const width = Math.hypot(p.x - q.x, p.y - q.y) / MM;
console.log(`排気口（外周）: 上から時計回りに ${from.toFixed(1)}°〜${to.toFixed(1)}°、幅 ${width.toFixed(1)} mm × 奥行き ${ROTOR.width} = ${(width * ROTOR.width).toFixed(0)} mm²`);
/** 横の壁の点が、A 室に見えている角度 */
const seenOf = (point, step) => { const list = []; for (let a = 0; a < 1080; a += step) if (!isInRotor(shape, a, point) && roomOf(shape, a, point) === 0) list.push(a); return list; };
const STEP = 1.5; const points = [];
for (let x = -72; x <= 72; x += STEP) for (let y = -72; y <= 72; y += STEP) {
  const point = { x: x * MM, y: y * MM }; if (Math.hypot(point.x, point.y) > shape.R + shape.e || insideBy(shape, point) < 0) continue;
  const seen = seenOf(point, 6); if (seen.length > 0 && seen.every((a) => a >= intake.open && a <= intake.close)) points.push({ point, from: seen[0], to: seen.at(-1) });
}
const area = (list) => list.length * STEP * STEP;
console.log(`吸気口（横の壁）にできる所: 片側 ${area(points).toFixed(0)} mm²、見えている間 ${Math.min(...points.map((e) => e.from))}〜${Math.max(...points.map((e) => e.to))}°`);
const angles = [40, 60, 80, 100, 130, 160, 190, 220, 250, 280, 300];
console.log(`吸気口の、A 室に見えている面積（mm²）と、sin² の開き（いちばん広いとき ${intake.area} mm²）`);
for (const a of angles) console.log(`  ${a}°: ${area(points.filter(({ point }) => !isInRotor(shape, a, point) && roomOf(shape, a, point) === 0)).toFixed(0)} / ${(intake.area * openingAt(intake, a)).toFixed(0)}`);
/** 外周の排気口の、A 室に見えている幅（mm）。頂点の間にある所 */
console.log(`排気口の、A 室に見えている面積（mm²）と、計算の開き（いちばん広いとき ${exhaust.area} mm²）`);
for (const a of [740, 750, 758, 780, 850, 927, 1000, 1080, 1095, 1100, 1110]) { const [lead, trail] = [middleOf(a) + 60, middleOf(a) - 60]; const [s, e] = [Math.max(from, trail), Math.min(to, lead)]; const [u, v] = [housingAt(shape, s), housingAt(shape, e)]; const open = e > s ? (Math.hypot(u.x - v.x, u.y - v.y) / MM) * ROTOR.width : 0; console.log(`  ${a}°: ${open.toFixed(0)} / ${(exhaust.area * peripheral(a - exhaust.open, exhaust.close - exhaust.open)).toFixed(0)}`); }
const xs = points.map(({ point }) => point.x / MM); const ys = points.map(({ point }) => point.y / MM); console.log(`吸気口の範囲 x ${Math.min(...xs)}〜${Math.max(...xs)}、y ${Math.min(...ys)}〜${Math.max(...ys)} mm（右と上が正）`);
void flankAt;
