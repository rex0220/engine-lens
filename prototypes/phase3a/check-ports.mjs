// ポートの場所: 外周の排気口は、時期と頂点の通る所から決まる。横の壁の吸気口は、開いている間だけ A 室に見える所（UI-20）
// 使い方: node --import ./hooks.mjs check-ports.mjs [all|intake]。all は、排気口の開き方と広さを、形と時期の範囲の全部で。intake は、吸気口の縁の見え始め・見え終わりを、形と時期を替えて
import { arcBetween, flawOf, housingAt, insideBy, intakeOutline, isInRotor, middleOf, mostExhaustOf, mouthAreaOf, mouthOf, roomOf, rotaryShape } from './shape.mjs';
import { peripheral, PORTS, ROTOR } from './model.mjs';
import { openingAt } from '../../src/engine/gas.ts';

const MM = 1e-3;
if (process.argv[2] === 'all') { all(); process.exit(); }
if (process.argv[2] === 'intake') { ends(); process.exit(); }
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
const area = (list) => list.length * STEP * STEP; const range10 = Array.from({ length: 10 }, (_, j) => j / 10);
console.log(`吸気口（横の壁）にできる所: 片側 ${area(points).toFixed(0)} mm²、見えている間 ${Math.min(...points.map((e) => e.from))}〜${Math.max(...points.map((e) => e.to))}°`);
const angles = [40, 60, 80, 100, 130, 160, 190, 220, 250, 280, 300];
console.log(`吸気口の、A 室に見えている面積（mm²）と、sin² の開き（いちばん広いとき ${intake.area} mm²）`);
for (const a of angles) console.log(`  ${a}°: ${area(points.filter(({ point }) => !isInRotor(shape, a, point) && roomOf(shape, a, point) === 0)).toFixed(0)} / ${(intake.area * openingAt(intake, a)).toFixed(0)}`);
// 断面図に描く形（cutaway.mjs）の、A 室に見えている広さと、見え始める・見え終わる角度
{ const outline = intakeOutline(shape, intake); const inPort = ({ x, y }) => outline.reduce((isIn, p, i) => { const q = outline[(i + 1) % outline.length]; return (p.y > y) !== (q.y > y) && x < ((q.x - p.x) * (y - p.y)) / (q.y - p.y) + p.x ? !isIn : isIn; }, false);
  const drawn = []; for (let x = -72; x <= 20; x += 1) for (let y = -10; y <= 72; y += 1) { const point = { x: x * MM, y: y * MM }; if (inPort(point)) drawn.push(point); }
  const isSeen = (point, a) => !isInRotor(shape, a, point) && roomOf(shape, a, point) === 0; const edge = outline.flatMap((p, i) => { const q = outline[(i + 1) % outline.length]; return range10.map((j) => ({ x: p.x + (q.x - p.x) * j, y: p.y + (q.y - p.y) * j })); });
  const seen = []; for (let a = -100; a < 500; a += 0.5) if (edge.some((point) => isSeen(point, a))) seen.push(a);
  console.log(`断面図に描く吸気口: 広さ ${drawn.length} mm²、縁の見える間 ${seen[0]}〜${seen.at(-1)}°、見えている広さ ${angles.map((a) => `${a}° ${drawn.filter((point) => isSeen(point, a)).length}`).join('、')} mm²`); }
/** 外周の排気口の、A 室に見えている幅（mm）。頂点の間にある所 */
console.log(`排気口の、A 室に見えている面積（mm²）と、計算の開き（いちばん広いとき ${exhaust.area} mm²）`);
for (const a of [740, 750, 758, 780, 850, 927, 1000, 1080, 1095, 1100, 1110]) { const [lead, trail] = [middleOf(a) + 60, middleOf(a) - 60]; const [s, e] = [Math.max(from, trail), Math.min(to, lead)]; const [u, v] = [housingAt(shape, s), housingAt(shape, e)]; const open = e > s ? (Math.hypot(u.x - v.x, u.y - v.y) / MM) * ROTOR.width : 0; console.log(`  ${a}°: ${open.toFixed(0)} / ${(exhaust.area * peripheral(a - exhaust.open, exhaust.close - exhaust.open)).toFixed(0)}`); }
const xs = points.map(({ point }) => point.x / MM); const ys = points.map(({ point }) => point.y / MM); console.log(`吸気口の範囲 x ${Math.min(...xs)}〜${Math.max(...xs)}、y ${Math.min(...ys)}〜${Math.max(...ys)} mm（右と上が正）`);
/** 頂点が口を通る間の、見えている割合（ハウジングの弧の長さで）と、一定の割合で開くとした計算の差（3aA-01）。口の広さ（3aA-02） */
function all() {
  const shapeOf = (K) => rotaryShape({ e: (ROTOR.radius * MM) / K, R: ROTOR.radius * MM, b: ROTOR.width * MM, ratio: 10 });
  let narrow = Infinity;
  for (const K of [5, 6, 7, 8, 9, 10, 11]) {
    const shape = shapeOf(K); let worst = { gap: 0 };
    for (let open = 640; open <= 800; open += 10) for (const length of [365, 375, 383, 400, 425, 450]) {
      const mouth = mouthOf({ open, close: open + length }); const whole = arcBetween(shape, ...mouth);
      narrow = Math.min(narrow, whole / (Math.sqrt(3) * shape.R));
      for (let u = 0.02; u < 0.999; u += 0.02) { const gap = Math.abs(arcBetween(shape, mouth[0], mouth[0] + (mouth[1] - mouth[0]) * u) / whole - peripheral(u * (length - 360), length)); if (gap > worst.gap) worst = { gap, open, length }; }
    }
    console.log(`R/e ${K}: 差の最大 ${worst.gap.toFixed(4)}（${worst.open}〜${worst.open + worst.length}°）`);
  }
  console.log(`いちばん狭い口の幅は、1 室の壁の弦の ${(narrow * 100).toFixed(2)}%`);
  for (const [K, open, close] of [[7, 735, 1118], [7, 735, 1100], [5, 800, 1250]]) { const shape = shapeOf(K); console.log(`R/e ${K}、${open}〜${close}°: 幅 ${(arcBetween(shape, ...mouthOf({ open, close })) / MM).toFixed(2)} mm、広さ ${(mouthAreaOf(shape, { open, close }) * 1e6).toFixed(1)} mm²（弦 × 幅の 15% は ${(0.15 * Math.sqrt(3) * ROTOR.radius * ROTOR.width).toFixed(1)}）、有効な面積の上限 ${(mostExhaustOf(shape, { open, close }) * 1e6).toFixed(1)} mm²`); }
}
/** 吸気口の縁の、見え始めと見え終わり。開く・閉じる角度からのずれ（3aR-01） */
function ends() {
  for (const K of process.argv[3] === undefined ? [5, 7, 11] : [Number(process.argv[3])]) for (const ratio of [4, 10, 14]) {
    const shape = rotaryShape({ e: K === 7 ? ROTOR.eccentricity * MM : (ROTOR.radius * MM) / K, R: ROTOR.radius * MM, b: ROTOR.width * MM, ratio }); if (flawOf(shape) !== null) continue;
    const list = [[32, 310], [-60, 250], [-60, 380], [80, 250], [80, 380], [0, 270]].map(([open, close]) => {
      const outline = intakeOutline(shape, { open, close }); if (outline === null) return `${open}〜${close}° 口を置けない`;
      const edge = outline.flatMap((p, i) => { const q = outline[(i + 1) % outline.length]; return Array.from({ length: 10 }, (_, j) => ({ x: p.x + ((q.x - p.x) * j) / 10, y: p.y + ((q.y - p.y) * j) / 10 })); });
      const seen = []; for (let a = -240; a < 840; a += 0.25) if (edge.some((point) => !isInRotor(shape, a, point) && roomOf(shape, a, point) === 0)) seen.push(a);
      return `${open}〜${close}° +${seen[0] - open}・${seen.at(-1) - close}`;
    });
    console.log(`R/e ${K}、圧縮比 ${ratio}: ${list.join('、')}`);
  }
}
