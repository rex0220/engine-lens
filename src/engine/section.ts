import { crankAngle, cylinderAngle, mapCylinders, type PerCylinder } from './cylinders';
import type { Engine, ValveEvent } from './definition/compile';
import { areDiesel } from './definition/ranges';
import type { Controls } from './definition/types';
import { AMBIENT, burnDuration, leftAfter, pressureOf, temperatureOf, volumeShareOf } from './gas';
import { type Gathering, gatheringOf, isOpenAt, isOpenToward, isRich, mayLight, RAPID_BURN, referenceOf } from './ignition';
import { dieselInjection, directInjection } from './injection';
import {
  ANGLE, BACK, BURN_HEAT, BURNED, type Burning, createMoment, createStepPair, type Direction, ENERGY, ENTHALPY, FUEL, GAS_WORK, MASS, type Moment, OMEGA, placeOf, PROGRESS, rateOf, RESISTANCE_WORK, type StepPair, valueAt, WALL_HEAT,
} from './motion';
import { type ChamberState, freezeState, gasTorque, type Injected, isStopped, kineticEnergy, type Lit, type State } from './state';
import { foldAngle, RADIANS_PER_DEGREE, RADIANS_PER_SECOND_PER_RPM, snapAngle } from './units';
import { contactAngles, hitAt, hitOf, type ValveName } from './valves';

/** 1 区間の目盛り（度） */
export const NOTCH = 15;

/** 起きたこと。 */
type Happening =
  | { readonly kind: 'top-dead-center' | 'bottom-dead-center' | ValveEvent | 'spark' | 'burn-end' }
  /** 軽油か、直噴の水素を噴いた。`injected` は、噴いた質量（kg）。軽油では、つまみの値より少ないことがある（PHY-13） */
  | { readonly kind: 'injection'; readonly injected: number }
  /** 自然に火が付いた。`waited` は、軽油を噴いた角度と、付くまでの時間。ガソリンで、火花より前に付いたときは null */
  | { readonly kind: 'ignition'; readonly waited: Injected | null }
  /** 炎がまだ届いていない混合気に、自然に火が付いた。`left` は、燃えずに残っていた割合（PHY-12） */
  | { readonly kind: 'knock'; readonly left: number }
  /** 吸気弁が開いている間に、熱い所で水素に火が付いた。`hydrogen` は、そのときの、水素の体積の割合（PHY-15） */
  | { readonly kind: 'intake-ignition'; readonly hydrogen: number }
  /** 速さが 0 になった。`reversed` なら次は逆へ回り出し、`stopped` なら向きは変えない */
  | { readonly kind: 'reversed' | 'stopped' }
  /** 弁がピストンに当たった（STP-15）。区間のいちばん後のできごとで、この後は進まない。速さが同時に 0 になっても、出るのはこれだけ */
  | { readonly kind: 'collision'; readonly valves: readonly ValveName[] };
/** 起きたことと、その角度（度。0 以上 `engine.period` 未満）（STP-09）。 */
export type EngineEvent = Happening & {
  /** 気筒の角度。`cylinder` が null なら、クランクの角度 */
  readonly angle: number;
  /** 気筒の番号（0 から数える）。速さが 0 になったときは、エンジン全体のことなので null */
  readonly cylinder: number | null;
};
export type EventKind = EngineEvent['kind'];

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
  | {
    readonly type: 'moved';
    readonly next: State;
    readonly events: readonly EngineEvent[];
    readonly balance: Balance;
    /** 気筒ごとの、この回の吸気で付いた火のために、吸気弁を通って吸気側へ戻ったガスの質量（kg）（AD-45）。水素でなければ null */
    readonly returned: PerCylinder<number | null>;
  }
  | { readonly type: 'stopped' }
  /** 弁がピストンに当たっている。操作を変えても、進まない（STP-15） */
  | { readonly type: 'collided' }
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

/** 点火の角度（度）。軽油では、噴射の角度。気筒の角度で、どの気筒でも同じ。進角は、サイクルの真ん中（圧縮の終わりの上死点）から数える */
export const sparkAngle = ({ advance }: Controls, period: number): number => snapAngle(period / 2 - advance);

/** 停留点で起きること。`angle` は気筒の角度 */
interface StopEvent {
  readonly kind: 'top-dead-center' | 'bottom-dead-center' | ValveEvent | 'spark-angle'; // 軽油では、噴射の角度
  readonly cylinder: number;
  readonly angle: number;
}
/** ちょうど着くクランクの角度と、そこで起きること。同じ角度のものは同時に起きるので、並びに意味は無い（AD-14） */
interface Stop {
  readonly angle: number;
  readonly events: StopEvent[];
}

/** 進む向きの、次の目盛りまでにある停留点。すべての気筒のものを 1 列に並べる（AD-26）。始点は含めず、終点は含める。 */
function stopsFrom(engine: Engine, controls: Controls, from: number, direction: Direction): readonly Stop[] {
  const { period, chambers, valveStops } = engine;
  const end = direction > 0 ? (Math.floor(from / NOTCH) + 1) * NOTCH : (Math.ceil(from / NOTCH) - 1) * NOTCH;
  const last: Stop = { angle: end, events: [] };
  const stops = [last];
  const add = (crank: number, ...events: StopEvent[]): void => {
    const angle = crank === 0 && direction > 0 ? period : crank; // 正転で着く 0° は、このサイクルの終わり
    if (direction * (angle - from) <= 0 || direction * (end - angle) < 0) return;
    const same = stops.find((stop) => stop.angle === angle);
    if (same === undefined) stops.push({ angle, events });
    else same.events.push(...events);
  };
  chambers.forEach(({ delay }, cylinder) => {
    const angle = foldAngle(end - delay, period); // 遅れは 15° の倍数なので、上死点と下死点は、どの気筒でも目盛りに乗る
    if (angle % (period / 4) === 0) last.events.push({ kind: angle % (period / 2) === 0 ? 'top-dead-center' : 'bottom-dead-center', cylinder, angle });
  });
  for (const { cylinder, angle, crank, forward, backward } of valveStops) add(crank, { kind: direction > 0 ? forward : backward, cylinder, angle });
  // 弁がピストンに当たる角度にも、ちょうど着く。着けるのは、外から進んできた側の端だけ（AD-48）
  for (const angle of contactAngles(engine)) add(angle);
  if (direction > 0) {
    const angle = sparkAngle(controls, period);
    chambers.forEach(({ delay }, cylinder) => add(crankAngle(angle, delay, period), { kind: 'spark-angle', cylinder, angle }));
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
 * 途中で速さが 0 になるか、着火の進みが 1 に届けばその瞬間で、停留点に届けばちょうどその角度で終わる。
 * `isCrossed` は、水素の濃さが、火の付く境目を越えたか（AD-43）。越えたら、その瞬間で終わる。水素でなければ null。
 */
function stepToward(stepPair: StepPair, from: Moment, target: number, direction: Direction, h: number, isCrossed: ((moment: Moment) => boolean) | null): Reached {
  const isBack = (moment: Moment): boolean => direction * valueAt(moment, OMEGA) <= 0;
  const isOver = (moment: Moment): boolean => direction * (valueAt(moment, ANGLE) - target) >= 0;
  const isLit = (moment: Moment): boolean => {
    for (let place = placeOf(0, PROGRESS); place < moment.length; place += placeOf(1, 0) - placeOf(0, 0)) if (valueAt(from, place) < 1 && valueAt(moment, place) >= 1) return true;
    return false;
  };
  const after = (time: number): Moment => stepPair(from, time).next;

  let time = h;
  let { next: end, calm, error } = stepPair(from, time);
  while (!(calm && error <= 1) && time > MIN_LENGTH) {
    time = Math.max(time / 2, MIN_LENGTH);
    ({ next: end, calm, error } = stepPair(from, time));
  }
  // 長さを 2 倍にすると、誤差は 32 倍になる。その余裕があるときだけ、次に 2 倍まで戻す
  const longest = Math.max(error <= 1 / 32 ? 2 * time : time, MIN_LENGTH);

  /** `isPast` の成り立ち始める瞬間を、二分法で探して、そこを終わりにする */
  const endAt = (isPast: (moment: Moment) => boolean): void => {
    let low = 0;
    for (;;) {
      const middle = low + (time - low) / 2;
      if (middle <= low || middle >= time) return;
      const tried = after(middle);
      if (isPast(tried)) {
        time = middle;
        end = tried;
      } else low = middle;
    }
  };
  // 着火の瞬間を先に探す。その前に速さが 0 になるか停留点に届いていれば、下で、そちらへ戻る（7.3）
  if (isLit(end)) endAt(isLit);
  if (isCrossed !== null && isCrossed(end)) endAt(isCrossed);
  if (isBack(end)) {
    if (calm) endAt(isBack); // 下限の長さでも落ち着かないときは、その終わりを速さ 0 とする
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
    if (!Number.isFinite(valueAt(moment, placeOf(i, PROGRESS))) || !Number.isFinite(valueAt(moment, placeOf(i, BURNED)))) return false;
  }
  return true;
}

function balanceOf(engine: Engine, start: Moment, end: Moment): Balance {
  const [from, to] = [valueAt(start, ANGLE), valueAt(end, ANGLE)];
  const chambers = mapCylinders(engine.chambers, ({ delay, shapeAt }, i): ChamberBalance => {
    const ofEnd = (kind: number): number => valueAt(end, placeOf(i, kind));
    const [gasWork, burnHeat, wallHeat, enthalpy] = [ofEnd(GAS_WORK), ofEnd(BURN_HEAT), ofEnd(WALL_HEAT), ofEnd(ENTHALPY)];
    const energy = valueAt(start, placeOf(i, ENERGY));
    const volumeChange = shapeAt(cylinderAngle(to, delay, engine.period)).volume - shapeAt(cylinderAngle(from, delay, engine.period)).volume;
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
const COLLIDED: Advance = Object.freeze({ type: 'collided' });
const failed = (reason: FailureReason): Advance => Object.freeze({ type: 'failed', reason });

/** 区間の途中で、採用が決まった 1 点（AD-20）。 */
export interface Point {
  /** 区間の初めからの時間（秒）。刻みの長さの和 */
  readonly elapsed: number;
  readonly state: State;
}
/** 点を受け取る関数。`news` は、前の点の後から、その点までに起きたこと。水素では、値が一瞬で変わる所で、直前と直後の 2 点を、同じ時刻で渡す（8.3）。 */
export type Visit = (point: Point, news: readonly EngineEvent[]) => void;

/**
 * 次の 15° の目盛りか、途中で速さが 0 になるか弁がピストンに当たる瞬間まで進める（STP-01・STP-15、設計書 3.5・9.3）。
 * `visit` を渡すと、刻み 1 組の終わりを順に知らせる（設計書 5.3）。渡しても、結果は変わらない。
 */
export function advance(engine: Engine, state: State, limits: StepLimits = STANDARD_LIMITS, visit?: Visit): Advance {
  if (hitOf(engine, state) !== null) return COLLIDED;
  if (isStopped(engine, state)) return STOPPED;
  const { controls } = state;
  const count = engine.chambers.length;
  const direction: Direction = (state.omega !== 0 ? state.omega : gasTorque(engine, state)) > 0 ? 1 : -1;

  const { definition, period } = engine;
  const isHydrogen = definition.fuel === 'hydrogen';
  const isDirect = isHydrogen && definition.supply === 'direct';

  let { cycle, cycleEnergy, time } = state;
  const fired = state.chambers.map((content) => content.fired);
  const burning = state.chambers.map(({ burn }): Burning | null => burn);
  const references = state.chambers.map(({ autoignition }) => autoignition?.reference ?? null);
  const waiting = state.chambers.map(({ autoignition }): Injected | null => autoignition?.injected ?? null);
  const lit = state.chambers.map(({ hydrogen }): Lit | null => hydrogen?.lit ?? null);
  const returned = lit.map((each): number | null => (each === null ? null : 0));
  const crossesBack = direction < 0 && state.angle === 0; // 逆転で 0° から出るときは、1 つ前のサイクルの終わりから
  if (crossesBack) cycle -= 1;
  const start = createMoment(count);
  start[ANGLE] = crossesBack ? period : state.angle;
  start[OMEGA] = state.omega;
  state.chambers.forEach(({ mass, energy, fuel, autoignition, hydrogen }, i) => {
    start[placeOf(i, MASS)] = mass;
    start[placeOf(i, ENERGY)] = energy;
    start[placeOf(i, FUEL)] = fuel;
    start[placeOf(i, PROGRESS)] = autoignition?.progress ?? 0;
    start[placeOf(i, BURNED)] = hydrogen?.burned ?? 0;
  });
  let now = start;
  const events: EngineEvent[] = [];
  const happen = (what: Happening, angle: number, cylinder: number | null): void => void events.push(Object.freeze({ ...what, angle: foldAngle(angle, period), cylinder }));

  /** 気筒の中身。`moment` は、途中の値 */
  const contentAt = (moment: Moment, i: number): ChamberState => ({
    mass: valueAt(moment, placeOf(i, MASS)),
    energy: valueAt(moment, placeOf(i, ENERGY)),
    fuel: valueAt(moment, placeOf(i, FUEL)),
    fired: fired[i] === true,
    burn: burning[i] ?? null,
    autoignition: engine.ignitionDelay === null ? null : { progress: valueAt(moment, placeOf(i, PROGRESS)), reference: references[i] ?? null, injected: waiting[i] ?? null },
    hydrogen: isHydrogen ? { burned: valueAt(moment, placeOf(i, BURNED)), lit: lit[i] ?? 'none' } : null,
  });
  const localAngle = (moment: Moment, i: number): number => cylinderAngle(valueAt(moment, ANGLE), engine.chambers[i]!.delay, period);
  const pressureNow = (i: number): number => pressureOf(engine.gas, valueAt(now, placeOf(i, ENERGY)), engine.chambers[i]!.shapeAt(localAngle(now, i)).volume);

  /** いまの値を、状態の形にする。正転でサイクルの終わりに着いたら、次のサイクルの 0° とする */
  const stateNow = (): State => {
    const angle = valueAt(now, ANGLE);
    const wraps = angle === period;
    return freezeState({
      cycle: wraps ? cycle + 1 : cycle,
      angle: wraps ? 0 : angle + 0,
      omega: valueAt(now, OMEGA) + 0,
      time,
      cycleEnergy,
      chambers: mapCylinders(engine.chambers, (_, i) => contentAt(now, i)),
      controls,
    });
  };

  let hasHit = false;
  let steps = 0;
  let longest = Infinity;
  let elapsed = 0;
  let told = 0; // 前の点までに起きたできごとの数
  /** いまの値を、途中の 1 点として知らせる */
  const tell = (): void => {
    if (visit === undefined) return;
    visit({ elapsed, state: stateNow() }, events.slice(told));
    told = events.length;
  };

  /** 次の 1 組の間、着火の進みを足し上げる気筒 */
  const gathering: (Gathering | null)[] = engine.chambers.map(() => null);
  const gather = (): void => {
    if (engine.ignitionDelay === null) return;
    engine.chambers.forEach((chamber, i) => {
      gathering[i] = gatheringOf(engine, chamber, localAngle(now, i), direction, contentAt(now, i));
      // 水素が薄くなってやめたら、初めから（AD-43）。やめる直前の点は、もう知らせてある
      if (!isHydrogen || gathering[i] !== null || valueAt(now, placeOf(i, PROGRESS)) === 0) return;
      now[placeOf(i, PROGRESS)] = 0;
      tell();
    });
  };
  /** 水素の濃さが、火の付く境目を越えたか。燃えている間と、吸気弁が閉じている間は見ない */
  const isCrossed = (moment: Moment): boolean =>
    engine.chambers.some((chamber, i) => {
      const isGathering = gathering[i] !== null;
      return mayLight(engine, chamber, localAngle(now, i), direction, contentAt(now, i)) && isRich(engine, contentAt(moment, i), isGathering) !== isGathering;
    });

  /** 水素のエンジンの吸気弁が閉じた。着火の進みを 0 に戻し、直噴なら噴く（AD-39）。値が一瞬で変わるなら、その直前の点も知らせる。噴いた質量（kg）を返し、噴かなければ null */
  const closeIntake = (i: number): number | null => {
    const injection = isDirect && direction > 0 ? directInjection(engine.gas, engine.fuel, contentAt(now, i)) : null;
    if (injection !== null || valueAt(now, placeOf(i, PROGRESS)) > 0) tell();
    now[placeOf(i, PROGRESS)] = 0;
    if (injection === null) return null;
    const add = (kind: number, amount: number): void => void (now[placeOf(i, kind)] = valueAt(now, placeOf(i, kind)) + amount);
    for (const kind of [MASS, FUEL]) add(kind, injection.injected);
    for (const kind of [ENERGY, ENTHALPY]) add(kind, injection.enthalpy);
    return injection.injected;
  };

  const stepPair = createStepPair(rateOf(engine, controls, direction, burning, gathering), count);
  for (const stop of stopsFrom(engine, controls, valueAt(start, ANGLE), direction)) {
    /** この停留点に着くまでの間、吸気弁が開いているか */
    const isOpen = engine.chambers.map(({ intake }, i) => isHydrogen && isOpenToward(intake, localAngle(now, i), direction, period));
    if (now === start) {
      // 弁の開閉の角度ちょうどから、開く側へ動き出した。弁が開くできごとは無いので、ここで、前の吸気の印を消す（2cR-01）
      engine.chambers.forEach(({ intake }, i) => {
        if (isOpen[i] === true && !isOpenAt(intake, localAngle(now, i), period)) lit[i] = 'none';
      });
    }
    while (valueAt(now, ANGLE) !== stop.angle) {
      // 前の組の終わりを、そこでのできごとを済ませてから知らせる
      if (steps > 0) tell();
      steps += 2;
      if (steps > MAX_STEPS) return failed('step-limit');
      gather();
      const before = now;
      const reached = stepToward(stepPair, now, stop.angle, direction, Math.min(longest, pairLength(valueAt(now, OMEGA), burning, limits)), isHydrogen ? isCrossed : null);
      now = reached.moment;
      time += reached.time;
      elapsed += reached.time;
      longest = reached.longest;
      if (!isSound(now, count)) return failed('out-of-range');
      engine.chambers.forEach((_, i) => {
        const [burn, waited] = [burning[i] ?? null, waiting[i] ?? null];
        if (lit[i] === 'returning') returned[i] = (returned[i] ?? 0) + valueAt(now, placeOf(i, BACK)) - valueAt(before, placeOf(i, BACK));
        const aged = burn === null ? null : { age: burn.age + reached.time, duration: burn.duration };
        if (waited !== null) waiting[i] = { angle: waited.angle, age: waited.age + reached.time };
        const angle = localAngle(now, i);
        const progress = placeOf(i, PROGRESS);
        const isIgnited = valueAt(before, progress) < 1 && valueAt(now, progress) >= 1;
        if (isIgnited && isHydrogen) {
          // 吸気弁が開いている間に、熱い所で付いた。圧縮での火花は、この後も出る（8.3）
          now[progress] = 1;
          tell(); // 付く直前の点
          now[progress] = 0;
          happen({ kind: 'intake-ignition', hydrogen: volumeShareOf(engine.gas, engine.fuel, contentAt(now, i)) }, angle, i);
          burning[i] = { age: 0, duration: burnDuration(engine.fuel, Math.abs(valueAt(now, OMEGA))) };
          lit[i] = 'returning';
        } else if (isIgnited) {
          // 炎の燃え終わりと同時でも、ノッキングとする（7.3）
          happen(aged === null ? { kind: 'ignition', waited: Object.freeze(waiting[i] ?? null) } : { kind: 'knock', left: leftAfter(aged) }, angle, i);
          now[progress] = 1;
          fired[i] = true;
          burning[i] = { age: 0, duration: areDiesel(controls) ? burnDuration(engine.fuel, Math.abs(valueAt(now, OMEGA))) : RAPID_BURN };
          [references[i], waiting[i]] = [null, null];
        } else if (aged !== null) {
          const isOver = aged.age >= aged.duration;
          burning[i] = isOver ? null : aged;
          if (!isOver) return;
          references[i] = null;
          happen({ kind: 'burn-end' }, angle, i);
        }
      });
      // 燃え終わって、流れが吸い込みに戻ったら、この後に戻るガスは、火のためではない（AD-45）
      lit.forEach((each, i) => {
        if (each === 'returning' && burning[i] === null && isOpen[i] === true && pressureNow(i) <= AMBIENT.pressure) lit[i] = 'settled';
      });
      if (valueAt(now, OMEGA) === 0) break;
    }
    if (valueAt(now, ANGLE) !== stop.angle) break; // 停留点に着く前に、速さが 0 になった
    const omega = valueAt(now, OMEGA);
    for (const { kind, angle, cylinder } of stop.events) {
      if (kind !== 'spark-angle') {
        const injected = isHydrogen && kind === 'intake-close' ? closeIntake(cylinder) : null;
        happen({ kind }, angle, cylinder);
        if (injected !== null) happen({ kind: 'injection', injected }, angle, cylinder);
        if (kind === 'exhaust-open') waiting[cylinder] = null; // 排気弁が開くまでに、火が付かなかった
        if (isHydrogen && kind === 'intake-open') lit[cylinder] = 'none'; // 新しい吸気の始まり。進みは、閉じたときから 0 のまま
        if (angle !== period / 4) continue;
        // 次の圧縮で、また点火か噴射ができる（AD-15）
        fired[cylinder] = false;
        if (isHydrogen) continue; // 吸気弁がまだ開いていれば、熱い所での着火の進みは、続きから足す（2cA-05）
        now[placeOf(cylinder, PROGRESS)] = 0;
        [references[cylinder], waiting[cylinder]] = [null, null];
        continue;
      }
      if (fired[cylinder] === true || burning[cylinder] !== null) continue;
      const [mass, energy, fuel] = [valueAt(now, placeOf(cylinder, MASS)), valueAt(now, placeOf(cylinder, ENERGY)), valueAt(now, placeOf(cylinder, FUEL))];
      if (areDiesel(controls)) {
        const injected = controls.injection ? dieselInjection(engine.fuel, controls.amount, mass, fuel) : 0;
        if (injected === 0) continue; // 噴かなければ、済ませたことにもしない
        fired[cylinder] = true;
        now[placeOf(cylinder, FUEL)] = fuel + injected;
        waiting[cylinder] = { angle, age: 0 };
        happen({ kind: 'injection', injected }, angle, cylinder);
      } else if (controls.spark) {
        fired[cylinder] = true;
        burning[cylinder] = { age: 0, duration: burnDuration(engine.fuel, omega) };
        if (engine.ignitionDelay !== null && !isHydrogen) {
          const pressure = pressureOf(engine.gas, energy, engine.chambers[cylinder]!.shapeAt(angle).volume);
          references[cylinder] = referenceOf(engine.gas, pressure, temperatureOf(engine.gas, { mass, energy, fuel }));
        }
        happen({ kind: 'spark' }, angle, cylinder);
      }
    }
    if (stop.angle === period && omega > 0) cycleEnergy = kineticEnergy(engine, stop.angle, omega);
    const hit = hitAt(engine, foldAngle(stop.angle, period), omega);
    hasHit = hit !== null;
    if (hit !== null) happen({ kind: 'collision', valves: hit.valves }, stop.angle, 0);
    if (hasHit || omega === 0) break;
  }

  const next = stateNow();
  visit?.({ elapsed, state: next }, events.slice(told));
  if (next.omega === 0 && !hasHit) happen({ kind: !isStopped(engine, next) && direction * gasTorque(engine, next) < 0 ? 'reversed' : 'stopped' }, next.angle, null);
  return Object.freeze({ type: 'moved', next, events: Object.freeze(events), balance: balanceOf(engine, start, now), returned: Object.freeze(mapCylinders(engine.chambers, (_, i) => returned[i] ?? null)) });
}
