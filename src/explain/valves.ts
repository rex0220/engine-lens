import { AMBIENT, type ChamberState, type Engine, inspect, type Narrowest, type State, strokeBetween, TOOTH, type Trace, type ValveName, valveAreaAt } from '../engine';
import { collisionOf, isNarrow } from './belt';
import { endsOf, type Passed } from './strokes';
import type { Topic } from './topics';

// 1 区間の、弁とピストンのすき間と、ベルトのずれのためのガスの出入りを読み、話題にする（docs/architecture.md 9.5・9.6）。
// ベルトのずれは 1 気筒だけなので、いつも 1 番の気筒を見る。
const FIRST = 0;

/** これより少ない出入りは、解説に書かない（kg）。早く開いた排気弁から出ていったガスも、同じ */
const LEAST_FLOW = 1e-7;

/** 1 区間の、弁とピストンのこと */
export interface ValveNews {
  /** すき間がいちばん狭くなったところ。`valves` は、当たって終わった区間なら、当たったすべての弁 */
  readonly narrowest: Pick<Narrowest, 'angle' | 'clearance'> & { readonly valves: readonly ValveName[]; readonly isHit: boolean };
  /** 排気弁の開いた角度と、その瞬間の圧力（Pa）。開いていなければ null */
  readonly opened: { readonly angle: number; readonly pressure: number } | null;
}
/** 途中の値から、弁とピストンのことを読む。計算しない実験なら null */
export function valveNewsIn(engine: Engine, { points, events, next, narrowest }: Pick<Trace, 'points' | 'events' | 'next' | 'narrowest'>): ValveNews | null {
  if (narrowest === null) return null;
  const { valve, angle, clearance } = narrowest;
  const hit = collisionOf(engine, next);
  const opening = events.find(({ kind, cylinder }) => kind === 'exhaust-open' && cylinder === FIRST);
  const opened = (at: number): ValveNews['opened'] => {
    // できごとの起きた所の点は、間引かれずに必ずある（5.3）
    const gaps = points.map(({ state }) => Math.abs(state.angle - at));
    const { state } = points[gaps.indexOf(Math.min(...gaps))] as Trace['points'][number];
    return { angle: at, pressure: inspect(engine, state).pressure };
  };
  return { narrowest: { angle, clearance, valves: hit?.valves ?? [valve], isHit: hit !== null }, opened: opening === undefined ? null : opened(opening.angle) };
}

/** ベルトのずれ（コマ）。正なら、弁が遅れる向き。計算しない実験なら 0 */
const slipOf = ({ definition }: Engine): number => ('belt' in definition ? (definition.belt?.slip ?? 0) : 0);

/** 始まりに添える、ずれと、仮の値と、計算していないこと */
export const beltTopic = (engine: Engine): Topic => ({ kind: 'belt', slip: slipOf(engine), tooth: TOOTH });

/** 弁がピストンに当たったこと。当たっていなければ null */
export function hitTopic(engine: Engine, state: State): Topic | null {
  const { valveTrain } = engine;
  const collision = collisionOf(engine, state);
  if (valveTrain === null || collision === null) return null;
  const { angle, valves, isBackward, stroke } = collision;
  const [valve] = valves as readonly [ValveName];
  const slip = slipOf(engine);
  // 揚程とすき間の和は、天井とピストンの間。上死点での値を引けば、ピストンの下がった長さになる
  const roomAt = (at: number): number => valveTrain.liftAt(valve, at) + valveTrain.clearanceAt(valve, at);
  const whyOf = (): Extract<Topic, { kind: 'hit' }>['why'] => {
    if (slip === 0) return null;
    if (isBackward || valves.length > 1) return 'open';
    if (slip > 0) return valve === 'exhaust' ? 'still-open' : 'open';
    return valve === 'intake' ? 'open-early' : 'open';
  };
  return { kind: 'hit', angle, valves, isBackward, lift: valveTrain.liftAt(valve, angle), depth: roomAt(angle) - roomAt(0), isRising: (stroke === 'compression' || stroke === 'exhaust') !== isBackward, slip, why: whyOf() };
}

/**
 * 当たらずに終わった区間の、狭くなったすき間と、ずれのためのガスの出入りと、早く開いた排気弁。
 * 出入りの量は、質量の差から求める。もう片方の弁が、区間の初めから終わりまで閉じていたときだけ、どちらの弁を通ったかが分かる。
 * 弁の開いている間は 100° より長く、区間は 15° までなので、両端で閉じていれば、間もずっと閉じている。
 */
export function valveTopics(engine: Engine, section: Passed & { readonly valves: ValveNews | null }): readonly Topic[] {
  const { from, next, valves } = section;
  const { valveTrain, chambers: [{ intake, exhaust }] } = engine;
  if (valveTrain === null || valves === null) return [];
  const [start, end] = endsOf(engine, section, FIRST);
  const topics: Topic[] = [];
  const { angle, clearance, valves: [valve] } = valves.narrowest;
  // 区間の端がいちばん狭いなら、狭くなる途中か、広がる途中で、いちばん狭い角度は通っていない。
  // 閉じた弁のすき間は、区間の中で一方向にしか変わらないので、途中でいちばん狭くなるのは、開いている弁だけ
  const isInside = angle > Math.min(start, end) && angle < Math.max(start, end);
  if (valve !== undefined && isInside && isNarrow(clearance)) topics.push({ kind: 'narrow', valve, angle, clearance });

  // 「早い・遅い」ためと書けるのは、ずれているときだけ。逆転している間は、弁の開く順が違う
  const slip = slipOf(engine);
  if (slip === 0 || end < start) return topics;
  const { period } = engine;
  const stroke = strokeBetween(start, end, period);
  const isClosed = (each: typeof intake): boolean => valveAreaAt(each, start, period) === 0 && valveAreaAt(each, end, period) === 0;
  const isOpen = (each: typeof intake): boolean => valveAreaAt(each, end, period) > 0;
  const [before, after] = [from, next].map(({ chambers }) => (chambers[FIRST] as ChamberState).mass) as [number, number];
  const flow = (way: Extract<Topic, { kind: 'flow' }>['way'], mass: number): void => {
    if (mass >= LEAST_FLOW) topics.push({ kind: 'flow', way, mass });
  };
  if (slip > 0) {
    if (stroke === 'intake' && isClosed(intake) && isOpen(exhaust)) flow('drawn-back', after - before);
    if (stroke === 'compression' && isClosed(exhaust) && isOpen(intake)) flow('pushed-back', before - after);
    return topics;
  }
  if (stroke === 'exhaust' && isClosed(exhaust) && isOpen(intake)) flow('let-out', before - after);
  const { opened } = valves;
  // 大気圧より低ければ、押す力は、もう残っていない。高くても、膨張ですぐに下回り、ガスが入ることがある（2dS-01）。
  // 開く前は、どちらの弁も閉じていて質量が変わらないので、出ていった量は、区間の前後の差でよい
  if (stroke === 'expansion' && opened !== null && opened.pressure > AMBIENT.pressure && before - after >= LEAST_FLOW) topics.push({ kind: 'opened-early', lead: -slip * TOOTH, ...opened });
  return topics;
}
