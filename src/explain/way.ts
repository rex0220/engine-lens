import { type Engine, inspect } from '../engine';
import type { Passed } from './strokes';

// ガスの仕事の言い分け（docs/architecture.md 5.9 の表）。
// 逆転すると、負のトルクで勢いが増えるので、トルクの符号では決めない（1B-04）。

/** 勢いを、ガスの何に使ったか */
export type Cost = 'compress' | 'push-out' | 'push-against' | 'stretch' | 'draw-in' | 'pull';
/** 勢いを、何から受け取ったか */
export type Gain = 'expand' | 'atmosphere';
export type Way = Cost | Gain;

/** 弁が閉じていれば、質量はちょうど同じになる（1R-05）。 */
export function wayOf(engine: Engine, { from, next, balance }: Pick<Passed, 'from' | 'next' | 'balance'>): Way {
  const isGrowing = inspect(engine, next).volume > inspect(engine, from).volume;
  if (balance.gasWork >= 0) return isGrowing ? 'expand' : 'atmosphere';
  const [before, after] = [from.chambers[0].mass, next.chambers[0].mass];
  if (after === before) return isGrowing ? 'stretch' : 'compress';
  if (after > before) return isGrowing ? 'draw-in' : 'push-against';
  return isGrowing ? 'pull' : 'push-out';
}
export const isGain = (way: Way): way is Gain => way === 'expand' || way === 'atmosphere';
