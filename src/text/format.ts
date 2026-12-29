// 数値の書き方。値は計算の結果（SI 単位と rpm）をそのまま受け取り、ここでは換算と、桁と、単位だけを決める（docs/architecture.md 5.9）。

const KELVIN_AT_ZERO = 273.15;

/** 図の軸に出す量の、単位と、SI 単位からの換算 */
export const UNITS = {
  torque: { unit: 'N·m', convert: (newtonMeters: number) => newtonMeters },
  pressure: { unit: 'MPa', convert: (pascals: number) => pascals / 1e6 },
  temperature: { unit: '℃', convert: (kelvins: number) => kelvins - KELVIN_AT_ZERO },
  speed: { unit: 'rpm', convert: (rpm: number) => rpm },
  volume: { unit: 'cm³', convert: (cubicMeters: number) => cubicMeters * 1e6 },
} as const;
export type Quantity = keyof typeof UNITS;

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
/** 桁を増やした角度。弁がピストンに当たった角度に使う（9.5） */
export const fineDegrees = (angle: number): string => `${fixed(angle, Number.isInteger(angle) ? 0 : 2)}°`;
export const speed = (rpm: number): string => `${fixed(rpm, 0)} rpm`;
/** 単位を付けない圧力。「0.59 から 1.20 MPa」のように、2 つ並べるときに使う */
export const barePressure = (pascals: number): string => fixed(UNITS.pressure.convert(pascals), 2);
export const pressure = (pascals: number): string => `${barePressure(pascals)} MPa`;
/** 桁を増やした圧力。吸気の間の、大気圧の近くの上がり下がりを書く（8.6） */
export const finePressure = (pascals: number): string => `${fixed(UNITS.pressure.convert(pascals), 3)} MPa`;
export const temperature = (kelvins: number): string => `${fixed(UNITS.temperature.convert(kelvins), 0)} ℃`;
export const volume = (cubicMeters: number): string => `${fixed(UNITS.volume.convert(cubicMeters), 1)} cm³`;
/** 排気量の、ふつうの書き方（DEF-17） */
export const displacement = (cubicMeters: number): string => `${fixed(UNITS.volume.convert(cubicMeters), 0)} cc`;
/** 弁の揚程と、すき間 */
export const millimeters = (meters: number): string => `${fixed(meters * 1e3, 2)} mm`;
/** ガスと燃料の質量 */
export const mass = (kilograms: number): string => `${fixed(kilograms * 1e6, 1)} mg`;
/** 1 秒あたりの質量。単位は、言葉の側で「1 秒に」を付ける */
export const grams = (kilograms: number): string => `${fixed(kilograms * 1e3, 2)} g`;
export const time = (seconds: number): string => `${fixed(seconds, 3)} s`;
/** 目盛りの数。桁は、目盛りの間隔 `step` に合わせる */
export const tick = (value: number, step: number): string => fixed(value, Math.max(0, -Math.floor(Math.log10(step) + 1e-9)));
/** 向きのあるトルク */
export const torque = (newtonMeters: number): string => `${signed(newtonMeters, 1)} N·m`;
/** 向きの無いトルク（負荷）。いらない小数は書かない */
export const load = (newtonMeters: number): string => `${fixed(newtonMeters, Number.isInteger(newtonMeters) ? 0 : 1)} N·m`;
/** 向きの無いトルク。大きさだけを比べるときに使う */
export const strength = (newtonMeters: number): string => `${fixed(newtonMeters, 1)} N·m`;
/** エネルギーの大きさ。小さい値は、桁を増やす */
export const energy = (joules: number): string => `${fixed(joules, joules < 3 ? 2 : 1)} J`;
/** ちょうど 0 のエネルギー。小さすぎて書けない値と区別する（2aR-06） */
export const NO_ENERGY = '0 J';
/** 書ける、いちばん小さいエネルギー（J） */
export const LEAST_ENERGY = 0.01;
/** ちょうど 0 の質量。小さすぎて書けない値と区別する（2cR-04） */
export const NO_MASS = '0 mg';
export const milliseconds = (seconds: number): string => `${fixed(seconds * 1000, 1)} ms`;
/** 着火の遅れ。10 ms より短ければ、桁を増やす */
export const ignitionDelay = (seconds: number): string => `${fixed(seconds * 1000, seconds < 0.009995 ? 2 : 1)} ms`;
/** 力の大きさ。大きい値は kN で書く */
export const force = (newtons: number): string => (newtons < 9999.5 ? `${fixed(newtons, 0)} N` : `${fixed(newtons / 1000, 1)} kN`);
/** 向きのある力 */
export const signedForce = (newtons: number): string => `${/[1-9]/.test(force(Math.abs(newtons))) ? (newtons > 0 ? '+' : '-') : ''}${force(Math.abs(newtons))}`;
/** 割合を % で書く */
export const percent = (share: number, n: number): string => `${fixed(share * 100, n)}%`;
/** 着火の進み。小数は切り捨てる。火が付いていないのに「100%」とは書かない（7.6） */
export const progress = (share: number): string => `${fixed(Math.floor(share * 100), 0)}%`;
