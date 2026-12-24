import type { Engine, ValveEvent } from './definition/compile';
import type { Controls } from './definition/types';
import { AMBIENT, burnDuration, temperatureOf, valveAreaAt } from './gas';
import { type Burning, type Direction, type Moment, type RateOf, rateOf, rungeKutta } from './motion';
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
  readonly angle: number;
}

/** 収支の残りと、それを比べる大きさ（J）。 */
export interface Residual {
  readonly error: number;
  readonly scale: number;
}

/** 1 区間のエネルギーの収支（J）（PHY-07）。 */
export interface Balance {
  /** ガスがクランクにした仕事。大気圧のぶんを引いてある */
  readonly gasWork: number;
  /** 摩擦と負荷に使った仕事 */
  readonly resistanceWork: number;
  readonly burnHeat: number;
  /** 壁へ逃げた熱 */
  readonly wallHeat: number;
  /** 弁を通って出入りしたガスのエンタルピー。入るのが正 */
  readonly enthalpy: number;
  readonly mechanical: Residual;
  readonly chamber: Residual;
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

/** 1 刻みの上限。角度（度）と時間（秒） */
export interface StepLimits {
  readonly angle: number;
  readonly time: number;
}
const STANDARD_LIMITS: StepLimits = Object.freeze({ angle: 0.25, time: 5e-5 });
/** 弁が開いているときの刻みの上限。部屋のガスが入れ替わる時間に対する割合 */
const FLOW_SHARE = 0.5;
/** 速さ 0 の近くで縮める刻みの下限（秒） */
const MIN_STEP = 1e-9;
const MAX_STEPS = 50_000;
const MAX_OMEGA = 20_000 * RADIANS_PER_SECOND_PER_RPM;
/** 停留点に着いたとみなす、探し方の打ち切り（度） */
const LANDING = 1e-11;

type StopEvent = 'top-dead-center' | 'bottom-dead-center' | ValveEvent | 'spark-angle';
/** ちょうど着く角度と、そこで起きること。同じ角度のものは同時に起きるので、並びに意味は無い（AD-14） */
interface Stop {
  readonly angle: number;
  readonly events: StopEvent[];
}

/** 進む向きの、次の目盛りまでにある停留点。始点は含めず、終点は含める。 */
function stopsFrom({ valveStops }: Engine, { advance }: Controls, from: number, direction: Direction): readonly Stop[] {
  const end = direction > 0 ? (Math.floor(from / NOTCH) + 1) * NOTCH : (Math.ceil(from / NOTCH) - 1) * NOTCH;
  const last: Stop = { angle: end, events: [] };
  if (end % 360 === 0) last.events.push('top-dead-center');
  else if (end % 180 === 0) last.events.push('bottom-dead-center');
  const stops = [last];
  const add = (folded: number, event: StopEvent): void => {
    const angle = folded === 0 && direction > 0 ? CYCLE : folded; // 正転で着く 0° は、このサイクルの 720°
    if (direction * (angle - from) <= 0 || direction * (end - angle) < 0) return;
    const same = stops.find((stop) => stop.angle === angle);
    if (same === undefined) stops.push({ angle, events: [event] });
    else same.events.push(event);
  };
  for (const { angle, forward, backward } of valveStops) add(angle, direction > 0 ? forward : backward);
  if (direction > 0) add(snapAngle(360 - advance), 'spark-angle');
  return stops.sort((a, b) => direction * (a.angle - b.angle));
}

/** 刻みの終わりの値。`time` は、刻みに使った時間（秒）。 */
interface Reached {
  readonly moment: Moment;
  readonly time: number;
}

/**
 * 停留点へ向けて、h 秒まで進める（設計書 3.5 の 4〜6）。
 * 途中で速さが 0 になればその瞬間で、停留点に届けばちょうどその角度で終わる。
 */
function stepToward(rate: RateOf, from: Moment, target: number, direction: Direction, h: number): Reached {
  const isBack = ({ omega }: Moment): boolean => direction * omega <= 0;
  const isOver = ({ angle }: Moment): boolean => direction * (angle - target) >= 0;
  const after = (time: number): Moment => rungeKutta(rate, from, time).next;

  let time = h;
  let { next: end, calm } = rungeKutta(rate, from, time);
  while (!calm && time > MIN_STEP) {
    time = Math.max(time / 2, MIN_STEP);
    ({ next: end, calm } = rungeKutta(rate, from, time));
  }

  if (isBack(end)) {
    // 速さ 0 の瞬間を、二分法で探す。下限の刻みでも落ち着かないときは、その終わりを速さ 0 とする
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
    end = { ...end, omega: 0 };
  }
  // 届いたかどうかは、この終わりの角度だけで決める。どれほど近くても、届いていなければ着いたことにしない
  if (!isOver(end) || end.angle === target) return { moment: end, time };

  // 着く瞬間を、ニュートン法で探す。範囲を外れたら二分法に戻す
  let low = 0;
  let high = time;
  for (let i = 0; i < 60 && Math.abs(end.angle - target) >= LANDING; i += 1) {
    const middle = low + (high - low) / 2;
    const aimed = isBack(end) ? middle : time + ((target - end.angle) * RADIANS_PER_DEGREE) / end.omega;
    const tried = aimed > low && aimed < high ? aimed : middle;
    if (tried === low || tried === high) break;
    time = tried;
    end = after(time);
    if (isOver(end)) high = time;
    else low = time;
  }
  return { moment: { ...end, angle: target, omega: isBack(end) ? 0 : end.omega }, time };
}

/** 次の刻みの長さ（設計書 3.5 の 3）。 */
function stepLength({ gas, chambers: [chamber] }: Engine, moment: Moment, burning: Burning | null, limits: StepLimits): number {
  let h = Math.min(limits.time, (limits.angle * RADIANS_PER_DEGREE) / Math.max(Math.abs(moment.omega), 1e-9));
  const open = valveAreaAt(chamber.intake, moment.angle) + valveAreaAt(chamber.exhaust, moment.angle);
  if (open > 0) {
    // 弁の開きが大きく部屋が小さいほど、中身は速く入れ替わる
    const sound = Math.sqrt(gas.gamma * gas.constant * Math.max(temperatureOf(gas, moment), AMBIENT.temperature));
    h = Math.min(h, (FLOW_SHARE * chamber.shapeAt(moment.angle).volume) / (open * sound));
  }
  return burning === null ? h : Math.min(h, burning.duration - burning.age);
}

const isSound = ({ angle, omega, mass, energy, fuel }: Moment): boolean =>
  [angle, omega, mass, energy, fuel].every(Number.isFinite) && mass > 0 && energy > 0 && Math.abs(omega) <= MAX_OMEGA;

function balanceOf(engine: Engine, start: Moment, end: Moment): Balance {
  const { gasWork, resistanceWork, burnHeat, wallHeat, enthalpy } = end;
  const [chamber] = engine.chambers;
  const before = kineticEnergy(engine, start.angle, start.omega);
  const volumeChange = chamber.shapeAt(end.angle).volume - chamber.shapeAt(start.angle).volume;
  return Object.freeze({
    gasWork,
    resistanceWork,
    burnHeat,
    wallHeat,
    enthalpy,
    mechanical: Object.freeze({
      error: gasWork - resistanceWork - (kineticEnergy(engine, end.angle, end.omega) - before),
      scale: before + Math.abs(gasWork) + Math.abs(resistanceWork),
    }),
    chamber: Object.freeze({
      error: enthalpy + burnHeat - wallHeat - gasWork - AMBIENT.pressure * volumeChange - (end.energy - start.energy),
      scale: start.energy,
    }),
  });
}

const STOPPED: Advance = Object.freeze({ type: 'stopped' });
const failed = (reason: FailureReason): Advance => Object.freeze({ type: 'failed', reason });

/** 次の 15° の目盛りか、途中で速さが 0 になる瞬間まで進める（STP-01、設計書 3.5）。 */
export function advance(engine: Engine, state: State, limits: StepLimits = STANDARD_LIMITS): Advance {
  if (isStopped(engine, state)) return STOPPED;
  const { controls } = state;
  const [content] = state.chambers;
  const direction: Direction = (state.omega !== 0 ? state.omega : gasTorque(engine, state)) > 0 ? 1 : -1;

  let { cycle, cycleEnergy, time } = state;
  let { fired } = content;
  let burning: Burning | null = content.burn;
  const crossesBack = direction < 0 && state.angle === 0; // 逆転で 0° から出るときは、1 つ前のサイクルの 720° から
  if (crossesBack) cycle -= 1;
  const start: Moment = {
    angle: crossesBack ? CYCLE : state.angle,
    omega: state.omega,
    mass: content.mass,
    energy: content.energy,
    fuel: content.fuel,
    gasWork: 0,
    resistanceWork: 0,
    burnHeat: 0,
    wallHeat: 0,
    enthalpy: 0,
  };
  let now = start;
  const events: EngineEvent[] = [];
  const happen = (kind: EventKind): void => {
    events.push(Object.freeze({ kind, angle: foldAngle(now.angle) }));
  };

  let steps = 0;
  for (const stop of stopsFrom(engine, controls, start.angle, direction)) {
    while (now.angle !== stop.angle) {
      steps += 1;
      if (steps > MAX_STEPS) return failed('step-limit');
      const rate = rateOf(engine, controls, direction, burning);
      const reached = stepToward(rate, now, stop.angle, direction, stepLength(engine, now, burning, limits));
      now = reached.moment;
      time += reached.time;
      if (!isSound(now)) return failed('out-of-range');
      if (burning !== null) {
        burning = { age: burning.age + reached.time, duration: burning.duration };
        if (burning.age >= burning.duration) {
          burning = null;
          happen('burn-end');
        }
      }
      if (now.omega === 0) break;
    }
    if (now.angle !== stop.angle) break; // 停留点に着く前に、速さが 0 になった
    for (const event of stop.events) {
      if (event !== 'spark-angle') {
        happen(event);
      } else if (controls.spark && !fired && burning === null) {
        fired = true;
        burning = { age: 0, duration: burnDuration(engine.fuel, now.omega) };
        happen('spark');
      }
    }
    if (stop.angle === 180) fired = false; // 次の圧縮で、また点火できる（AD-15）
    if (stop.angle === CYCLE && now.omega > 0) cycleEnergy = kineticEnergy(engine, now.angle, now.omega);
    if (now.omega === 0) break;
  }

  const wraps = now.angle === CYCLE;
  const chamber: ChamberState = { mass: now.mass, energy: now.energy, fuel: now.fuel, fired, burn: burning === null ? null : { ...burning } };
  const next = freezeState({
    cycle: wraps ? cycle + 1 : cycle,
    angle: wraps ? 0 : now.angle + 0,
    omega: now.omega + 0,
    time,
    cycleEnergy,
    chambers: [chamber],
    controls,
  });
  if (now.omega === 0) happen(!isStopped(engine, next) && direction * gasTorque(engine, next) < 0 ? 'reversed' : 'stopped');
  return Object.freeze({ type: 'moved', next, events: Object.freeze(events), balance: balanceOf(engine, start, now) });
}
