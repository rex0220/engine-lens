import { crankAngle, cylinderAngle, mapCylinders, type PerCylinder } from './cylinders';
import type { Engine, ValveEvent } from './definition/compile';
import type { Controls } from './definition/types';
import { AMBIENT, burnDuration } from './gas';
import {
  ANGLE, BURN_HEAT, type Burning, createMoment, createStepPair, type Direction, ENERGY, ENTHALPY, FUEL, GAS_WORK, MASS, type Moment, OMEGA, placeOf, rateOf, RESISTANCE_WORK, type StepPair, valueAt, WALL_HEAT,
} from './motion';
import { type ChamberState, freezeState, gasTorque, isStopped, kineticEnergy, type State } from './state';
import { CYCLE, foldAngle, RADIANS_PER_DEGREE, RADIANS_PER_SECOND_PER_RPM, snapAngle } from './units';

/** 1 区間の目盛り（度） */
export const NOTCH = 15;

export type EventKind =
  | 'top-dead-center'
  | 'bottom-dead-center'
  | ValveEvent
  | 'spark'
  | 'burn-end'
  /** 速さが 0 になり、次は逆へ回り出す */
  | 'reversed'
  /** 速さが 0 になり、向きは変えない */
  | 'stopped';

/** 起きたことと、その角度（度。0 以上 720 未満）（STP-09）。 */
export interface EngineEvent {
  readonly kind: EventKind;
  /** 気筒の角度。`cylinder` が null なら、クランクの角度 */
  readonly angle: number;
  /** 気筒の番号（0 から数える）。速さが 0 になったときは、エンジン全体のことなので null */
  readonly cylinder: number | null;
}

/** 収支の残りと、それを比べる大きさ（J）。 */
export interface Residual {
  readonly error: number;
  readonly scale: number;
}

/** 1 区間の、1 つの気筒の収支（J）（PHY-07）。 */
export interface ChamberBalance {
  /** ガスがクランクにした仕事。大気圧のぶんを引いてある */
  readonly gasWork: number;
  readonly burnHeat: number;
  /** 壁へ逃げた熱 */
  readonly wallHeat: number;
  /** 弁を通って出入りしたガスのエンタルピー。入るのが正 */
  readonly enthalpy: number;
  /** 作動室の側の残り */
  readonly residual: Residual;
}
/** 1 区間のエネルギーの収支（J）（PHY-07・PHY-09）。 */
export interface Balance {
  /** すべての気筒のガスが、クランクにした仕事の合計 */
  readonly gasWork: number;
  /** 摩擦と負荷に使った仕事 */
  readonly resistanceWork: number;
  /** 機械の側の残り。クランクは 1 本なので、全気筒の仕事の合計で求める */
  readonly mechanical: Residual;
  readonly chambers: PerCylinder<ChamberBalance>;
}

export type FailureReason =
  /** 1 区間の刻みが、上限の回数を超えた。じわじわ動いているときなど */
  | 'step-limit'
  /** 回転数が上限を超えたか、状態の数が使えない値になった */
  | 'out-of-range';

export type Advance =
  | { readonly type: 'moved'; readonly next: State; readonly events: readonly EngineEvent[]; readonly balance: Balance }
  | { readonly type: 'stopped' }
  | { readonly type: 'failed'; readonly reason: FailureReason };

/** 1 刻みの上限。角度（度）と時間（秒）。刻みは 2 つずつ組で進める */
export interface StepLimits {
  readonly angle: number;
  readonly time: number;
}
const STANDARD_LIMITS: StepLimits = Object.freeze({ angle: 0.25, time: 5e-5 });
/** 縮める組の長さの下限（秒） */
const MIN_LENGTH = 1e-9;
const MAX_STEPS = 50_000;
/** 計算を続ける、いちばん速い回転（rad/s） */
export const MAX_OMEGA = 20_000 * RADIANS_PER_SECOND_PER_RPM;
/** 停留点に着いたとみなす、探し方の打ち切り（度） */
const LANDING = 1e-11;

/** 点火の角度（度）。気筒の角度で、どの気筒でも同じ */
export const sparkAngle = ({ advance }: Controls): number => snapAngle(360 - advance);

/** 停留点で起きること。`angle` は気筒の角度 */
interface StopEvent {
  readonly kind: 'top-dead-center' | 'bottom-dead-center' | ValveEvent | 'spark-angle';
  readonly cylinder: number;
  readonly angle: number;
}
/** ちょうど着くクランクの角度と、そこで起きること。同じ角度のものは同時に起きるので、並びに意味は無い（AD-14） */
interface Stop {
  readonly angle: number;
  readonly events: StopEvent[];
}

/** 進む向きの、次の目盛りまでにある停留点。すべての気筒のものを 1 列に並べる（AD-26）。始点は含めず、終点は含める。 */
function stopsFrom({ chambers, valveStops }: Engine, controls: Controls, from: number, direction: Direction): readonly Stop[] {
  const end = direction > 0 ? (Math.floor(from / NOTCH) + 1) * NOTCH : (Math.ceil(from / NOTCH) - 1) * NOTCH;
  const last: Stop = { angle: end, events: [] };
  const stops = [last];
  const add = (crank: number, event: StopEvent): void => {
    const angle = crank === 0 && direction > 0 ? CYCLE : crank; // 正転で着く 0° は、このサイクルの 720°
    if (direction * (angle - from) <= 0 || direction * (end - angle) < 0) return;
    const same = stops.find((stop) => stop.angle === angle);
    if (same === undefined) stops.push({ angle, events: [event] });
    else same.events.push(event);
  };
  chambers.forEach(({ delay }, cylinder) => {
    const angle = foldAngle(end - delay); // 遅れは 15° の倍数なので、上死点と下死点は、どの気筒でも目盛りに乗る
    if (angle % 180 === 0) last.events.push({ kind: angle % 360 === 0 ? 'top-dead-center' : 'bottom-dead-center', cylinder, angle });
  });
  for (const { cylinder, angle, crank, forward, backward } of valveStops) add(crank, { kind: direction > 0 ? forward : backward, cylinder, angle });
  if (direction > 0) {
    const angle = sparkAngle(controls);
    chambers.forEach(({ delay }, cylinder) => add(crankAngle(angle, delay), { kind: 'spark-angle', cylinder, angle }));
  }
  return stops.sort((a, b) => direction * (a.angle - b.angle));
}

/** 1 組の刻みの終わりの値。 */
interface Reached {
  readonly moment: Moment;
  /** 使った時間（秒） */
  readonly time: number;
  /** 次の組の長さの上限（秒） */
  readonly longest: number;
}

/**
 * 停留点へ向けて、刻み 1 組で h 秒まで進める（設計書 3.5 の 4〜6）。
 * 途中で速さが 0 になればその瞬間で、停留点に届けばちょうどその角度で終わる。
 */
function stepToward(stepPair: StepPair, from: Moment, target: number, direction: Direction, h: number): Reached {
  const isBack = (moment: Moment): boolean => direction * valueAt(moment, OMEGA) <= 0;
  const isOver = (moment: Moment): boolean => direction * (valueAt(moment, ANGLE) - target) >= 0;
  const after = (time: number): Moment => stepPair(from, time).next;

  let time = h;
  let { next: end, calm, error } = stepPair(from, time);
  while (!(calm && error <= 1) && time > MIN_LENGTH) {
    time = Math.max(time / 2, MIN_LENGTH);
    ({ next: end, calm, error } = stepPair(from, time));
  }
  // 長さを 2 倍にすると、誤差は 32 倍になる。その余裕があるときだけ、次に 2 倍まで戻す
  const longest = Math.max(error <= 1 / 32 ? 2 * time : time, MIN_LENGTH);

  if (isBack(end)) {
    // 速さ 0 の瞬間を、二分法で探す。下限の長さでも落ち着かないときは、その終わりを速さ 0 とする
    if (calm) {
      let low = 0;
      for (;;) {
        const middle = low + (time - low) / 2;
        if (middle <= low || middle >= time) break;
        const tried = after(middle);
        if (isBack(tried)) {
          time = middle;
          end = tried;
        } else low = middle;
      }
    }
    end[OMEGA] = 0; // `end` は、この計算のために作られたもの
  }
  // 届いたかどうかは、この終わりの角度だけで決める。どれほど近くても、届いていなければ着いたことにしない
  if (!isOver(end) || valueAt(end, ANGLE) === target) return { moment: end, time, longest };

  // 着く瞬間を、ニュートン法で探す。範囲を外れたら二分法に戻す
  let low = 0;
  let high = time;
  for (let i = 0; i < 60 && Math.abs(valueAt(end, ANGLE) - target) >= LANDING; i += 1) {
    const middle = low + (high - low) / 2;
    const aimed = isBack(end) ? middle : time + ((target - valueAt(end, ANGLE)) * RADIANS_PER_DEGREE) / valueAt(end, OMEGA);
    const tried = aimed > low && aimed < high ? aimed : middle;
    if (tried === low || tried === high) break;
    time = tried;
    end = after(time);
    if (isOver(end)) high = time;
    else low = time;
  }
  end[ANGLE] = target;
  if (isBack(end)) end[OMEGA] = 0;
  return { moment: end, time, longest };
}

/** 次の 1 組の長さ（設計書 3.5 の 3）。燃えているどの気筒の、燃え終わりも越えない。 */
function pairLength(omega: number, burning: readonly (Burning | null)[], limits: StepLimits): number {
  let length = 2 * Math.min(limits.time, (limits.angle * RADIANS_PER_DEGREE) / Math.max(Math.abs(omega), 1e-9));
  for (const burn of burning) if (burn !== null) length = Math.min(length, burn.duration - burn.age);
  return length;
}

function isSound(moment: Moment, cylinders: number): boolean {
  const [angle, omega] = [valueAt(moment, ANGLE), valueAt(moment, OMEGA)];
  if (!Number.isFinite(angle) || !Number.isFinite(omega) || Math.abs(omega) > MAX_OMEGA) return false;
  for (let i = 0; i < cylinders; i += 1) {
    const [mass, energy, fuel] = [valueAt(moment, placeOf(i, MASS)), valueAt(moment, placeOf(i, ENERGY)), valueAt(moment, placeOf(i, FUEL))];
    if (!(Number.isFinite(mass) && Number.isFinite(energy) && Number.isFinite(fuel) && mass > 0 && energy > 0)) return false;
  }
  return true;
}

function balanceOf(engine: Engine, start: Moment, end: Moment): Balance {
  const [from, to] = [valueAt(start, ANGLE), valueAt(end, ANGLE)];
  const chambers = mapCylinders(engine.chambers, ({ delay, shapeAt }, i): ChamberBalance => {
    const ofEnd = (kind: number): number => valueAt(end, placeOf(i, kind));
    const [gasWork, burnHeat, wallHeat, enthalpy] = [ofEnd(GAS_WORK), ofEnd(BURN_HEAT), ofEnd(WALL_HEAT), ofEnd(ENTHALPY)];
    const energy = valueAt(start, placeOf(i, ENERGY));
    const volumeChange = shapeAt(cylinderAngle(to, delay)).volume - shapeAt(cylinderAngle(from, delay)).volume;
    return Object.freeze({
      gasWork,
      burnHeat,
      wallHeat,
      enthalpy,
      residual: Object.freeze({
        error: enthalpy + burnHeat - wallHeat - gasWork - AMBIENT.pressure * volumeChange - (ofEnd(ENERGY) - energy),
        scale: energy,
      }),
    });
  });
  const gasWork = chambers.reduce((sum, each) => sum + each.gasWork, 0);
  const resistanceWork = valueAt(end, RESISTANCE_WORK);
  const before = kineticEnergy(engine, from, valueAt(start, OMEGA));
  return Object.freeze({
    gasWork,
    resistanceWork,
    mechanical: Object.freeze({
      error: gasWork - resistanceWork - (kineticEnergy(engine, to, valueAt(end, OMEGA)) - before),
      scale: before + Math.abs(gasWork) + Math.abs(resistanceWork),
    }),
    chambers: Object.freeze(chambers),
  });
}

const STOPPED: Advance = Object.freeze({ type: 'stopped' });
const failed = (reason: FailureReason): Advance => Object.freeze({ type: 'failed', reason });

/** 区間の途中で、採用が決まった 1 点（AD-20）。 */
export interface Point {
  /** 区間の初めからの時間（秒）。刻みの長さの和 */
  readonly elapsed: number;
  readonly state: State;
}
/** 点を受け取る関数。`isNotable` は、できごとの点か、終わりの点。 */
export type Visit = (point: Point, isNotable: boolean) => void;

/**
 * 次の 15° の目盛りか、途中で速さが 0 になる瞬間まで進める（STP-01、設計書 3.5）。
 * `visit` を渡すと、刻み 1 組の終わりを順に知らせる（設計書 5.3）。渡しても、結果は変わらない。
 */
export function advance(engine: Engine, state: State, limits: StepLimits = STANDARD_LIMITS, visit?: Visit): Advance {
  if (isStopped(engine, state)) return STOPPED;
  const { controls } = state;
  const count = engine.chambers.length;
  const direction: Direction = (state.omega !== 0 ? state.omega : gasTorque(engine, state)) > 0 ? 1 : -1;

  let { cycle, cycleEnergy, time } = state;
  const fired = state.chambers.map((content) => content.fired);
  const burning = state.chambers.map(({ burn }): Burning | null => burn);
  const crossesBack = direction < 0 && state.angle === 0; // 逆転で 0° から出るときは、1 つ前のサイクルの 720° から
  if (crossesBack) cycle -= 1;
  const start = createMoment(count);
  start[ANGLE] = crossesBack ? CYCLE : state.angle;
  start[OMEGA] = state.omega;
  state.chambers.forEach(({ mass, energy, fuel }, i) => {
    start[placeOf(i, MASS)] = mass;
    start[placeOf(i, ENERGY)] = energy;
    start[placeOf(i, FUEL)] = fuel;
  });
  let now = start;
  const events: EngineEvent[] = [];
  const happen = (kind: EventKind, angle: number, cylinder: number | null): void => void events.push(Object.freeze({ kind, angle: foldAngle(angle), cylinder }));

  /** いまの値を、状態の形にする。正転で 720° に着いたら、次のサイクルの 0° とする */
  const stateNow = (): State => {
    const angle = valueAt(now, ANGLE);
    const wraps = angle === CYCLE;
    return freezeState({
      cycle: wraps ? cycle + 1 : cycle,
      angle: wraps ? 0 : angle + 0,
      omega: valueAt(now, OMEGA) + 0,
      time,
      cycleEnergy,
      chambers: mapCylinders(engine.chambers, (_, i): ChamberState => ({
        mass: valueAt(now, placeOf(i, MASS)),
        energy: valueAt(now, placeOf(i, ENERGY)),
        fuel: valueAt(now, placeOf(i, FUEL)),
        fired: fired[i] === true,
        burn: burning[i] ?? null,
      })),
      controls,
    });
  };

  const stepPair = createStepPair(rateOf(engine, controls, direction, burning), count);
  let steps = 0;
  let longest = Infinity;
  let elapsed = 0;
  let told = 0; // 前の点までに起きたできごとの数
  for (const stop of stopsFrom(engine, controls, valueAt(start, ANGLE), direction)) {
    while (valueAt(now, ANGLE) !== stop.angle) {
      // 前の組の終わりを、そこでのできごとを済ませてから知らせる
      if (visit !== undefined && steps > 0) {
        visit({ elapsed, state: stateNow() }, events.length > told);
        told = events.length;
      }
      steps += 2;
      if (steps > MAX_STEPS) return failed('step-limit');
      const reached = stepToward(stepPair, now, stop.angle, direction, Math.min(longest, pairLength(valueAt(now, OMEGA), burning, limits)));
      now = reached.moment;
      time += reached.time;
      elapsed += reached.time;
      longest = reached.longest;
      if (!isSound(now, count)) return failed('out-of-range');
      engine.chambers.forEach(({ delay }, i) => {
        const burn = burning[i] ?? null;
        if (burn === null) return;
        const age = burn.age + reached.time;
        burning[i] = age >= burn.duration ? null : { age, duration: burn.duration };
        if (burning[i] === null) happen('burn-end', cylinderAngle(valueAt(now, ANGLE), delay), i);
      });
      if (valueAt(now, OMEGA) === 0) break;
    }
    if (valueAt(now, ANGLE) !== stop.angle) break; // 停留点に着く前に、速さが 0 になった
    const omega = valueAt(now, OMEGA);
    for (const { kind, angle, cylinder } of stop.events) {
      if (kind !== 'spark-angle') {
        happen(kind, angle, cylinder);
        if (angle === 180) fired[cylinder] = false; // 次の圧縮で、また点火できる（AD-15）
      } else if (controls.spark && fired[cylinder] === false && burning[cylinder] === null) {
        fired[cylinder] = true;
        burning[cylinder] = { age: 0, duration: burnDuration(engine.fuel, omega) };
        happen('spark', angle, cylinder);
      }
    }
    if (stop.angle === CYCLE && omega > 0) cycleEnergy = kineticEnergy(engine, stop.angle, omega);
    if (omega === 0) break;
  }

  const next = stateNow();
  visit?.({ elapsed, state: next }, true);
  if (next.omega === 0) happen(!isStopped(engine, next) && direction * gasTorque(engine, next) < 0 ? 'reversed' : 'stopped', next.angle, null);
  return Object.freeze({ type: 'moved', next, events: Object.freeze(events), balance: balanceOf(engine, start, now) });
}
