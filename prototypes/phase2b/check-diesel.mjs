// ディーゼル（付録 E.3）。使い方: check-diesel.mjs timing | amount | ratio | laws | stop | misfire | refill | back | long <idle・cold18・warm10・light> <サイクル> | idle <0〜2> | cold <圧縮比> <0〜2>
import { cases, COLD, COLD_START, DIESEL_IDLE, eventOf, HOT, make, rpmOf, runWith } from './engines.mjs';
import { advance, DELAYS, FUEL_LIMIT, initialState, isStopped, settle } from './model.mjs';
const [, , mode, ...rest] = process.argv;
const say = (result) => { if (result.halt) return `${result.halt}（${result.state.cycle} サイクル目の後）`; const [injected, lit] = [eventOf(result, 'injection'), eventOf(result, 'ignition')]; return `${rpmOf(result.state).toFixed(0)} rpm 最高 ${(result.peak / 1e6).toFixed(1)} MPa ${lit && injected ? `噴射から ${(lit.angle - injected.angle).toFixed(1)}° で着火（${(lit.angle - 360).toFixed(1)}°）` : '-'}`; };
const change = (base, engine, start) => ({ engine: { ...base.engine, ...engine }, start: { ...base.start, ...start } });
if (mode === 'timing') for (const early of [-5, 0, 5, 10, 15, 20, 30, 40]) console.log('噴射', early, say(runWith(change(DIESEL_IDLE, {}, { advance: early }), {}, 40)));
if (mode === 'amount') { for (const amount of [0.2, 0.3, 0.5, 1]) console.log('量', amount, say(runWith(change(DIESEL_IDLE, {}, { amount }), {}, 60))); for (const [amount, load] of [[0.5, 5], [1, 10], [1, 14]]) console.log('量', amount, '負荷', load, say(runWith(change(DIESEL_IDLE, {}, { amount, load }), {}, 60))); }
if (mode === 'ratio') for (const wall of [COLD, HOT]) for (const ratio of [10, 12, 14, 15, 16, 18, 22]) console.log('壁', wall, '圧縮比', ratio, say(runWith(change(COLD_START, { ratio, wall }, {}), {}, 25)));
if (mode === 'laws') for (const [name, law] of [['Wolfer', DELAYS.wolfer], ['Watson', DELAYS.watson]]) for (const ratio of [10, 14, 18]) console.log(name, '壁', COLD, '圧縮比', ratio, say(runWith(change(COLD_START, { ratio, law }, {}), {}, 25)));
if (mode === 'stop') { const engine = make(COLD_START.engine); let state = initialState(engine, COLD_START.start); const log = []; let [sections, ready] = [0, 0]; while (!isStopped(engine, state) && sections < 5000) { const result = advance(engine, state, (now) => { ready = Math.max(ready, now.ready); }); if (result.type !== 'moved') break; sections += 1; for (const event of result.events) { if (event.kind === 'injection') log.push(`${result.next.cycle}: ${event.temperature.toFixed(0)} K ${(event.pressure / 1e6).toFixed(2)} MPa ${rpmOf(result.next).toFixed(0)} rpm`); if (['ignition', 'reversed', 'stopped'].includes(event.kind)) log.push(`${event.kind} ${result.next.cycle} ${event.angle.toFixed(0)}°`); } state = result.next; } console.log(`${sections} 区間 ${state.time.toFixed(2)} 秒、積み上げの最大 ${ready.toFixed(2)}\n${log.join('\n')}`); }
if (mode === 'idle') for (const each of cases(Number(rest[0]))) console.log(Object.values(each).join('/'), say(runWith(DIESEL_IDLE, each, 80)));
if (mode === 'cold') for (const each of cases(Number(rest[1]))) console.log(rest[0], Object.values(each).join('/'), say(runWith(change(COLD_START, { ratio: Number(rest[0]) }, {}), each, 25)));
// 火が付くかどうかの境目。付かなければ、排気弁が開いた後に付くことも無い
if (mode === 'misfire') for (const ratio of [15, 15.4, 15.425, 15.426, 15.4333, 15.44, 15.5, 16]) {
  const built = make({ ...COLD_START.engine, ratio }); let state = initialState(built, COLD_START.start); let lit = null; let ready = 0;
  for (let i = 0; i < 44; i += 1) { const result = advance(built, state); lit ??= eventOf(result, 'ignition') ?? null; ready = Math.max(ready, result.next.ready); state = result.next; }
  console.log('圧縮比', ratio, lit ? `${lit.angle.toFixed(1)}° ${lit.temperature.toFixed(0)} K で着火` : `付かない。進み ${ready.toFixed(5)}`);
}
// 燃え残りがあるときの、次の噴射
if (mode === 'refill') for (const [name, engine, start] of [['圧縮比 10', {}, { amount: 1 }], ['圧縮比 4、6,000 rpm、15° 前', { ratio: 4 }, { amount: 1, rpm: 6000, advance: 15 }], ['圧縮比 10、量 30%', {}, {}], ['圧縮比 10、量 0%', {}, { amount: 0 }]]) {
  const base = change(COLD_START, engine, start); const built = make(base.engine); let state = initialState(built, base.start); let times = 0;
  for (let i = 0; i < 48 * 3 && times < 2; i += 1) { const result = advance(built, state); const injection = eventOf(result, 'injection'); if (injection) { times += 1; const limit = result.next.mass * FUEL_LIMIT; console.log(name, times, '回目: 残り', `${(state.fuel * 1e6).toFixed(3)} mg（上限の ${((state.fuel / limit) * 100).toFixed(1)}%）`, '噴いた量', `${(injection.injected * 1e6).toFixed(3)} mg`, '合計', `${((result.next.fuel / limit) * 100).toFixed(1)}%`); } state = result.next; }
  if (times === 0) console.log(name, '噴射なし');
}
// 長く回す。`light` は、速さに比例する摩擦が標準のままで、噴く量 15%
if (mode === 'long') {
  const [name, cycles] = [rest[0], Number(rest[1])];
  if (name === 'light') { const base = change(DIESEL_IDLE, { drag: undefined }, { amount: 0.15 }); for (const each of [{}, { friction: 1.1, heat: 0.9, delay: 1.1 }, { friction: 0.9, heat: 1.1, delay: 0.9 }]) console.log(name, cycles, Object.values(each).join('/'), say(runWith(base, each, cycles))); }
  else console.log(name, cycles, say(runWith({ idle: DIESEL_IDLE, cold18: change(COLD_START, { ratio: 18 }, {}), warm10: change(COLD_START, { wall: HOT }, {}) }[name], {}, cycles)));
}
// 火を待つ間に逆転する。1 つ目は逆向きのまま付き、2 つ目は 180° まで戻る
if (mode === 'back') for (const [name, engine, start] of [['圧縮比 18、キック 274 rpm、噴射 60° 前', { ratio: 18 }, { rpm: 274, advance: 60 }], ['圧縮比 10、キック 200 rpm、噴射 60° 前', {}, { rpm: 200, advance: 60 }]]) {
  const base = change(COLD_START, engine, start); const built = make(base.engine); let state = initialState(built, base.start); const log = [];
  while (!isStopped(built, state)) {
    const result = advance(built, state); const lit = eventOf(result, 'ignition');
    for (const { kind, angle } of result.events) if (['injection', 'ignition', 'reversed'].includes(kind)) log.push(`${kind} ${angle.toFixed(1)}°`);
    if (lit) { log.push(`遅れ ${(lit.delay * 1e3).toFixed(2)} ms`); break; }
    if (state.waiting !== null && result.next.waiting === null) { log.push(`${result.next.angle}° で待つのをやめた。区間の初めの進み ${state.ready.toFixed(3)}、残った軽油 ${(result.next.fuel * 1e6).toFixed(2)} mg`); break; }
    state = result.next;
  }
  console.log(name, log.join(' → '));
}
