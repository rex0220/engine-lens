import { type Collision, type ControlKey, controlOf, type Controls, type EventKind, isDiesel, isHydrogen, RADIANS_PER_SECOND_PER_RPM, type Shake, shakeOrders, type State, type Stroke, strokeBetween } from '../../engine';
import { type Backfire, backfireIn, canAutoignite, type Charge, chargeIn, collisionOf, cycleOf, endsOf, type Ignition, ignitionOf, type Knocking, knockingIn, type Lag, lagIn, type ValveNews } from '../../explain';
import { CONTROL_KEYS, differing, type SettingKey, type Settings } from '../../share/experiment';
import type { Player } from './player';
import { type Average, averageOf, createRecent, type Section, type Shelf } from './recent';

// 組み替えの前と後（docs/architecture.md 5.11・6.6・9.5・10.5）。どちらも、履歴のいちばん新しい記録の値とする。

/**
 * 行程と角度を読む気筒。見ている気筒を替えても、気筒の数の違う「前」と比べても同じになるように、いつも 1 番とする（2aB-03）。
 * 1 番の気筒の角度は、クランクの角度と同じ
 */
const FIRST = 0;

/** 初めて速さが 0 になったところ。行程・角度・点火の前か後かは、1 番の気筒のもの。 */
export interface Zero {
  /** collided は、弁がピストンに当たるのと同時に 0 になった */
  readonly kind: 'reversed' | 'stopped' | 'collided';
  /** 区間のあるサイクル */
  readonly cycle: number;
  readonly stroke: Stroke;
  /** 0 以上 `engine.period` 以下 */
  readonly angle: number;
  readonly isBackward: boolean;
  /** 点火の前か後か。正転の圧縮だけに付ける（5.9） */
  readonly ignition: Ignition | null;
}

/** 直近の 1 サイクルで、いちばん新しく、正転で吸気弁が閉じたとき（8.5）。open は、閉じていない。unknown は、記録が足りない */
export type Closing =
  /** `rate` は、1 秒あたりに入った空気（kg/s）。1 サイクルに届かないか、途中で速さが 0 になったか、その吸気で火が付いていれば null */
  | { readonly kind: 'closed'; readonly charge: Charge; readonly rate: number | null }
  | { readonly kind: 'open' | 'unknown' };

/** 弁とピストン（9.5）。apart は、当たっていない。unknown は、記録が 1 サイクルに届かない */
export type Contact =
  | ({ readonly kind: 'hit' } & Collision)
  | ({ readonly kind: 'apart' } & Pick<ValveNews['narrowest'], 'valves' | 'clearance'>)
  | { readonly kind: 'unknown' };

/** 直近の 1 サイクルに燃えた熱の、行き先（UI-22、10.5）。割合は、燃えた熱に対するもので、足しても 1 にならない。little は、燃えた熱がほとんど無い。unknown は、記録が 1 サイクルに届かない */
export type Heat = { readonly kind: 'shares'; readonly work: number; readonly wall: number } | { readonly kind: 'little' | 'unknown' };

/** 動かした結果。 */
export interface Outcome {
  /** 組み立てた値 */
  readonly settings: Settings;
  /** 終わりの操作の値 */
  readonly controls: Controls;
  /** 途中で操作を変えたか */
  readonly isControlled: boolean;
  /** 初めて速さが 0 になったところ。残っている記録の中に無ければ null */
  readonly zero: Zero | null;
  /** 始めからの記録が、そろっていないか。古い記録が捨てられたか、共有 URL で途中から始めたとき */
  readonly isCut: boolean;
  /** 共有 URL で途中から始めたか。`isControlled` が偽でも、それより前に変えて戻したかもしれない */
  readonly isOpened: boolean;
  /** 何サイクル目の値か */
  readonly cycle: number;
  /** 直近の 1 サイクルぶん */
  readonly average: Average;
  /** 同じ範囲の、全気筒の中の最高圧力と、台を揺らす力の最大。まだ進めていなければ null */
  readonly highestPressure: number | null;
  readonly strongestShake: number | null;
  /** 同じ範囲の、回転の揺れ（割合）。まだ求められなければ null */
  readonly swing: number | null;
  /** 同じ範囲に燃えた熱の、行き先 */
  readonly heat: Heat;
  /** 平均の回転数で一定に回るときの、偶力の大きさ（N·m）。まだ求められなければ null */
  readonly couples: { readonly first: number; readonly second: number } | null;
  /** 同じ範囲の、いちばん新しいノッキングと、着火の遅れ（7.5）。計算しない実験なら null */
  readonly knock: Knocking | null;
  readonly delay: Lag | null;
  /** 同じ範囲の、吸気弁が閉じたときの空気と、バックファイア（8.5）。水素でなければ null */
  readonly closing: Closing | null;
  readonly backfire: Backfire | null;
  /** 弁とピストンが当たったか。当たっていなければ、同じ範囲の、いちばん狭いすき間。計算しない実験なら null */
  readonly contact: Contact | null;
}

/** 比べる値の違い。`end` は、終わりの操作の値の違い */
export interface Difference {
  readonly kind: 'setting' | 'start' | 'end';
  readonly key: SettingKey;
}

function zeroAt(player: Player, position: number): Zero {
  const { state: from } = player.recordAt(position - 1);
  const { state: next, events } = player.recordAt(position);
  const [start, end] = endsOf(player.engine, { from, next }, FIRST);
  const has = (wanted: EventKind): boolean => events.some(({ kind }) => kind === wanted);
  return {
    kind: has('collision') ? 'collided' : has('reversed') ? 'reversed' : 'stopped',
    cycle: cycleOf({ from, next }),
    stroke: strokeBetween(start, end, player.engine.period),
    angle: end,
    isBackward: end < start,
    ignition: ignitionOf(player.engine, { from, next }, FIRST),
  };
}

/** 回転の揺れ（UI-15）: いちばん速いときと遅いときの差 ÷ 平均。1 サイクル（`period` 度）に届かないか、途中で速さが 0 になれば null。 */
export function swingOf(sections: readonly Section[], period: number): number | null {
  const { degrees, rpm } = averageOf(sections, period);
  const slowest = Math.min(...sections.map((section) => section.slowest));
  if (rpm === null || degrees < period || slowest === 0) return null;
  return (Math.max(...sections.map(({ fastest }) => fastest)) - slowest) / (rpm * RADIANS_PER_SECOND_PER_RPM);
}
/** 平均の回転数で一定に回るときの、一次と二次の偶力。上下と横を合わせた大きさ。 */
function couplesOf({ engine }: Player, rpm: number | null): Outcome['couples'] {
  if (rpm === null) return null;
  const { first, second } = shakeOrders(engine, rpm).balanced;
  const sizeOf = ({ couple }: Shake): number => Math.hypot(couple.vertical, couple.horizontal);
  return { first: sizeOf(first), second: sizeOf(second) };
}

/** 1 サイクルに燃えた熱がこれより少なければ、割合を出さない（J）。点火しなくても、絞りを閉じた後に、ごくわずかに燃え残ることがある（3aB-01） */
const LEAST_HEAT = 1;
/** 燃えた熱の行き先。全気筒の合計から求める。仕事は、摩擦と負荷に渡る前のもの。切り詰めないので、負にも、1 より大きくもなる */
export function heatOf(sections: readonly Section[], isWhole: boolean): Heat {
  if (!isWhole) return { kind: 'unknown' };
  const sumOf = (key: 'burnHeat' | 'gasWork' | 'wallHeat'): number => sections.reduce((sum, { balance: { chambers } }) => sum + chambers.reduce((own, each) => own + each[key], 0), 0);
  const burned = sumOf('burnHeat');
  return burned < LEAST_HEAT ? { kind: 'little' } : { kind: 'shares', work: sumOf('gasWork') / burned, wall: sumOf('wallHeat') / burned };
}

/** 自然着火の結果。ノッキングはガソリン、着火の遅れは軽油だけ */
function ignitionsIn({ engine }: Player, state: State, sections: readonly Section[], isWhole: boolean): Pick<Outcome, 'knock' | 'delay'> {
  if (isDiesel(engine)) return { knock: null, delay: lagIn(engine, state, sections, isWhole, FIRST) };
  return { knock: canAutoignite(engine) ? knockingIn(sections, isWhole, FIRST) : null, delay: null };
}

/** 水素の結果（8.5）。回転数が違うと、1 回あたりだけでは比べられないので、1 秒あたりも求める */
function hydrogenIn({ engine }: Player, sections: readonly Section[], isWhole: boolean): Pick<Outcome, 'closing' | 'backfire'> {
  if (!isHydrogen(engine)) return { closing: null, backfire: null };
  const charge = chargeIn(sections);
  const isSteady = isWhole && !charge?.isLit && sections.every(({ slowest }) => slowest > 0);
  const seconds = sections.reduce((sum, { elapsed }) => sum + elapsed, 0);
  return {
    closing: charge === null ? { kind: isWhole ? 'open' : 'unknown' } : { kind: 'closed', charge, rate: isSteady ? charge.air / seconds : null },
    backfire: backfireIn(sections, isWhole, FIRST),
  };
}

/** 弁とピストンの結果（9.5）。当たっているかは、状態から見る。当たった区間の記録が無くても、同じことが書ける */
function contactIn({ engine }: Player, state: State, sections: readonly Section[], isWhole: boolean): Contact | null {
  if (engine.valveTrain === null) return null;
  const hit = collisionOf(engine, state);
  if (hit !== null) return { kind: 'hit', ...hit };
  const [first, ...others] = sections.flatMap(({ valves }) => valves?.narrowest ?? []);
  if (!isWhole || first === undefined) return { kind: 'unknown' };
  const { valves, clearance } = others.reduce((best, each) => (each.clearance < best.clearance ? each : best), first);
  return { kind: 'apart', valves, clearance };
}

export interface Comparer {
  /** いまの結果。`Run` の間は、図が一度でも見せ終えた記録まで。`fill()` の途中なら、求めた所までの結果 */
  readonly outcome: Outcome;
  /** 結果に使う区間を、時間のあるだけ求める。そろえば true。`least` は、時間が無くても求める区間の数（11.6） */
  readonly fill: (hasTime: () => boolean, least?: number) => boolean;
  readonly isFilling: boolean;
  /** 残りをその場で求めて、結果を返す。実験を離れる前に使う */
  readonly finish: () => Outcome;
}

/** `settings` は、組み立てた値（AD-29）。`shelf` は、図と見せ合う、計算し直した区間 */
export function createComparer(player: Player, settings: Settings, shelf?: Shelf): Comparer {
  // 図は、いまの記録のまわりを見ている。同じ控えを使うと、過去を見ている間、互いに捨て合う
  const recent = createRecent(player, shelf);
  /** 結果を見る記録。まとめて進めている間は、図と同じく、始めたところのまま */
  let target = player.recordAt(player.seen);
  const aim = (): void => {
    if (player.motion !== 'skip') target = player.recordAt(player.seen);
  };
  const fill: Comparer['fill'] = (hasTime, least) => {
    aim();
    return recent.fill(target.position, hasTime, least);
  };
  const read = (): Outcome => {
    aim();
    const { engine: { period }, oldest, firstZero, firstControl, isOpened } = player;
    const { position, state } = target;
    const { near } = recent.at(position, FIRST);
    const average = averageOf(near, period);
    const isWhole = average.degrees >= period;
    const most = (values: readonly number[]): number | null => (values.length === 0 ? null : Math.max(...values));
    return {
      settings,
      controls: state.controls,
      isControlled: firstControl !== null && firstControl <= position,
      zero: firstZero === null || firstZero > position ? null : zeroAt(player, firstZero),
      isCut: isOpened || oldest > 0,
      isOpened,
      cycle: near.at(-1)?.cycle ?? state.cycle,
      average,
      highestPressure: most(near.map(({ highestOfAll }) => highestOfAll)),
      strongestShake: most(near.map(({ strongestShake }) => strongestShake)),
      swing: swingOf(near, period),
      heat: heatOf(near, isWhole),
      couples: couplesOf(player, average.rpm),
      ...ignitionsIn(player, state, near, isWhole),
      ...hydrogenIn(player, near, isWhole),
      contact: contactIn(player, state, near, isWhole),
    };
  };
  return {
    get outcome() {
      return read();
    },
    fill,
    get isFilling() {
      return recent.isFilling;
    },
    finish() {
      fill(() => true);
      return read();
    },
  };
}

/** 前と後の、値の違い。組み替えの値、操作の初めの値、終わりの操作の値の順。 */
export function differencesBetween(before: Outcome, after: Outcome): readonly Difference[] {
  const isControl = (key: SettingKey): key is ControlKey => CONTROL_KEYS.some((each) => each === key);
  return [
    ...differing(before.settings, after.settings).map((key) => ({ kind: isControl(key) ? 'start' : 'setting', key }) as const),
    ...CONTROL_KEYS.filter((key) => controlOf(before.controls, key) !== controlOf(after.controls, key)).map((key) => ({ kind: 'end', key }) as const),
  ];
}
