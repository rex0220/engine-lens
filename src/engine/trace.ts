import { cylinderAngle } from './cylinders';
import type { Chamber, Engine } from './definition/compile';
import { pressureOf } from './gas';
import { advance, type Balance, type EngineEvent, type Point, type Visit } from './section';
import type { State } from './state';
import { hitOf, type Narrowest, narrowestBetween } from './valves';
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
  /** 区間の初め、約 1° ごと、できごとの起きたところ、一気に燃えた後の圧力の山、終わり。水素では、値が一瞬で変わる所の直前と直後の、同じ時刻の 2 点も入れる（8.3） */
  readonly points: readonly Point[];
  /** 区間にかかった時間（秒） */
  readonly elapsed: number;
  /** 最高圧力（Pa）。すべての気筒の中の最大で、間引く前の点から取る。下の 4 つも、間引く前の点から取る */
  readonly highestPressure: number;
  /** 気筒ごとの最高圧力（Pa）。1 番から順 */
  readonly highestPressures: readonly number[];
  /** 気筒ごとの、一気に燃えたときの圧力。その区間で起きていなければ null */
  readonly surges: readonly (Surge | null)[];
  /** 気筒ごとの、吸気中に付いた火のために、吸気側へ戻ったガスの質量（kg）。水素でなければ null */
  readonly returned: readonly (number | null)[];
  /** 台を揺らす力の、上下と横を合わせた大きさの最大（N） */
  readonly strongestShake: number;
  /** いちばん速いときと遅いときの、回転の速さの大きさ（rad/s）。回転の揺れに使う（UI-15） */
  readonly fastest: number;
  readonly slowest: number;
  /** 弁とピストンのすき間が、いちばん狭くなったところ（PHY-17）。定義に `belt` が無ければ null */
  readonly narrowest: Narrowest | null;
}

/** 途中の値を残す間隔（度） */
const SPACING = 1;

const travelled = (from: State, to: State, period: number): number => Math.abs((to.cycle - from.cycle) * period + to.angle - from.angle);

/** 区間の中で、弁とピストンのすき間がいちばん狭くなったところ。`next` で当たっていれば、当たった弁の 0（9.3） */
function narrowestIn(engine: Engine, state: State, next: State): Narrowest | null {
  if (engine.valveTrain === null) return null;
  // 0° は、正転で着いたときと、逆転で出たときは、サイクルの終わりの角度と読む
  const start = state.angle === 0 && next.cycle < state.cycle ? engine.period : state.angle;
  const end = next.angle === 0 && next.cycle > state.cycle ? engine.period : next.angle;
  const [valve] = hitOf(engine, next)?.valves ?? [];
  return Object.freeze(valve === undefined ? narrowestBetween(engine.valveTrain, start, end) : { valve, angle: end, clearance: 0 });
}

/** `advance()` と同じ区間を計算し、途中の値も返す（AD-20）。進めなければ null。 */
export function trace(engine: Engine, state: State): Trace | null {
  const points: Point[] = [];
  let elapsed = 0;
  const highestPressures = engine.chambers.map(() => 0);
  /** 気筒ごとの、火が付いた瞬間の圧力と、その後でいちばん高いところ */
  const surges = engine.chambers.map((): { readonly from: number; readonly peak: { readonly pressure: number; readonly point: Point } | null } | null => null);
  const isHydrogen = engine.definition.fuel === 'hydrogen';
  /** 水素の、吸気中の着火か直噴の後で、いちばん圧力の高いところ。次の着火までで区切る */
  const rises: { from: number; peak: { readonly pressure: number; readonly point: Point } | null }[] = [];
  const progressOf = (point: Point): number => point.state.chambers[0].autoignition?.progress ?? 0;
  let strongestShake = 0;
  let fastest = 0;
  let slowest = Infinity;
  let latest: Point = { elapsed, state };
  const visit: Visit = (point, news) => {
    const { angle, omega, chambers } = point.state;
    const { vertical, horizontal } = shake(engine, point.state);
    const previous = latest;
    elapsed = point.elapsed;
    latest = Object.freeze(point);
    chambers.forEach(({ energy }, i) => {
      const { delay, shapeAt } = engine.chambers[i] as Chamber;
      const pressure = pressureOf(engine.gas, energy, shapeAt(cylinderAngle(angle, delay, engine.period)).volume);
      highestPressures[i] = Math.max(highestPressures[i] as number, pressure);
      const surge = surges[i] ?? null;
      if (surge !== null && pressure > (surge.peak?.pressure ?? 0)) surges[i] = { from: surge.from, peak: { pressure, point } };
      if (news.some((event) => event.cylinder === i && (event.kind === 'knock' || (event.kind === 'ignition' && event.waited === null)))) surges[i] = { from: pressure, peak: null };
      if (!isHydrogen) return;
      const rise = rises.at(-1);
      if (rise !== undefined && pressure > (rise.peak?.pressure ?? rise.from)) rise.peak = { pressure, point };
      if (news.some(({ kind }) => kind === 'intake-ignition' || kind === 'injection')) rises.push({ from: pressure, peak: null });
    });
    strongestShake = Math.max(strongestShake, Math.hypot(vertical, horizontal));
    fastest = Math.max(fastest, Math.abs(omega));
    slowest = Math.min(slowest, Math.abs(omega));
    // 着火の進みが 0 から動き出す前の点と、値が一瞬で変わる所の直前と直後の点は、間引かない（2cR-03）
    const isInstant = isHydrogen && points.length > 0 && point !== previous && point.elapsed === previous.elapsed;
    const isStarting = isHydrogen && progressOf(previous) === 0 && progressOf(point) > 0;
    if ((isInstant || isStarting) && points.at(-1) !== previous) points.push(previous);
    const last = points.at(-1);
    if (isInstant || last === undefined || news.length > 0 || travelled(last.state, point.state, engine.period) >= SPACING) points.push(latest);
  };

  visit(latest, []);
  const result = advance(engine, state, undefined, visit);
  if (result.type !== 'moved') return null;
  const { next, events, balance, returned } = result;
  if (points.at(-1) !== latest) points.push(latest);
  // 一気に燃えた後と、水素に火が付いた後の圧力の山は、1° より細いことがあるので、間引いていたら戻す（7.5・8.3）
  for (const surge of [...surges, ...rises]) {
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
    returned,
    strongestShake,
    fastest,
    slowest,
    narrowest: narrowestIn(engine, state, next),
  });
}
