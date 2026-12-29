import { describe, expect, it } from 'vitest';
import { initialState, inspect, type Point, type State, trace } from '../src/engine';
import { advance } from '../src/engine/section';
import { sampleEngine } from '../src/share/experiment';
import { elapsedOf, type Leg, shownIn, stateAt, totalAngle, travelled } from '../src/ui/model/reel';
import { coldDiesel, CYCLE, diesel, engineOf, type Json, knocking, move, run, sample, SAMPLE_IDS } from './helpers';

const idle = sampleEngine('idle-1');
const early = sampleEngine('early-spark-1');

/** 進める区間の、初めの状態。`count` 個まで */
function starts(engine: typeof idle, count: number): State[] {
  const states: State[] = [];
  for (let state = initialState(engine); states.length < count; ) {
    const result = advance(engine, state);
    if (result.type !== 'moved') break;
    states.push(state);
    state = result.next;
  }
  return states;
}
const pointsOf = (engine: typeof idle, from: State): readonly Point[] => trace(engine, from)!.points;
/** 点の間を `parts` に分けた時刻 */
const timesIn = (points: readonly Point[], parts: number): number[] =>
  points.slice(1).flatMap(({ elapsed }, i) => Array.from({ length: parts }, (_, k) => points[i]!.elapsed + ((elapsed - points[i]!.elapsed) * k) / parts));

describe('区間の途中の瞬間（UI-05、5.5）', () => {
  it('点の時刻では、点の状態そのもの。範囲の外では、初めと終わりの状態', () => {
    const points = pointsOf(idle, initialState(idle));
    for (const { elapsed, state } of points) expect(stateAt(points, elapsed, CYCLE)).toBe(state);
    expect(stateAt(points, -1, CYCLE)).toBe(points[0]!.state);
    expect(stateAt(points, 1, CYCLE)).toBe(points.at(-1)!.state);
    expect(() => stateAt([], 0, CYCLE)).toThrow(RangeError);
  });

  // 早すぎる点火の 6〜14 区間には、点火・燃え終わり・逆転の直前と直後が入る
  it.each([['idle-1', 48], ['early-spark-1', 40], ['light-flywheel-1', 60]] as const)('%s: 角度・圧力・回転数が、細かい刻みの答えと合う', (id, count) => {
    const engine = sampleEngine(id);
    let compared = 0;
    for (const from of starts(engine, count)) {
      const points = pointsOf(engine, from);
      const span = Math.max(...points.map(({ state }) => Math.abs(state.omega)));
      const highest = Math.max(...points.map(({ state }) => inspect(engine, state).pressure));
      advance(engine, from, { angle: 0.02, time: 5e-6 }, ({ elapsed, state }) => {
        const shown = stateAt(points, elapsed, CYCLE);
        compared += 1;
        if (Math.abs(totalAngle(shown, CYCLE) - totalAngle(state, CYCLE)) > 2e-3) expect([id, totalAngle(state, CYCLE), totalAngle(shown, CYCLE)]).toEqual([id, totalAngle(state, CYCLE), totalAngle(state, CYCLE)]);
        // 止まる直前の、ごく遅い区間だけは、速さの曲がりが大きい（実測で最大 2.8%。ほかは 0.2% まで）
        expect(Math.abs(shown.omega - state.omega)).toBeLessThan(0.03 * span);
        expect(Math.abs(inspect(engine, shown).pressure - inspect(engine, state).pressure)).toBeLessThan(0.004 * highest);
      });
    }
    expect(compared).toBeGreaterThan(5_000);
  });

  it.each<[string, Json]>([['ノッキング', knocking()], ['ディーゼルのアイドル', diesel()], ['冷えた始動', coldDiesel()]])('%s: 着火の進みと、噴いてからの時間も、細かい刻みの答えと合う（7.3）', (_, json) => {
    const engine = engineOf(json);
    let waited = 0;
    for (const from of starts(engine, 60)) {
      const points = pointsOf(engine, from);
      advance(engine, from, { angle: 0.02, time: 5e-6 }, ({ elapsed, state }) => {
        const [shown, exact] = [stateAt(points, elapsed, CYCLE).chambers[0].autoignition!, state.chambers[0].autoignition!];
        // 点火や着火のごく近くでは、刻みの違いで、前と後のどちらに入るかが変わる
        if (exact.progress === 1 || shown.progress === 1 || (shown.injected === null) !== (exact.injected === null) || (exact.progress === 0) !== (shown.progress === 0)) return;
        expect(Math.abs(shown.progress - exact.progress)).toBeLessThan(0.03);
        if (exact.injected === null || shown.injected === null) return;
        expect(shown.injected.angle).toBe(350);
        expect(shown.injected.age).toBeCloseTo(exact.injected.age, 9);
        waited += 1;
      });
      for (const elapsed of timesIn(points, 5)) {
        const { progress, delay, endGas } = inspect(engine, stateAt(points, elapsed, CYCLE)).autoignition!;
        expect([progress, delay ?? 0, endGas ?? 0].every((value) => Number.isFinite(value) && value >= 0) && progress <= 1).toBe(true);
      }
    }
    expect(waited > 0).toBe(json.fuel === 'diesel');
  });

  it.each(SAMPLE_IDS)('%s: 途中の角度は 0 以上、1 サイクル未満で、進む向きに並び、出す値はすべて有限', (id) => {
    const engine = sampleEngine(id);
    const { period } = engine;
    for (const from of starts(engine, 60)) {
      const points = pointsOf(engine, from);
      const direction = Math.sign(totalAngle(points.at(-1)!.state, period) - totalAngle(from, period));
      let before = totalAngle(from, period);
      for (const elapsed of timesIn(points, 5)) {
        const state = stateAt(points, elapsed, period);
        const { angle } = state;
        expect(angle >= 0 && angle < period).toBe(true);
        expect(direction * (totalAngle(state, period) - before)).toBeGreaterThanOrEqual(-1e-9);
        before = totalAngle(state, period);
        const { pressure, temperature, rpm, torque, kineticEnergy } = inspect(engine, state);
        expect([pressure, temperature, rpm, torque.net, kineticEnergy].every(Number.isFinite)).toBe(true);
      }
    }
  });

  it('0° をまたぐ区間でも、サイクルの番号が合う。ごくわずかに手前なら、720° にせず 0° とする', () => {
    const at = (cycle: number, angle: number, omega: number, elapsed: number): Point => ({ elapsed, state: { ...initialState(idle), cycle, angle, omega } });
    const forward = [at(3, 719, 100, 0), at(4, 1, 100, 3.5e-4)];
    expect([stateAt(forward, 1e-4, CYCLE), stateAt(forward, 2.5e-4, CYCLE)].map(({ cycle, angle }) => [cycle, angle > 700])).toEqual([[3, true], [4, false]]);
    const backward = [at(4, 1, -100, 0), at(3, 719, -100, 3.5e-4)];
    expect([stateAt(backward, 1e-4, CYCLE), stateAt(backward, 2.5e-4, CYCLE)].map(({ cycle, angle }) => [cycle, angle > 700])).toEqual([[4, false], [3, true]]);
    const barely = stateAt([at(0, 0, -1e-15, 0), at(-1, 719.9999999999999, -1e-15, 1)], 0.5, CYCLE);
    expect([barely.cycle, barely.angle]).toEqual([0, 0]);
  });

  it('点火の角度の前では燃えておらず、後では燃えている。燃える時間は、点火から数える', () => {
    const from = run(early, initialState(early), ({ angle }) => angle === 315).state;
    const points = pointsOf(early, from);
    const spark = points.find(({ state }) => state.chambers[0].fired)!;
    expect(spark.state.angle).toBeCloseTo(320, 9);
    for (const elapsed of timesIn(points, 7)) {
      const [{ fired, burn }] = stateAt(points, elapsed, CYCLE).chambers;
      expect([elapsed, fired, burn !== null]).toEqual([elapsed, elapsed >= spark.elapsed, elapsed >= spark.elapsed]);
      if (burn !== null) expect(burn.age).toBeCloseTo(elapsed - spark.elapsed, 12);
    }
  });

  it('見せる長さに合わせて進む。Step Back では、終わりから初めへ戻る', () => {
    const { points, events, next } = trace(idle, initialState(idle))!;
    const leg: Leg = { position: 7, points, events, seconds: 0.4, isBackward: false };
    expect(elapsedOf(leg)).toBe(next.time);
    expect(shownIn(leg, 0, CYCLE)).toEqual({ state: initialState(idle), events, position: 7, elapsed: 0 });
    expect(shownIn(leg, 0.1, CYCLE).state.time).toBeCloseTo(next.time / 4, 12);
    expect(shownIn(leg, 9, CYCLE).state).toBe(points.at(-1)!.state);
    const back: Leg = { ...leg, isBackward: true };
    expect(shownIn(back, 0, CYCLE)).toEqual({ state: points.at(-1)!.state, events, position: 7, elapsed: next.time });
    expect(shownIn(back, 0.1, CYCLE).state.time).toBeCloseTo((next.time * 3) / 4, 12);
    expect(shownIn(back, 0.4, CYCLE).state).toBe(points[0]!.state);
  });

  it('進んだ角度は、向きによらず、サイクルをまたいでも数える', () => {
    const engine = engineOf(sample('idle-1'));
    const at720 = run(engine, initialState(engine), ({ cycle }) => cycle === 1).state;
    const { next } = move(engine, at720);
    expect([travelled(initialState(engine), at720, CYCLE), travelled(next, at720, CYCLE)]).toEqual([720, 15]);
  });
});
