import { cylinderAngle } from './cylinders';
import type { Chamber, Engine } from './definition/compile';
import { pressureOf } from './gas';
import { advance, type Balance, type EngineEvent, type Point, type Visit } from './section';
import type { State } from './state';
import { CYCLE } from './units';
import { shake } from './vibration';

/** 混合気に自然に火が付いて、一気に燃えたときの、圧力の上がり方（Pa）（PHY-12）。 */
export interface Surge {
  /** 火が付いた瞬間の圧力 */
  readonly from: number;
  /** その後の、区間の終わりまでの最高圧力。膨張のほうが速ければ、`from` より低い */
  readonly highest: number;
}
/** 1 区間の結果に、途中の値を付けたもの（設計書 5.3）。 */
export interface Trace {
  readonly next: State;
  readonly events: readonly EngineEvent[];
  readonly balance: Balance;
  /** 区間の初め、約 1° ごと、できごとの起きたところ、一気に燃えた後の圧力の山、終わり */
  readonly points: readonly Point[];
  /** 区間にかかった時間（秒） */
  readonly elapsed: number;
  /** 最高圧力（Pa）。すべての気筒の中の最大で、間引く前の点から取る。下の 4 つも、間引く前の点から取る */
  readonly highestPressure: number;
  /** 気筒ごとの最高圧力（Pa）。1 番から順 */
  readonly highestPressures: readonly number[];
  /** 気筒ごとの、一気に燃えたときの圧力。その区間で起きていなければ null */
  readonly surges: readonly (Surge | null)[];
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
  /** 気筒ごとの、火が付いた瞬間の圧力と、その後でいちばん高いところ */
  const surges = engine.chambers.map((): { readonly from: number; readonly peak: { readonly pressure: number; readonly point: Point } | null } | null => null);
  let strongestShake = 0;
  let fastest = 0;
  let slowest = Infinity;
  let latest: Point = { elapsed, state };
  const visit: Visit = (point, news) => {
    const { angle, omega, chambers } = point.state;
    const { vertical, horizontal } = shake(engine, point.state);
    elapsed = point.elapsed;
    latest = Object.freeze(point);
    chambers.forEach(({ energy }, i) => {
      const { delay, shapeAt } = engine.chambers[i] as Chamber;
      const pressure = pressureOf(engine.gas, energy, shapeAt(cylinderAngle(angle, delay)).volume);
      highestPressures[i] = Math.max(highestPressures[i] as number, pressure);
      const surge = surges[i] ?? null;
      if (surge !== null && pressure > (surge.peak?.pressure ?? 0)) surges[i] = { from: surge.from, peak: { pressure, point } };
      if (news.some((event) => event.cylinder === i && (event.kind === 'knock' || (event.kind === 'ignition' && event.waited === null)))) surges[i] = { from: pressure, peak: null };
    });
    strongestShake = Math.max(strongestShake, Math.hypot(vertical, horizontal));
    fastest = Math.max(fastest, Math.abs(omega));
    slowest = Math.min(slowest, Math.abs(omega));
    const last = points.at(-1);
    if (last === undefined || news.length > 0 || travelled(last.state, point.state) >= SPACING) points.push(latest);
  };

  visit(latest, []);
  const result = advance(engine, state, undefined, visit);
  if (result.type !== 'moved') return null;
  const { next, events, balance } = result;
  if (points.at(-1) !== latest) points.push(latest);
  // 一気に燃えた後の圧力の山は、1° より細いことがあるので、間引いていたら戻す（7.5）
  for (const surge of surges) {
    if (surge === null || surge.peak === null || surge.peak.pressure <= surge.from || points.includes(surge.peak.point)) continue;
    const { point } = surge.peak;
    points.splice(points.findIndex((each) => each.elapsed > point.elapsed), 0, point);
  }
  return Object.freeze({
    next,
    events,
    balance,
    points: Object.freeze(points),
    elapsed,
    highestPressure: Math.max(...highestPressures),
    highestPressures: Object.freeze(highestPressures),
    surges: Object.freeze(surges.map((surge) => surge && Object.freeze({ from: surge.from, highest: surge.peak?.pressure ?? surge.from }))),
    strongestShake,
    fastest,
    slowest,
  });
}
