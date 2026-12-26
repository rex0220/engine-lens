import { crankAngle, cylinderAngle, mapCylinders } from './cylinders';
import type { Chamber, Engine } from './definition/compile';
import { CONTROL_RANGES } from './definition/ranges';
import type { Controls } from './definition/types';
import { pressureOf, temperatureOf } from './gas';
import { advance, type EngineEvent, MAX_OMEGA, NOTCH, sparkAngle } from './section';
import type { Cause } from './session';
import { type ChamberState, changesBetween, freezeState, isStopped, kineticEnergy, type State } from './state';
import { CYCLE } from './units';

/** 状態の中の数。燃えていなければ、燃焼の 2 つは負にして、燃えているときと区別する。 */
const numbersOf = ({ cycle, angle, omega, time, cycleEnergy, chambers }: State): readonly number[] => [
  cycle, angle, omega, time, cycleEnergy, ...chambers.flatMap(({ mass, energy, fuel, burn }) => [mass, energy, fuel, burn === null ? -1 : burn.age, burn === null ? -1 : burn.duration]),
];
const isWithin = (value: number, min: number, max: number): boolean => value >= min && value <= max;

const areAllowed = ({ throttle, load, advance: advanced, spark }: Controls): boolean =>
  [throttle, load, advanced].every(Number.isFinite) &&
  CONTROL_RANGES.throttle.accepts(throttle) &&
  CONTROL_RANGES.load.accepts(load) &&
  CONTROL_RANGES.advance.accepts(advanced) &&
  typeof spark === 'boolean';

/** CPU が違うと、三角関数の最後の桁が違う。ちょうど端の値が外れないように、割合で少し広げる（2aC-04） */
const isNearlyWithin = (value: number, min: number, max: number): boolean => isWithin(value, min * (1 - 1e-9), max * (1 + 1e-9));

/** 気筒の中身が、ありうるものか。`angle` はクランクの角度。数であることは、先に調べておく。 */
function isPossible({ gas, fuel: { share } }: Engine, { delay, shapeAt }: Chamber, angle: number, content: ChamberState): boolean {
  const { mass, energy, fuel, burn } = content;
  // 燃料は、吸気と同じ割合でしか入らない。質量までを許すと、1 区間で 4 万 K を超える状態が開ける（1E-01）
  if (!isWithin(fuel, 0, mass * share * (1 + 1e-9))) return false;
  if (burn !== null && (burn.age < 0 || burn.age >= burn.duration || !isWithin(burn.duration, 1e-4, 0.1))) return false;
  // 質量とエネルギーが正であることも、この 2 つの範囲で決まる
  return isNearlyWithin(pressureOf(gas, energy, shapeAt(cylinderAngle(angle, delay)).volume), 1, 1e9) && isNearlyWithin(temperatureOf(gas, content), 50, 20_000);
}

/**
 * 外から来た値を検査して、状態にする。だめなら null（SHR-02、設計書 5.3）。
 * 定義の初めから進めた状態は、サイクルと時刻が上限を超えたもののほかは、すべて通る。通ったものからは、壊れずに計算を続けられ、画面の値も有限になる。
 */
export function restoreState(engine: Engine, value: State): State | null {
  const { cycle, angle, omega, time, cycleEnergy, chambers, controls } = value;
  if (chambers.length !== engine.chambers.length) return null;
  if (!numbersOf(value).every(Number.isFinite) || !chambers.every(({ fired }) => typeof fired === 'boolean') || !areAllowed(controls)) return null;

  if (!Number.isInteger(cycle) || !isWithin(cycle, -1e9, 1e9) || !isWithin(time, 0, 1e6)) return null;
  if (angle < 0 || angle >= CYCLE || Math.abs(omega) > MAX_OMEGA) return null;
  if (omega !== 0 && angle % NOTCH !== 0) return null; // 目盛りの外の状態は、速さが 0 のものだけ
  // 正かどうかだけでは足りない。速さ 0 の状態が通り、次の区間で「残り」が無限大になる（1R-01）
  if (!isWithin(cycleEnergy, 1e-12, kineticEnergy(engine, 0, MAX_OMEGA) * (1 + 1e-9))) return null;
  if (!engine.chambers.every((chamber, i) => isPossible(engine, chamber, angle, chambers[i] as ChamberState))) return null;

  const { throttle, load, advance: advanced, spark } = controls;
  return freezeState({
    cycle: cycle + 0, // -0 を 0 にそろえる
    angle: angle + 0,
    omega: omega + 0,
    time: time + 0,
    cycleEnergy,
    chambers: mapCylinders(chambers, ({ mass, energy, fuel, fired, burn }) => ({
      mass, energy, fuel: fuel + 0, fired, burn: burn === null ? null : { age: burn.age + 0, duration: burn.duration },
    })),
    controls: { throttle: throttle + 0, load: load + 0, advance: advanced + 0, spark },
  });
}

/** 操作の値のほかが、すべて等しいか。 */
const isSameMoment = (a: State, b: State): boolean => {
  const numbers = numbersOf(b);
  return a.chambers.every(({ fired }, i) => fired === b.chambers[i]?.fired) && numbersOf(a).every((value, index) => value === numbers[index]);
};
const haveSameControls = (a: State, b: State): boolean => Object.keys(changesBetween(a.controls, b.controls)).length === 0;
export const isSameState = (a: State, b: State): boolean => isSameMoment(a, b) && haveSameControls(a, b);

/** 別の機械で計算したときの、小さな差を許す割合（ENG-02、AD-22） */
const TOLERANCE = 1e-6;
const isNear = (a: number, b: number, scale: number): boolean => Math.abs(a - b) <= TOLERANCE * scale;

/** 角度が合うか（1R-04）。差を許すのは、どちらも、途中で速さが 0 になった角度のときだけ。 */
function anglesAgree({ chambers, valveStops }: Engine, controls: Controls, a: number, b: number): boolean {
  if (a === b) return true;
  const stops = [...valveStops.map(({ crank }) => crank), ...chambers.map(({ delay }) => crankAngle(sparkAngle(controls), delay))];
  const isStop = (angle: number): boolean => angle % NOTCH === 0 || stops.includes(angle);
  // 停留点の手前からやり直すと、同じできごとが 2 回起きる（1A-03）
  if (isStop(a) || isStop(b)) return false;
  const [low, high] = a < b ? [a, b] : [b, a];
  return high - low <= TOLERANCE && Math.floor(low / NOTCH) === Math.floor(high / NOTCH) && !stops.some((angle) => angle > low && angle < high);
}

/** 気筒の中身が、別の機械で計算したものと合うか。 */
const isSameContent = (a: ChamberState, b: ChamberState): boolean =>
  a.fired === b.fired &&
  (a.burn === null) === (b.burn === null) &&
  isNear(a.mass, b.mass, a.mass) &&
  isNear(a.energy, b.energy, a.energy) &&
  isNear(a.fuel, b.fuel, a.mass) &&
  (a.burn === null ||
    b.burn === null ||
    (isNear(a.burn.age, b.burn.age, a.burn.duration) && isNear(a.burn.duration, b.burn.duration, a.burn.duration)));

/** `state` が、`before` から 1 区間進めたものと合えば、その区間のできごとを返す。 */
function eventsBetween(engine: Engine, before: State, state: State): readonly EngineEvent[] | null {
  const result = advance(engine, before);
  if (result.type !== 'moved') return null;
  const { next, events } = result;
  const isSameKind =
    next.cycle === state.cycle &&
    Math.sign(next.omega) === Math.sign(state.omega) && // 止まる直前では、逆向きの速さも、許す差に収まる（1C-01）
    isStopped(engine, next) === isStopped(engine, state) &&
    haveSameControls(next, state);
  if (!isSameKind || !anglesAgree(engine, before.controls, next.angle, state.angle)) return null;

  // 時刻の後ろの項は、刻みごとに足すときの丸めのぶん。累積の時刻に対する割合だけでは、時刻の戻るものが通る（1R-02）
  const isTimely =
    state.time >= before.time && Math.abs(next.time - state.time) <= TOLERANCE * (next.time - before.time) + 1e-11 * next.time;
  const isClose =
    isNear(next.omega, state.omega, Math.max(Math.abs(before.omega), Math.abs(next.omega))) &&
    isNear(next.cycleEnergy, state.cycleEnergy, next.cycleEnergy) &&
    next.chambers.every((content, i) => isSameContent(content, state.chambers[i] as ChamberState));
  return isTimely && isClose ? events : null;
}

/** `before` の次の記録が `state` だとすると、何をしたものか。つながらなければ null（AD-22）。 */
export function linkBetween(engine: Engine, before: State, state: State): { readonly cause: Cause; readonly events: readonly EngineEvent[] } | null {
  if (isSameMoment(before, state) && !haveSameControls(before, state)) {
    return { cause: Object.freeze({ type: 'control', changes: changesBetween(before.controls, state.controls) }), events: [] };
  }
  const events = eventsBetween(engine, before, state);
  return events === null ? null : { cause: Object.freeze({ type: 'section' }), events };
}
