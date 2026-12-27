// ノッキングの瞬間の圧力の上がり方と、始めの数サイクル、噴く量の重さ（付録 E.2・E.3）。
import { COLD_START, DIESEL_IDLE, KNOCK, make, rpmOf } from './engines.mjs';
import { advance, FUEL_LIMIT, initialState } from './model.mjs';
function follow({ engine, start }, cycles, note) { const built = make(engine); let state = initialState(built, start); for (let i = 0; i < cycles * 48; i += 1) { const points = []; const result = advance(built, state, (now) => points.push(now)); if (result.type !== 'moved') return; note(result, points, state); state = result.next; } }
for (const octane of [90, 100]) {
  let [steepest, line] = [0, []];
  follow({ ...KNOCK, engine: { ...KNOCK.engine, octane } }, 60, (result, points, from) => {
    const last = result.next.cycle === 59;
    if (last) for (let i = 1; i < points.length; i += 1) { const [a, b] = [points[i - 1], points[i]]; if (b.time - a.time > 1e-7) steepest = Math.max(steepest, (b.pressure - a.pressure) / (b.time - a.time)); }
    const knock = result.events.find((event) => event.kind === 'knock');
    if (knock && (from.cycle < 5 || last)) { const at = points.findIndex((point) => point.angle >= knock.angle); const top = Math.max(...points.slice(at).map((point) => point.pressure)); line.push(`${from.cycle + 1} サイクル目 ${rpmOf(from).toFixed(0)} rpm ${knock.angle.toFixed(1)}° 残り ${(knock.left * 100).toFixed(1)}% ${(knock.pressure / 1e6).toFixed(2)} → ${(top / 1e6).toFixed(2)} MPa`); }
  });
  console.log('オクタン価', octane, '圧力の上がる速さの最大', (steepest / 1e9).toFixed(1), 'MPa/ms\n ', line.join('\n  '));
}
for (const [name, base] of [['アイドル', DIESEL_IDLE], ['始動、圧縮比 18', { ...COLD_START, engine: { ...COLD_START.engine, ratio: 18 } }]]) follow(base, 30, (result, points, from) => { for (const event of result.events) if (['injection', 'ignition'].includes(event.kind) && [0, 1, 29].includes(from.cycle)) console.log(name, from.cycle + 1, 'サイクル目', event.kind, `${event.angle.toFixed(1)}° ${event.temperature.toFixed(0)} K ${(event.pressure / 1e6).toFixed(2)} MPa ${(result.next.time * 1e3).toFixed(1)} ms ${rpmOf(result.next).toFixed(0)} rpm 上限 ${(result.next.mass * FUEL_LIMIT * 1e6).toFixed(1)} mg`); });
// 噴射から着火までの時間。積み上げが 0 より大きくなった刻みの、初めの時刻から数える
for (const [name, base] of [['アイドル', DIESEL_IDLE], ['始動、圧縮比 18', { ...COLD_START, engine: { ...COLD_START.engine, ratio: 18 } }]]) {
  let begun = null;
  const built = make(base.engine); let state = initialState(built, base.start);
  for (let i = 0; i < 31 * 48; i += 1) {
    let before = state.time;
    const result = advance(built, state, (now) => {
      if (begun === null && now.ready > 0 && now.ready < 1 && !now.burning) begun = before;
      if (begun !== null && now.ready >= 1) { if ([0, 29].includes(state.cycle)) console.log(name, state.cycle + 1, 'サイクル目、噴射から着火まで', ((now.time - begun) * 1e3).toFixed(2), 'ms'); begun = null; }
      before = now.time;
    });
    state = result.next;
  }
}
