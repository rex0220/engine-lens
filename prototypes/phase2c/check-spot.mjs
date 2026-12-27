// 熱い所の温度と、火の付く角度・戻る量（PHY-15）。回転数を保ち、落ち着いた 1 サイクルを見る。
import { readFileSync } from 'node:fs';
import { engineOf, run } from './model.mjs';
const json = JSON.parse(readFileSync(new URL('../../src/samples/idle-1.json', import.meta.url), 'utf8'));
const cycles = 8;
for (const repeat of [true, false]) for (const [rpm, throttle] of [[1000, 1], [2000, 1], [1000, 0.124]]) for (const spot of [700, 750, 800, 850, 900, 1000, 1100]) {
  const { rows, halt } = run(engineOf(json, { supply: 'port', spot, repeat, hold: true }), { rpm, throttle, advance: 10 }, cycles);
  const last = rows.at(-1);
  const fires = last.events.filter(({ kind }) => kind === 'backfire');
  const spark = last.events.find(({ kind }) => kind === 'spark');
  console.log(repeat ? '繰り返す' : '1 回だけ', rpm, throttle, spot, `${fires.length} 回`, fires.slice(0, 4).map(({ angle, share }) => `${angle.toFixed(0)}°(${(share * 100).toFixed(0)}%)`).join(' '),
    '| 吸気の最高', (last.spanPeak / 1e5).toFixed(2), 'bar 戻る', (last.back * 1e6).toFixed(1), 'mg/1000 | 火花で', spark === undefined ? '-' : `${(spark.share * 100).toFixed(0)}% 残`, '仕事', last.work.toFixed(1), halt ?? '');
}
