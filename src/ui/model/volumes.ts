import type { Engine } from '../../engine';

// 容積の数（docs/architecture.md 11.5・11.6）。どの気筒も、どの部屋も同じなので、1 番か A 室から求める。

/** m³ */
export interface Volumes {
  /** いちばん小さいとき。ピストンの燃焼室 */
  readonly least: number;
  /** 1 気筒の排気量。ロータリーは、1 室の増減 */
  readonly one: number;
  /** 出力軸の 2 回転に吸う量。ピストンは、合計の排気量と同じ。ロータリーは、部屋の数を掛けず、2 室ぶん（DEF-17、3bB-01） */
  readonly turns: number;
}
export function volumesOf({ chambers, period, rotor }: Engine): Volumes {
  const [least, most] = [0, period / 4].map((angle) => chambers[0].shapeAt(angle).volume) as [number, number];
  const one = most - least;
  return { least, one, turns: (rotor === null ? chambers.length : 2) * one };
}
