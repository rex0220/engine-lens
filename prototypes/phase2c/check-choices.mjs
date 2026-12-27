// 仮の値と決まりを替えたとき、バックファイアの話が変わるか。使い方: … check-choices.mjs <番号>
import { check } from './model.mjs';
import { BACKFIRE, firesOf, IDLE, runWith } from './engines.mjs';
const all = [
  ['そのまま', {}], ['燃える時間 10°', { burnAngle: 10 }], ['燃える時間 30°', { burnAngle: 30 }], ['遅れ 1/2.4 倍', { scale: 1 / 2.4 }], ['遅れ 2.4 倍', { scale: 2.4 }],
  ['1 回だけ付く', { repeat: false }], ['燃えた後のガス = 空気', { burned: false }], ['水素の体積を数えない', { volume: false }], ['薄さの境目 8%', {}, 0.08],
];
const [name, changes, leanest] = all[Number(process.argv[2])];
if (leanest !== undefined) check.leanest = leanest;
const { rows, halt } = runWith(BACKFIRE, changes, 40);
const calm = runWith(BACKFIRE, { ...changes, spot: null }, 5).rows;
const idle = runWith(IDLE, changes, 60).rows.at(-1).rpm;
console.log(name.padEnd(12), rows.length, 'サイクル', halt ?? '回り続ける', '1 サイクル目の仕事', rows[0].work.toFixed(1), '（熱い所が無ければ', calm[0].work.toFixed(1), '）火', rows.slice(0, 3).map((row) => firesOf(row).length).join(','), '初め', firesOf(rows[0])[0]?.angle.toFixed(0), '° 最高', (rows[0].spanPeak / 1e6).toFixed(3), 'MPa 戻る', (rows[0].returned * 1e6).toFixed(0), 'mg | アイドル', idle.toFixed(0), 'rpm');
