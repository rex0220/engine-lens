// ロータリーのエンジン（設計書 10.3）。製品のエンジンに、作動室の形と時期だけを差し替えて動かす。
//   CYCLE=1080 のとき  軸の角度のまま、1 サイクル 1,080°（hooks.mjs が、720° の所を書き替える）
//   付けないとき       部屋の角度 ψ = 2θ/3 に縮めて、いまの 720° のエンジンを 1 文字も変えずに使う
// 2 つは別の計算なので、答えが合えば、1,080° にした式の確かめになる（check-twoways.mjs）。
import { build, settingsOf } from '../../src/share/experiment.ts';
import { crankAngle } from '../../src/engine/cylinders.ts';
import { firstState } from '../../src/engine/start.ts';
import { advance } from '../../src/engine/section.ts';
import { CYCLE, foldAngle, snapAngle } from '../../src/engine/units.ts';
import { pressureOf } from '../../src/engine/gas.ts';
import { rotaryShape } from './shape.mjs';

export const RPM = Math.PI / 30;
export const IS_LONG = CYCLE === 1080;
const MM = 1e-3; const MM2 = 1e-6;
/** 見本の案。長さは mm、面積は mm²、質量は kg、角度は軸の角度 */
export const ROTOR = { eccentricity: 8.6, radius: 60.2, width: 46.5, compressionRatio: 10, mass: 0.84 };
export const PORTS = { intake: { open: 32, close: 310, area: 252, throttleArea: 25 }, exhaust: { open: 735, close: 1118, area: 252 } };

/** 外周の排気口の開き方。頂点が口の幅を通り過ぎる間（開いている長さ − 360°）に、開き切るか、閉じ切る（AD-55） */
export const peripheral = (since, whole) => Math.min(1, since / (whole - 360), (whole - since) / (whole - 360));

export function rotary({ rotor = {}, intake = {}, exhaust = {}, inertia = 0.05, friction = 1.2, perSpeed = 0.006, start = {}, heat = 1, resist = 1, wall = 1, wallOf = null, terms, opening = { exhaust: peripheral } } = {}) {
  const r = { ...ROTOR, ...rotor }; const [i, x] = [{ ...PORTS.intake, ...intake }, { ...PORTS.exhaust, ...exhaust }];
  const shape = rotaryShape({ e: r.eccentricity * MM, R: r.radius * MM, b: r.width * MM, ratio: r.compressionRatio, terms });
  const base = build('idle-1', settingsOf('idle-1')).engine;
  const k = IS_LONG ? 1 : 2 / 3; // 角度の縮み
  const shapeAt = (angle) => {
    const { volume, volumeSlope, wallArea: area } = shape.shapeAt(angle / k);
    return { volume, volumeSlope: volumeSlope / k, wallArea: wallOf === null ? area * wall : wallOf(volume), inertia: 0, inertiaHalfSlope: 0 };
  };
  // 開き方。排気は図形どおり、吸気はいまの弁と同じ sin² の仮の式。関数なら、開いてからの軸の角度と、開いている長さから、0〜1
  const portOf = ({ open, close, area }, how) => ({
    open: snapAngle(open * k), close: snapAngle(close * k), area: area * MM2,
    ...(how === undefined ? {} : { shape: (angle) => { const since = foldAngle(angle - open * k) / k; return since < close - open ? how(since, close - open) : 0; } }),
  });
  const [inPort, outPort] = [portOf(i, opening.intake), portOf(x, opening.exhaust)];
  const delays = [0, 360 * k, 720 * k].map((d) => Math.round(d));
  const stopAt = (angle) => snapAngle(foldAngle(angle));
  const stops = [[inPort.open, 'intake-open', 'intake-close'], [inPort.close, 'intake-close', 'intake-open'], [outPort.open, 'exhaust-open', 'exhaust-close'], [outPort.close, 'exhaust-close', 'exhaust-open']];
  const begin = { ...base.definition.start, ...start };
  const rotorInertia = r.mass * ((r.eccentricity * MM) ** 2 + (r.radius * MM) ** 2 / 36);
  const { burn } = base.fuel;
  return {
    ...base,
    definition: { ...base.definition, start: { ...begin, rpm: begin.rpm * k, load: begin.load / k, advance: snapAngle(begin.advance * k) } },
    inertia: (inertia + rotorInertia) / k ** 2, friction: (friction * resist) / k, frictionPerSpeed: (perSpeed * resist) / k ** 2,
    // 燃える時間（秒）が、軸の回転数で決まるようにする。縮めた座標では、回転数が 2/3 に見える
    fuel: { ...base.fuel, heat: base.fuel.heat * heat, burn: { ...burn, angle: burn.angle * k ** (1 - burn.power), minRpm: burn.minRpm * k } },
    chambers: delays.map((delay) => ({ delay, shapeAt, intake: inPort, throttleArea: i.throttleArea * MM2, exhaust: outPort })),
    valveStops: delays.flatMap((delay, cylinder) => stops.map(([angle, forward, backward]) => ({ cylinder, angle: stopAt(angle), crank: crankAngle(stopAt(angle), delay), forward, backward }))),
    k, shape, rotor: r, ports: { intake: i, exhaust: x }, isRotary: true,
  };
}
/** 比べるピストンのエンジン。720° でだけ動く */
export function piston({ sample = 'idle-1', heat = 1, resist = 1, ...changes } = {}) {
  if (IS_LONG) throw new Error('ピストンは、CYCLE を付けずに動かす');
  const { engine } = build(sample, { ...settingsOf(sample), ...changes });
  return { ...engine, friction: engine.friction * resist, frictionPerSpeed: engine.frictionPerSpeed * resist, fuel: { ...engine.fuel, heat: engine.fuel.heat * heat }, k: 1 };
}
export const rpmOf = (engine, state) => (state.omega / RPM) / engine.k;

/** `turns` 回転まで進める。最後の `last` 回転の平均。仕事と熱は、出力軸 2 回転あたり（J） */
export function run(engine, { turns = 90, last = 18 } = {}) {
  let state = firstState(engine); if (state === null) return { end: 'no-start' };
  const turnOf = (s) => (s.cycle * CYCLE + s.angle) / engine.k / 360;
  const from = turnOf(state);
  const sum = { work: 0, heat: 0, wall: 0, resist: 0, time: 0, turns: 0, peak: 0 }; let [low, high] = [Infinity, 0]; let sections = 0;
  while (turnOf(state) - from < turns) {
    const isLate = turnOf(state) - from >= turns - last;
    const r = advance(engine, state, undefined, isLate ? ({ state: s }) => {
      const v = rpmOf(engine, s); low = Math.min(low, v); high = Math.max(high, v);
    } : undefined);
    const at = { turn: turnOf(state), cycle: state.cycle, angle: state.angle / engine.k };
    if (r.type !== 'moved') return { end: r.type, ...at, rpm: rpmOf(engine, state), state };
    sections += 1;
    if (r.next.omega <= 0) return { end: r.events.at(-1).kind, ...at, state: r.next };
    if (isLate) {
      for (const c of r.balance.chambers) { sum.work += c.gasWork; sum.heat += c.burnHeat; sum.wall += c.wallHeat; }
      sum.resist += r.balance.resistanceWork; sum.time += r.next.time - state.time; sum.turns += turnOf(r.next) - turnOf(state);
    }
    state = r.next;
  }
  const per2 = 2 / sum.turns; const mean = (sum.turns / sum.time) * 60;
  return { end: 'runs', rpm: mean, swing: (high - low) / mean, work: sum.work * per2, heat: sum.heat * per2, wall: sum.wall * per2, wallShare: sum.wall / sum.heat, workShare: sum.work / sum.heat, state, sections };
}
export const line = (name, r) => r.end === 'runs'
  ? `${name}: ${r.rpm.toFixed(1)} rpm、揺れ ${(r.swing * 100).toFixed(2)}%、熱 ${r.heat.toFixed(1)} J、仕事 ${(r.workShare * 100).toFixed(1)}%、壁 ${(r.wallShare * 100).toFixed(1)}%`
  : `${name}: ${r.end}（${r.turn === undefined ? '' : `${r.turn.toFixed(1)} 回転目、`}${r.angle === undefined ? '' : `${r.angle.toFixed(1)}°`}）`;
export { advance, firstState, pressureOf };
