// 実験の案: 全開・負荷 15・はずみ車 0.2・1,500 rpm。「回転中から」を 540°（排気行程の初め）から始め、当たるところまで進める。使い方: … check-story.mjs <負荷> <コマ,…>
import { AMBIENT, RESIDUAL_TEMPERATURE } from '../../src/engine/gas.ts';
import { advance } from '../../src/engine/section.ts';
import { kineticEnergy } from '../../src/engine/state.ts';
import { clearanceOf, contactsOf, guard, make, RPM, tightest } from './model.mjs';
/** 「回転中から」の案: 膨張の下死点に、燃え残りのガスが、大気圧で入っている */
export function begin(engine) {
  const { rpm, from, ...controls } = engine.definition.start;
  const [angle, omega] = [540, rpm * RPM];
  const { constant, heatAtVolume } = engine.gas;
  const mass = (AMBIENT.pressure * engine.chambers[0].shapeAt(angle).volume) / (constant * RESIDUAL_TEMPERATURE);
  return { cycle: 0, angle, omega, time: 0, cycleEnergy: kineticEnergy(engine, angle, omega), chambers: [{ mass, energy: mass * heatAtVolume * RESIDUAL_TEMPERATURE, fuel: 0, fired: false, burn: null, autoignition: null, hydrogen: null }], controls };
}
/** 当たるか、速さが 0 になるか、`cycles` 回るまで進める */
export function play(engine, cycles) {
  const guarded = guard(engine);
  let state = begin(engine);
  let [sections, turned, since] = [0, 0, 0];
  const speeds = [];
  while (turned < cycles * 720) {
    let hit = null;
    const result = advance(guarded, state, undefined, ({ state: s }, news) => { if (hit === null && news.some(({ kind }) => kind === 'hit')) hit = s; });
    sections += 1;
    if (hit !== null) return { end: 'hit', state: hit, sections, turned: turned + hit.angle - state.angle, speeds, valve: contactsOf(engine).find(({ from }) => from.angle === hit.angle).from.valves.join('・') };
    if (result.type !== 'moved') return { end: result.type, state, sections, turned, speeds };
    turned += Math.abs((result.next.cycle - state.cycle) * 720 + result.next.angle - state.angle);
    state = result.next;
    if (state.omega === 0) return { end: result.events.at(-1).kind, state, sections, turned, speeds };
    if (state.angle === 540) { speeds.push(120 / (state.time - since)); since = state.time; }
  }
  return { end: '回り続ける', state, sections, turned, speeds };
}
/** 速さが初めて 0 になった後、止まるか当たるまで続ける。初めの 0 が停止なら、0 区間 */
export function settle(engine, from) {
  const guarded = guard(engine);
  let state = from;
  for (let sections = 0; ; sections += 1) {
    const result = advance(guarded, state);
    if (result.type !== 'moved') return { end: result.type, state, sections };
    if (result.events.some(({ kind }) => kind === 'hit')) return { end: 'hit', state: result.next, sections: sections + 1 };
    state = result.next;
    if (sections > 5000) return { end: '終わらない', state, sections };
  }
}
if (process.argv[1].endsWith('check-story.mjs')) {
  const [, , load = '15', slips = '0'] = process.argv;
  for (const slip of slips.split(',').map(Number)) {
    const engine = make({ slip, inertia: 0.2, start: { rpm: 1500, throttle: 1, load: Number(load) } });
    const { end, state, sections, turned, speeds, valve } = play(engine, 100);
    const c = clearanceOf(engine);
    const narrow = Math.min(tightest(c.intake).gap, tightest(c.exhaust).gap);
    console.log(`負荷 ${load} コマ ${slip}`.padEnd(16), end, valve ?? '', 'サイクル', state.cycle + 1, '角度', state.angle.toFixed(2), 'rpm', (state.omega / RPM).toFixed(0), '区間', sections, `${(turned / 720).toFixed(1)} 回り`, '初めの 10', speeds[9]?.toFixed(0), '終わり', speeds.at(-1)?.toFixed(0), 'すき間', narrow.toFixed(2), end === 'reversed' ? `その後 ${((s) => `${s.end} ${s.sections} 区間後 ${s.state.angle.toFixed(2)}°`)(settle(engine, state))}` : '');
  }
}
