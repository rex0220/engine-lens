import type { Controls, DieselControls, GasolineControls } from './types';

// 数の範囲（docs/architecture.md 3.2）。定義の検査（limits.ts・parse.ts）と、状態の検査の両方で使う。

/** 数の範囲。どれも、計算が続けられると確かめた範囲（DEF-07、設計書 付録 A.4）。 */
export interface Range {
  /** 下限と上限。無ければ null */
  readonly min: number | null;
  readonly max: number | null;
  /** 端の数そのものを含まないほう。ふつうは、どちらも含む */
  readonly excluded: 'min' | 'max' | null;
  readonly isWhole: boolean;
  readonly accepts: (value: number) => boolean;
}
/** 最小と最大で決まる範囲。画面で、範囲を示すのにも使う */
export interface Span extends Range {
  readonly min: number;
  readonly max: number;
}
export const between = (min: number, max: number): Span => ({ min, max, excluded: null, isWhole: false, accepts: (value) => value >= min && value <= max });
/** ほかの値と比べて決まる範囲。その値が無ければ、数であることだけを調べる */
export const ANY: Range = { min: null, max: null, excluded: null, isWhole: false, accepts: () => true };
const LOAD = between(0, 1000);
const ADVANCE = between(-20, 60);
/** 運転中に変えられる値の決まり。数の範囲と、入り切りする値の名前。 */
export interface ControlRules {
  readonly ranges: Readonly<Record<string, Span>>;
  readonly toggle: string;
}
/** 燃料ごとの決まり（AD-35）。 */
export const GASOLINE_CONTROLS = {
  ranges: { throttle: between(0, 1), load: LOAD, advance: ADVANCE } satisfies Record<Exclude<keyof GasolineControls, 'spark'>, Span>,
  toggle: 'spark',
} as const satisfies ControlRules;
export const DIESEL_CONTROLS = {
  ranges: { amount: between(0, 1), load: LOAD, advance: ADVANCE } satisfies Record<Exclude<keyof DieselControls, 'injection'>, Span>,
  toggle: 'injection',
} as const satisfies ControlRules;

/** 軽油の操作か。 */
export const areDiesel = (controls: Controls): controls is DieselControls => Object.hasOwn(controls, 'injection');
