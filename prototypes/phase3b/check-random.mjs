// でたらめな定義で、計算が壊れないか、1 区間に何ミリ秒かかるか（ENG-07・ENG-08・BLD-05・BLD-09、付録 I.1）。
// 使い方: node --import ./hooks.mjs check-random.mjs 種 種類ごとの個数 [区間の数]
import { advance, initialState, inspect, restoreState } from '../../src/engine/index.ts';
import { definitionOf, KINDS, randomOf } from './random.mjs';

const [first, count, sections] = [Number(process.argv[2] ?? 1), Number(process.argv[3] ?? 10), Number(process.argv[4] ?? 160)];
const only = process.argv[5];
for (const kind of KINDS.filter((each) => only === undefined || each === only)) {
  const tools = randomOf(first * 7919 + KINDS.indexOf(kind) * 104729);
  const ends = {}; const times = []; let slowest = { ms: 0 }; let rejected = 0; let refused = 0;
  for (let i = 0; i < count; i += 1) {
    const { json, engine, refused: bad } = definitionOf(kind, tools); refused += bad;
    let state = initialState(engine); let end = 'runs';
    for (let n = 0; n < sections; n += 1) {
      const from = performance.now();
      const result = advance(engine, state);
      const ms = performance.now() - from;
      times.push(ms);
      if (ms > slowest.ms) slowest = { ms, n, rpm: (state.omega * 30) / Math.PI, json };
      if (result.type !== 'moved') { end = result.type === 'failed' ? `failed:${result.reason}` : result.type; if (result.type === 'failed') console.log(`   ${kind} の ${i + 1} 個目、${n} 区間の後に ${result.reason}、${((state.omega * 30) / Math.PI).toFixed(2)} rpm、${ms.toFixed(0)} ミリ秒`); break; }
      state = result.next;
      if (Object.values(inspect(engine, state)).some((v) => typeof v === 'number' && !Number.isFinite(v))) throw new Error('数でない値');
      if (restoreState(engine, state) === null) rejected += 1;
    }
    ends[end] = (ends[end] ?? 0) + 1;
  }
  times.sort((a, b) => a - b);
  const at = (share) => times[Math.min(times.length - 1, Math.floor(times.length * share))].toFixed(2);
  console.log(JSON.stringify({ kind, seed: first, ends, refused, sections: times.length, median: at(0.5), p99: at(0.99), p999: at(0.999), max: slowest.ms.toFixed(1), rejected }));
  if (slowest.ms > 200) console.log('  ', slowest.n, slowest.rpm.toFixed(2), JSON.stringify(slowest.json));
}
