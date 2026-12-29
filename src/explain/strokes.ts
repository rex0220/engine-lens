import { type Balance, type Engine, inspect, type State, type Stroke, strokeBetween } from '../engine';
import { hasEnded } from './belt';
import { angleIn, cylinderCycle, gasWorkOf, othersWorkOf } from './cylinder';
import { isGain, type Way, wayOf } from './way';

// 行程ごとの収支（docs/architecture.md 5.9・5.10・6.6、AD-23）。「勢い」は運動エネルギーで、エンジン全体に 1 つ。
// 行程は、選んだ気筒のもの。`cylinder` は、その番号（0 から数える）。

/** 進んだ 1 区間。 */
export interface Passed {
  readonly from: State;
  readonly next: State;
  readonly balance: Balance;
}

/** 1 つの行程で、勢いを何から受け取り、何に使ったか（J）。 */
export interface StrokeAccount {
  readonly stroke: Stroke;
  /** 初めと終わりの、気筒の角度（度。0 以上 `engine.period` 以下）。逆向きなら減る */
  readonly start: number;
  readonly end: number;
  /** 初めの勢い */
  readonly before: number;
  /** 選んだ気筒のガスから受け取ったぶん。負なら、ガスに使ったぶん */
  readonly gas: number;
  /** `gas` の、いちばん大きい部分の言い方 */
  readonly way: Way;
  /** `gas` に、受け取ったぶんと使ったぶんの両方が、無視できない大きさで入っているか */
  readonly isNet: boolean;
  /** ほかの気筒のガスから受け取ったぶん。負なら、使ったぶん。1 気筒なら null */
  readonly others: number | null;
  /** 摩擦と負荷に使ったぶん。0 以上 */
  readonly resistance: number;
  /** 終わりの勢い */
  readonly after: number;
  /** 足した区間の数 */
  readonly count: number;
  /** 動かし始めたところから、足してあるか */
  readonly isFirst: boolean;
}

/** 逆の向きのぶんが、合計のこの割合以上なら、差し引きと書く */
const MIXED = 0.05;

/** 行程の初めから足してあるか。行程は、上死点・下死点・速さ 0 から始まる。 */
export const isWhole = ({ start, before }: StrokeAccount, { period }: Engine): boolean => start % (period / 4) === 0 || before === 0;

/** 区間の、小さいほうのサイクル。クランクで数えるので、どの気筒でも同じ（6.6）。 */
export const cycleOf = ({ from, next }: Pick<Passed, 'from' | 'next'>): number => Math.min(from.cycle, next.cycle);
/** 区間の初めと終わりの、気筒の角度（度。0 以上 `engine.period` 以下）。区間は、気筒の 0° もまたがない。 */
export function endsOf(engine: Engine, { from, next }: Pick<Passed, 'from' | 'next'>, cylinder: number): readonly [start: number, end: number] {
  const cycles = [from, next].map((state) => cylinderCycle(engine, state, cylinder)) as [number, number];
  const cycle = Math.min(...cycles);
  return [(cycles[0] - cycle) * engine.period + angleIn(engine, from, cylinder), (cycles[1] - cycle) * engine.period + angleIn(engine, next, cylinder)];
}

/**
 * 続いた区間を、選んだ気筒の上死点・下死点と、速さ 0 と、弁とピストンの衝突で区切って足す。古い順に返す。
 * 初めと終わりの行程は、渡された区間のぶんだけになる。
 */
export function accountsOf(engine: Engine, sections: readonly Passed[], cylinder: number): readonly StrokeAccount[] {
  const energyAt = (state: State): number => inspect(engine, state).kineticEnergy;
  const strokes: Passed[][] = [];
  /** 前の区間が、行程の終わりだったか */
  let isClosed = true;
  for (const section of sections) {
    if (isClosed) strokes.push([]);
    strokes.at(-1)?.push(section);
    isClosed = angleIn(engine, section.next, cylinder) % (engine.period / 4) === 0 || hasEnded(engine, section.next);
  }
  return strokes.map((parts) => {
    const [first, last] = [parts[0], parts.at(-1)] as [Passed, Passed];
    const [start, middle] = endsOf(engine, first, cylinder);
    const [, end] = endsOf(engine, last, cylinder);
    const gas = parts.reduce((sum, { balance }) => sum + gasWorkOf(balance, cylinder), 0);
    return {
      stroke: strokeBetween(start, middle, engine.period),
      start,
      end,
      before: energyAt(first.from),
      gas,
      ...waysOf(engine, parts, gas, cylinder),
      others: engine.chambers.length === 1 ? null : parts.reduce((sum, { balance }) => sum + (othersWorkOf(balance, cylinder) as number), 0),
      resistance: parts.reduce((sum, { balance }) => sum + balance.resistanceWork, 0),
      after: energyAt(last.next),
      count: parts.length,
      isFirst: first.from.time === 0,
    };
  });
}

/** 合計と同じ向きの区間を、言い方ごとに足し、いちばん大きいものを選ぶ。逆の向きのぶんは、差し引きと書くかどうかに使う。 */
function waysOf(engine: Engine, parts: readonly Passed[], gas: number, cylinder: number): Pick<StrokeAccount, 'way' | 'isNet'> {
  const sums = new Map<Way, number>();
  let opposite = 0;
  for (const part of parts) {
    const way = wayOf(engine, part, cylinder);
    const size = Math.abs(gasWorkOf(part.balance, cylinder));
    if (isGain(way) === gas >= 0) sums.set(way, (sums.get(way) ?? 0) + size);
    else opposite += size;
  }
  const [[way]] = [...sums].sort(([, a], [, b]) => b - a) as [[Way, number]];
  return { way, isNet: opposite >= MIXED * Math.abs(gas) };
}
