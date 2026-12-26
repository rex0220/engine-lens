import { cylinderAngle } from './cylinders';
import type { Chamber, Engine } from './definition/compile';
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
  /** 最高圧力（Pa）。すべての気筒の中の最大で、間引く前の点から取る。下の 4 つも、間引く前の点から取る */
  readonly highestPressure: number;
  /** 気筒ごとの最高圧力（Pa）。1 番から順 */
  readonly highestPressures: readonly number[];
  /** 台を揺らす力の、上下と横を合わせた大きさの最大（N） */
  readonly strongestShake: number;
  /** いちばん速いときと遅いときの、回転の速さの大きさ（rad/s）。回転の揺れに使う（UI-15） */
  readonly fastest: number;
  readonly slowest: number;
}

/** 途中の値を残す間隔（度） */
const SPACING = 1;

const travelled = (from: State, to: State): number => Math.abs((to.cycle - from.cycle) * CYCLE + to.angle - from.angle);

/** `advance()` と同じ区間を計算し、途中の値も返す（AD-20）。進めなければ null。 */
export function trace(engine: Engine, state: State): Trace | null {
  const points: Point[] = [];
  let elapsed = 0;
  const highestPressures = engine.chambers.map(() => 0);
  let strongestShake = 0;
  let fastest = 0;
  let slowest = Infinity;
  const visit: Visit = (point, isNotable) => {
    const { angle, omega, chambers } = point.state;
    const { vertical, horizontal } = shake(engine, point.state);
    elapsed = point.elapsed;
    chambers.forEach(({ energy }, i) => {
      const { delay, shapeAt } = engine.chambers[i] as Chamber;
      highestPressures[i] = Math.max(highestPressures[i] as number, pressureOf(engine.gas, energy, shapeAt(cylinderAngle(angle, delay)).volume));
    });
    strongestShake = Math.max(strongestShake, Math.hypot(vertical, horizontal));
    fastest = Math.max(fastest, Math.abs(omega));
    slowest = Math.min(slowest, Math.abs(omega));
    const last = points.at(-1);
    if (last === undefined || isNotable || travelled(last.state, point.state) >= SPACING) points.push(Object.freeze(point));
  };

  visit({ elapsed: 0, state }, true);
  const result = advance(engine, state, undefined, visit);
  if (result.type !== 'moved') return null;
  const { next, events, balance } = result;
  return Object.freeze({
    next,
    events,
    balance,
    points: Object.freeze(points),
    elapsed,
    highestPressure: Math.max(...highestPressures),
    highestPressures: Object.freeze(highestPressures),
    strongestShake,
    fastest,
    slowest,
  });
}
