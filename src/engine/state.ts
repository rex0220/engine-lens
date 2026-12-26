import { cylinderAngle, type PerCylinder } from './cylinders';
import type { Chamber, Engine } from './definition/compile';
import { CONTROL_RANGES } from './definition/ranges';
import type { Controls } from './definition/types';
import { AMBIENT, type Gas, pressureOf } from './gas';

export interface ChamberState extends Gas {
  /** この圧縮で、点火を済ませたか。気筒の角度で 180° を通ると偽に戻る（AD-15） */
  readonly fired: boolean;
  /** 燃えている途中なら、点火からの時間と、燃える時間（秒） */
  readonly burn: { readonly age: number; readonly duration: number } | null;
}

/** エンジンの状態。圧力・温度・トルク・行程・止まっているかどうかは、ここから求める（設計書 3.4）。 */
export interface State {
  /** 何サイクル目か。逆転すれば減る */
  readonly cycle: number;
  /** クランクの角度（度）。0 以上 720 未満（AD-04） */
  readonly angle: number;
  /** 回転の速さ（rad/s）。正が正転 */
  readonly omega: number;
  /** 始めてからの時間（秒）。表示だけに使う */
  readonly time: number;
  /** 直近に正転で 0° を通ったときの運動エネルギー（J）。まだなら、始めたときの値 */
  readonly cycleEnergy: number;
  readonly chambers: PerCylinder<ChamberState>;
  readonly controls: Controls;
}

/** 状態を中まで凍結する。 */
export function freezeState(state: State): State {
  for (const chamber of state.chambers) {
    if (chamber.burn !== null) Object.freeze(chamber.burn);
    Object.freeze(chamber);
  }
  Object.freeze(state.chambers);
  Object.freeze(state.controls);
  return Object.freeze(state);
}

/** 回っているもの全体の運動エネルギー（J）。往復する部品のぶんを含む。 */
export function kineticEnergy({ inertia, chambers }: Engine, angle: number, omega: number): number {
  let whole = inertia;
  for (const { delay, shapeAt } of chambers) whole += shapeAt(cylinderAngle(angle, delay)).inertia;
  return (whole * omega * omega) / 2;
}

/** 1 つの気筒と、その中身。番号は 0 から数える。無い番号なら例外 */
export function cylinderOf({ chambers }: Engine, state: State, cylinder: number): readonly [Chamber, ChamberState] {
  const [chamber, content] = [chambers[cylinder], state.chambers[cylinder]];
  if (chamber === undefined || content === undefined) throw new RangeError(`気筒 ${cylinder} はありません（0〜${chambers.length - 1}）`);
  return [chamber, content];
}

/** 1 つの気筒のガスが、クランクを回すトルク（N·m）。大気圧との差で決まる。 */
export function cylinderTorque(engine: Engine, state: State, cylinder: number): number {
  const [{ delay, shapeAt }, { energy }] = cylinderOf(engine, state, cylinder);
  const { volume, volumeSlope } = shapeAt(cylinderAngle(state.angle, delay));
  return (pressureOf(engine.gas, energy, volume) - AMBIENT.pressure) * volumeSlope;
}
/** すべての気筒のガスが、クランクを回すトルク（N·m）。1 番から順に足す（AD-25）。 */
export const gasTorque = (engine: Engine, state: State): number =>
  engine.chambers.reduce((sum, _, cylinder) => sum + cylinderTorque(engine, state, cylinder), 0);

/** 止まっているか。速さが 0 で、ガスのトルクが摩擦と負荷を越えない（AD-07・AD-08）。 */
export const isStopped = (engine: Engine, state: State): boolean =>
  state.omega === 0 && Math.abs(gasTorque(engine, state)) <= engine.friction + state.controls.load;

/** 2 つの操作の値で、違うもの。値は `to` のほう。 */
export function changesBetween(from: Controls, to: Controls): Partial<Controls> {
  return Object.freeze(Object.fromEntries(Object.entries(to).filter(([key, value]) => value !== from[key as keyof Controls])));
}

/** 操作の値を変えた状態（STP-07）。どの値も変わらなければ、同じ状態をそのまま返す。型か範囲の違う値は例外にする。 */
export function withControls(state: State, changes: Partial<Controls>): State {
  const { throttle, load, advance, spark } = state.controls;
  // 型の検査を通らない所から呼ばれても、状態を壊さない
  const { throttle: newThrottle = throttle, load: newLoad = load, advance: newAdvance = advance, spark: newSpark = spark } = changes;
  const numberOf = (key: keyof typeof CONTROL_RANGES, value: unknown): number => {
    const { accepts, expected } = CONTROL_RANGES[key];
    if (typeof value !== 'number' || !accepts(value)) throw new RangeError(`${key} は、${expected}の数にしてください`);
    return value + 0; // -0 を 0 にそろえる
  };
  if (typeof newSpark !== 'boolean') throw new RangeError('spark は、true か false にしてください');
  const next: Controls = {
    throttle: numberOf('throttle', newThrottle),
    load: numberOf('load', newLoad),
    advance: numberOf('advance', newAdvance),
    spark: newSpark,
  };
  if (next.throttle === throttle && next.load === load && next.advance === advance && next.spark === spark) return state;
  return freezeState({ ...state, controls: next });
}
