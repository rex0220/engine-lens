// 1 区間の時間、初めの状態、履歴のメモリー、URL の長さ、刻みの誤差。使い方: CYCLE=1080 node --expose-gc --import ./hooks.mjs check-cost.mjs [time|memory|length|steps]
import { restoreState } from '../../src/engine/restore.ts';
import { trace } from '../../src/engine/trace.ts';
import { advance, firstState, IS_LONG, pressureOf, rotary, rpmOf } from './model.mjs';

if (!IS_LONG) throw new Error('CYCLE=1080 を付けて動かす');
const what = process.argv[2];
const text = ({ cycle, angle, omega, time, cycleEnergy, chambers, controls: c }) => [cycle, angle, omega, time, cycleEnergy, ...chambers.flatMap((q) => [q.mass, q.energy, q.fuel, Number(q.fired), q.burn?.age ?? '', q.burn?.duration ?? '']), c.throttle, c.load, c.advance, Number(c.spark)].join();
if (what === 'time') {
  const engine = rotary(); const begun = performance.now(); let state = firstState(engine); console.log(`初めの状態 ${(performance.now() - begun).toFixed(1)} ms`);
  const from = performance.now(); let points = 0; for (let i = 0; i < 7200; i += 1) state = advance(engine, state, undefined, () => { points += 1; }).next; const all = performance.now() - from;
  console.log(`100 サイクル（7,200 区間） ${(all / 1000).toFixed(2)} 秒、1 区間 ${(all / 7200).toFixed(2)} ms、刻みの組 ${(points / 7200).toFixed(0)}`);
  const again = performance.now(); let s = state; for (let i = 0; i < 144; i += 1) { trace(engine, s); s = advance(engine, s).next; } console.log(`2,160° ぶん（144 区間）の途中の値の計算し直し ${(performance.now() - again - all / 50).toFixed(0)} ms`);
}
if (what === 'memory') {
  const engine = rotary(); let state = firstState(engine); const kept = []; globalThis.gc(); const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < 4000; i += 1) { const r = advance(engine, state); state = r.next; kept.push({ position: i, cause: { type: 'section' }, state, events: r.events }); }
  globalThis.gc(); console.log(`履歴 1 件 ${((process.memoryUsage().heapUsed - before) / 4000).toFixed(0)} バイト（10 万件で ${((process.memoryUsage().heapUsed - before) / 4000 / 10).toFixed(0)} MB）`, kept.length);
}
if (what === 'length') for (const [name, start] of [['標準', {}], ['絞り 16%', { throttle: 0.16 }], ['全開・負荷 3・進角 25°', { throttle: 1, load: 3, advance: 25 }], ['点火なし', { spark: false }]]) {
  const engine = rotary({ start }); let state = firstState(engine); let longest = 0; let before = text(state).length; let fails = 0; let most = 0;
  for (let i = 0; i < 1500; i += 1) { const r = advance(engine, state); if (r.type !== 'moved') break; state = r.next; if (restoreState(engine, state) === null) fails += 1; const now = text(state).length; longest = Math.max(longest, now + before); before = now; most = Math.max(most, state.chambers.filter((c) => c.burn !== null).length); }
  console.log(`${name}: now と last で最大 ${longest} 文字、検査で断られた状態 ${fails}、同時に燃えている部屋 ${most}`);
}
if (what === 'steps') {
  const engine = rotary(); let [a, b] = [firstState(engine), firstState(engine)]; let worst = 0; let balance = 0;
  const fine = { angle: 0.25 / 8, time: 5e-5 / 8 };
  for (let i = 0; i < 72 * 4; i += 1) { const [r, q] = [advance(engine, a), advance(engine, b, fine)]; [a, b] = [r.next, q.next]; a.chambers.forEach((c, k) => { for (const key of ['mass', 'energy']) worst = Math.max(worst, Math.abs(c[key] / b.chambers[k][key] - 1)); }); worst = Math.max(worst, Math.abs(a.omega / b.omega - 1)); balance = Math.max(balance, Math.abs(r.balance.mechanical.error / r.balance.mechanical.scale), ...r.balance.chambers.map((c) => Math.abs(c.residual.error / c.residual.scale))); }
  console.log(`刻みを 8 分の 1 にした値との差 ${worst.toExponential(1)}、収支の残り ${balance.toExponential(1)}`);
}
if (what === 'story') {
  const engine = rotary(); let state = firstState(engine); console.log('始まり', state.chambers.map((c, i) => `${'ABC'[i]} ${(pressureOf(engine.gas, c.energy, engine.chambers[i].shapeAt((state.angle - engine.chambers[i].delay + 1080) % 1080).volume) / 1e6).toFixed(3)} MPa`).join(' '));
  for (let i = 0; i < 74; i += 1) { const r = advance(engine, state); state = r.next; for (const e of r.events) console.log(`${i + 1} 回目 ${state.cycle}-${state.angle}° ${'ABC'[e.cylinder] ?? '-'} ${e.kind} ${e.angle}°`); }
  console.log(rpmOf(engine, state));
}
