import type { ControlKey, DieselControls, EventKind, FailureReason, GasolineControls, Stroke, ValveName } from '../engine';
import type { Charge } from './hydrogen';
import type { Delay, Unlit } from './ignition';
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
      /** 区間の終わりに、噴いた軽油が、まだ火を待っているか */
      readonly isWaiting: boolean;
      /** 速さが 0 になったか、弁がピストンに当たったか。両方なら `collided` */
      readonly ending: 'reversed' | 'stopped' | 'collided' | null;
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
export type Passing = Exclude<EventKind, 'spark' | 'burn-end' | 'injection' | 'ignition' | 'knock' | 'intake-ignition' | 'reversed' | 'stopped' | 'collision'>;
/** `Run` の間も書く、大きなできごと。early は、火花より前の自然着火。unlit は、噴いた軽油に火が付かずに終わったことで、角度は噴いた所。`intake-ignition` と `hydrogen-injection` は水素のもの。collision は、弁とピストンの衝突 */
export type Milestone = 'spark' | 'injection' | 'ignition' | 'early' | 'knock' | 'unlit' | 'reversed' | 'stopped' | 'intake-ignition' | 'hydrogen-injection' | 'collision';

/** 1 区間の、勢いの出入り（J）。ガスから受け取れば正。`resistance` は、摩擦と負荷に使ったぶんで、0 以上 */
export interface Works {
  readonly own: number;
  readonly others: number;
  readonly resistance: number;
}

/** 速さが 0 になったのと同じ区間で、火が付いたこと（7.6、2bD-02）。early は、火花より前の自然着火。lit は、噴いた軽油 */
export type JustLit =
  | { readonly kind: 'knock'; readonly angle: number; readonly left: number }
  | { readonly kind: 'early'; readonly isBeforeSpark: boolean }
  | { readonly kind: 'lit'; readonly injected: number; readonly delay: Delay; readonly hasFuel: boolean };

export type Topic =
  | { readonly kind: 'failed'; readonly reason: FailureReason }
  /** 止まっていて進まない。ガスのトルクの大きさと、摩擦と負荷で支えられる限度 */
  | { readonly kind: 'held'; readonly gas: number; readonly limit: number }
  /** 弁がピストンに当たっていて進まない（9.6）。`canGoBack` は、`Step Back` で戻れる記録があるか */
  | { readonly kind: 'blocked'; readonly canGoBack: boolean }
  /** この区間で、弁がピストンに当たった（9.6） */
  | {
      readonly kind: 'hit';
      readonly angle: number;
      readonly valves: readonly ValveName[];
      readonly isBackward: boolean;
      /** 弁の揚程（m）。両方の弁が当たったときも、同じ値になる */
      readonly lift: number;
      /** ピストンの、上死点からの距離（m）と、上死点へ向かっているか */
      readonly depth: number;
      readonly isRising: boolean;
      /** ベルトのずれ（コマ）。正なら、弁が遅れる向き */
      readonly slip: number;
      /** `still-open` は、排気弁がまだ閉じていない。`open-early` は、吸気弁が早く開いている。`open` は、ほか。ずれていなければ null */
      readonly why: 'still-open' | 'open-early' | 'open' | null;
    }
  /** 弁とピストンのすき間（m）の、いちばん狭い角度を通った */
  | { readonly kind: 'narrow'; readonly valve: ValveName; readonly angle: number; readonly clearance: number }
  /** ベルトがずれたために、出入りしたガス（kg）。差し引きで、0 より大きい。drawn-back は、排気側から吸い戻した。pushed-back と let-out は、吸気側へ出た */
  | { readonly kind: 'flow'; readonly way: 'drawn-back' | 'pushed-back' | 'let-out'; readonly mass: number }
  /** 膨張の途中で、排気弁が `lead`（度）だけ早く開き、ガスが出ていった。`pressure` は、開いた瞬間の圧力 */
  | { readonly kind: 'opened-early'; readonly angle: number; readonly lead: number; readonly pressure: number }
  /** 行程の収支。`isPrevious` は、`Run` の間に、終わったばかりの行程を書くとき */
  | { readonly kind: 'account'; readonly account: StrokeAccount; readonly extent: Extent; readonly isPrevious: boolean }
  /** 行程の初めの記録が無い。`only` は、直前の 1 区間しか無い。`first` は、動かし始めたところが、行程の途中だった */
  | { readonly kind: 'partial'; readonly why: 'lost' | 'only' | 'first' }
  /** 圧縮の途中で速さが 0 になったとき、点火の前か後か。後なら、その角度と、そこからの最高圧力。点火の角度を過ぎていたら、その角度。軽油では、噴射の前か後か、着火の前か後か */
  | { readonly kind: 'ignition'; readonly phase: 'off' | 'before' | 'injection-off' | 'injection-none' | 'injection-before' | 'unlit' }
  | { readonly kind: 'ignition'; readonly phase: 'missed' | 'injection-missed'; readonly angle: number }
  /** `angle` は、噴いた角度 */
  | { readonly kind: 'ignition'; readonly phase: 'waiting'; readonly angle: number }
  | { readonly kind: 'ignition'; readonly phase: 'after' | 'lit'; readonly angle: number | null; readonly highest: number; readonly lately: JustLit | null }
  /** 直近の `among` 個の行程で、いちばん勢いを失ったのは、`ago` 個前 */
  | { readonly kind: 'worst'; readonly account: StrokeAccount; readonly ago: number; readonly among: number }
  /** 軽油では、進角を、噴射の時期と書く */
  | { readonly kind: 'changed'; readonly changes: readonly Change[]; readonly isDiesel: boolean }
  /** 点火した。`duration` は燃える時間（秒）。燃える燃料がほとんど無ければ null。`mayKnock` は、ノッキングすると、それより早く燃え切る。`nextRoom` は `Remaining` と同じ */
  | { readonly kind: 'spark'; readonly angle: number; readonly duration: number | null; readonly mayKnock: boolean; readonly nextRoom: number | null }
  /** 燃え終わった。`duration` は、`since`（点火か着火）からの時間（秒）。ノッキングか、火花より前の自然着火で燃え切ったら null。`returned` は、この区間がバックファイアなら、吸気側へ戻ったガス（kg） */
  | { readonly kind: 'burnt'; readonly angle: number; readonly duration: number | null; readonly since: 'spark' | 'ignition'; readonly returned: number | null }
  /** 炎がまだ届いていない混合気に、自然に火が付いた。`left` は、その割合。圧力は、その瞬間と、その後の、区間の終わりまでの最高。`isOver` は、区間の中で燃え終わったか */
  | { readonly kind: 'knock'; readonly angle: number; readonly left: number; readonly from: number; readonly highest: number; readonly isOver: boolean }
  /** 火花が出ないうちに、混合気の全部に、自然に火が付いた。`isBeforeSpark` は、この後に、点火の角度が来るはずだったか */
  | { readonly kind: 'early'; readonly angle: number; readonly isBeforeSpark: boolean }
  /** 軽油を噴いた。`mass` は噴いた質量（kg）、`air` は噴いた瞬間の空気の温度（K）。`lit` は、同じ区間で火が付いたとき */
  | { readonly kind: 'injected'; readonly angle: number; readonly mass: number; readonly air: number; readonly lit: { readonly angle: number; readonly delay: Delay } | null; readonly hasFuel: boolean }
  /** 前の区間までに噴いた軽油に、火が付いた */
  | { readonly kind: 'lit'; readonly angle: number; readonly injected: number; readonly delay: Delay; readonly isBackward: boolean; readonly hasFuel: boolean }
  /** 吸気中の水素に、熱い所で火が付いた（8.6） */
  | {
      readonly kind: 'intake-lit';
      /** 最後に付いた角度と、この区間で付いた回数 */
      readonly angle: number;
      readonly count: number;
      /** 吸気弁。closing は、同じ区間で、この後に閉じた。back は、逆向きに回っている */
      readonly valve: 'open' | 'closing' | 'back';
      /** 最後に付いた瞬間の圧力と、その後の、区間の終わりまでの最高 */
      readonly from: number;
      readonly highest: number;
      /** その最高が、大気圧を超えていないか */
      readonly isLow: boolean;
      /** 区間の中で燃え終わったか */
      readonly isOver: boolean;
      /** この区間で燃えていたのは、この火だけか */
      readonly isOnly: boolean;
      /** この区間で、吸気側へ戻ったガス（kg） */
      readonly returned: number;
    }
  /** 火が付かず、燃え終わりもしない区間で、火のために吸気側へ戻ったガス（kg） */
  | { readonly kind: 'returned'; readonly mass: number }
  /** 水素のエンジンで、正転で吸気弁が閉じた。`isPort` は、燃料の入れ方が吸気管への噴射か */
  | { readonly kind: 'charged'; readonly angle: number; readonly isPort: boolean; readonly charge: Charge }
  /** 火花を出したが、水素がほとんど無い。`isSpent` は、その回の吸気の間に、火が付いていたか */
  | { readonly kind: 'spent'; readonly angle: number; readonly isSpent: boolean }
  /** 噴いた軽油に、火が付かずに終わった */
  | { readonly kind: 'unlit'; readonly unlit: Unlit }
  | { readonly kind: 'passed'; readonly event: Passing; readonly angle: number }
  | { readonly kind: 'pressure'; readonly from: number; readonly to: number; readonly way: Way; readonly isBurning: boolean }
  /** 区間の終わりのトルク。`gas` は全気筒の合計で、`resistance` と同じく大きさ。`net` は正転の向きが正 */
  | { readonly kind: 'torque'; readonly isBackward: boolean; readonly gas: number; readonly resistance: number; readonly net: number; readonly relation: Relation }
  /** 動く部品の全体が受け取った勢い。負なら払った。`works` は、2 気筒以上のときの内訳 */
  | { readonly kind: 'energy'; readonly degrees: number; readonly change: number; readonly after: number; readonly works: Works | null }
  | { readonly kind: 'standing'; readonly rpm: number; readonly energy: number }
  /** 始まりに添える、2 番から後の気筒の始め方（DEF-11）。ロータリーでは、3 つの部屋のことも書く（10.6） */
  | { readonly kind: 'provisional' }
  /** ノッキングの実験の始まりに添える、本物のことと、計算していないこと（GEN-04） */
  | { readonly kind: 'knocking' }
  /** ディーゼルの実験の始まりに添える、調速機が無いこと */
  | { readonly kind: 'governor' }
  /** 水素の実験の始まりに添える、仮の値と、計算していないこと（8.6） */
  | { readonly kind: 'assumed' }
  /** ベルトのずれの実験の始まりに添える、ずれと、仮の値と、計算していないこと（9.6）。`tooth` は、1 コマの角度 */
  | { readonly kind: 'belt'; readonly slip: number; readonly tooth: number }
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
  /** 噴射は、軽油と水素で名前が違うので、分ける */
  readonly kind: EventKind | 'hydrogen-injection';
  readonly angle: number;
  readonly cylinder: number | null;
  /** ロータリーの、ほかの部屋の点火のとき、その次に点火する部屋の番号（1 から数える）。正転のまま終わった区間だけ（10.6） */
  readonly nextRoom: number | null;
}
export interface Story {
  /** 見ている気筒。1 気筒のエンジンなら null */
  readonly seat: Seat | null;
  readonly headline: Headline;
  readonly topics: readonly Topic[];
  readonly events: readonly Remaining[];
}
