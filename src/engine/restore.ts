import { crankAngle, cylinderAngle, mapCylinders } from './cylinders';
import { type Chamber, type Engine, isDiesel, isHydrogen } from './definition/compile';
import { GASOLINE_CONTROLS } from './definition/ranges';
import type { Controls } from './definition/types';
import { burnDuration, pressureOf, propertiesOf, temperatureOf, volumeShareOf } from './gas';
import { endGasTemperature, isOpenAt, LEANEST, RAPID_BURN } from './ignition';
import { advance, type EngineEvent, MAX_OMEGA, NOTCH, sparkAngle } from './section';
import type { Cause } from './session';
import { areAllowed, type ChamberState, changesBetween, freezeState, isStopped, kineticEnergy, type Lit, type State } from './state';
import { RADIANS_PER_DEGREE } from './units';
import { contactAngles, hitOf, isReachable } from './valves';

/** 気筒の中身の数。無いものは負にして、あるときと区別する。数でない値は、そのまま並べて、後で断る。 */
function contentNumbers({ mass, energy, fuel, burn, autoignition, hydrogen }: ChamberState): readonly number[] {
  const { progress, reference, injected } = autoignition ?? { progress: -1, reference: null, injected: null };
  return [
    mass, energy, fuel, burn === null ? -1 : burn.age, burn === null ? -1 : burn.duration,
    progress, reference === null ? -1 : reference, injected === null ? -1 : injected.angle, injected === null ? -1 : injected.age,
    hydrogen === null ? -1 : hydrogen.burned,
  ];
}
const numbersOf = ({ cycle, angle, omega, time, cycleEnergy, chambers }: State): readonly number[] => [cycle, angle, omega, time, cycleEnergy, ...chambers.flatMap(contentNumbers)];
const isWithin = (value: number, min: number, max: number): boolean => value >= min && value <= max;

/** CPU が違うと、三角関数の最後の桁が違う。ちょうど端の値が外れないように、割合で少し広げる（2aC-04） */
const isNearlyWithin = (value: number, min: number, max: number): boolean => isWithin(value, min * (1 - 1e-9), max * (1 + 1e-9));
const isNearly = (value: number, expected: number): boolean => isNearlyWithin(value, expected, expected);

/** 自然着火を計算する気筒の、いまの様子（設計書 7.3 の表）。軽油の「点火」は、噴射のこと */
type Phase = 'before' | 'flame' | 'rapid' | 'waiting' | 'burning' | 'over' | 'missed' | 'left-over';
/** 表のどの行に当てはまるか。どれでもなければ null。値の範囲は、行を決めるものだけを見る。 */
function phaseOf(engine: Engine, { fired, burn, autoignition }: ChamberState): Phase | null {
  if (autoignition === null) return null;
  const { progress, reference, injected } = autoignition;
  if (!isWithin(progress, 0, 1)) return null;
  const isLit = progress === 1;
  const isPlain = reference === null && injected === null; // 「ほか」に書いていない値が無い
  if (!fired && burn !== null) return isPlain && progress === 0 ? 'left-over' : null;
  if (isDiesel(engine)) {
    if (!fired) return isPlain && progress === 0 ? 'before' : null;
    if (injected !== null) return burn === null && reference === null && !isLit ? 'waiting' : null;
    if (burn !== null) return isPlain && isLit ? 'burning' : null;
    return isPlain ? (isLit ? 'over' : 'missed') : null;
  }
  if (!fired) return isPlain && !isLit ? 'before' : null;
  if (burn === null) return isPlain ? 'over' : null;
  if (isLit) return isPlain && burn.duration === RAPID_BURN ? 'rapid' : null;
  return reference !== null && injected === null ? 'flame' : null;
}
const LITS: readonly Lit[] = ['none', 'returning', 'settled'];
/** 火の付く境目より薄くても、別の機械で計算した分として許す割合 */
const LEAN = 1e-6;
/** 水素の値が、ありうるものか（8.3 の表）。`angle` は気筒の角度。 */
function isHydrogenPossible(engine: Engine, { intake }: Chamber, angle: number, content: ChamberState): boolean {
  const { mass, fuel, fired, burn, autoignition, hydrogen } = content;
  const { composition } = engine.fuel;
  if (composition === null || autoignition === null || hydrogen === null) return false;
  const { progress, reference, injected } = autoignition;
  if (reference !== null || injected !== null || !LITS.includes(hydrogen.lit)) return false;
  // 空気は、水素を燃やし切る分より少なくならない。差を先に取ると、ほとんどが燃えた後のガスのときに、丸めだけで断る（2cA-06）
  if (hydrogen.burned < 0 || (1 + composition.air) * fuel + hydrogen.burned > mass * (1 + 1e-9)) return false;
  if (angle === 180 && fired) return false;
  if (progress === 0) return true;
  return burn === null && isOpenAt(intake, angle, engine.period) && progress > 0 && progress < 1 && volumeShareOf(engine.gas, engine.fuel, content) >= LEANEST * (1 - LEAN);
}

/** 自然着火の値が、ありうるものか（7.3）。`angle` は気筒の角度、`time` は状態の時刻。 */
function isPhasePossible(engine: Engine, chamber: Chamber, angle: number, time: number, pressure: number, content: ChamberState): boolean {
  const { autoignition, fired, fuel } = content;
  // 圧縮の始まりに着いた区間では、必ず戻している。ピストンの、自然着火を計算しない実験は、公開済みなので変えない（3aC-01）
  if (engine.rotor !== null && angle === engine.period / 4 && fired) return false;
  if (isHydrogen(engine)) return isHydrogenPossible(engine, chamber, angle, content);
  if (content.hydrogen !== null) return false;
  if (engine.ignitionDelay === null || autoignition === null) return engine.ignitionDelay === null && autoignition === null;
  if (phaseOf(engine, content) === null) return false;
  const { progress, reference, injected } = autoignition;
  // 180° に着いた区間では、必ず初めに戻している（2bR-04）
  if (angle === 180 && (fired || progress !== 0)) return false;
  if (reference !== null && !isNearlyWithin(endGasTemperature(engine.gas, reference, pressure), 50, 20_000)) return false;
  if (injected === null) return true;
  return (
    isWithin(injected.angle, 300, 380) && isWithin(injected.age, 0, time) && fuel > 0 &&
    angle > 180 && angle < chamber.exhaust.open &&
    (injected.age > 0 || (angle === injected.angle && progress === 0))
  );
}

/** ロータリーの燃えている部屋が、点火してから、少なくとも何度動いたか。270° を通ると `fired` が偽に戻るので、点火済みかどうかで、通った道が違う（10.3）。 */
function degreesSinceLit(period: number, angle: number, fired: boolean): number {
  const { min, max } = GASOLINE_CONTROLS.ranges.advance;
  const [earliest, latest] = [period / 2 - max, period / 2 - min];
  const bottom = period / 4;
  if (fired) {
    const place = angle > bottom ? angle : angle + period;
    return Math.max(earliest - place, place - latest, 0);
  }
  const away = Math.abs(angle - bottom);
  return earliest - bottom + Math.min(away, period - away);
}
/** ロータリーの部屋の燃え方が、ありうるものか（3aS-01）。`angle` は部屋の角度。軽いはずみ車で逆転すると、点火済みでないのに燃えていることが、本当にある。 */
function isBurnPossible({ fuel, period }: Engine, angle: number, { omega, time }: State, fired: boolean, { age, duration }: NonNullable<ChamberState['burn']>): boolean {
  if (!isNearlyWithin(duration, burnDuration(fuel, MAX_OMEGA), burnDuration(fuel, 0)) || age > time) return false;
  if (age === 0 && !isNearly(duration, burnDuration(fuel, Math.abs(omega)))) return false;
  return degreesSinceLit(period, angle, fired) * RADIANS_PER_DEGREE <= MAX_OMEGA * age * (1 + 1e-9);
}

/** 気筒の中身が、ありうるものか。`state` の角度はクランクの角度。数であることは、先に調べておく。 */
function isPossible(engine: Engine, chamber: Chamber, state: State, content: ChamberState): boolean {
  const { angle, time } = state;
  const { gas, fuel: { limit } } = engine;
  const { mass, energy, fuel, fired, burn } = content;
  // 燃料は、吸気と同じ割合か、噴ける上限までしか入らない。質量までを許すと、1 区間で 4 万 K を超える状態が開ける（1E-01）
  if (!isWithin(fuel, 0, mass * limit * (1 + 1e-9))) return false;
  if (burn !== null && (burn.age < 0 || burn.age >= burn.duration || !isWithin(burn.duration, 1e-4, 0.1))) return false;
  const local = cylinderAngle(angle, chamber.delay, engine.period);
  // ピストンの実験は、公開済みなので変えない（付録 B.30）
  if (engine.rotor !== null && burn !== null && !isBurnPossible(engine, local, state, fired, burn)) return false;
  const pressure = pressureOf(gas, energy, chamber.shapeAt(local).volume);
  // 質量とエネルギーが正であることも、この 2 つの範囲で決まる
  return isNearlyWithin(pressure, 1, 1e9) && isNearlyWithin(temperatureOf(propertiesOf(gas, engine.fuel, content), content), 50, 20_000) && isPhasePossible(engine, chamber, local, time, pressure, content);
}

/**
 * 外から来た値を検査して、状態にする。だめなら null（SHR-02、設計書 5.3）。
 * 定義の初めから進めた状態は、サイクルと時刻が上限を超えたもののほかは、すべて通る。通ったものからは、壊れずに計算を続けられ、画面の値も有限になる。
 */
export function restoreState(engine: Engine, value: State): State | null {
  const { cycle, angle, omega, time, cycleEnergy, chambers, controls } = value;
  if (chambers.length !== engine.chambers.length) return null;
  if (!numbersOf(value).every(Number.isFinite) || !chambers.every(({ fired }) => typeof fired === 'boolean') || !areAllowed(controls, isDiesel(engine))) return null;

  if (!Number.isInteger(cycle) || !isWithin(cycle, -1e9, 1e9) || !isWithin(time, 0, 1e6)) return null;
  if (angle < 0 || angle >= engine.period || Math.abs(omega) > MAX_OMEGA) return null;
  // 目盛りの外の状態は、速さが 0 のものと、弁がピストンに当たったものだけ
  if ((omega !== 0 && angle % NOTCH !== 0 && hitOf(engine, value) === null) || !isReachable(engine, value)) return null;
  // 正かどうかだけでは足りない。速さ 0 の状態が通り、次の区間で「残り」が無限大になる（1R-01）
  if (!isWithin(cycleEnergy, 1e-12, kineticEnergy(engine, 0, MAX_OMEGA) * (1 + 1e-9))) return null;
  // 正転でサイクルの始まりに着いたときは、必ず取り直している。公開済みのピストンの実験では、調べない（3aS-02）
  if (engine.rotor !== null && angle === 0 && omega > 0 && !isNearly(cycleEnergy, kineticEnergy(engine, 0, omega))) return null;
  if (!engine.chambers.every((chamber, i) => isPossible(engine, chamber, value, chambers[i] as ChamberState))) return null;

  return freezeState({
    cycle: cycle + 0, // -0 を 0 にそろえる
    angle: angle + 0,
    omega: omega + 0,
    time: time + 0,
    cycleEnergy,
    chambers: mapCylinders(chambers, ({ mass, energy, fuel, fired, burn, autoignition, hydrogen }) => ({
      mass, energy, fuel: fuel + 0, fired, burn: burn === null ? null : { age: burn.age + 0, duration: burn.duration },
      autoignition: autoignition === null ? null : {
        progress: autoignition.progress + 0,
        reference: autoignition.reference,
        injected: autoignition.injected === null ? null : { angle: autoignition.injected.angle, age: autoignition.injected.age + 0 },
      },
      hydrogen: hydrogen === null ? null : { burned: hydrogen.burned + 0, lit: hydrogen.lit },
    })),
    controls: Object.fromEntries(Object.entries(controls).map(([key, value]) => [key, typeof value === 'number' ? value + 0 : value])) as unknown as Controls,
  });
}

/** 操作の値のほかが、すべて等しいか。 */
const isSameMoment = (a: State, b: State): boolean => {
  const numbers = numbersOf(b);
  return a.chambers.every(({ fired, hydrogen }, i) => fired === b.chambers[i]?.fired && hydrogen?.lit === b.chambers[i]?.hydrogen?.lit) && numbersOf(a).every((value, index) => value === numbers[index]);
};
const haveSameControls = (a: State, b: State): boolean => Object.keys(changesBetween(a.controls, b.controls)).length === 0;
export const isSameState = (a: State, b: State): boolean => isSameMoment(a, b) && haveSameControls(a, b);

/** 別の機械で計算したときの、小さな差を許す割合（ENG-02、AD-22） */
const TOLERANCE = 1e-6;
const isNear = (a: number, b: number, scale: number): boolean => Math.abs(a - b) <= TOLERANCE * scale;

/** 角度が合うか（1R-04）。差を許すのは、どちらも、途中で速さが 0 になった角度のときだけ。 */
function anglesAgree(engine: Engine, controls: Controls, a: number, b: number): boolean {
  if (a === b) return true;
  const { period, chambers, valveStops } = engine;
  const stops = [
    ...valveStops.map(({ crank }) => crank),
    ...chambers.map(({ delay }) => crankAngle(sparkAngle(controls, period), delay, period)),
    ...contactAngles(engine),
  ];
  const isStop = (angle: number): boolean => angle % NOTCH === 0 || stops.includes(angle);
  // 停留点の手前からやり直すと、同じできごとが 2 回起きる（1A-03）
  if (isStop(a) || isStop(b)) return false;
  const [low, high] = a < b ? [a, b] : [b, a];
  return high - low <= TOLERANCE && Math.floor(low / NOTCH) === Math.floor(high / NOTCH) && !stops.some((angle) => angle > low && angle < high);
}

/** 自然着火の値が、別の機械で計算したものと合うか。まず、いまの様子が同じことを確かめる（7.3）。 */
function isSameIgnition(engine: Engine, a: ChamberState, b: ChamberState): boolean {
  const [one, other] = [a.autoignition, b.autoignition];
  if (one === null || other === null) return one === other;
  if (isHydrogen(engine)) return isNear(one.progress, other.progress, 1);
  if (phaseOf(engine, a) !== phaseOf(engine, b) || one.injected?.angle !== other.injected?.angle) return false;
  const [reference, age] = [one.reference ?? 0, one.injected?.age ?? 0];
  return isNear(one.progress, other.progress, 1) && isNear(reference, other.reference ?? 0, reference) && isNear(age, other.injected?.age ?? 0, age);
}
/** 水素の成分が、別の機械で計算したものと合うか。印は、等しいこと（8.3）。 */
const isSameMixture = (a: ChamberState, b: ChamberState): boolean =>
  a.hydrogen === null || b.hydrogen === null ? a.hydrogen === b.hydrogen : a.hydrogen.lit === b.hydrogen.lit && isNear(a.hydrogen.burned, b.hydrogen.burned, a.mass);
/** 気筒の中身が、別の機械で計算したものと合うか。 */
const isSameContent = (engine: Engine, a: ChamberState, b: ChamberState): boolean =>
  isSameIgnition(engine, a, b) &&
  isSameMixture(a, b) &&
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
    next.chambers.every((content, i) => isSameContent(engine, content, state.chambers[i] as ChamberState));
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
