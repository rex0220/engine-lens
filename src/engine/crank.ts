import { RADIANS_PER_DEGREE } from './units';

/** ピストンの位置。角度はラジアンで微分する。 */
export interface Piston {
  /** 上死点からの距離（m） */
  readonly travel: number;
  /** 角度での 1 階微分（m/rad） */
  readonly slope: number;
  /** 角度での 2 階微分（m/rad²） */
  readonly curve: number;
}

/** クランクの半径とコンロッドの長さ（m）から、ピストンの位置を求める。角度は度で、0 が上死点。 */
export function pistonAt(radius: number, rod: number, angle: number): Piston {
  const theta = angle * RADIANS_PER_DEGREE;
  const sin = Math.sin(theta);
  const cos = Math.cos(theta);
  /** コンロッドを、シリンダーの向きに測った長さ */
  const upright = Math.sqrt(rod * rod - radius * radius * sin * sin);
  return {
    travel: radius + rod - radius * cos - upright,
    slope: radius * sin + (radius * radius * sin * cos) / upright,
    curve: radius * cos + radius * radius * ((cos * cos - sin * sin) / upright + (radius * radius * sin * sin * cos * cos) / upright ** 3),
  };
}
