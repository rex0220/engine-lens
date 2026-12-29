import type { Controls, DieselControls, GasolineControls } from './types';

// 数の範囲（docs/architecture.md 3.2）。定義の検査（parse.ts）と、状態の検査の両方で使う。

/** 数の範囲。どれも、計算が続けられると確かめた範囲（DEF-07、設計書 付録 A.4）。 */
export interface Range {
  readonly accepts: (value: number) => boolean;
  readonly expected: string;
}
/** 最小と最大で決まる範囲。画面で、範囲を示すのにも使う */
export interface Span extends Range {
  readonly min: number;
  readonly max: number;
}
export const between = (min: number, max: number): Span => ({
  min,
  max,
  accepts: (value) => value >= min && value <= max,
  expected: `${min} 以上 ${max} 以下`,
});
/** ほかの値と比べて決まる範囲。その値が無ければ、数であることだけを調べる */
export const ANY: Range = { accepts: () => true, expected: '数' };
const LOAD = between(0, 1000);
const ADVANCE = between(-20, 60);
/** 運転中に変えられる値の決まり。数の範囲と、入り切りする値の名前。 */
export interface ControlRules {
  readonly ranges: Readonly<Record<string, Range>>;
  readonly toggle: string;
}
/** 燃料ごとの決まり（AD-35）。 */
export const GASOLINE_CONTROLS = {
  ranges: { throttle: between(0, 1), load: LOAD, advance: ADVANCE } satisfies Record<Exclude<keyof GasolineControls, 'spark'>, Range>,
  toggle: 'spark',
} as const satisfies ControlRules;
export const DIESEL_CONTROLS = {
  ranges: { amount: between(0, 1), load: LOAD, advance: ADVANCE } satisfies Record<Exclude<keyof DieselControls, 'injection'>, Range>,
  toggle: 'injection',
} as const satisfies ControlRules;

/** 軽油の操作か。 */
export const areDiesel = (controls: Controls): controls is DieselControls => Object.hasOwn(controls, 'injection');
