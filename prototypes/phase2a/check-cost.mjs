// 1 区間の時間、履歴のメモリー、状態を URL に書いたときの長さ。使い方: node --expose-gc --import ./hooks.mjs check-cost.mjs
import { readFileSync } from 'node:fs';
import { advance as v1, initialState as start1, parseEngine } from '../../src/engine/index.ts';
import { advance, count, engineOf, initialState } from './model.mjs';

const json = JSON.parse(readFileSync(new URL('../../src/samples/idle-1.json', import.meta.url), 'utf8'));
const time = (go, state, n = 1500) => { for (let i = 0; i < 700; i += 1) state = go(state); const began = performance.now(); for (let i = 0; i < n; i += 1) state = go(state); return (1000 * (performance.now() - began)) / n; };
const { engine } = parseEngine(json);
console.log(`製品 1 気筒 ${time((s) => v1(engine, s).next, start1(engine), 6000).toFixed(0)} µs`);
const freeze = (v) => { if (v !== null && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v); } return v; };
const text = ({ cycle, angle, omega, time, cycleEnergy, chambers, controls: c }) => [cycle, angle, omega, time, cycleEnergy, ...chambers.flatMap((q) => [q.mass, q.energy, q.fuel, Number(q.fired), q.burn?.age ?? '', q.burn?.duration ?? '']), c.throttle, c.load, c.advance, Number(c.spark)].join();
for (const layout of ['1', '2-360', '2-180', '4', '6']) {
  const mine = engineOf(json, layout);
  let began = performance.now(); initialState(mine); const starting = performance.now() - began;
  count.pairs = 0;
  const each = time((s) => advance(mine, s).next, initialState(mine));
  const pairs = count.pairs / 2200;
  let state = initialState(mine); const kept = []; let longest = 0; let before = text(state);
  globalThis.gc(); const used = process.memoryUsage().heapUsed;
  for (let i = 0; i < 4000; i += 1) { const { next, events } = advance(mine, state); state = next; kept.push(freeze({ position: i, cause: null, state: next, events })); }
  globalThis.gc(); const size = (process.memoryUsage().heapUsed - used) / 4000;
  for (const { state: s } of kept) { const now = text(s); longest = Math.max(longest, `now=${now}&last=${before}`.length); before = now; }
  console.log(`${layout.padEnd(6)} ${each.toFixed(0).padStart(5)} µs（組 ${pairs.toFixed(0)}）、100 サイクル ${((each * 4800) / 1e6).toFixed(1)} 秒、初めの状態 ${starting.toFixed(0)} ms、履歴 10 万件 ${(size / 10).toFixed(0)} MB、now と last ${longest} 文字`);
}
