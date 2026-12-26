import type { Controls } from './types';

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
/** 運転中に変えられる数の範囲。 */
export const CONTROL_RANGES: Readonly<Record<Exclude<keyof Controls, 'spark'>, Range>> = {
  throttle: between(0, 1),
  load: between(0, 1000),
  advance: between(-20, 60),
};
