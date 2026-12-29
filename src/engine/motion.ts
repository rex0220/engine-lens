import { cylinderAngle } from './cylinders';
import type { Chamber, Engine } from './definition/compile';
import { areDiesel } from './definition/ranges';
import type { Controls } from './definition/types';
import { AMBIENT, gasRates, inSeries, pressureOf, propertiesOf, temperatureOf, valveAreaAt } from './gas';
import { endGasTemperature, type Gathering } from './ignition';
import { RADIANS_PER_DEGREE } from './units';

/**
 * 1 区間の計算の途中の値（AD-25）。どれも、時間で足し上げていく数。
 * エンジン全体の 3 つの後に、気筒ごとの 10 個が、1 番から順に続く。場所は、下の定数と `placeOf()` で決める。
 */
export type Moment = Float64Array;

/** クランクの角度（度）。1 サイクルの中の角度で、終わりは、1 サイクルの長さ（`engine.period`）のこともある */
export const ANGLE = 0;
export const OMEGA = 1;
/** 摩擦と負荷に使った仕事。仕事と熱は、区間の初めからの合計（J）で、収支（PHY-07）に使う */
export const RESISTANCE_WORK = 2;
const SHARED = 3;

export const MASS = 0;
export const ENERGY = 1;
export const FUEL = 2;
export const GAS_WORK = 3;
export const BURN_HEAT = 4;
export const WALL_HEAT = 5;
export const ENTHALPY = 6;
/** 着火の進み（PHY-11）。自然着火を計算しなければ、0 のまま */
export const PROGRESS = 7;
/** 燃えた後のガスの質量（PHY-14）。水素だけ。ほかの燃料では 0 のまま */
export const BURNED = 8;
/** 吸気弁を通って、吸気側へ戻ったガスの合計（kg）。区間の初めから数える（PHY-15） */
export const BACK = 9;
const EACH = 10;

/** 気筒ごとの値の場所。`kind` は、`MASS` から `BACK` まで。 */
export const placeOf = (cylinder: number, kind: number): number => SHARED + cylinder * EACH + kind;
export const createMoment = (cylinders: number): Moment => new Float64Array(placeOf(cylinders, 0));
export const valueAt = (moment: Moment, place: number): number => moment[place] as number;

export interface Burning {
  readonly age: number;
  readonly duration: number;
}

/** 進む向き。正転が 1、逆転が -1 */
export type Direction = 1 | -1;

/** 値の変わる速さを、時間 `after`（刻みの初めから）と値から求めて、`out` に書く関数。 */
export type RateOf = (moment: Moment, after: number, out: Moment) => void;

/**
 * 設計書 3.3・6.3 の式。抵抗の向きは、区間の初めに決めた進む向きのまま変えない。
 * 途中の評価点で速さの符号が変わっても、式がなめらかにつながり、収支が合う。
 *
 * `burning` は、気筒ごとの燃焼。`gathering` は、着火の進みを足し上げている気筒だけに入れる。呼ばれるたびに読むので、刻みの組の間に入れ替えてよい。
 * 足し算は 1 番の気筒から順に、慣性ははずみ車から、トルクは 0 から始める。1 気筒なら v1.0.0 と同じ順になる（AD-25）。
 */
export function rateOf(engine: Engine, controls: Controls, direction: Direction, burning: readonly (Burning | null)[], gathering: readonly (Gathering | null)[] = []): RateOf {
  const { period, inertia, friction, frictionPerSpeed, gas, fuel, ignitionDelay, chambers } = engine;
  const throttle = areDiesel(controls) ? 1 : controls.throttle;
  const isMixed = fuel.composition !== null;
  return (moment, after, out) => {
    const angle = valueAt(moment, ANGLE);
    const omega = valueAt(moment, OMEGA);
    let torque = 0;
    let inertiaHalfSlope = 0;
    let wholeInertia = inertia;
    for (let i = 0; i < chambers.length; i += 1) {
      const chamber = chambers[i] as Chamber;
      const at = placeOf(i, 0);
      const local = cylinderAngle(angle, chamber.delay, period);
      const shape = chamber.shapeAt(local);
      const burn = burning[i] ?? null;
      const energy = valueAt(moment, at + ENERGY);
      const content = { mass: valueAt(moment, at + MASS), energy, fuel: valueAt(moment, at + FUEL), hydrogen: isMixed ? { burned: valueAt(moment, at + BURNED) } : null };
      const intake = valveAreaAt(chamber.intake, local, period);
      const rates = gasRates(gas, fuel, content, {
        volume: shape.volume,
        volumeRate: shape.volumeSlope * omega,
        wallArea: shape.wallArea,
        intakeArea: chamber.throttleArea === null ? intake : inSeries(intake, chamber.throttleArea * throttle),
        exhaustArea: valveAreaAt(chamber.exhaust, local, period),
        burn: burn === null ? null : { age: burn.age + after, duration: burn.duration },
      });
      const pressure = pressureOf(gas, energy, shape.volume);
      const gasTorque = (pressure - AMBIENT.pressure) * shape.volumeSlope;
      torque += gasTorque;
      inertiaHalfSlope += shape.inertiaHalfSlope;
      wholeInertia += shape.inertia;
      out[at + MASS] = rates.mass;
      out[at + ENERGY] = rates.energy;
      out[at + FUEL] = rates.fuel;
      out[at + GAS_WORK] = gasTorque * omega;
      out[at + BURN_HEAT] = rates.burnHeat;
      out[at + WALL_HEAT] = rates.wallHeat;
      out[at + ENTHALPY] = rates.enthalpy;
      out[at + BURNED] = rates.burned;
      out[at + BACK] = rates.back;
      const gathered = gathering[i] ?? null;
      out[at + PROGRESS] =
        gathered === null || ignitionDelay === null ? 0 : 1 / ignitionDelay(pressure, gathered.reference === null ? temperatureOf(propertiesOf(gas, fuel, content), content) : endGasTemperature(gas, gathered.reference, pressure));
    }
    const forward = direction * omega;
    const resistance = friction + controls.load + frictionPerSpeed * forward;
    out[ANGLE] = omega / RADIANS_PER_DEGREE;
    out[OMEGA] = (torque - direction * resistance - inertiaHalfSlope * omega * omega) / wholeInertia;
    out[RESISTANCE_WORK] = resistance * forward;
  };
}

/** 刻みの途中の、4 つの変わる速さ（`a`〜`d`）と、それを求める値（`tried`）を書く場所。 */
export interface Slopes {
  readonly a: Moment;
  readonly b: Moment;
  readonly c: Moment;
  readonly d: Moment;
  readonly tried: Moment;
}
export function createSlopes(size: number): Slopes {
  const room = (): Moment => new Float64Array(size);
  return { a: room(), b: room(), c: room(), d: room(), tried: room() };
}

function move(from: Moment, rate: Moment, h: number, out: Moment): void {
  for (let i = 0; i < out.length; i += 1) out[i] = valueAt(from, i) + valueAt(rate, i) * h;
}

/**
 * 4 次のルンゲ・クッタ法で、時間 h だけ進めた値を `next` に書く（AD-01）。
 * `slopes.a` には、初めの値での変わる速さを入れておく。`began` は、この刻みの始まる時間。
 */
export function rungeKutta(rate: RateOf, from: Moment, h: number, began: number, { a, b, c, d, tried }: Slopes, next: Moment): void {
  move(from, a, h / 2, tried);
  rate(tried, began + h / 2, b);
  move(from, b, h / 2, tried);
  rate(tried, began + h / 2, c);
  move(from, c, h, tried);
  rate(tried, began + h, d);
  for (let i = 0; i < next.length; i += 1) {
    const mean = (valueAt(a, i) + 2 * valueAt(b, i) + 2 * valueAt(c, i) + valueAt(d, i)) / 6;
    next[i] = valueAt(from, i) + mean * h;
  }
}

/** 1 組の刻みに許す誤差。比べる大きさに対する割合（AD-17） */
const TOLERANCE = 1e-10;

/** 1 組の刻みで進めた値と、その長さを使ってよいかを決める値。 */
export interface Pair {
  /** 毎回、新しい場所に書く */
  readonly next: Moment;
  readonly calm: boolean;
  /** 誤差の見積もりの、許す誤差に対する比。1 以下なら使ってよい */
  readonly error: number;
}
export type StepPair = (from: Moment, h: number) => Pair;

/**
 * 半分ずつ 2 回の刻みで、時間 h だけ進める計算を作る（設計書 3.5 の 4）。途中の値の場所を使い回すので、1 区間に 1 つ作る。
 *
 * `calm` は、その間に、速さがいまの半分を超えて変わらないか、加速度が初めの半分を超えて変わらないこと。
 * 前者なら速さは 0 にならず、後者なら速さは一方へ変わり続けるので、
 * 途中で止まったかどうかが、終わりの速さの符号だけで分かる（AD-16）。
 *
 * `error` は、速さと、気筒ごとの質量・ガスのエネルギー・着火の進みの誤差の見積もりのうち、いちばん大きいもの（AD-17）。水素の成分は、見なくても同じ細かさになる（付録 F.4）。
 * 1 回の刻みで進めた値と比べる。4 次の方法では、刻みを半分にすると誤差が 16 分の 1 になるので、差の 15 分の 1 が残りの誤差になる。
 */
export function createStepPair(rate: RateOf, cylinders: number): StepPair {
  const whole = createMoment(cylinders);
  const middle = createMoment(cylinders);
  /** 初めの値からの 2 回と、真ん中の値からの 1 回。`a` のほかは、同じ場所を使う */
  const early = createSlopes(whole.length);
  const late: Slopes = { ...early, a: createMoment(cylinders) };

  return (from, h) => {
    const next = createMoment(cylinders);
    rate(from, 0, early.a);
    const first = valueAt(early.a, OMEGA);
    let largest = 0;
    let change = 0;
    const watch = ({ a, b, c, d }: Slopes): void => {
      for (const slope of [a, b, c, d]) {
        const acceleration = valueAt(slope, OMEGA);
        largest = Math.max(largest, Math.abs(acceleration));
        change = Math.max(change, Math.abs(acceleration - first));
      }
    };
    rungeKutta(rate, from, h, 0, early, whole);
    watch(early);
    rungeKutta(rate, from, h / 2, 0, early, middle);
    watch(early);
    rate(middle, h / 2, late.a);
    rungeKutta(rate, middle, h / 2, h / 2, late, next);
    watch(late);
    const calm = h * largest <= Math.abs(valueAt(from, OMEGA)) / 2 || change <= Math.abs(first) / 2;

    const errorOf = (place: number, scale: number): number => Math.abs(valueAt(next, place) - valueAt(whole, place)) / 15 / (TOLERANCE * scale);
    let error = errorOf(OMEGA, Math.max(Math.abs(valueAt(from, OMEGA)), Math.abs(valueAt(next, OMEGA))));
    for (let i = 0; i < cylinders; i += 1) {
      for (const place of [placeOf(i, MASS), placeOf(i, ENERGY)]) error = Math.max(error, errorOf(place, valueAt(from, place)));
      error = Math.max(error, errorOf(placeOf(i, PROGRESS), 1));
    }
    return { next, calm, error };
  };
}
