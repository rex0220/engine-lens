import type { Chamber, Engine } from './definition/compile';
import { AMBIENT, type GasProperties, hasFuel, isBurning, type Valve, volumeShareOf } from './gas';
import type { Direction } from './motion';
import type { ChamberState } from './state';
import { foldAngle } from './units';

// 自然着火と、熱い所での着火の式（docs/architecture.md 7.3・8.3、AD-31〜33・41〜43）。圧力は Pa、温度は K。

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

/** 熱い所に触れた水素の混合気。衝撃波管の実測への当てはめで、熱い所の温度（K）だけで決まる（AD-41） */
export function hydrogenDelay(hotSpot: number): IgnitionDelay {
  const delay = 1.5e-10 * Math.exp(14500 / hotSpot);
  return () => delay;
}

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

/** 水素に火が付く、いちばん薄い濃さ（体積の割合）（設計書 付録 F.1） */
export const LEANEST = 0.04;
/** 足し上げを始めた後の境目。成分の変わらない流出で、丸めのために行き来しないように、わずかに下げる（2cA-01） */
const LEANEST_LOWERED = LEANEST * (1 - 1e-9);
/** 熱い所で火の付く濃さか（AD-43）。`isGathering` は、もう足し上げているか */
export const isRich = ({ gas, fuel }: Engine, content: ChamberState, isGathering: boolean): boolean =>
  volumeShareOf(gas, fuel, content) >= (isGathering ? LEANEST_LOWERED : LEANEST);

/**
 * これから進む側で、弁が開いているか。`angle` は気筒の角度、`period` は 1 サイクルの長さ。ちょうど開く・閉じる角度では、進む向きで決まる。
 * 引き算をすると、丸めで、ちょうどの角度を見分けられないことがある。停留点と同じ直し方をした角度どうしを比べる。
 */
export function isOpenToward(valve: Valve, angle: number, direction: Direction, period: number): boolean {
  const [open, close] = [foldAngle(valve.open, period), foldAngle(valve.close, period)];
  const [isAfter, isBefore] = direction > 0 ? [angle >= open, angle < close] : [angle > open, angle <= close];
  return open < close ? isAfter && isBefore : isAfter || isBefore;
}
/** 弁が開いているか。ちょうど開く・閉じる角度では、閉じている */
export const isOpenAt = (valve: Valve, angle: number, period: number): boolean => isOpenToward(valve, angle, 1, period) && isOpenToward(valve, angle, -1, period);
/** 水素に、熱い所で火が付きうるところか。濃さは見ない（PHY-15） */
export const mayLight = ({ period }: Engine, { intake }: Chamber, angle: number, direction: Direction, { burn }: ChamberState): boolean => burn === null && isOpenToward(intake, angle, direction, period);

/**
 * 着火の進みを、いま足し上げているか（PHY-11・PHY-15）。足していなければ null。`angle` は、気筒の角度。
 * 圧縮の始まりから、排気弁が開くまでの間だけ足す。両端はどちらも停留点なので、刻みの途中で変わることは無い。
 * 軽油は、火を待つ間。ガソリンは、点火の前と、その回の炎が広がっている間。前の回の炎が残っている間と、燃える燃料がほとんど無いときは足さない。
 * 水素だけは、吸気弁が開いていて、火の付く濃さの間。
 */
export function gatheringOf(engine: Engine, chamber: Chamber, angle: number, direction: Direction, content: ChamberState): Gathering | null {
  const { definition, fuel } = engine;
  const { fired, burn, autoignition } = content;
  if (autoignition === null || autoignition.progress >= 1) return null;
  if (definition.fuel === 'hydrogen') return mayLight(engine, chamber, angle, direction, content) && isRich(engine, content, autoignition.progress > 0) ? WITHOUT_FLAME : null;
  const { exhaust } = chamber;
  if (!(direction > 0 ? angle >= 180 && angle < exhaust.open : angle > 180 && angle <= exhaust.open)) return null;
  if (definition.fuel === 'diesel') return autoignition.injected === null ? null : WITHOUT_FLAME;
  if (fired !== (burn !== null)) return null;
  if (burn === null) return hasFuel(fuel, content) ? WITHOUT_FLAME : null;
  return isBurning(fuel, content, burn) ? { reference: autoignition.reference } : null;
}
