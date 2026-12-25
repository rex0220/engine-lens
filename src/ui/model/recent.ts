import { CYCLE, type Engine, type HistoryRecord, inspect, type Point, type State, type Stroke, strokeAt, trace } from '../../engine';
import type { Passage } from '../../explain';
import type { Player } from './player';
import { travelled } from './reel';

// 直近の区間の、途中の値（docs/architecture.md 5.8）。波形・PV 線図・値の欄・解説で使う。
// いまの記録から 1,440° さかのぼるぶんだけを持ち、範囲から外れたら捨てる。

/** 途中の 1 点の、図に描く値。SI 単位で、回転数だけ rpm。 */
export interface Sample {
  /** 区間の初めからの時間（秒） */
  readonly elapsed: number;
  /** 区間のあるサイクルで数えた角度（度。0 以上 720 以下）。720° に着いた点は、0° にしない */
  readonly angle: number;
  readonly volume: number;
  readonly pressure: number;
  readonly temperature: number;
  readonly speed: number;
  /** 正味トルク */
  readonly torque: number;
}

/** 1 区間と、その途中の値。 */
export interface Section extends Passage {
  /** 終わりの記録の番号 */
  readonly position: number;
  /** 区間のあるサイクル。区間は 0° をまたがないので、1 つに決まる */
  readonly cycle: number;
  readonly stroke: Stroke;
  readonly samples: readonly Sample[];
  /** かかった時間（秒） */
  readonly elapsed: number;
  /** 台を揺らす力の、上下と横を合わせた大きさの最大（N） */
  readonly strongestShake: number;
}

/** 続いた区間。どちらも古い順で、`far` のすぐ後が `near`。 */
export interface Span {
  /** 直近の 720° ぶん */
  readonly near: readonly Section[];
  /** その前の 720° ぶん */
  readonly far: readonly Section[];
}

export interface Recent {
  /** 記録 `position` までの区間 */
  at(position: number): Span;
}

/** 状態から、図に描く値を読む。 */
export function sampleOf(engine: Engine, cycle: number, state: State, elapsed: number): Sample {
  const { volume, pressure, temperature, rpm, torque } = inspect(engine, state);
  return { elapsed, angle: (state.cycle - cycle) * CYCLE + state.angle, volume, pressure, temperature, speed: rpm, torque: torque.net };
}

/** 区間の中の燃焼。燃え終わった後の状態には残らないので、燃えている点から取る（1B-09）。 */
function burnIn(engine: Engine, points: readonly Point[]): Passage['burn'] {
  for (const { state } of points) {
    const { burn } = state.chambers[0];
    if (burn !== null) return { duration: burn.duration, isReal: inspect(engine, state).burning };
  }
  return null;
}

function sectionFrom(engine: Engine, from: State, position: number): Section {
  const traced = trace(engine, from);
  if (traced === null) throw new Error('記録にある区間を、計算し直せません');
  const { next, balance, events, points, highestPressure, elapsed, strongestShake } = traced;
  const cycle = Math.min(from.cycle, next.cycle);
  const samples = points.map(({ state, elapsed }) => sampleOf(engine, cycle, state, elapsed));
  const [first, last] = [samples[0], samples.at(-1)];
  return {
    position,
    from,
    next,
    balance,
    events,
    highestPressure,
    burn: burnIn(engine, points),
    cycle,
    stroke: strokeAt(((first?.angle ?? 0) + (last?.angle ?? 0)) / 2),
    samples,
    elapsed,
    strongestShake,
  };
}

/** 続いた区間の終わりから、720° に届くまでの区間。古い順。 */
export function lastCycleOf(sections: readonly Section[]): readonly Section[] {
  let sum = 0;
  let first = sections.length;
  while (first > 0 && sum < CYCLE) {
    first -= 1;
    const { from, next } = sections[first] as Section;
    sum += travelled(from, next);
  }
  return sections.slice(first);
}

/** 続いた区間の、進んだ角度の合計（度）と、平均の回転数。どちらも、向きによらない。時間が 0 なら、回転数は null（1A-07）。 */
export interface Average {
  readonly degrees: number;
  readonly rpm: number | null;
}
export function averageOf(sections: readonly Section[]): Average {
  const degrees = sections.reduce((sum, { from, next }) => sum + travelled(from, next), 0);
  const seconds = sections.reduce((sum, { elapsed }) => sum + elapsed, 0);
  return { degrees, rpm: seconds > 0 ? degrees / 6 / seconds : null };
}

const NOTHING: Span = Object.freeze({ near: [], far: [] });

export function createRecent(history: Pick<Player, 'engine' | 'oldest' | 'recordAt'>): Recent {
  const { engine } = history;
  /** 終わりの記録の番号から引く */
  let kept = new Map<number, Section>();
  let last: { readonly record: HistoryRecord; readonly span: Span } | null = null;

  return {
    at(position) {
      // まとめて進めている間に、始めたところの記録が消えることがある
      if (position < history.oldest) return last?.record.position === position ? last.span : NOTHING;
      const record = history.recordAt(position);
      if (last?.record === record) return last.span;
      const [near, far]: [Section[], Section[]] = [[], []];
      const used = new Map<number, Section>();
      // 向きによらず、進んだ大きさを足す。区間は途中で切らない（1A-07）
      for (let at = position, sum = 0; at > history.oldest && sum < 2 * CYCLE; at -= 1) {
        const { cause, state } = history.recordAt(at);
        if (cause.type !== 'section') continue;
        const { state: from } = history.recordAt(at - 1);
        const before = kept.get(at);
        const section = before?.from === from ? before : sectionFrom(engine, from, at);
        used.set(at, section);
        (sum < CYCLE ? near : far).push(section);
        sum += travelled(from, state);
      }
      kept = used;
      last = { record, span: { near: near.reverse(), far: far.reverse() } };
      return last.span;
    },
  };
}
