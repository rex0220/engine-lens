import { type Balance, type Chamber, cylinderAngle, type Engine, type State } from '../engine';

// 選んだ気筒の値を読む（docs/architecture.md 6.6）。`cylinder` は、気筒の番号（0 から数える）。

const delayOf = ({ chambers }: Engine, cylinder: number): number => (chambers[cylinder] as Chamber).delay;
/** いまの、気筒の角度（度。0 以上 `engine.period` 未満）。 */
export const angleIn = (engine: Engine, { angle }: State, cylinder: number): number => cylinderAngle(angle, delayOf(engine, cylinder), engine.period);
/** 気筒のサイクル。クランクより、遅れのぶんだけ後に替わる */
export const cylinderCycle = (engine: Engine, { cycle, angle }: State, cylinder: number): number => (angle < delayOf(engine, cylinder) ? cycle - 1 : cycle);

/** 選んだ気筒のガスの仕事（J）。 */
export const gasWorkOf = ({ chambers }: Balance, cylinder: number): number => (chambers[cylinder] as Balance['chambers'][0]).gasWork;
/** ほかの気筒のガスの仕事の合計（J）。1 気筒なら null */
export const othersWorkOf = ({ chambers }: Balance, cylinder: number): number | null =>
  chambers.length === 1 ? null : chambers.reduce((sum, { gasWork }, i) => (i === cylinder ? sum : sum + gasWork), 0);
