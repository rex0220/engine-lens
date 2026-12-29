import { type ChamberState, type Engine, type HistoryRecord, inspect, type State, type Stroke, strokeBetween, trace, type Trace } from '../../engine';
import { angleIn, cylinderCycle, eventOf, type IgnitionPhase, newsIn, type Passage, phaseOf, valveNewsIn } from '../../explain';
import type { Player } from './player';
import { travelled } from './reel';

// 直近の区間の、途中の値（docs/architecture.md 5.8）。波形・PV 線図・値の欄・解説で使う。
// いまの記録から 2 サイクル（ピストンなら 1,440°）さかのぼるぶんだけを持ち、範囲から外れたら捨てる。
// 計算の結果は気筒によらないので、見る気筒を替えても、計算し直さない（6.5）。

/** 途中の 1 点の、図に描く値。SI 単位で、回転数だけ rpm。速さと正味トルクのほかは、選んだ気筒のもの。 */
export interface Sample {
  /** 区間の初めからの時間（秒） */
  readonly elapsed: number;
  /** 区間のあるサイクルで数えた、気筒の角度（度。0 以上 `engine.period` 以下）。サイクルの終わりに着いた点は、0° にしない */
  readonly angle: number;
  readonly volume: number;
  readonly pressure: number;
  readonly temperature: number;
  readonly speed: number;
  /** 正味トルク（全体）と、選んだ気筒のガスのトルク */
  readonly torque: number;
  readonly cylinderTorque: number;
  /** 自然着火のようす（7.5） */
  readonly ignition: IgnitionPhase;
}

/** 1 区間と、選んだ気筒の途中の値。 */
export interface Section extends Passage {
  /** 終わりの記録の番号 */
  readonly position: number;
  /** 区間のあるサイクル。気筒の吸気の上死点で替わる。区間は、気筒の 0° をまたがないので、1 つに決まる */
  readonly cycle: number;
  readonly stroke: Stroke;
  readonly samples: readonly Sample[];
  /** かかった時間（秒） */
  readonly elapsed: number;
  /** 全気筒の中の、最高圧力（Pa） */
  readonly highestOfAll: number;
  /** 台を揺らす力の、上下と横を合わせた大きさの最大（N） */
  readonly strongestShake: number;
  /** いちばん速いときと遅いときの、回転の速さの大きさ（rad/s） */
  readonly fastest: number;
  readonly slowest: number;
}

/** 続いた区間。どちらも古い順で、`far` のすぐ後が `near`。 */
export interface Span {
  /** 直近の 1 サイクルぶん */
  readonly near: readonly Section[];
  /** その前の 1 サイクルぶん */
  readonly far: readonly Section[];
}

export interface Recent {
  /** 記録 `position` までの区間。`cylinder` は、途中の値を読む気筒（0 から数える） */
  at(position: number, cylinder?: number): Span;
}

/** 状態から、図に描く値を読む。`cycle` は、角度を数える気筒のサイクル。 */
export function sampleOf(engine: Engine, cycle: number, state: State, elapsed: number, cylinder = 0): Sample {
  const { volume, pressure, temperature, rpm, torque } = inspect(engine, state, cylinder);
  const angle = (cylinderCycle(engine, state, cylinder) - cycle) * engine.period + angleIn(engine, state, cylinder);
  return { elapsed, angle, volume, pressure, temperature, speed: rpm, torque: torque.net, cylinderTorque: torque.cylinderGas, ignition: phaseOf(state.chambers[cylinder] as ChamberState) };
}

/** 区間の中の燃焼。燃え終わった後の状態には残らないので、燃えている点から取る（1B-09）。 */
function burnIn(engine: Engine, { points }: Trace, cylinder: number): Passage['burn'] {
  for (const { state } of points) {
    const burn = state.chambers[cylinder]?.burn ?? null;
    if (burn !== null) return { duration: burn.duration, isReal: inspect(engine, state, cylinder).burning };
  }
  return null;
}

/** 軽油を噴いた瞬間の、空気の温度。噴いた所の点は、間引かれずに必ずある（5.3）。 */
function airIn(engine: Engine, { points, events }: Trace, cylinder: number): Passage['air'] {
  if (eventOf(events, 'injection', cylinder) === null) return null;
  const point = points.find(({ state }) => state.chambers[cylinder]?.autoignition?.injected?.age === 0);
  return point === undefined ? null : inspect(engine, point.state, cylinder).temperature;
}

/** 計算し直した 1 区間 */
interface Traced {
  readonly position: number;
  readonly from: State;
  readonly result: Trace;
  /** 気筒ごとに読んだもの。初めて要るときに作る */
  readonly sections: Section[];
}
function traceFrom(engine: Engine, from: State, position: number): Traced {
  const result = trace(engine, from);
  if (result === null) throw new Error('記録にある区間を、計算し直せません');
  return { position, from, result, sections: [] };
}
const sectionOf = (engine: Engine, traced: Traced, cylinder: number): Section => (traced.sections[cylinder] ??= readSection(engine, traced, cylinder));

function readSection(engine: Engine, { position, from, result }: Traced, cylinder: number): Section {
  const { next, balance, events, points, elapsed, highestPressure, highestPressures, strongestShake, fastest, slowest } = result;
  const cycle = Math.min(cylinderCycle(engine, from, cylinder), cylinderCycle(engine, next, cylinder));
  const samples = points.map(({ state, elapsed }) => sampleOf(engine, cycle, state, elapsed, cylinder));
  const [first, last] = [samples[0], samples.at(-1)];
  return {
    position,
    from,
    next,
    balance,
    events,
    highestPressure: highestPressures[cylinder] as number,
    burn: burnIn(engine, result, cylinder),
    surge: result.surges[cylinder] ?? null,
    air: airIn(engine, result, cylinder),
    hydrogen: newsIn(engine, result, cylinder),
    valves: valveNewsIn(engine, result),
    cycle,
    stroke: strokeBetween(first?.angle ?? 0, last?.angle ?? 0, engine.period),
    samples,
    elapsed,
    highestOfAll: highestPressure,
    strongestShake,
    fastest,
    slowest,
  };
}

/** 続いた区間の終わりから、1 サイクル（`period` 度）に届くまでの区間。古い順。 */
export function lastCycleOf(sections: readonly Section[], period: number): readonly Section[] {
  let sum = 0;
  let first = sections.length;
  while (first > 0 && sum < period) {
    first -= 1;
    const { from, next } = sections[first] as Section;
    sum += travelled(from, next, period);
  }
  return sections.slice(first);
}

/** 続いた区間の、進んだ角度の合計（度）と、平均の回転数。どちらも、向きによらない。時間が 0 なら、回転数は null（1A-07）。 */
export interface Average {
  readonly degrees: number;
  readonly rpm: number | null;
}
export function averageOf(sections: readonly Section[], period: number): Average {
  const degrees = sections.reduce((sum, { from, next }) => sum + travelled(from, next, period), 0);
  const seconds = sections.reduce((sum, { elapsed }) => sum + elapsed, 0);
  return { degrees, rpm: seconds > 0 ? degrees / 6 / seconds : null };
}

const NOTHING: Span = Object.freeze({ near: [], far: [] });

export function createRecent(history: Pick<Player, 'engine' | 'oldest' | 'recordAt'>): Recent {
  const { engine } = history;
  const { period } = engine;
  /** 終わりの記録の番号から引く */
  let kept = new Map<number, Traced>();
  /** 前に求めた範囲。`spans` は、気筒ごと */
  let last: { readonly record: HistoryRecord; readonly near: readonly Traced[]; readonly far: readonly Traced[]; readonly spans: Span[] } | null = null;

  const collect = (record: HistoryRecord): NonNullable<typeof last> => {
    const { position } = record;
    const [near, far]: [Traced[], Traced[]] = [[], []];
    const used = new Map<number, Traced>();
    // 向きによらず、進んだ大きさを足す。区間は途中で切らない（1A-07）
    for (let at = position, sum = 0; at > history.oldest && sum < 2 * period; at -= 1) {
      const { cause, state } = history.recordAt(at);
      if (cause.type !== 'section') continue;
      const { state: from } = history.recordAt(at - 1);
      const before = kept.get(at);
      const traced = before?.from === from ? before : traceFrom(engine, from, at);
      used.set(at, traced);
      (sum < period ? near : far).push(traced);
      sum += travelled(from, state, period);
    }
    kept = used;
    return { record, near: near.reverse(), far: far.reverse(), spans: [] };
  };

  return {
    at(position, cylinder = 0) {
      // まとめて進めている間に、始めたところの記録が消えることがある
      if (position < history.oldest) {
        if (last?.record.position !== position) return NOTHING;
      } else {
        const record = history.recordAt(position);
        if (last?.record !== record) last = collect(record);
      }
      const { near, far, spans } = last;
      const read = (parts: readonly Traced[]): readonly Section[] => parts.map((traced) => sectionOf(engine, traced, cylinder));
      return (spans[cylinder] ??= { near: read(near), far: read(far) });
    },
  };
}
