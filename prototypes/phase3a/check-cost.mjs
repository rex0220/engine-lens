// 1 区間の時間、初めの状態、履歴のメモリー、URL の長さ、刻みの誤差。使い方: CYCLE=1080 node --expose-gc --import ./hooks.mjs check-cost.mjs [time|memory|length|steps|fine|story|split|shake]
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
if (what === 'length') for (const [name, start] of [['標準', {}], ['絞り 16%', { throttle: 0.16 }], ['全開・負荷 3・進角 25°', { throttle: 1, load: 3, advance: 25 }], ['点火なし', { spark: false }], ['操作の値の桁が多い（絞り・負荷 0.123…、進角 10.12…）', { throttle: 0.12345678901234567, load: 0.12345678901234567, advance: 10.123456789123456 }]]) {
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
// 30 サイクル（2,160 区間）の後の回転数と結末を、刻みを変えて比べる（3aA-04）。排気口が開き切る・閉じ始める角度が、15° の目盛りに乗る時期と、乗らない時期で
if (what === 'fine') {
  const [open, close] = [Number(process.argv[3] ?? 735), Number(process.argv[4] ?? 1118)]; const engine = rotary({ exhaust: { open, close } });
  const ends = [1, 4, 8].map((n) => { let state = firstState(engine); for (let i = 0; i < 2160; i += 1) { const r = advance(engine, state, n === 1 ? undefined : { angle: 0.25 / n, time: 5e-5 / n }); if (r.type !== 'moved') return { end: r.type, i }; state = r.next; } return { end: 'runs', omega: state.omega }; });
  console.log(`排気 ${open}〜${close}°（開き切る ${close - 360}°、閉じ始める ${open + 360}°）: ${ends[0].omega} rad/s、差 1/4 ${(ends[1].omega / ends[0].omega - 1).toExponential(1)}・1/8 ${(ends[2].omega / ends[0].omega - 1).toExponential(1)}、結末 ${ends.map(({ end }) => end).join('・')}`);
}
if (what === 'story') {
  const engine = rotary(); let state = firstState(engine); console.log('始まり', state.chambers.map((c, i) => `${'ABC'[i]} ${(pressureOf(engine.gas, c.energy, engine.chambers[i].shapeAt((state.angle - engine.chambers[i].delay + 1080) % 1080).volume) / 1e6).toFixed(3)} MPa`).join(' '));
  for (let i = 0; i < 74; i += 1) { const r = advance(engine, state); state = r.next; for (const e of r.events) console.log(`${i + 1} 回目 ${state.cycle}-${state.angle}° ${'ABC'[e.cylinder] ?? '-'} ${e.kind} ${e.angle}°`); }
  console.log(rpmOf(engine, state));
}
// 燃えた熱の行き先（3aB-01）。1 サイクルごとに、仕事・壁・残り。残りは、部屋の中のエネルギーの増えと、吸気と排気の出入りに分かれる
if (what === 'split') {
  const engine = rotary(); let state = firstState(engine);
  const cycle = (label) => {
    const from = state; const sum = { burnHeat: 0, gasWork: 0, wallHeat: 0 };
    for (let n = 0; n < 72; n += 1) { const r = advance(engine, state); if (r.type !== 'moved') throw new Error(r.type); for (const c of r.balance.chambers) for (const key of Object.keys(sum)) sum[key] += c[key]; state = r.next; }
    const kept = state.chambers.reduce((all, c, i) => all + c.energy - from.chambers[i].energy, 0); const rest = sum.burnHeat - sum.gasWork - sum.wallHeat;
    console.log(`${label}: 燃えた熱 ${sum.burnHeat.toFixed(3)}、仕事 ${sum.gasWork.toFixed(3)}（${((100 * sum.gasWork) / sum.burnHeat).toFixed(1)}%）、壁 ${sum.wallHeat.toFixed(3)}（${((100 * sum.wallHeat) / sum.burnHeat).toFixed(1)}%）、残り ${rest.toFixed(3)} ＝ 部屋の中の増え ${kept.toFixed(3)} ＋ 出入り ${(rest - kept).toFixed(3)} J、${rpmOf(engine, state).toFixed(0)} rpm`);
  };
  for (let i = 1; i <= 4; i += 1) cycle(`${i} サイクル目`);
  for (const throttle of [1, 0.05, 0]) { state = { ...state, controls: { ...state.controls, throttle } }; cycle(`絞りを ${throttle * 100}% にした直後`); cycle('その次'); }
}
// おもりが無いときの、台を揺らす力。大きさは m·e·√(ω⁴ + α²) で、m·e·ω² になるのは、速さが変わらないときだけ（3aR-08）
if (what === 'shake') for (const [name, start] of [['アイドル', {}], ['全開', { throttle: 1 }]]) {
  const engine = rotary({ start }); let state = firstState(engine); let most = 0;
  for (let i = 0; i < 72; i += 1) { let before = null; state = advance(engine, state, undefined, ({ state: now }) => { if (before !== null && now.time > before.time) most = Math.max(most, Math.hypot(1, (now.omega - before.omega) / (now.time - before.time) / now.omega ** 2) - 1); before = now; }).next; }
  console.log(`${name}の 1 サイクル目: m·e·ω² より、最大 ${(100 * most).toFixed(2)}% 大きい`);
}
