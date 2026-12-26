import { CYCLE, foldAngle, snapAngle } from './units';

/** 気筒の数だけの並び。1 番から順で、1 つは必ずある（DEF-09）。番号は 0 から数える */
export type PerCylinder<T> = readonly [T, ...T[]];

export const mapCylinders = <T, U>(list: PerCylinder<T>, make: (item: T, cylinder: number) => U): PerCylinder<U> => list.map(make) as [U, ...U[]];

/** 720 より小さい、いちばん大きい数 */
const BEFORE_CYCLE = 719.9999999999999;

/**
 * クランクの角度から、気筒の角度（度）を求める（AD-26）。`delay` は、1 番の気筒からの遅れ。
 *
 * 遅れが 0 なら、角度に何も足し引きしない。720 も、逆向きに 0° へ着く刻みの途中で出る、ごく小さい負の角度も直さない。
 * 直すと、ピストンの式の丸めが変わり、最後の桁が v1.0.0 と違うことがある（付録 D.1）。
 * 遅れのごく手前では、720 を足すと丸めで 720 ちょうどになる。まだ着いていないので、720 より小さい数にする（2aR-01）。
 */
export function cylinderAngle(angle: number, delay: number): number {
  if (delay === 0) return angle;
  return angle < delay ? Math.min(angle - delay + CYCLE, BEFORE_CYCLE) : angle - delay;
}
/** 気筒の角度から、クランクの角度（度。0 以上 720 未満）を求める。できごとの角度の格子（AD-14）に乗せる。 */
export const crankAngle = (angle: number, delay: number): number => (delay === 0 ? foldAngle(angle) : snapAngle(foldAngle(angle + delay)));
