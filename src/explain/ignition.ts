import type { ChamberState, Engine, EngineEvent, State } from '../engine';
import { angleIn } from './cylinder';

// 噴射・自然着火・ノッキングを、状態とできごとから読む（docs/architecture.md 7.5、UI-17）。

type EventOf<K extends EngineEvent['kind']> = Extract<EngineEvent, { readonly kind: K }>;
const eventOf = <K extends EngineEvent['kind']>(events: readonly EngineEvent[], kind: K, cylinder: number): EventOf<K> | null =>
  events.find((event): event is EventOf<K> => event.kind === kind && event.cylinder === cylinder) ?? null;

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

/** 波形の上に印を付ける、自然着火とノッキング。early は、ガソリンの、火花より前の自然着火 */
export interface IgnitionMark {
  readonly kind: 'ignition' | 'early' | 'knock';
  /** 選んだ気筒の角度（度） */
  readonly angle: number;
}
/** できごとのうち、印を付けるもの。 */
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
