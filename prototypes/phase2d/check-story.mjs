// 実験の案: 全開・負荷 15・はずみ車 0.2・1,500 rpm。「回転中から」を 540°（排気行程の初め）から始め、当たるところまで進める。使い方: … check-story.mjs <負荷> <コマ,…>
import { AMBIENT, RESIDUAL_TEMPERATURE } from '../../src/engine/gas.ts';
import { advance } from '../../src/engine/section.ts';
import { kineticEnergy } from '../../src/engine/state.ts';
import { foldAngle } from '../../src/engine/units.ts';
import { clearanceOf, make, RPM, tightest, zonesOf } from './model.mjs';
/** 「回転中から」の案: 膨張の下死点に、燃え残りのガスが、大気圧で入っている */
export function begin(engine) {
  const { rpm, from, ...controls } = engine.definition.start;
  const [angle, omega] = [540, rpm * RPM];
  const { constant, heatAtVolume } = engine.gas;
  const mass = (AMBIENT.pressure * engine.chambers[0].shapeAt(angle).volume) / (constant * RESIDUAL_TEMPERATURE);
  return { cycle: 0, angle, omega, time: 0, cycleEnergy: kineticEnergy(engine, angle, omega), chambers: [{ mass, energy: mass * heatAtVolume * RESIDUAL_TEMPERATURE, fuel: 0, fired: false, burn: null, autoignition: null, hydrogen: null }], controls };
}
/** 当たる角度を、停留点に足したエンジン。着いたら、そこで終わる */
export function play(engine, cycles) {
  const zones = zonesOf(engine).map(({ valve, from, to }) => ({ valve, forward: Math.round(foldAngle(from) * 1e6) / 1e6, backward: Math.round(foldAngle(to) * 1e6) / 1e6 }));
  const guarded = { ...engine, valveStops: [...engine.valveStops, ...zones.map(({ forward }) => ({ cylinder: 0, angle: forward, crank: forward, forward: 'hit', backward: 'none' }))] };
  let state = begin(engine);
  let [sections, turned, since] = [0, 0, 0];
  const speeds = [];
  while (turned < cycles * 720) {
    let hit = null;
    const result = advance(guarded, state, undefined, ({ state: s }, news) => { if (hit === null && news.some(({ kind }) => kind === 'hit')) hit = s; });
    sections += 1;
    if (hit !== null) return { end: 'hit', state: hit, sections, turned: turned + hit.angle - state.angle, speeds, valve: zones.find(({ forward }) => forward === hit.angle).valve };
    if (result.type !== 'moved') return { end: result.type, state, sections, turned, speeds };
    turned += Math.abs((result.next.cycle - state.cycle) * 720 + result.next.angle - state.angle);
    state = result.next;
    if (state.omega === 0) return { end: result.events.at(-1).kind, state, sections, turned, speeds };
    if (state.angle === 540) { speeds.push(120 / (state.time - since)); since = state.time; }
  }
  return { end: '回り続ける', state, sections, turned, speeds };
}
if (process.argv[1].endsWith('check-story.mjs')) {
  const [, , load = '15', slips = '0'] = process.argv;
  for (const slip of slips.split(',').map(Number)) {
    const engine = make({ slip, inertia: 0.2, start: { rpm: 1500, throttle: 1, load: Number(load) } });
    const { end, state, sections, turned, speeds, valve } = play(engine, 100);
    const c = clearanceOf(engine);
    const narrow = Math.min(tightest(c.intake).gap, tightest(c.exhaust).gap);
    console.log(`負荷 ${load} コマ ${slip}`.padEnd(16), end, valve ?? '', 'サイクル', state.cycle + 1, '角度', state.angle.toFixed(2), 'rpm', (state.omega / RPM).toFixed(0), '区間', sections, `${(turned / 720).toFixed(1)} 回り`, '初めの 10', speeds[9]?.toFixed(0), '終わり', speeds.at(-1)?.toFixed(0), 'すき間', narrow.toFixed(2));
  }
}
