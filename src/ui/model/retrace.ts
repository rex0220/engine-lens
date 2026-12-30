import { type Engine, type State, trace, type Trace } from '../../engine';

// 記録にある 1 区間の、途中の値を求め直す。図の動き（player.ts）と、波形・解説（recent.ts）が、同じ区間を続けて求めるので、最後の 1 つを控える（docs/architecture.md 11.6）。

let last: { readonly engine: Engine; readonly from: State; readonly result: Trace | null } | null = null;

/** 控えにあれば返す。無ければ undefined */
export const recall = (engine: Engine, from: State): Trace | null | undefined => (last?.engine === engine && last.from === from ? last.result : undefined);

/** `from` から始まる区間。計算できなければ null */
export function retrace(engine: Engine, from: State): Trace | null {
  const known = recall(engine, from);
  if (known !== undefined) return known;
  const result = trace(engine, from);
  last = { engine, from, result };
  return result;
}
