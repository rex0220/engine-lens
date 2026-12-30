import { cylinderAngle } from './cylinders';
import type { Engine } from './definition/compile';
import { isSameState, linkBetween } from './restore';
import { advance, type EngineEvent, type FailureReason } from './section';
import { initialState } from './start';
import { changesBetween, type ControlChanges, cylinderOf, type State, withControls } from './state';
import { hitOf } from './valves';

/** その記録ができた理由。`changes` は、実際に変わった操作の値。 */
export type Cause =
  | { readonly type: 'initial' }
  /** 渡された状態から始めた（共有 URL など） */
  | { readonly type: 'opened' }
  | { readonly type: 'section' }
  | { readonly type: 'control'; readonly changes: ControlChanges };

/** 履歴の 1 件。中まで凍結してあるので、外へそのまま渡せる。 */
export interface HistoryRecord {
  /** 初期状態を 0 とする通し番号。古い記録を捨てても、振り直さない */
  readonly position: number;
  readonly cause: Cause;
  readonly state: State;
  /** この記録までの区間で起きたこと。いちばん古い記録では空（AD-13） */
  readonly events: readonly EngineEvent[];
}

/** 進めなかった理由。止まっているか、弁がピストンに当たっているか、計算できない */
export type Halt = 'stopped' | 'collided' | FailureReason;

/** 履歴と、いまの位置（設計書 3.6）。 */
export interface Session {
  readonly engine: Engine;
  /** いまの位置の記録 */
  readonly current: HistoryRecord;
  /** 残っている記録の範囲 */
  readonly oldest: number;
  readonly latest: number;
  /** 渡された `before` を、使わなかったか。`state` とつながらないか、上限が 1 のとき */
  readonly droppedBefore: boolean;
  /** 残っている記録を読む。位置は動かさない。範囲の外なら例外 */
  record(position: number): HistoryRecord;
  /** 次の記録へ移る。最新位置では 1 区間計算する。進めなければ何も変えず、理由を返す */
  step(): Halt | null;
  /**
   * 選んだ気筒（0 から数える）の、次の上死点か下死点、または速さが 0 になるか弁がピストンに当たるまで、`step()` を繰り返す（STP-11・STP-15）。
   * 進めなくなれば、その理由を返す。無い番号なら例外
   */
  nextStroke(cylinder?: number): Halt | null;
  /** いまの記録で、`nextStroke()` が終わるか。区切って進めるときに、`step()` のたびに見る（BLD-09）。無い番号なら例外 */
  endsStroke(cylinder?: number): boolean;
  /** 1 つ前の記録へ移る。いちばん古い記録では何もせず、false を返す */
  stepBack(): boolean;
  /** 残っている記録へ移る。範囲の外なら例外 */
  seek(position: number): void;
  /** 操作を変える。過去位置なら、後の記録を捨てる。値が変わらなければ、何も変えずに false を返す */
  control(changes: ControlChanges): boolean;
  /** 定義の初めの状態だけの履歴に戻す。渡された状態から始めたときも同じ（STP-10） */
  reset(): void;
}

/** 履歴を始める状態。どちらも `restoreState()` を通したものを渡す（SHR-04）。 */
export interface Opening {
  readonly state: State;
  /** 直前の記録の状態 */
  readonly before?: State | undefined;
}
export interface SessionOptions {
  readonly limit?: number;
  readonly opening?: Opening;
}

export const DEFAULT_HISTORY_LIMIT = 100_000;

const NO_EVENTS: readonly EngineEvent[] = Object.freeze([]);
const INITIAL: Cause = Object.freeze({ type: 'initial' });
const OPENED: Cause = Object.freeze({ type: 'opened' });
const SECTION: Cause = Object.freeze({ type: 'section' });

/** 渡された状態から始める記録。`before` とつながれば 2 件、つながらなければ 1 件。 */
function openRecords(engine: Engine, { state, before }: Opening, limit: number): HistoryRecord[] {
  const first = (from: State): HistoryRecord =>
    Object.freeze({ position: 0, cause: isSameState(from, initialState(engine)) ? INITIAL : OPENED, state: from, events: NO_EVENTS });
  const link = before === undefined || limit < 2 ? null : linkBetween(engine, before, state);
  if (before === undefined || link === null) return [first(state)];
  return [first(before), Object.freeze({ position: 1, cause: link.cause, state, events: Object.freeze(link.events) })];
}

/** 履歴を作る。`opening` を渡さなければ、定義の初めの状態から始める。 */
export function createSession(engine: Engine, options: SessionOptions = {}): Session {
  const { limit = DEFAULT_HISTORY_LIMIT, opening } = options;
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('履歴の上限は、1 以上の整数にしてください');

  const start = (): HistoryRecord => Object.freeze({ position: 0, cause: INITIAL, state: initialState(engine), events: NO_EVENTS });
  // slots の head 番目からが、残っている記録。古い記録を 1 件捨てるたびに配列を詰めると遅いので、まとめて詰める
  let slots: (HistoryRecord | undefined)[] = opening === undefined ? [start()] : openRecords(engine, opening, limit);
  let head = 0;
  let oldest = 0;
  let position = slots.length - 1;
  const droppedBefore = opening?.before !== undefined && slots.length === 1;

  const latest = (): number => oldest + slots.length - head - 1;
  const record = (at: number): HistoryRecord => {
    const found = Number.isSafeInteger(at) && at >= oldest ? slots[head + at - oldest] : undefined;
    if (found === undefined) throw new RangeError(`記録 ${at} は残っていません（${oldest}〜${latest()}）`);
    return found;
  };
  const append = (cause: Cause, state: State, events: readonly EngineEvent[]): void => {
    slots.length = head + position - oldest + 1; // 過去位置なら、後の記録を捨てる
    position += 1;
    slots.push(Object.freeze({ position, cause, state, events }));
    if (slots.length - head <= limit) return;
    slots[head] = undefined;
    head += 1;
    oldest += 1;
    // 前の状態が無くなったので、区間の情報も持たせない（AD-13）
    slots[head] = Object.freeze({ ...record(oldest), events: NO_EVENTS });
    if (head >= limit) {
      slots = slots.slice(head);
      head = 0;
    }
  };

  const step = (): Halt | null => {
    if (position < latest()) {
      position += 1;
      return null;
    }
    const result = advance(engine, record(position).state);
    if (result.type === 'stopped' || result.type === 'collided') return result.type;
    if (result.type === 'failed') return result.reason;
    append(SECTION, result.next, result.events);
    return null;
  };

  const endsStroke = (cylinder = 0): boolean => {
    const { cause, state } = record(position);
    const [{ delay }] = cylinderOf(engine, state, cylinder);
    return cause.type === 'section' && (cylinderAngle(state.angle, delay, engine.period) % (engine.period / 4) === 0 || state.omega === 0 || hitOf(engine, state) !== null);
  };

  return {
    engine,
    droppedBefore,
    get current() {
      return record(position);
    },
    get oldest() {
      return oldest;
    },
    get latest() {
      return latest();
    },
    record,
    step,
    nextStroke(cylinder = 0) {
      cylinderOf(engine, record(position).state, cylinder); // 無い番号なら、進む前に例外にする
      for (;;) {
        const halt = step();
        if (halt !== null || endsStroke(cylinder)) return halt;
      }
    },
    endsStroke,
    stepBack() {
      if (position === oldest) return false;
      position -= 1;
      return true;
    },
    seek(at) {
      position = record(at).position;
    },
    control(changes) {
      const { state } = record(position);
      const next = withControls(state, changes);
      if (next === state) return false;
      append(Object.freeze({ type: 'control', changes: changesBetween(state.controls, next.controls) }), next, NO_EVENTS);
      return true;
    },
    reset() {
      slots = [start()];
      head = 0;
      oldest = 0;
      position = 0;
    },
  };
}
