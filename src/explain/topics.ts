import type { ControlKey, DieselControls, EventKind, FailureReason, GasolineControls, Stroke } from '../engine';
import type { StrokeAccount } from './strokes';
import type { Way } from './way';

// 解説の見出しと話題（docs/architecture.md 5.9）。種類と数値だけで、文字を含まない。文は src/text/story.ts が作る。
// 角度は度、ほかは SI 単位で、回転数だけ rpm。角度と行程は、見ている気筒のもの。サイクルは、クランクで数える（6.6）。

export type Headline =
  /** 始まり、渡された状態、残っているいちばん古い記録 */
  | { readonly kind: 'start' | 'opened' | 'oldest'; readonly angle: number }
  | { readonly kind: 'control'; readonly cycle: number; readonly angle: number }
  | {
      readonly kind: 'section';
      readonly cycle: number;
      readonly stroke: Stroke;
      readonly start: number;
      readonly end: number;
      readonly isBackward: boolean;
      /** 区間の終わりに、燃えているか */
      readonly isBurning: boolean;
      /** 速さが 0 になったか */
      readonly ending: 'reversed' | 'stopped' | null;
    }
  /** `Run` の間の、いまの行程 */
  | { readonly kind: 'stroke'; readonly cycle: number; readonly stroke: Stroke; readonly isBackward: boolean };

/** `whole` は終わった行程、`so-far` は行程の途中まで、`part` は初めの欠けた行程 */
export type Extent = 'whole' | 'so-far' | 'part';

type AllControls = GasolineControls & DieselControls;
/** 変えた操作の値。前の記録が残っていなければ、`from` は null */
export type Change = { readonly [K in ControlKey]: { readonly key: K; readonly from: AllControls[K] | null; readonly to: AllControls[K] } }[ControlKey];

/** ガスのトルクと、摩擦と負荷の比べ方。`even` はほぼ同じ、`against` はガスも回転を妨げている、`none` はほぼ 0 */
export type Relation = 'far-above' | 'above' | 'even' | 'below' | 'against' | 'none';

/** 上死点・下死点と、弁の開閉 */
export type Passing = Exclude<EventKind, 'spark' | 'burn-end' | 'injection' | 'ignition' | 'knock' | 'reversed' | 'stopped'>;
/** `Run` の間も書く、大きなできごと */
export type Milestone = 'spark' | 'reversed' | 'stopped';

/** 1 区間の、勢いの出入り（J）。ガスから受け取れば正。`resistance` は、摩擦と負荷に使ったぶんで、0 以上 */
export interface Works {
  readonly own: number;
  readonly others: number;
  readonly resistance: number;
}

export type Topic =
  | { readonly kind: 'failed'; readonly reason: FailureReason }
  /** 止まっていて進まない。ガスのトルクの大きさと、摩擦と負荷で支えられる限度 */
  | { readonly kind: 'held'; readonly gas: number; readonly limit: number }
  /** 行程の収支。`isPrevious` は、`Run` の間に、終わったばかりの行程を書くとき */
  | { readonly kind: 'account'; readonly account: StrokeAccount; readonly extent: Extent; readonly isPrevious: boolean }
  /** 行程の初めの記録が無い。`only` は、直前の 1 区間しか無い。`first` は、動かし始めたところが、行程の途中だった */
  | { readonly kind: 'partial'; readonly why: 'lost' | 'only' | 'first' }
  /** 圧縮の途中で速さが 0 になったとき、点火の前か後か。後なら、その角度と、そこからの最高圧力。点火の角度を過ぎていたら、その角度 */
  | { readonly kind: 'ignition'; readonly phase: 'off' | 'before' }
  | { readonly kind: 'ignition'; readonly phase: 'missed'; readonly angle: number }
  | { readonly kind: 'ignition'; readonly phase: 'after'; readonly angle: number | null; readonly highest: number }
  /** 直近の `among` 個の行程で、いちばん勢いを失ったのは、`ago` 個前 */
  | { readonly kind: 'worst'; readonly account: StrokeAccount; readonly ago: number; readonly among: number }
  /** 軽油では、進角を、噴射の時期と書く */
  | { readonly kind: 'changed'; readonly changes: readonly Change[]; readonly isDiesel: boolean }
  /** 点火した。`duration` は燃える時間（秒）。燃える燃料がほとんど無ければ null */
  | { readonly kind: 'spark'; readonly angle: number; readonly duration: number | null }
  | { readonly kind: 'burnt'; readonly angle: number; readonly duration: number }
  | { readonly kind: 'passed'; readonly event: Passing; readonly angle: number }
  | { readonly kind: 'pressure'; readonly from: number; readonly to: number; readonly way: Way; readonly isBurning: boolean }
  /** 区間の終わりのトルク。`gas` は全気筒の合計で、`resistance` と同じく大きさ。`net` は正転の向きが正 */
  | { readonly kind: 'torque'; readonly isBackward: boolean; readonly gas: number; readonly resistance: number; readonly net: number; readonly relation: Relation }
  /** 動く部品の全体が受け取った勢い。負なら払った。`works` は、2 気筒以上のときの内訳 */
  | { readonly kind: 'energy'; readonly degrees: number; readonly change: number; readonly after: number; readonly works: Works | null }
  | { readonly kind: 'standing'; readonly rpm: number; readonly energy: number }
  /** 始まりに添える、2 番から後の気筒の始め方（DEF-11） */
  | { readonly kind: 'provisional' }
  /** 始まりに添える、使い方 */
  | { readonly kind: 'guide' }
  /** `Run` の間の、直近の大きなできごと */
  | { readonly kind: 'latest'; readonly event: Milestone; readonly cycle: number; readonly angle: number }
  /** `Run` を始めてから、まだ 1 つの行程も終わっていない */
  | { readonly kind: 'first-stroke' };

/** 見ている気筒。`number` は 1 から数えた番号、`count` は気筒の数 */
export interface Seat {
  readonly number: number;
  readonly count: number;
}
/** 話題に書かなかったできごと。`cylinder` は、ほかの気筒の点火のときだけ、その番号（1 から数える） */
export interface Remaining {
  readonly kind: EventKind;
  readonly angle: number;
  readonly cylinder: number | null;
}
export interface Story {
  /** 見ている気筒。1 気筒のエンジンなら null */
  readonly seat: Seat | null;
  readonly headline: Headline;
  readonly topics: readonly Topic[];
  readonly events: readonly Remaining[];
}
