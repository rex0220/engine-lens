import { foldAngle, snapAngle } from './units';

/** 気筒の数だけの並び。1 番から順で、1 つは必ずある（DEF-09）。番号は 0 から数える */
export type PerCylinder<T> = readonly [T, ...T[]];

export const mapCylinders = <T, U>(list: PerCylinder<T>, make: (item: T, cylinder: number) => U): PerCylinder<U> => list.map(make) as [U, ...U[]];

/** 行程の境目（180・360・540・720° と、270・540・810・1,080°）に掛けると、1 つ手前の数になる。それより多く戻すと、角度が逆に進む所ができる（2aS-01） */
const JUST_BEFORE = 1 - Number.EPSILON / 2;

/**
 * クランクの角度から、気筒の角度（度）を求める（AD-26）。`delay` は、1 番の気筒からの遅れ。`period` は、1 サイクルの長さ（AD-52）。
 *
 * 遅れが 0 なら、角度に何も足し引きしない。1 サイクルの終わりの角度も、逆向きに 0° へ着く刻みの途中で出る、ごく小さい負の角度も直さない。
 * 直すと、ピストンの式の丸めが変わり、最後の桁が v1.0.0 と違うことがある（付録 D.1）。
 * 行程の境目のごく手前では、`period` を足すと、丸めで境目ちょうどになる。まだ着いていないので、1 つ手前の数にする（2aR-01・2aC-03）。
 * 遅れより大きい角度からの引き算には、丸めが出ない。
 */
export function cylinderAngle(angle: number, delay: number, period: number): number {
  if (delay === 0) return angle;
  if (angle >= delay) return angle - delay;
  const local = angle - delay + period;
  // 境目に当たるクランクの角度は、整数どうしの足し算と引き算なので、ちょうど求まる
  return local % (period / 4) === 0 && angle < local + delay - period ? local * JUST_BEFORE : local;
}
/** 気筒の角度から、クランクの角度（度。0 以上 `period` 未満）を求める。できごとの角度の格子（AD-14）に乗せる。 */
export const crankAngle = (angle: number, delay: number, period: number): number => (delay === 0 ? foldAngle(angle, period) : snapAngle(foldAngle(angle + delay, period)));
