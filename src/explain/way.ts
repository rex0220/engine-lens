import { type ChamberState, type Engine, inspect } from '../engine';
import { gasWorkOf } from './cylinder';
import type { Passed } from './strokes';

// ガスの仕事の言い分け（docs/architecture.md 5.9 の表）。
// 逆転すると、負のトルクで勢いが増えるので、トルクの符号では決めない（1B-04）。

/** 勢いを、ガスの何に使ったか */
export type Cost = 'compress' | 'push-out' | 'push-against' | 'stretch' | 'draw-in' | 'pull';
/** 勢いを、何から受け取ったか */
export type Gain = 'expand' | 'atmosphere';
export type Way = Cost | Gain;

/** 弁が閉じていれば、質量はちょうど同じになる（1R-05）。`cylinder` は、見る気筒（0 から数える）。 */
export function wayOf(engine: Engine, { from, next, balance }: Pick<Passed, 'from' | 'next' | 'balance'>, cylinder: number): Way {
  const isGrowing = inspect(engine, next, cylinder).volume > inspect(engine, from, cylinder).volume;
  if (gasWorkOf(balance, cylinder) >= 0) return isGrowing ? 'expand' : 'atmosphere';
  const [before, after] = [from, next].map(({ chambers }) => (chambers[cylinder] as ChamberState).mass) as [number, number];
  if (after === before) return isGrowing ? 'stretch' : 'compress';
  if (after > before) return isGrowing ? 'draw-in' : 'push-against';
  return isGrowing ? 'pull' : 'push-out';
}
export const isGain = (way: Way): way is Gain => way === 'expand' || way === 'atmosphere';
