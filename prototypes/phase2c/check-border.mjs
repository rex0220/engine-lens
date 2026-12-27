// 火の付く、いちばん低い温度（PHY-15）と、薄さの境目を替えたときの違い。回転数を保つ。
import { check, run } from './model.mjs';
import { firesOf, KELVIN, make } from './engines.mjs';
const firesAt = (rpm, throttle, spot, supply = 'port') => { const { rows } = run(make({ supply, spot: spot + KELVIN, hold: true }), { rpm, throttle, advance: 5 }, 5); return rows.at(-1); };
for (const [rpm, throttle] of [[500, 1], [1000, 1], [1000, 0.124], [2000, 1], [4000, 1]]) {
  let [low, high] = [300, 700];
  while (high - low > 1) { const middle = (low + high) / 2; if (firesOf(firesAt(rpm, throttle, middle)).length > 0) high = middle; else low = middle; }
  console.log(`${rpm} rpm 絞り ${throttle}: ${high.toFixed(0)} ℃ から`);
}
for (const leanest of [0.04, 0.08]) for (const spot of [560, 600, 700, 900]) {
  check.leanest = leanest; const row = firesAt(2000, 1, spot);
  console.log(`2000 rpm 全開 ${spot} ℃ 境目 ${leanest * 100}%:`, firesOf(row).map(({ angle, share }) => `${angle.toFixed(0)}°(${(share * 100).toFixed(0)}%)`).join(' '), '最高', (row.spanPeak / 1e5).toFixed(2), 'bar 戻る', (row.back * 1e6).toFixed(0), 'mg 仕事', row.work.toFixed(1));
}
check.leanest = 0.04;
for (const spot of [600, 900]) console.log(`直噴 ${spot} ℃:`, firesOf(firesAt(2000, 1, spot, 'direct')).length, '回');
