import { type Engine, isIgnitionOn, sparkAngle } from '../../engine';
import { type Bar, barsOf } from './row';

// 時期の図の値（docs/architecture.md 11.5、BLD-02）。1 番の気筒か、A 室の、1 サイクル。角度は、その気筒のもの（度）。

/** 弁か口の、開いている間。1 サイクルの端をまたぐものは、2 つに分かれる */
export interface OpenSpan {
  readonly from: number;
  readonly to: number;
}
/** `open`・`close` は、0 より小さいことも、1 サイクルの長さより大きいこともある。閉じるのは開いた後で、開いているのは 1 サイクルより短い */
export function openSpans({ open, close }: { readonly open: number; readonly close: number }, period: number): readonly OpenSpan[] {
  const from = ((open % period) + period) % period;
  const to = from + (close - open);
  return to <= period ? [{ from, to }] : [{ from, to: period }, { from: 0, to: to - period }];
}

export interface Timing {
  readonly strokes: readonly Bar[];
  readonly intake: readonly OpenSpan[];
  readonly exhaust: readonly OpenSpan[];
  /** 点火か噴射の角度。切ってあれば null */
  readonly spark: number | null;
}
/** 動かし始めるときの時期。ベルトのずれも入る */
export function timingOf({ chambers: [{ intake, exhaust }], period, definition: { start } }: Engine): Timing {
  return {
    strokes: barsOf({ delay: 0 }, period),
    intake: openSpans(intake, period),
    exhaust: openSpans(exhaust, period),
    spark: isIgnitionOn(start) ? sparkAngle(start, period) : null,
  };
}
