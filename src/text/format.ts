// 数値の書き方。値は計算の結果（SI 単位と rpm）をそのまま受け取り、ここでは換算と、桁と、単位だけを決める（docs/architecture.md 5.9）。

const KELVIN_AT_ZERO = 273.15;

/** 小数 n 桁。3 桁ごとに区切る。「-0.0」とは書かない。 */
export function fixed(value: number, n: number): string {
  const text = value.toLocaleString('en-US', { minimumFractionDigits: n, maximumFractionDigits: n });
  return /[1-9]/.test(text) ? text : text.replace('-', '');
}

/** 正の数に + を付ける。 */
export function signed(value: number, n: number): string {
  const text = fixed(value, n);
  return value > 0 && /[1-9]/.test(text) ? `+${text}` : text;
}

/** 角度。目盛りの上なら小数を書かない（375°、327.8°） */
export const degrees = (angle: number): string => `${fixed(angle, Number.isInteger(angle) ? 0 : 1)}°`;
export const speed = (rpm: number): string => `${fixed(rpm, 0)} rpm`;
export const pressure = (pascals: number): string => `${fixed(pascals / 1e6, 2)} MPa`;
export const temperature = (kelvins: number): string => `${fixed(kelvins - KELVIN_AT_ZERO, 0)} ℃`;
/** 向きのあるトルク */
export const torque = (newtonMeters: number): string => `${signed(newtonMeters, 1)} N·m`;
/** 向きの無いトルク（負荷）。いらない小数は書かない */
export const load = (newtonMeters: number): string => `${fixed(newtonMeters, Number.isInteger(newtonMeters) ? 0 : 1)} N·m`;
/** 割合を % で書く */
export const percent = (share: number, n: number): string => `${fixed(share * 100, n)}%`;
