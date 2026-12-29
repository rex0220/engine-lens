import { type ChamberState, type Engine, type EngineEvent, isHydrogen, type State } from '../engine';
import { angleIn } from './cylinder';
import { endsOf } from './strokes';

// 噴射・自然着火・ノッキングを、状態とできごとから読む（docs/architecture.md 7.5、UI-17）。

export type EventOf<K extends EngineEvent['kind']> = Extract<EngineEvent, { readonly kind: K }>;
export const eventOf = <K extends EngineEvent['kind']>(events: readonly EngineEvent[], kind: K, cylinder: number): EventOf<K> | null =>
  events.find((event): event is EventOf<K> => event.kind === kind && event.cylinder === cylinder) ?? null;

/** 自然着火（軽油の着火と、ガソリンのノッキング）を計算するか。水素の、熱い所での着火は、別のもの（hydrogen.ts） */
export const canAutoignite = (engine: Engine): boolean => engine.ignitionDelay !== null && !isHydrogen(engine);

/** 自然着火の、いまのようす。waiting は、噴いた軽油が火を待っている。lit は、自然に火が付いた後（次に 180° を通るまで）。どちらでもないか、計算しない実験なら null */
export type IgnitionPhase = 'waiting' | 'lit' | null;
export function phaseOf({ autoignition }: ChamberState): IgnitionPhase {
  if (autoignition === null) return null;
  if (autoignition.injected !== null) return 'waiting';
  return autoignition.progress >= 1 ? 'lit' : null;
}

/** 1 区間で、選んだ気筒に、もう起きたこと。図が区間の途中を見せているなら、これから起きることは入れない。 */
export interface Happened {
  readonly spark: boolean;
  readonly injection: boolean;
  readonly ignition: EventOf<'ignition'> | null;
  readonly knock: EventOf<'knock'> | null;
}
export function happenedIn({ state, events }: { readonly state: State; readonly events: readonly EngineEvent[] }, cylinder: number): Happened {
  const content = state.chambers[cylinder] as ChamberState;
  const isLit = phaseOf(content) === 'lit';
  return {
    spark: content.fired && eventOf(events, 'spark', cylinder) !== null,
    injection: content.fired && eventOf(events, 'injection', cylinder) !== null,
    ignition: isLit ? eventOf(events, 'ignition', cylinder) : null,
    knock: isLit ? eventOf(events, 'knock', cylinder) : null,
  };
}

/** 軽油の着火の遅れ。`angle` は、噴いた角度から付いた角度までの差（度）で、逆向きに回っていて付いたときは null（2bR-02）。`age` は時間（秒） */
export interface Delay {
  readonly angle: number | null;
  readonly age: number;
}
/** `state` は、着火した区間の、着火した後の状態。ガソリンなら null */
export function delayOf(engine: Engine, state: State, { angle, waited }: EventOf<'ignition'>, cylinder: number): Delay | null {
  if (waited === null) return null;
  // 区間の中では、回る向きは変わらない。着火の後で角度が減っていれば、逆向き
  const moved = angleIn(engine, state, cylinder) - angle;
  const isBackward = moved < 0 || (moved === 0 && state.omega < 0);
  return { angle: isBackward ? null : angle - waited.angle, age: waited.age };
}

/** 1 区間の、両端の状態と、起きたこと。 */
export interface Between {
  readonly from: State;
  readonly next: State;
  readonly events: readonly EngineEvent[];
}
/** 噴いた軽油に、火が付かないまま、待つのが終わった。 */
export interface Unlit {
  /** exhausted は、付かないまま排気弁が開いた。turned は、付く前に逆転して、圧縮の始まりまで戻った */
  readonly why: 'exhausted' | 'turned';
  /** 噴いた角度（度） */
  readonly injected: number;
  /** 着火の進み。turned では、もう 0 に戻っている */
  readonly progress: number;
}
/**
 * この区間で、火を待つのが、付かずに終わったか。できごとは無いので、両端の状態から決める（7.3）。
 * 噴いてから、排気弁が開くか 180° に戻るまでは、必ず 60° 以上ある（噴くのは 300〜380°、排気弁が開くのは 440° から）ので、噴いた区間のうちには終わらない
 */
export function unlitIn(engine: Engine, { from, next, events }: Between, cylinder: number): Unlit | null {
  const [before, after] = [from, next].map(({ chambers }) => chambers[cylinder] as ChamberState) as [ChamberState, ChamberState];
  const injected = before.autoignition?.injected?.angle;
  if (injected === undefined || after.autoignition === null || after.autoignition.injected !== null || eventOf(events, 'ignition', cylinder) !== null) return null;
  const [start, end] = endsOf(engine, { from, next }, cylinder);
  return { why: end < start ? 'turned' : 'exhausted', injected, progress: after.autoignition.progress };
}

/** 続いた区間の中の、いちばん新しいノッキング（7.5）。early は、火花より前の自然着火。unknown は、記録が足りず、起きていないとは言えない */
export type Knocking =
  | { readonly kind: 'knock'; readonly angle: number; readonly left: number }
  | { readonly kind: 'early'; readonly angle: number }
  | { readonly kind: 'none' | 'unknown' };
/** `isWhole` は、区間が 1 サイクルぶん揃っているか */
export function knockingIn(sections: readonly Between[], isWhole: boolean, cylinder: number): Knocking {
  const found = sections.flatMap(({ events }) => events.filter((event) => event.cylinder === cylinder)).flatMap((event): readonly Knocking[] => {
    if (event.kind === 'knock') return [{ kind: 'knock', angle: event.angle, left: event.left }];
    return event.kind === 'ignition' ? [{ kind: 'early', angle: event.angle }] : [];
  });
  return found.at(-1) ?? { kind: isWhole ? 'none' : 'unknown' };
}

/** 続いた区間の中の、いちばん新しい着火の遅れ（7.5）。waiting だけは、いまの状態から決める */
export type Lag =
  | { readonly kind: 'lit'; readonly injected: number; readonly angle: number; readonly delay: Delay }
  | { readonly kind: 'exhausted'; readonly progress: number }
  | { readonly kind: 'turned' }
  | { readonly kind: 'waiting'; readonly injected: number }
  | { readonly kind: 'none' | 'unknown' };
/** `state` は、いまの状態。待っている間に操作して共有した URL では、開いた直後に区間が無い（2bC-02） */
export function lagIn(engine: Engine, state: State, sections: readonly Between[], isWhole: boolean, cylinder: number): Lag {
  const ends = sections.flatMap((section): readonly Lag[] => {
    const lit = eventOf(section.events, 'ignition', cylinder);
    const delay = lit && delayOf(engine, section.next, lit, cylinder);
    if (lit?.waited && delay) return [{ kind: 'lit', injected: lit.waited.angle, angle: lit.angle, delay }];
    const unlit = unlitIn(engine, section, cylinder);
    if (unlit === null) return [];
    return [unlit.why === 'turned' ? { kind: 'turned' } : { kind: 'exhausted', progress: unlit.progress }];
  });
  const waiting = (state.chambers[cylinder] as ChamberState).autoignition?.injected;
  return ends.at(-1) ?? (waiting ? { kind: 'waiting', injected: waiting.angle } : { kind: isWhole ? 'none' : 'unknown' });
}

/** 波形の上に印を付けるもの。early は、ガソリンの、火花より前の自然着火。intake は、水素の、吸気中の着火。injection は、水素の直噴。collision は、弁とピストンの衝突（belt.ts） */
export interface IgnitionMark {
  readonly kind: 'ignition' | 'early' | 'knock' | 'intake' | 'injection' | 'collision';
  /** 選んだ気筒の角度（度） */
  readonly angle: number;
}
/** 軽油とガソリンのできごとのうち、印を付けるもの。軽油の噴射は、入れない（図の左に、名前のある行がある）。 */
export const marksIn = (events: readonly EngineEvent[], cylinder: number): readonly IgnitionMark[] =>
  events.flatMap((event): readonly IgnitionMark[] => {
    if (event.cylinder !== cylinder) return [];
    if (event.kind === 'knock') return [{ kind: 'knock', angle: event.angle }];
    return event.kind === 'ignition' ? [{ kind: event.waited === null ? 'early' : 'ignition', angle: event.angle }] : [];
  });

interface Reach {
  readonly from: number;
  readonly to: number;
}
const widened = (reach: Reach | null, angle: number): Reach => (reach === null ? { from: angle, to: angle } : { from: Math.min(reach.from, angle), to: Math.max(reach.to, angle) });

/** 噴いてから、火を待っている間に通った、角度の範囲（度）。 */
export interface Wait extends Reach {
  /** waiting は、まだ待っている。unlit は、付かずに終わった */
  readonly result: 'lit' | 'waiting' | 'unlit';
}
/**
 * 火を待っている間を、途中の値 `points` を時間の順にたどって決める。古い順。
 * 逆転すると同じ角度を 2 回通るので、噴いた角度と付いた角度の間とは限らない（7.5）。
 */
export function waitsIn(points: readonly { readonly angle: number; readonly ignition: IgnitionPhase }[]): readonly Wait[] {
  const waits: Wait[] = [];
  let open: Reach | null = null;
  for (const { angle, ignition } of points) {
    if (open === null && ignition !== 'waiting') continue;
    const reach = widened(open, angle);
    if (ignition !== 'waiting') waits.push({ ...reach, result: ignition ?? 'unlit' });
    open = ignition === 'waiting' ? reach : null;
  }
  return open === null ? waits : [...waits, { ...open, result: 'waiting' }];
}
