/** ピストンのエンジンの、1 サイクルの長さ（度）。4 ストロークなので、クランク 2 回転。ピストンだけの所のほかでは、`engine.period` を使う（AD-52） */
export const CYCLE = 720;
/** 角度の単位の換算。角度は度で持ち、微分はラジアンで取る（ENG-06） */
export const RADIANS_PER_DEGREE = Math.PI / 180;
/** 1 rpm は何 rad/s か */
export const RADIANS_PER_SECOND_PER_RPM = Math.PI / 30;
/** 0 ℃ は何 K か */
export const ZERO_CELSIUS = 273.15;

/** 0 以上 `period`（1 サイクルの長さ）未満に直す。初めから範囲の中にある角度は、最後の桁まで変えない（設計書 付録 B.2）。 */
export function foldAngle(angle: number, period: number): number {
  const rest = angle % period;
  const folded = rest < 0 ? rest + period : rest;
  return folded === period ? 0 : folded + 0;
}

/** できごとの角度の格子。1e-6° の倍数に丸める（AD-14）。 */
export const snapAngle = (angle: number): number => Math.round(angle * 1e6) / 1e6 + 0;
