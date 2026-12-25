import { type Balance, CYCLE, type Engine, inspect, type State, type Stroke, strokeAt } from '../engine';
import { isGain, type Way, wayOf } from './way';

// 行程ごとの収支（docs/architecture.md 5.9・5.10、AD-23）。「勢い」は運動エネルギーを指す。

/** 進んだ 1 区間。 */
export interface Passed {
  readonly from: State;
  readonly next: State;
  readonly balance: Balance;
}

/** 1 つの行程で、勢いを何から受け取り、何に使ったか（J）。 */
export interface StrokeAccount {
  readonly stroke: Stroke;
  /** 初めと終わりの角度（度。0 以上 720 以下）。逆向きなら減る */
  readonly start: number;
  readonly end: number;
  /** 初めの勢い */
  readonly before: number;
  /** ガスから受け取ったぶん。負なら、ガスに使ったぶん */
  readonly gas: number;
  /** `gas` の、いちばん大きい部分の言い方 */
  readonly way: Way;
  /** `gas` に、受け取ったぶんと使ったぶんの両方が、無視できない大きさで入っているか */
  readonly isNet: boolean;
  /** 摩擦と負荷に使ったぶん。0 以上 */
  readonly resistance: number;
  /** 終わりの勢い */
  readonly after: number;
  /** 足した区間の数 */
  readonly count: number;
}

/** 逆の向きのぶんが、合計のこの割合以上なら、差し引きと書く */
const MIXED = 0.05;

/** 行程の初めから足してあるか。行程は、上死点・下死点・速さ 0 から始まる。 */
export const isWhole = ({ start, before }: StrokeAccount): boolean => start % 180 === 0 || before === 0;

/** 区間の、小さいほうのサイクル。区間は 0° をまたがないので、これで数えれば、どちらの端も 0° 以上 720° 以下になる。 */
export const cycleOf = ({ from, next }: Pick<Passed, 'from' | 'next'>): number => Math.min(from.cycle, next.cycle);
/** 区間の初めと終わりの角度（度。0 以上 720 以下）。 */
export function endsOf({ from, next }: Pick<Passed, 'from' | 'next'>): readonly [start: number, end: number] {
  const cycle = cycleOf({ from, next });
  return [(from.cycle - cycle) * CYCLE + from.angle, (next.cycle - cycle) * CYCLE + next.angle];
}

/**
 * 続いた区間を、上死点・下死点・速さ 0 で区切って足す。古い順に返す。
 * 初めと終わりの行程は、渡された区間のぶんだけになる。
 */
export function accountsOf(engine: Engine, sections: readonly Passed[]): readonly StrokeAccount[] {
  const energyAt = (state: State): number => inspect(engine, state).kineticEnergy;
  const strokes: Passed[][] = [];
  /** 前の区間が、行程の終わりだったか */
  let isClosed = true;
  for (const section of sections) {
    if (isClosed) strokes.push([]);
    strokes.at(-1)?.push(section);
    isClosed = section.next.angle % 180 === 0 || section.next.omega === 0;
  }
  return strokes.map((parts) => {
    const [first, last] = [parts[0], parts.at(-1)] as [Passed, Passed];
    const [start, middle] = endsOf(first);
    const [, end] = endsOf(last);
    const gas = parts.reduce((sum, { balance }) => sum + balance.gasWork, 0);
    return {
      stroke: strokeAt((start + middle) / 2),
      start,
      end,
      before: energyAt(first.from),
      gas,
      ...waysOf(engine, parts, gas),
      resistance: parts.reduce((sum, { balance }) => sum + balance.resistanceWork, 0),
      after: energyAt(last.next),
      count: parts.length,
    };
  });
}

/** 合計と同じ向きの区間を、言い方ごとに足し、いちばん大きいものを選ぶ。逆の向きのぶんは、差し引きと書くかどうかに使う。 */
function waysOf(engine: Engine, parts: readonly Passed[], gas: number): Pick<StrokeAccount, 'way' | 'isNet'> {
  const sums = new Map<Way, number>();
  let opposite = 0;
  for (const part of parts) {
    const way = wayOf(engine, part);
    const size = Math.abs(part.balance.gasWork);
    if (isGain(way) === gas >= 0) sums.set(way, (sums.get(way) ?? 0) + size);
    else opposite += size;
  }
  const [[way]] = [...sums].sort(([, a], [, b]) => b - a) as [[Way, number]];
  return { way, isNet: opposite >= MIXED * Math.abs(gas) };
}
