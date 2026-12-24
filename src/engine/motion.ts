import type { Engine } from './definition/compile';
import type { Controls } from './definition/types';
import { AMBIENT, gasRates, inSeries, pressureOf, valveAreaAt } from './gas';
import { RADIANS_PER_DEGREE } from './units';

/** 1 区間の計算の途中の値。どれも、時間で足し上げていく数。 */
export interface Moment {
  /** 度。1 サイクルの中の角度で、終わりは 720 のこともある */
  readonly angle: number;
  readonly omega: number;
  readonly mass: number;
  readonly energy: number;
  readonly fuel: number;
  /** ここから下は、区間の初めからの合計（J）。収支（PHY-07）に使う */
  readonly gasWork: number;
  readonly resistanceWork: number;
  readonly burnHeat: number;
  readonly wallHeat: number;
  readonly enthalpy: number;
}

export interface Burning {
  readonly age: number;
  readonly duration: number;
}

/** 進む向き。正転が 1、逆転が -1 */
export type Direction = 1 | -1;

/** 値の変わる速さを、時間 `after`（刻みの初めから）と値から求める関数。 */
export type RateOf = (moment: Moment, after: number) => Moment;

/**
 * 設計書 3.3 の式。抵抗の向きは、区間の初めに決めた進む向きのまま変えない。
 * 途中の評価点で速さの符号が変わっても、式がなめらかにつながり、収支が合う。
 */
export function rateOf(engine: Engine, controls: Controls, direction: Direction, burning: Burning | null): RateOf {
  const { inertia, friction, frictionPerSpeed, gas, fuel, chambers: [chamber] } = engine;
  const throttleArea = chamber.throttleArea * controls.throttle;
  return (moment, after) => {
    const { angle, omega, energy } = moment;
    const shape = chamber.shapeAt(angle);
    const rates = gasRates(gas, fuel, moment, {
      volume: shape.volume,
      volumeRate: shape.volumeSlope * omega,
      wallArea: shape.wallArea,
      intakeArea: inSeries(valveAreaAt(chamber.intake, angle), throttleArea),
      exhaustArea: valveAreaAt(chamber.exhaust, angle),
      burn: burning === null ? null : { age: burning.age + after, duration: burning.duration },
    });
    const gasTorque = (pressureOf(gas, energy, shape.volume) - AMBIENT.pressure) * shape.volumeSlope;
    const forward = direction * omega;
    const resistance = friction + controls.load + frictionPerSpeed * forward;
    return {
      angle: omega / RADIANS_PER_DEGREE,
      omega: (gasTorque - direction * resistance - shape.inertiaHalfSlope * omega * omega) / (inertia + shape.inertia),
      mass: rates.mass,
      energy: rates.energy,
      fuel: rates.fuel,
      gasWork: gasTorque * omega,
      resistanceWork: resistance * forward,
      burnHeat: rates.burnHeat,
      wallHeat: rates.wallHeat,
      enthalpy: rates.enthalpy,
    };
  };
}

const moved = (from: Moment, rate: Moment, h: number): Moment => ({
  angle: from.angle + rate.angle * h,
  omega: from.omega + rate.omega * h,
  mass: from.mass + rate.mass * h,
  energy: from.energy + rate.energy * h,
  fuel: from.fuel + rate.fuel * h,
  gasWork: from.gasWork + rate.gasWork * h,
  resistanceWork: from.resistanceWork + rate.resistanceWork * h,
  burnHeat: from.burnHeat + rate.burnHeat * h,
  wallHeat: from.wallHeat + rate.wallHeat * h,
  enthalpy: from.enthalpy + rate.enthalpy * h,
});

/**
 * 4 次のルンゲ・クッタ法で、時間 h だけ進める（AD-01）。
 *
 * `calm` は、その間に、速さがいまの半分を超えて変わらないか、加速度が初めの半分を超えて変わらないこと。
 * 前者なら速さは 0 にならず、後者なら速さは一方へ変わり続けるので、
 * 途中で止まったかどうかが、終わりの速さの符号だけで分かる（AD-16）。
 */
export function rungeKutta(rate: RateOf, from: Moment, h: number): { readonly next: Moment; readonly calm: boolean } {
  const a = rate(from, 0);
  const b = rate(moved(from, a, h / 2), h / 2);
  const c = rate(moved(from, b, h / 2), h / 2);
  const d = rate(moved(from, c, h), h);
  const mean = (key: keyof Moment): number => (a[key] + 2 * b[key] + 2 * c[key] + d[key]) / 6;
  const next = moved(
    from,
    {
      angle: mean('angle'),
      omega: mean('omega'),
      mass: mean('mass'),
      energy: mean('energy'),
      fuel: mean('fuel'),
      gasWork: mean('gasWork'),
      resistanceWork: mean('resistanceWork'),
      burnHeat: mean('burnHeat'),
      wallHeat: mean('wallHeat'),
      enthalpy: mean('enthalpy'),
    },
    h,
  );
  const largest = Math.max(Math.abs(a.omega), Math.abs(b.omega), Math.abs(c.omega), Math.abs(d.omega));
  const change = Math.max(Math.abs(b.omega - a.omega), Math.abs(c.omega - a.omega), Math.abs(d.omega - a.omega));
  return { next, calm: h * largest <= Math.abs(from.omega) / 2 || change <= Math.abs(a.omega) / 2 };
}
