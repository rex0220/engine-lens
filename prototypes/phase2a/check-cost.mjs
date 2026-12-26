// 1 区間の時間、履歴のメモリー、状態を URL に書いたときの長さ。使い方: node --expose-gc --import ./hooks.mjs check-cost.mjs [並び]
// 前に測った並びの影響を受けないように、並びを渡して、1 つずつ別に動かす
import { readFileSync } from 'node:fs';
import { advance as v1, initialState as start1, parseEngine } from '../../src/engine/index.ts';
import { advance, count, engineOf, initialState } from './model.mjs';

const json = JSON.parse(readFileSync(new URL('../../src/samples/idle-1.json', import.meta.url), 'utf8'));
/** 1 区間の時間（µs）。落ち着くまで動かしてから、4 サイクルずつ何度も測り、いちばん速い回を取る。ほかの処理の影響を受けにくくするため */
const time = (go, state, warm = 1440, rounds = 8) => {
  for (let i = 0; i < warm; i += 1) state = go(state);
  count.pairs = 0;
  let least = Infinity;
  for (let round = 0; round < rounds; round += 1) {
    const began = performance.now();
    for (let i = 0; i < 192; i += 1) state = go(state);
    least = Math.min(least, performance.now() - began);
  }
  return { each: (1000 * least) / 192, pairs: count.pairs / (192 * rounds) };
};
const { engine } = parseEngine(json);
console.log(`製品 1 気筒 ${time((s) => v1(engine, s).next, start1(engine), 1440, 40).each.toFixed(0)} µs`);
const freeze = (v) => { if (v !== null && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v); } return v; };
const text = ({ cycle, angle, omega, time, cycleEnergy, chambers, controls: c }) => [cycle, angle, omega, time, cycleEnergy, ...chambers.flatMap((q) => [q.mass, q.energy, q.fuel, Number(q.fired), q.burn?.age ?? '', q.burn?.duration ?? '']), c.throttle, c.load, c.advance, Number(c.spark)].join();
for (const layout of process.argv[2] === undefined ? ['1', '2-360', '2-180', '4', '6'] : [process.argv[2]]) {
  const mine = engineOf(json, layout);
  let began = performance.now(); initialState(mine); const starting = performance.now() - began;
  const { each, pairs } = time((s) => advance(mine, s).next, initialState(mine));
  let state = initialState(mine); const kept = []; let longest = 0; let before = text(state);
  globalThis.gc(); const used = process.memoryUsage().heapUsed;
  for (let i = 0; i < 4000; i += 1) { const { next, events } = advance(mine, state); state = next; kept.push(freeze({ position: i, cause: null, state: next, events })); }
  globalThis.gc(); const size = (process.memoryUsage().heapUsed - used) / 4000;
  for (const { state: s } of kept) { const now = text(s); longest = Math.max(longest, `now=${now}&last=${before}`.length); before = now; }
  console.log(`${layout.padEnd(6)} ${each.toFixed(0).padStart(5)} µs（組 ${pairs.toFixed(0)}）、100 サイクル ${((each * 4800) / 1e6).toFixed(1)} 秒、初めの状態 ${starting.toFixed(0)} ms、履歴 10 万件 ${(size / 10).toFixed(0)} MB、now と last ${longest} 文字`);
}
