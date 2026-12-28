// 何コマで当たるか。圧縮比ごと（揚程 9 mm、くぼみ無し）。遅れる向きと早まる向きは同じ
import { clearanceOf, make, tightest, TOUCH } from './model.mjs';
const narrow = (ratio, slip) => { const c = clearanceOf(make({ ratio, slip })); return Math.min(tightest(c.intake).gap, tightest(c.exhaust).gap); };
for (const ratio of [4, 8, 8.2, 8.3, 9, 10, 11, 12, 14, 15, 16, 18, 20, 25]) {
  const late = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((slip) => narrow(ratio, slip));
  const first = late.findIndex((gap) => gap <= TOUCH);
  const early = [1, 2, 3, 4, 5, 6, 7, 8].map((slip) => narrow(ratio, -slip));
  console.log('圧縮比', String(ratio).padStart(4), first < 0 ? '当たらない（いちばん狭くて ' + Math.min(...late).toFixed(2) + ' mm）' : `${first} コマで当たる（その 1 つ前は ${late[first - 1].toFixed(2)} mm）`, '早まる向きとの差', Math.max(...early.map((gap, i) => Math.abs(gap - late[i + 1]))).toExponential(0));
}
