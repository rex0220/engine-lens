// 2 つの JSON の、値の差（割合）の最大
import { readFileSync } from 'node:fs';
const [one, other] = process.argv.slice(2, 4).map((path) => JSON.parse(readFileSync(path, 'utf8')));
for (const name of Object.keys(one)) {
  let worst = 0; one[name].rows.forEach((row, i) => row.forEach((value, j) => { const twin = other[name].rows[i]?.[j]; const scale = Math.max(Math.abs(value), Math.abs(twin)); if (scale > 1e-12) worst = Math.max(worst, Math.abs(value - twin) / scale); }));
  console.log(`${name}: ${one[name].rows.length} と ${other[name].rows.length} 行、差の最大 ${worst.toExponential(1)}、終わり ${one[name].end} / ${other[name].end}`);
}
