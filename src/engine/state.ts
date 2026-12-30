import { cylinderAngle, type PerCylinder } from './cylinders';
import type { Chamber, Engine } from './definition/compile';
import { areDiesel, type ControlRules, DIESEL_CONTROLS, GASOLINE_CONTROLS } from './definition/ranges';
import type { Controls, DieselControls, GasolineControls } from './definition/types';
import { AMBIENT, type Gas, pressureOf } from './gas';

/** 噴いた軽油が、火を待っている間のこと（AD-37）。 */
export interface Injected {
  /** 噴いた気筒の角度（度） */
  readonly angle: number;
  /** 噴いてからの時間（秒） */
  readonly age: number;
}
/** 自然着火の途中のようす（設計書 7.3）。水素では、熱い所での着火のようす（設計書 8.3）で、`progress` だけを使う。 */
export interface Autoignition {
  /** 着火の進み。0〜1 で、1 に届くと火が付く。気筒の角度で 180° を通ると 0 に戻る。水素では、火が付いたとき、薄くなったとき、吸気弁の開閉で 0 に戻る */
  readonly progress: number;
  /** ガソリンの炎が広がっている間だけ、まだ燃えていない混合気を、断熱で大気圧に戻したときの温度（K） */
  readonly reference: number | null;
  /** 軽油が火を待っている間だけ */
  readonly injected: Injected | null;
}
/**
 * この回の吸気で、熱い所で火が付いたか（AD-45）。`none` は付いていない。
 * `returning` は、付いて、そのための逆流が続いているかもしれない。`settled` は、付いたが、燃え終わって、流れが吸い込みに戻った。
 */
export type Lit = 'none' | 'returning' | 'settled';
/** 水素のエンジンだけの値（設計書 8.3）。 */
export interface Hydrogen {
  /** 燃えた後のガスの質量（kg） */
  readonly burned: number;
  readonly lit: Lit;
}
export interface ChamberState extends Gas {
  /** この圧縮で、点火か噴射を済ませたか。自然に火が付いたときも真。圧縮の始まり（ピストンなら、気筒の角度で 180°）を通ると偽に戻る（AD-15） */
  readonly fired: boolean;
  /** 燃えている途中なら、燃え始めからの時間と、燃える時間（秒） */
  readonly burn: { readonly age: number; readonly duration: number } | null;
  /** 自然着火を計算しない定義なら null（SHR-05） */
  readonly autoignition: Autoignition | null;
  /** 水素でない定義なら null（SHR-05） */
  readonly hydrogen: Hydrogen | null;
}

/** エンジンの状態。圧力・温度・トルク・行程・止まっているかどうかは、ここから求める（設計書 3.4）。 */
export interface State {
  /** 何サイクル目か。逆転すれば減る */
  readonly cycle: number;
  /** クランクの角度（度）。0 以上、1 サイクルの長さ（`engine.period`）未満（AD-04・AD-52） */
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
    if (chamber.autoignition !== null) {
      if (chamber.autoignition.injected !== null) Object.freeze(chamber.autoignition.injected);
      Object.freeze(chamber.autoignition);
    }
    if (chamber.hydrogen !== null) Object.freeze(chamber.hydrogen);
    Object.freeze(chamber);
  }
  Object.freeze(state.chambers);
  Object.freeze(state.controls);
  return Object.freeze(state);
}

/** 回っているもの全体の運動エネルギー（J）。往復する部品のぶんを含む。 */
export function kineticEnergy({ period, inertia, chambers }: Engine, angle: number, omega: number): number {
  let whole = inertia;
  for (const { delay, shapeAt } of chambers) whole += shapeAt(cylinderAngle(angle, delay, period)).inertia;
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
  const { volume, volumeSlope } = shapeAt(cylinderAngle(state.angle, delay, engine.period));
  return (pressureOf(engine.gas, energy, volume) - AMBIENT.pressure) * volumeSlope;
}
/** すべての気筒のガスが、クランクを回すトルク（N·m）。1 番から順に足す（AD-25）。 */
export const gasTorque = (engine: Engine, state: State): number =>
  engine.chambers.reduce((sum, _, cylinder) => sum + cylinderTorque(engine, state, cylinder), 0);

/** 止まっているか。速さが 0 で、ガスのトルクが摩擦と負荷を越えない（AD-07・AD-08）。 */
export const isStopped = (engine: Engine, state: State): boolean =>
  state.omega === 0 && Math.abs(gasTorque(engine, state)) <= engine.friction + state.controls.load;

/** 操作の値の変更。燃料の違うものを混ぜない（AD-35） */
export type ControlChanges = Partial<GasolineControls> | Partial<DieselControls>;
export type ControlKey = keyof GasolineControls | keyof DieselControls;
/** 操作の値を、名前から読む。その燃料に無い名前なら undefined */
export const controlOf = (controls: ControlChanges, key: ControlKey): number | boolean | undefined => (controls as Partial<GasolineControls & DieselControls>)[key];
/** 点火か噴射が、入っているか */
export const isIgnitionOn = (controls: Controls): boolean => (areDiesel(controls) ? controls.injection : controls.spark);
const rulesOf = (controls: Controls): ControlRules => (areDiesel(controls) ? DIESEL_CONTROLS : GASOLINE_CONTROLS);

/** 2 つの操作の値で、違うもの。値は `to` のほう。 */
export function changesBetween(from: Controls, to: Controls): ControlChanges {
  return Object.freeze(Object.fromEntries(Object.entries(to).filter(([key, value]) => value !== controlOf(from, key as ControlKey))));
}

/** 操作の値を変えた状態（STP-07・STP-12）。どの値も変わらなければ、同じ状態をそのまま返す。型か範囲の違う値と、ほかの燃料の操作は例外にする。 */
export function withControls(state: State, changes: ControlChanges): State {
  const { ranges, toggle } = rulesOf(state.controls);
  const next: Record<string, number | boolean> = { ...state.controls };
  // 型の検査を通らない所から呼ばれても、状態を壊さない
  for (const [key, value] of Object.entries(changes) as [string, unknown][]) {
    if (value === undefined) continue;
    if (key === toggle) {
      if (typeof value !== 'boolean') throw new RangeError(`${key} は、true か false にしてください`);
      next[key] = value;
      continue;
    }
    const range = Object.hasOwn(ranges, key) ? ranges[key] : undefined;
    if (range === undefined) throw new RangeError(`${key} は、このエンジンの操作ではありません`);
    if (typeof value !== 'number' || !range.accepts(value)) throw new RangeError(`${key} は、${range.min}〜${range.max} の数にしてください`);
    next[key] = value + 0; // -0 を 0 にそろえる
  }
  const controls = next as unknown as Controls;
  return Object.keys(changesBetween(state.controls, controls)).length === 0 ? state : freezeState({ ...state, controls });
}
/** 外から来た操作の値が、その燃料のもので、範囲に入っているか。 */
export function areAllowed(controls: Controls, isDiesel: boolean): boolean {
  const { ranges, toggle } = isDiesel ? DIESEL_CONTROLS : GASOLINE_CONTROLS;
  const values = Object.entries(controls) as [string, unknown][];
  return (
    values.length === Object.keys(ranges).length + 1 &&
    values.every(([key, value]) => (key === toggle ? typeof value === 'boolean' : Object.hasOwn(ranges, key) && Number.isFinite(value) && (ranges as ControlRules['ranges'])[key]?.accepts(value as number) === true))
  );
}
