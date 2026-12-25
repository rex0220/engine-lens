import type { Engine } from './definition/compile';
import { CONTROL_RANGES } from './definition/parse';
import type { Controls } from './definition/types';
import { AMBIENT, type Gas, pressureOf, RESIDUAL_TEMPERATURE } from './gas';
import { RADIANS_PER_SECOND_PER_RPM } from './units';

export interface ChamberState extends Gas {
  /** この圧縮で、点火を済ませたか。180° を通ると偽に戻る（AD-15） */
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
  /** Phase 0・1 では、いつも 1 つ */
  readonly chambers: readonly [ChamberState];
  readonly controls: Controls;
}

/** 状態を中まで凍結する。 */
export function freezeState(state: State): State {
  const [chamber] = state.chambers;
  if (chamber.burn !== null) Object.freeze(chamber.burn);
  Object.freeze(chamber);
  Object.freeze(state.chambers);
  Object.freeze(state.controls);
  return Object.freeze(state);
}

/** 回っているもの全体の運動エネルギー（J）。往復する部品のぶんを含む。 */
export function kineticEnergy({ inertia, chambers: [chamber] }: Engine, angle: number, omega: number): number {
  return ((inertia + chamber.shapeAt(angle).inertia) * omega * omega) / 2;
}

/** ガスがクランクを回すトルク（N·m）。大気圧との差で決まる。 */
export function gasTorque({ gas, chambers: [chamber] }: Engine, { angle, chambers: [content] }: State): number {
  const { volume, volumeSlope } = chamber.shapeAt(angle);
  return (pressureOf(gas, content.energy, volume) - AMBIENT.pressure) * volumeSlope;
}

/** 止まっているか。速さが 0 で、ガスのトルクが摩擦と負荷を越えない（AD-07・AD-08）。 */
export const isStopped = (engine: Engine, state: State): boolean =>
  state.omega === 0 && Math.abs(gasTorque(engine, state)) <= engine.friction + state.controls.load;

/** 初めの状態（DEF-06）。 */
export function initialState(engine: Engine): State {
  const { from, rpm, throttle, load, advance, spark } = engine.definition.start;
  const { gas, fuel, chambers } = engine;
  const running = from === 'running';
  const angle = running ? 0 : 180;
  const temperature = running ? RESIDUAL_TEMPERATURE : AMBIENT.temperature;
  const mass = (AMBIENT.pressure * chambers[0].shapeAt(angle).volume) / (gas.constant * temperature);
  const omega = rpm * RADIANS_PER_SECOND_PER_RPM;
  return freezeState({
    cycle: 0,
    angle,
    omega,
    time: 0,
    cycleEnergy: kineticEnergy(engine, angle, omega),
    chambers: [
      { mass, energy: mass * gas.heatAtVolume * temperature, fuel: running ? 0 : mass * fuel.share, fired: false, burn: null },
    ],
    controls: { throttle, load, advance, spark },
  });
}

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
