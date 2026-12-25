import { type Balance, CYCLE, type Engine, inspect, type State, type Stroke, strokeAt } from '../engine';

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
  /** 摩擦と負荷に使ったぶん。0 以上 */
  readonly resistance: number;
  /** 終わりの勢い */
  readonly after: number;
}

/**
 * 続いた区間を、上死点・下死点・速さ 0 で区切って足す。古い順に返す。
 * 初めと終わりの行程は、渡された区間のぶんだけになる。
 */
export function accountsOf(engine: Engine, sections: readonly Passed[]): readonly StrokeAccount[] {
  const energyAt = (state: State): number => inspect(engine, state).kineticEnergy;
  const accounts: StrokeAccount[] = [];
  /** 前の区間が、行程の終わりだったか */
  let isClosed = true;
  for (const { from, next, balance } of sections) {
    // 区間は 0° をまたがないので、小さいほうのサイクルで数えれば、どちらの端も 0° 以上 720° 以下になる
    const cycle = Math.min(from.cycle, next.cycle);
    const [start, end] = [from, next].map((state) => (state.cycle - cycle) * CYCLE + state.angle) as [number, number];
    const open = isClosed ? undefined : accounts.pop();
    accounts.push({
      stroke: strokeAt((start + end) / 2),
      start: open?.start ?? start,
      end,
      before: open?.before ?? energyAt(from),
      gas: (open?.gas ?? 0) + balance.gasWork,
      resistance: (open?.resistance ?? 0) + balance.resistanceWork,
      after: energyAt(next),
    });
    isClosed = end % 180 === 0 || next.omega === 0;
  }
  return accounts;
}
