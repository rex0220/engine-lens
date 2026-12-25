import { foldAngle, RADIANS_PER_SECOND_PER_RPM } from './units';

// ここの値は、桁と傾向を合わせた仮の値で、実機の測定値ではない（GEN-05、設計書 3.3）。

/** 大気圧（Pa）と、吸い込む混合気の温度（K） */
export const AMBIENT = Object.freeze({ pressure: 101325, temperature: 300 });
/** 運転中に始めるとき、燃え残りのガスの温度（K） */
export const RESIDUAL_TEMPERATURE = 800;

/** 作動ガスと壁の性質。比熱は、成分と温度によらず一定とする。 */
export interface GasProperties {
  /** 気体定数（J/(kg·K)） */
  readonly constant: number;
  /** 比熱比 */
  readonly gamma: number;
  /** 定容比熱（J/(kg·K)） */
  readonly heatAtVolume: number;
  /** 壁の温度（K）と、熱の伝わりやすさ（W/(m²·K)） */
  readonly wallTemperature: number;
  readonly wallTransfer: number;
}
const GAS_CONSTANT = 287;
const GAMMA = 1.35;
export const WORKING_GAS: GasProperties = Object.freeze({
  constant: GAS_CONSTANT,
  gamma: GAMMA,
  heatAtVolume: GAS_CONSTANT / (GAMMA - 1),
  wallTemperature: 420,
  wallTransfer: 300,
});

/** 燃料ごとの値。 */
export interface FuelProperties {
  /** 1 kg の発熱（J/kg）。比熱を一定にして温度が高く出るぶん、0.8 を掛けて抑えてある */
  readonly heat: number;
  /** 混合気に占める燃料の質量の割合 */
  readonly share: number;
  /** 燃える時間。基準の回転数で `angle` 度ぶんで、回転数の `power` 乗に比例して角度が延びる */
  readonly burn: { readonly angle: number; readonly rpm: number; readonly power: number; readonly minRpm: number };
}
export const GASOLINE: FuelProperties = Object.freeze({
  heat: 44e6 * 0.8,
  share: 1 / 15.7,
  burn: Object.freeze({ angle: 50, rpm: 3000, power: 0.26, minRpm: 50 }),
});

/** 点火した瞬間の速さ（rad/s）から、燃える時間（秒）を決める。 */
export function burnDuration({ burn }: FuelProperties, omega: number): number {
  const rpm = Math.max(burn.minRpm, omega / RADIANS_PER_SECOND_PER_RPM);
  return (burn.angle * (rpm / burn.rpm) ** burn.power) / (6 * rpm);
}

/** 弁の時期（度）と、いちばん広いときの有効な面積（m²）。 */
export interface Valve {
  readonly open: number;
  readonly close: number;
  readonly area: number;
}
/** その角度での、弁の有効な面積（m²）。開閉の間を sin² でつなぐ。 */
export function valveAreaAt({ open, close, area }: Valve, angle: number): number {
  const since = foldAngle(angle - open);
  const duration = close - open;
  return since < duration ? area * Math.sin((Math.PI * since) / duration) ** 2 : 0;
}
/** 弁と絞りが直列に並ぶときの、有効な面積。 */
export const inSeries = (a: number, b: number): number => (a > 0 && b > 0 ? (a * b) / Math.hypot(a, b) : 0);

/** 作動室のガス。 */
export interface Gas {
  /** 質量（kg）、内部エネルギー（J）、燃料の質量（kg） */
  readonly mass: number;
  readonly energy: number;
  readonly fuel: number;
}
export const pressureOf = ({ gamma }: GasProperties, energy: number, volume: number): number => ((gamma - 1) * energy) / volume;
export const temperatureOf = ({ heatAtVolume }: GasProperties, { mass, energy }: Gas): number => energy / (mass * heatAtVolume);

/** 圧力の差の割合がこれより小さい流れは、差に比例させる（AD-18） */
const GENTLE = 1e-3;
/** 流量の式のうち、圧力の比（低い側 ÷ 高い側）で決まる部分。 */
const flowFactor = (gamma: number, ratio: number): number =>
  Math.sqrt(((2 * gamma) / (gamma - 1)) * (ratio ** (2 / gamma) - ratio ** ((gamma + 1) / gamma)));

/** 圧力の高い側から低い側へ流れる量（kg/s）。音速に達したら頭打ちになる。 */
export function massFlow({ gamma, constant }: GasProperties, area: number, fromPressure: number, fromTemperature: number, toPressure: number): number {
  if (area <= 0 || fromPressure <= toPressure) return 0;
  const critical = (2 / (gamma + 1)) ** (gamma / (gamma - 1));
  const ratio = Math.max(toPressure / fromPressure, critical);
  const factor = ratio > 1 - GENTLE ? flowFactor(gamma, 1 - GENTLE) * ((1 - ratio) / GENTLE) : flowFactor(gamma, ratio);
  return ((area * fromPressure) / Math.sqrt(constant * fromTemperature)) * factor;
}

/** ガスを取り巻く条件。作動室の形は知らず、容積と面積だけを受け取る（AD-10）。 */
export interface Surroundings {
  readonly volume: number;
  /** 容積の変わる速さ（m³/s） */
  readonly volumeRate: number;
  readonly wallArea: number;
  /** 絞りを含めた吸気の面積と、排気の面積（m²） */
  readonly intakeArea: number;
  readonly exhaustArea: number;
  /** 燃えているときの、点火からの時間と燃える時間（秒） */
  readonly burn: { readonly age: number; readonly duration: number } | null;
}

/** ガスの変わる速さと、熱の内訳（W）。 */
export interface GasRates extends Gas {
  readonly enthalpy: number;
  readonly burnHeat: number;
  readonly wallHeat: number;
}

/** 点火しても、燃料がこれより薄ければ、燃えているとはしない。新しい混合気の濃さに対する割合 */
const THINNEST = 0.01;

/**
 * 実際に燃えているか（設計書 3.7）。点火したときの燃料の濃さを、残りの燃料から逆算して決める。
 * 燃える速さの式を積分すると、残りは exp(−5(t/D)³) 倍になる。
 */
export function isBurning(fuel: FuelProperties, gas: Gas, burn: Surroundings['burn']): boolean {
  if (burn === null) return false;
  const first = gas.fuel * Math.exp(5 * (burn.age / burn.duration) ** 3);
  return first >= THINNEST * fuel.share * gas.mass;
}

/** 設計書 3.3 の、ガスの質量・エネルギー・燃料の式。 */
export function gasRates(properties: GasProperties, fuel: FuelProperties, gas: Gas, around: Surroundings): GasRates {
  const { volume, volumeRate, wallArea, intakeArea, exhaustArea, burn } = around;
  const pressure = pressureOf(properties, gas.energy, volume);
  const temperature = temperatureOf(properties, gas);
  const heatAtPressure = properties.heatAtVolume + properties.constant;

  let mass = 0;
  let enthalpy = 0;
  let fuelRate = 0;
  const passThrough = (area: number, freshFuelShare: number): void => {
    if (pressure < AMBIENT.pressure) {
      const flow = massFlow(properties, area, AMBIENT.pressure, AMBIENT.temperature, pressure);
      mass += flow;
      enthalpy += flow * heatAtPressure * AMBIENT.temperature;
      fuelRate += flow * freshFuelShare;
    } else {
      const flow = massFlow(properties, area, pressure, temperature, AMBIENT.pressure);
      mass -= flow;
      enthalpy -= flow * heatAtPressure * temperature;
      fuelRate -= (flow * gas.fuel) / gas.mass;
    }
  };
  passThrough(intakeArea, fuel.share);
  passThrough(exhaustArea, 0); // 排気の側から戻るのは、燃料の無いガス

  // 燃えた燃料の速さは「残りの燃料 × 時間の関数」（AD-05・AD-06）
  const burned = burn === null ? 0 : (gas.fuel * 15 * (burn.age / burn.duration) ** 2) / burn.duration;
  const burnHeat = burned * fuel.heat;
  const wallHeat = properties.wallTransfer * wallArea * (temperature - properties.wallTemperature);
  return {
    mass,
    fuel: fuelRate - burned,
    energy: enthalpy + burnHeat - wallHeat - pressure * volumeRate,
    enthalpy,
    burnHeat,
    wallHeat,
  };
}
