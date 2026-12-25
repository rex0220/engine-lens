import type { Engine } from './definition/compile';
import { pressureOf } from './gas';
import { advance, type Balance, type EngineEvent, type Point, type Visit } from './section';
import type { State } from './state';
import { CYCLE } from './units';
import { shake } from './vibration';

/** 1 区間の結果に、途中の値を付けたもの（設計書 5.3）。 */
export interface Trace {
  readonly next: State;
  readonly events: readonly EngineEvent[];
  readonly balance: Balance;
  /** 区間の初め、約 1° ごと、できごとの起きたところ、終わり */
  readonly points: readonly Point[];
  /** 区間にかかった時間（秒） */
  readonly elapsed: number;
  /** 最高圧力（Pa）。間引く前の点から取る */
  readonly highestPressure: number;
  /** 台を揺らす力の、上下と横を合わせた大きさの最大（N）。同じく、間引く前の点から取る */
  readonly strongestShake: number;
}

/** 途中の値を残す間隔（度） */
const SPACING = 1;

const travelled = (from: State, to: State): number => Math.abs((to.cycle - from.cycle) * CYCLE + to.angle - from.angle);

/** `advance()` と同じ区間を計算し、途中の値も返す（AD-20）。進めなければ null。 */
export function trace(engine: Engine, state: State): Trace | null {
  const points: Point[] = [];
  let elapsed = 0;
  let highestPressure = 0;
  let strongestShake = 0;
  const visit: Visit = (point, isNotable) => {
    const { angle, chambers: [{ energy }] } = point.state;
    const { vertical, horizontal } = shake(engine, point.state);
    elapsed = point.elapsed;
    highestPressure = Math.max(highestPressure, pressureOf(engine.gas, energy, engine.chambers[0].shapeAt(angle).volume));
    strongestShake = Math.max(strongestShake, Math.hypot(vertical, horizontal));
    const last = points.at(-1);
    if (last === undefined || isNotable || travelled(last.state, point.state) >= SPACING) points.push(Object.freeze(point));
  };

  visit({ elapsed: 0, state }, true);
  const result = advance(engine, state, undefined, visit);
  if (result.type !== 'moved') return null;
  const { next, events, balance } = result;
  return Object.freeze({ next, events, balance, points: Object.freeze(points), elapsed, highestPressure, strongestShake });
}
