// 2 つの実験の候補（要件 11.6）。回転数を自由にして、落ち着く先と、止まるまでを見る。
import { readFileSync } from 'node:fs';
import { engineOf, run } from './model.mjs';
const json = JSON.parse(readFileSync(new URL('../../src/samples/idle-1.json', import.meta.url), 'utf8'));
const show = (name, options, start, cycles) => {
  const { rows, halt, worst } = run(engineOf(json, options), start, cycles);
  const fires = rows.map(({ events }) => events.filter(({ kind }) => kind === 'backfire').length);
  const first = rows.flatMap(({ events }) => events).find(({ kind }) => kind === 'backfire');
  console.log(name.padEnd(34), 'rpm', rows.filter((_, i) => [0, 1, 2, 4, 9, 19, 39, 79].includes(i)).map(({ rpm }) => (rpm ?? 0).toFixed(0)).join(' '), '| 火', fires.slice(0, 10).join(','), first === undefined ? '' : `初め ${first.angle.toFixed(0)}° ${(first.share * 100).toFixed(0)}% → ${(rows[0].spanPeak / 1e5).toFixed(2)} bar 戻る ${(rows[0].back * 1e6).toFixed(0)} mg`, '|', rows.length, halt ?? '回り続ける', 'work', rows.at(-1).work.toFixed(1), 'peak', (rows.at(-1).peak / 1e5).toFixed(0), worst.toExponential(0));
};
console.log('--- アイドル（idle-1 の値のまま、燃料だけ）');
for (const supply of ['gasoline', 'port', 'direct']) for (const advance of [10, 5, 0]) show(`${supply} 進角 ${advance}`, { supply }, { rpm: 1000, throttle: 0.124, advance }, 80);
for (const throttle of [0.1, 0.11, 0.12]) show(`port 絞り ${throttle}`, { supply: 'port' }, { rpm: 1000, throttle, advance: 10 }, 80);
console.log('--- バックファイア');
const C = 273.15;
for (const [rpm, load, inertia] of [[1700, 16, 0.2], [2000, 12, 0.2], [2000, 12, 0.05]]) for (const [supply, spot] of [['port', 600], ['port', 560], ['port', 400], ['direct', 600], ['direct', 900]])
  show(`${supply} ${spot}℃ ${rpm} rpm 負荷 ${load} 慣性 ${inertia}`, { supply, spot: spot + C, inertia }, { rpm, throttle: 1, load, advance: 10 }, 40);
