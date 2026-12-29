import { type ChamberState, type Engine, type EngineEvent, inspect, type Reading, type State, type Surge, type Trace } from '../engine';
import { angleIn } from './cylinder';
import { eventOf, type IgnitionMark } from './ignition';
import { endsOf } from './strokes';

// 水素の、吸気中の着火と、直噴と、バックファイアを、できごとと途中の値から読む（docs/architecture.md 8.3・8.5・8.6、UI-18）。

/** これより少ししか戻らなかった区間は、「バックファイア」と呼ばない（kg）（AD-45） */
export const LEAST_BACKFIRE = 1e-7;
/** 「バックファイア」と書く区間か。`returned` は、1 区間に、吸気中に付いた火のために吸気側へ戻ったガス（kg）。水素でなければ null */
export const isBackfire = (returned: number | null): returned is number => returned !== null && returned >= LEAST_BACKFIRE;

/** 図に見せている瞬間 */
interface Moment {
  readonly state: State;
  /** 見せている区間で起きたこと。角度は、気筒の角度 */
  readonly events: readonly EngineEvent[];
  /** 区間の初めからの時間（秒）。記録の角度で止まっていれば null */
  readonly elapsed: number | null;
}
/**
 * 見せている区間のできごとのうち、選んだ気筒に、もう起きたもの（2cB-07）。
 * 吸気中の着火は、1 区間に何度も起きるので、状態の印でなく、角度で決める。区間の中では、回る向きは変わらない。
 */
export function passedIn(engine: Engine, { state, events, elapsed }: Moment, cylinder: number): readonly EngineEvent[] {
  const own = events.filter((event) => event.cylinder === cylinder);
  if (elapsed === null) return own;
  // 速さが 0 なのは、区間の初めか終わりだけ
  if (state.omega === 0) return elapsed > 0 ? own : [];
  const angle = angleIn(engine, state, cylinder);
  return own.filter((event) => {
    const moved = (angle - event.angle) * Math.sign(state.omega);
    // 1 区間は 15° までなので、大きく離れていれば、0° をまたいでいる
    return moved >= 0 ? moved < 180 : moved < -180;
  });
}

/** 水素のできごとのうち、波形の上に印を付けるもの。 */
export const hydrogenMarksIn = (events: readonly EngineEvent[], cylinder: number): readonly IgnitionMark[] =>
  events.flatMap(({ kind, angle, cylinder: owner }): readonly IgnitionMark[] => {
    if (owner !== cylinder) return [];
    if (kind === 'intake-ignition') return [{ kind: 'intake', angle }];
    return kind === 'injection' ? [{ kind, angle }] : [];
  });

/** 正転で吸気弁が閉じたとき、作動室に入っていたもの。直噴なら、噴いた後のもの。 */
export interface Charge {
  /** 空気の質量（kg） */
  readonly air: number;
  /** 水素が、ガスの体積に占める割合。0〜1 */
  readonly share: number;
  /** その吸気で、火が付いていたか */
  readonly isLit: boolean;
  /** 直噴で噴いた水素の質量（kg）と、その直前と直後の圧力（Pa）。噴いていなければ null */
  readonly injection: { readonly mass: number; readonly from: number; readonly to: number } | null;
}
/** 1 区間の、水素のこと（8.6）。 */
export interface HydrogenNews {
  /** 吸気中に付いた火のために、吸気側へ戻ったガス（kg） */
  readonly returned: number;
  /** 吸気中に、最後に火が付いた瞬間の圧力と、その後の、区間の終わりまでの最高。付いていなければ null */
  readonly fire: Surge | null;
  readonly charge: Charge | null;
  /** 火花で始まった燃焼。火花が出ていなければ null。吸気中に付いた火が、同じ区間で燃え終わることがあるので、分けて持つ */
  readonly spark: { readonly duration: number; readonly isReal: boolean } | null;
}

/** 途中の値から、水素のことを読む。できごとの起きた所の点は、間引かれずに必ずある（8.3）。水素でなければ null */
export function newsIn(engine: Engine, { points, events, returned, next }: Trace, cylinder: number): HydrogenNews | null {
  const mass = returned[cylinder] ?? null;
  if (mass === null) return null;
  const states = points.map(({ state }) => state);
  const read = (i: number): Reading => inspect(engine, states[i] as State, cylinder);
  /** 当てはまる最後の点。無ければ -1 */
  const lastOf = (isIt: (content: ChamberState, state: State) => boolean): number => states.map((state) => isIt(state.chambers[cylinder] as ChamberState, state)).lastIndexOf(true);
  const fuelAt = (i: number): number => states[i]?.chambers[cylinder]?.fuel ?? 0;

  const fire = (): Surge | null => {
    // 進みが 1 の点は、火の付く直前にだけある
    const at = lastOf(({ autoignition }) => (autoignition?.progress ?? 0) >= 1);
    if (at < 0) return null;
    const pressures = states.slice(at).map((state) => inspect(engine, state, cylinder).pressure);
    return { from: pressures[0] as number, highest: Math.max(...pressures) };
  };
  const charge = (): Charge | null => {
    const closed = events.find((event) => event.kind === 'intake-close' && event.cylinder === cylinder);
    const [start, end] = endsOf(engine, { from: states[0] as State, next }, cylinder);
    // 逆に回っているときの「閉じる」は、開く角度のほう
    if (closed === undefined || end < start) return null;
    const injected = eventOf(events, 'injection', cylinder);
    const gaps = states.map((state) => Math.abs(angleIn(engine, state, cylinder) - closed.angle));
    // 噴いたときは、同じ時刻に並ぶ、噴く直前と直後の 2 つの点の、後のほう。無ければ、閉じた角度にいちばん近い点の、後のほう。
    // 「ほぼ同じ角度の、最後の点」を選ぶと、すぐ後の区間の終わりと取り違える（2cC-01・2cS-01）
    const at = injected === null ? gaps.lastIndexOf(Math.min(...gaps)) : states.findIndex((state, i) => state.time === states[i - 1]?.time && fuelAt(i) > fuelAt(i - 1));
    const { pressure, hydrogen } = read(at);
    return {
      air: hydrogen?.air ?? 0,
      share: hydrogen?.share ?? 0,
      isLit: states[at]?.chambers[cylinder]?.hydrogen?.lit !== 'none',
      injection: injected === null ? null : { mass: injected.injected, from: read(at - 1).pressure, to: pressure },
    };
  };
  const spark = (): HydrogenNews['spark'] => {
    if (eventOf(events, 'spark', cylinder) === null) return null;
    const at = lastOf(({ fired, burn }) => fired && burn?.age === 0);
    const burn = states[at]?.chambers[cylinder]?.burn;
    return burn ? { duration: burn.duration, isReal: read(at).burning } : null;
  };
  return { returned: mass, fire: fire(), charge: charge(), spark: spark() };
}

/** 水素のことを読んだ区間 */
interface Read {
  readonly events: readonly EngineEvent[];
  readonly highestPressure: number;
  readonly hydrogen: HydrogenNews | null;
}
/** 続いた区間で、いちばん新しく、正転で吸気弁が閉じたとき。無ければ null */
export const chargeIn = (sections: readonly Read[]): Charge | null => sections.flatMap(({ hydrogen }) => hydrogen?.charge ?? []).at(-1) ?? null;
/** 続いた区間で、火のために戻ったガスの合計（kg） */
export const returnedIn = (sections: readonly Read[]): number => sections.reduce((sum, { hydrogen }) => sum + (hydrogen?.returned ?? 0), 0);

/**
 * 続いた区間の、バックファイアのようす（8.5 の「前と後」）。
 * lit は、火は付いたが、「バックファイア」と書く区間が無い。unknown は、記録が足りず、起きていないとは言えない
 */
export type Backfire =
  /** `count` は、火の付いた回数。0 なら、付いたのはこの範囲より前。`highest` は、火の付いた区間と、戻った区間の、最高圧力 */
  | { readonly kind: 'returned'; readonly count: number; readonly highest: number; readonly mass: number }
  | { readonly kind: 'lit'; readonly count: number; readonly hasReturned: boolean }
  | { readonly kind: 'none' | 'unknown' };
/** `isWhole` は、区間が 1 サイクルぶん揃っているか */
export function backfireIn(sections: readonly Read[], isWhole: boolean, cylinder: number): Backfire {
  const countIn = ({ events }: Read): number => events.filter((event) => event.kind === 'intake-ignition' && event.cylinder === cylinder).length;
  const count = sections.reduce((sum, section) => sum + countIn(section), 0);
  const mass = returnedIn(sections);
  const isBack = ({ hydrogen }: Read): boolean => isBackfire(hydrogen?.returned ?? null);
  if (sections.some(isBack)) {
    const burning = sections.filter((section) => isBack(section) || countIn(section) > 0);
    return { kind: 'returned', count, highest: Math.max(...burning.map(({ highestPressure }) => highestPressure)), mass };
  }
  if (count > 0) return { kind: 'lit', count, hasReturned: mass > 0 };
  return { kind: isWhole ? 'none' : 'unknown' };
}
