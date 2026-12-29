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
  /** 吸い込むガスに占める、燃料の質量の割合。軽油は後から噴くので 0 */
  readonly share: number;
  /** 作動室のガスに占める、燃料の質量の割合の上限。吸い込む燃料なら `share`、軽油なら、噴く量の 100%（設計書 7.3） */
  readonly limit: number;
  /** 燃料が `limit` のこの割合より薄ければ、燃えるものが無いとみなす */
  readonly thinnest: number;
  /** 燃える時間。基準の回転数で `angle` 度ぶんで、回転数の `power` 乗に比例して角度が延びる */
  readonly burn: { readonly angle: number; readonly rpm: number; readonly power: number; readonly minRpm: number };
  /** ガスの成分で気体定数を変えるときの値。水素だけ。null なら、成分によらず同じ気体定数を使う（AD-38、SHR-05） */
  readonly composition: Composition | null;
}
/** 作動室のガスを、空気・燃料・燃えた後のガスの 3 つに分けるときの値（PHY-14）。 */
export interface Composition {
  /** 燃料と、燃えた後のガスの気体定数（J/(kg·K)） */
  readonly fuelConstant: number;
  readonly burnedConstant: number;
  /** 燃料 1 kg を燃やし切る空気（kg） */
  readonly air: number;
  /** 吸気弁の外と、排気弁の外にあるガスの性質 */
  readonly intake: GasProperties;
  readonly exhaust: GasProperties;
}
const BURN: FuelProperties['burn'] = Object.freeze({ angle: 50, rpm: 3000, power: 0.26, minRpm: 50 });
const MIXTURE = 1 / 15.7;
const THINNEST = 0.01;
/** 着火の進みを計算する燃料の、薄さの境目。燃え始めの濃さは残りから逆算するので、ちょうど 1% だと、丸めで、燃えている途中に答えが変わる。そうならないよう、わずかに下げる（設計書 7.3） */
const THINNEST_LOWERED = THINNEST * (1 - 1e-9);
/** 公開済みの実験のガソリン。薄さの境目は、v1.1.0 から変えない（SHR-05） */
export const GASOLINE: FuelProperties = Object.freeze({ heat: 44e6 * 0.8, share: MIXTURE, limit: MIXTURE, thinnest: THINNEST, burn: BURN, composition: null });
/** オクタン価のあるガソリン。違うのは、薄さの境目だけ（2bS-01） */
export const GASOLINE_WITH_OCTANE: FuelProperties = Object.freeze({ ...GASOLINE, thinnest: THINNEST_LOWERED });
/** 軽油。1 kg を燃やし切るのに、空気が 14.5 kg 要る。いちばん多く噴いても、その 1.4 倍の空気を残す。燃え方はガソリンと同じにする（AD-34） */
export const DIESEL_OIL: FuelProperties = Object.freeze({ heat: 42.5e6 * 0.8, share: 0, limit: 1 / (14.5 * 1.4), thinnest: THINNEST_LOWERED, burn: BURN, composition: null });

/** 気体定数だけを替えた性質。比熱比は、どの成分でも同じとする */
const withConstant = (properties: GasProperties, constant: number): GasProperties => ({ ...properties, constant, heatAtVolume: constant / (properties.gamma - 1) });
/** 水素 1 kg を燃やし切る空気（kg） */
const AIR_PER_HYDROGEN = 34.3;
/** 理論混合気に占める、水素の質量の割合 */
const HYDROGEN_MIXTURE = 1 / (1 + AIR_PER_HYDROGEN);
/** 水素の気体定数と、理論混合気が燃えた後のガス（水蒸気と窒素）の気体定数（J/(kg·K)）（設計書 付録 F.1） */
const [HYDROGEN_CONSTANT, BURNED_CONSTANT] = [4124, 337];
/** 水素。`share` は、吸い込むガスに占める水素の質量の割合 */
const hydrogen = (share: number): FuelProperties =>
  Object.freeze({
    heat: 120e6 * 0.8,
    share,
    limit: HYDROGEN_MIXTURE,
    thinnest: THINNEST_LOWERED,
    burn: Object.freeze({ ...BURN, angle: 20 }),
    composition: Object.freeze({
      fuelConstant: HYDROGEN_CONSTANT,
      burnedConstant: BURNED_CONSTANT,
      air: AIR_PER_HYDROGEN,
      intake: Object.freeze(withConstant(WORKING_GAS, GAS_CONSTANT + (HYDROGEN_CONSTANT - GAS_CONSTANT) * share)),
      exhaust: Object.freeze(withConstant(WORKING_GAS, BURNED_CONSTANT)),
    }),
  });
/** 吸気管に噴く水素。理論混合気を吸う（AD-39） */
export const HYDROGEN_PORT = hydrogen(HYDROGEN_MIXTURE);
/** 作動室に噴く水素。吸うのは空気だけ（AD-39） */
export const HYDROGEN_DIRECT = hydrogen(0);

/** 燃え始めた瞬間の速さ（rad/s。0 以上）から、燃える時間（秒）を決める。 */
export function burnDuration({ burn }: FuelProperties, omega: number): number {
  const rpm = Math.max(burn.minRpm, omega / RADIANS_PER_SECOND_PER_RPM);
  return (burn.angle * (rpm / burn.rpm) ** burn.power) / (6 * rpm);
}

/** 弁の時期（度）と、いちばん広いときの有効な面積（m²）。ロータリーのポートも同じ形にする。 */
export interface Valve {
  readonly open: number;
  readonly close: number;
  readonly area: number;
  /** ロータリーの排気口を、ローターの頂点が通り過ぎる間の角度（度）。その間、一定の割合で開き切る（AD-55）。弁と吸気口は null */
  readonly crossing: number | null;
}
/** その角度での、弁の開き。0〜1。開閉の間を sin² でつなぐ。通り道の面積も揚程も、これに比例する（AD-47） */
export function openingAt({ open, close, crossing }: Valve, angle: number, period: number): number {
  const since = foldAngle(angle - open, period);
  const duration = close - open;
  if (!(since < duration)) return 0;
  return crossing === null ? Math.sin((Math.PI * since) / duration) ** 2 : Math.min(1, since / crossing, (duration - since) / crossing);
}
/** その角度での、弁の有効な面積（m²）。 */
export const valveAreaAt = (valve: Valve, angle: number, period: number): number => valve.area * openingAt(valve, angle, period);
/** 弁と絞りが直列に並ぶときの、有効な面積。 */
export const inSeries = (a: number, b: number): number => (a > 0 && b > 0 ? (a * b) / Math.hypot(a, b) : 0);

/** 作動室のガス。 */
export interface Gas {
  /** 質量（kg）、内部エネルギー（J）、燃料の質量（kg） */
  readonly mass: number;
  readonly energy: number;
  readonly fuel: number;
  /** 燃えた後のガスの質量（kg）。成分を分ける燃料だけ。残りは空気とする */
  readonly hydrogen?: { readonly burned: number } | null;
}
export const pressureOf = ({ gamma }: GasProperties, energy: number, volume: number): number => ((gamma - 1) * energy) / volume;
export const temperatureOf = ({ heatAtVolume }: GasProperties, { mass, energy }: Gas): number => energy / (mass * heatAtVolume);

const burnedOf = ({ hydrogen }: Pick<Gas, 'hydrogen'>): number => hydrogen?.burned ?? 0;
/** 作動室のガスの性質。成分を分ける燃料だけ、いまの成分から気体定数を求める（AD-38）。ほかは `properties` をそのまま返す。 */
export function propertiesOf(properties: GasProperties, { composition }: FuelProperties, gas: Pick<Gas, 'mass' | 'fuel' | 'hydrogen'>): GasProperties {
  if (composition === null) return properties;
  const { constant } = properties;
  return withConstant(properties, constant + ((composition.fuelConstant - constant) * gas.fuel + (composition.burnedConstant - constant) * burnedOf(gas)) / gas.mass);
}
/** 空気の質量（kg）。燃料と、燃えた後のガスを除いた残り。丸めで負になったら 0 とする */
export const airOf = (gas: Gas): number => Math.max(0, gas.mass - gas.fuel - burnedOf(gas));
/** 燃料が、作動室のガスの体積に占める割合（PHY-14） */
export const volumeShareOf = (properties: GasProperties, fuel: FuelProperties, gas: Gas): number =>
  ((fuel.composition?.fuelConstant ?? properties.constant) * gas.fuel) / (gas.mass * propertiesOf(properties, fuel, gas).constant);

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
  /** 燃えているときの、燃え始めからの時間と燃える時間（秒） */
  readonly burn: { readonly age: number; readonly duration: number } | null;
}

/** ガスの変わる速さと、熱の内訳（W）。 */
export interface GasRates {
  readonly mass: number;
  readonly energy: number;
  readonly fuel: number;
  /** 燃えた後のガスの、増える速さ（kg/s）。成分を分けない燃料では 0 */
  readonly burned: number;
  /** 吸気弁を通って、吸気側へ出ていく量（kg/s）。0 以上 */
  readonly back: number;
  readonly enthalpy: number;
  readonly burnHeat: number;
  readonly wallHeat: number;
}

/** 燃えるだけの燃料があるか */
export const hasFuel = ({ limit, thinnest }: FuelProperties, { fuel, mass }: Pick<Gas, 'fuel' | 'mass'>): boolean => fuel >= thinnest * limit * mass;

/** 燃えずに残っている割合。燃える速さの式（下の `gasRates()`）を積分したもの */
export const leftAfter = ({ age, duration }: NonNullable<Surroundings['burn']>): number => Math.exp(-5 * Math.min(age / duration, 1) ** 3);
/** 点火しただけでなく、実際に燃えているか（設計書 3.7）。燃え始めたときの燃料の濃さを、残りの燃料から逆算して決める。 */
export function isBurning(fuel: FuelProperties, gas: Gas, burn: Surroundings['burn']): boolean {
  if (burn === null) return false;
  return hasFuel(fuel, { fuel: gas.fuel * Math.exp(5 * (burn.age / burn.duration) ** 3), mass: gas.mass });
}

/** 設計書 3.3 の、ガスの質量・エネルギー・燃料の式。 */
export function gasRates(properties: GasProperties, fuel: FuelProperties, gas: Gas, around: Surroundings): GasRates {
  const { volume, volumeRate, wallArea, intakeArea, exhaustArea, burn } = around;
  const { composition } = fuel;
  const inside = propertiesOf(properties, fuel, gas);
  const pressure = pressureOf(properties, gas.energy, volume);
  const temperature = temperatureOf(inside, gas);

  let mass = 0;
  let enthalpy = 0;
  let fuelRate = 0;
  let burnedRate = 0;
  /** 弁を通る流れ。`outside` は、弁の外のガスの性質。出ていった量を返す */
  const passThrough = (area: number, outside: GasProperties, freshFuelShare: number, burnedShare: number): number => {
    if (pressure < AMBIENT.pressure) {
      const flow = massFlow(outside, area, AMBIENT.pressure, AMBIENT.temperature, pressure);
      mass += flow;
      enthalpy += flow * (outside.heatAtVolume + outside.constant) * AMBIENT.temperature;
      fuelRate += flow * freshFuelShare;
      burnedRate += flow * burnedShare;
      return 0;
    }
    const flow = massFlow(inside, area, pressure, temperature, AMBIENT.pressure);
    mass -= flow;
    enthalpy -= flow * (inside.heatAtVolume + inside.constant) * temperature;
    fuelRate -= (flow * gas.fuel) / gas.mass;
    burnedRate -= (flow * burnedOf(gas)) / gas.mass;
    return flow;
  };
  const back = passThrough(intakeArea, composition?.intake ?? properties, fuel.share, 0);
  passThrough(exhaustArea, composition?.exhaust ?? properties, 0, composition === null ? 0 : 1); // 排気の側から戻るのは、燃料の無い、燃えた後のガス

  // 燃えた燃料の速さは「残りの燃料 × 時間の関数」（AD-05・AD-06）
  const burned = burn === null ? 0 : (gas.fuel * 15 * (burn.age / burn.duration) ** 2) / burn.duration;
  const burnHeat = burned * fuel.heat;
  const wallHeat = properties.wallTransfer * wallArea * (temperature - properties.wallTemperature);
  return {
    mass,
    fuel: fuelRate - burned,
    burned: composition === null ? 0 : burnedRate + burned * (1 + composition.air),
    back: composition === null ? 0 : back,
    energy: enthalpy + burnHeat - wallHeat - pressure * volumeRate,
    enthalpy,
    burnHeat,
    wallHeat,
  };
}
