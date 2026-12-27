import type { Chamber, Engine } from './definition/compile';
import { AMBIENT, type GasProperties, hasFuel, isBurning } from './gas';
import type { Direction } from './motion';
import type { ChamberState } from './state';

// 自然着火の式（docs/architecture.md 7.3、AD-31〜33）。圧力は Pa、温度は K。

/** 着火の遅れ τ（秒）。圧力と温度が、そのまま続くとしたとき、着火の進みが 0 から 1 になるまでの時間 */
export type IgnitionDelay = (pressure: number, temperature: number) => number;

/** ガソリンの式に掛ける数。教材の実験に合わせた仮の値（AD-31） */
const GASOLINE_SCALE = 5;
/** ガソリンの混合気。Douaud と Eyzat（1978）の式に、仮の値を掛けたもの。オクタン価 80〜100 */
export function gasolineDelay(octane: number): IgnitionDelay {
  const scale = GASOLINE_SCALE * 0.01768 * (octane / 100) ** 3.402;
  return (pressure, temperature) => scale * (pressure / AMBIENT.pressure) ** -1.7 * Math.exp(3800 / temperature);
}
/** 噴いた軽油。Wolfer（1938）の式 */
export const dieselDelay: IgnitionDelay = (pressure, temperature) => 0.44e-3 * (pressure / AMBIENT.pressure) ** -1.19 * Math.exp(4650 / temperature);

/** 自然に火の付いたガソリンが、燃え切るまでの時間（秒）。仮の値（AD-33） */
export const RAPID_BURN = 1e-4;

// 炎がまだ届いていない混合気は、点火した瞬間から、断熱で圧縮されるとする（AD-32）。
// 大気圧に戻したときの温度は、その間ずっと変わらない。これを 1 つ持てば、いつの温度も求められる。

const powerOf = ({ gamma }: GasProperties): number => (gamma - 1) / gamma;
/** その圧力と温度の混合気を、断熱で大気圧に戻したときの温度 */
export const referenceOf = (gas: GasProperties, pressure: number, temperature: number): number => temperature * (AMBIENT.pressure / pressure) ** powerOf(gas);
/** 大気圧で `reference` の混合気を、断熱でその圧力にしたときの温度 */
export const endGasTemperature = (gas: GasProperties, reference: number, pressure: number): number => reference * (pressure / AMBIENT.pressure) ** powerOf(gas);

/** 着火の進みを足し上げている間のこと。`reference` は、炎が広がっている間だけ、まだ燃えていない混合気を大気圧に戻したときの温度。ほかは null で、作動室の温度を使う */
export interface Gathering {
  readonly reference: number | null;
}
const WITHOUT_FLAME: Gathering = Object.freeze({ reference: null });

/**
 * 着火の進みを、いま足し上げているか（PHY-11）。足していなければ null。`angle` は、気筒の角度。
 * 圧縮の始まりから、排気弁が開くまでの間だけ足す。両端はどちらも停留点なので、刻みの途中で変わることは無い。
 * 軽油は、火を待つ間。ガソリンは、点火の前と、その回の炎が広がっている間。前の回の炎が残っている間と、燃える燃料がほとんど無いときは足さない。
 */
export function gatheringOf({ definition, fuel }: Engine, { exhaust }: Chamber, angle: number, direction: Direction, content: ChamberState): Gathering | null {
  const { fired, burn, autoignition } = content;
  if (autoignition === null || autoignition.progress >= 1) return null;
  if (!(direction > 0 ? angle >= 180 && angle < exhaust.open : angle > 180 && angle <= exhaust.open)) return null;
  if (definition.fuel === 'diesel') return autoignition.injected === null ? null : WITHOUT_FLAME;
  if (fired !== (burn !== null)) return null;
  if (burn === null) return hasFuel(fuel, content) ? WITHOUT_FLAME : null;
  return isBurning(fuel, content, burn) ? { reference: autoignition.reference } : null;
}
