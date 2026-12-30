import type { Engine } from '../../engine';
import type { Origin } from '../../share/experiment';
import type { Outcome } from './compare';
import { isSameOrigin } from './draft';

// 実験を動かした結果。自分のエンジンの「前と後」の、「前」になる（AD-64、docs/architecture.md 11.6）。ページを読み直すと消える。

export interface Trial {
  /** 動かした実験と、組み替えの値 */
  readonly origin: Origin;
  readonly engine: Engine;
  readonly outcome: Outcome;
}
export interface Trials {
  /** 覚える。同じ実験の、同じ値のものは、置き換える */
  readonly keep: (trial: Trial) => void;
  /** 写した元と同じものを動かした、最後の結果。まだ動かしていなければ null */
  readonly of: (origin: Origin) => Trial | null;
}
export function createTrials(): Trials {
  let kept: readonly Trial[] = [];
  return {
    keep: (trial) => void (kept = [...kept.filter(({ origin }) => !isSameOrigin(origin, trial.origin)), trial]),
    of: (origin) => kept.find((trial) => isSameOrigin(trial.origin, origin)) ?? null,
  };
}
