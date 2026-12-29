// 吸気口の時期を替えたとき、横の壁に口を置ける広さ（片側、mm²）。点ごとに、A 室に見え始める・見え終わる軸の角度を求めておく（10.3）
import { insideBy, isInRotor, roomOf, sizedShape } from './shape.mjs';

const K = Number(process.argv[2] ?? 7);
const shape = sizedShape({ K }); const STEP = 2e-3; const points = [];
for (let x = -0.075; x <= 0.03; x += STEP) for (let y = -0.02; y <= 0.075; y += STEP) {
  const point = { x, y }; if (Math.hypot(x, y) > shape.R + shape.e || insideBy(shape, point) < 0) continue;
  const seen = []; for (let a = -240; a < 840; a += 6) if (!isInRotor(shape, a, point) && roomOf(shape, a, point) === 0) seen.push(a);
  if (seen.length > 0) points.push({ x, y, from: seen[0], to: seen.at(-1), holes: (seen.at(-1) - seen[0]) / 6 + 1 - seen.length });
}
console.log(`R/e ${K}: 点 ${points.length}、途中で隠れる点 ${points.filter(({ holes }) => holes > 0).length}`);
const closes = [250, 270, 290, 310, 330, 350, 380];
console.log('開く＼閉じる', closes.join('  '));
for (const open of [-60, -30, 0, 15, 32, 45, 60, 80]) console.log(String(open).padStart(5), closes.map((close) => String(points.filter(({ from, to }) => from >= open && to <= close).length * 4).padStart(5)).join(''));
