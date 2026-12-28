// 逆転した後に、逆向きに当たる例があるか（STP-15 の試験に使う）
import { advance } from '../../src/engine/section.ts';
import { initialState } from '../../src/engine/start.ts';
import { foldAngle } from '../../src/engine/units.ts';
import { make, RPM, zonesOf } from './model.mjs';
const snap = (angle) => Math.round(foldAngle(angle) * 1e6) / 1e6;
let [tried, hits] = [0, 0];
for (const slip of [4, 5, 6, -5, -6]) for (const ratio of [10, 14]) for (const inertia of [0.02, 0.05, 0.1]) for (const rpm of [400, 600, 800, 1000]) for (const advanceBy of [30, 45, 60]) {
  const engine = make({ slip, ratio, inertia, start: { from: 'kick', rpm, throttle: 1, load: 0, advance: advanceBy } });
  const zones = zonesOf(engine);
  if (zones.length === 0) continue;
  const guarded = { ...engine, valveStops: [...engine.valveStops, ...zones.map(({ from, to }) => [snap(from), 'hit', 'none']).concat(zones.map(({ to }) => [snap(to), 'none', 'hit'])).map(([angle, forward, backward]) => ({ cylinder: 0, angle, crank: angle, forward, backward }))] };
  let state = initialState(engine);
  tried += 1;
  for (let i = 0; i < 100; i += 1) {
    const result = advance(guarded, state);
    if (result.type !== 'moved') break;
    const hit = result.events.find(({ kind }) => kind === 'hit');
    if (hit !== undefined) {
      if (state.omega < 0 || (state.omega === 0 && result.next.omega < 0)) { hits += 1; if (hits <= 6) console.log('逆向きに衝突', { slip, ratio, inertia, rpm, advance: advanceBy }, hit.angle, '区間', i + 1, 'サイクル', result.next.cycle, (state.omega / RPM).toFixed(0), 'rpm'); }
      break;
    }
    state = result.next;
  }
}
console.log('試した', tried, '逆向き', hits);
