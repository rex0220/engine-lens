import { describe, expect, it } from 'vitest';
import { type Engine, initialState, inspect, isHydrogen, type Point, shake, type State, trace, type Trace } from '../src/engine';
import { advance, type StepLimits } from '../src/engine/section';
import { crankAngle, cylinderAngle } from '../src/engine/cylinders';
import { pressureOf } from '../src/engine/gas';
import { BELT, changed, engineOf, isDeepFrozen, type Json, run, sample, SAMPLE_IDS, totalAngle, withState } from './helpers';

/** 始めから、進めなくなるまで（多くても `most` 区間）の、各区間の途中の値。 */
function traces(engine: Engine, most: number): { from: State; traced: Trace }[] {
  const found: { from: State; traced: Trace }[] = [];
  let from = initialState(engine);
  while (found.length < most) {
    const traced = trace(engine, from);
    if (traced === null) break;
    found.push({ from, traced });
    from = traced.next;
  }
  return found;
}
/** 間引く前の、すべての点。 */
function allPoints(engine: Engine, from: State, limits?: StepLimits): Point[] {
  const points: Point[] = [{ elapsed: 0, state: from }];
  advance(engine, from, limits, (point) => points.push(point));
  return points;
}
const pressure = (engine: Engine, state: State): number => inspect(engine, state).pressure;
const force = (engine: Engine, state: State): number => {
  const { vertical, horizontal } = shake(engine, state);
  return Math.hypot(vertical, horizontal);
};
const most = (values: readonly number[]): number => Math.max(...values);

const early = engineOf(sample('early-spark-1'));
const light = engineOf(sample('light-flywheel-1'));
/** はずみ車がとても軽く、急に減速するので、刻みの組が縮む */
const veryLight = engineOf(changed('kick-start-1', (json: Json) => (json.crankshaft.inertia = 0.001)));

describe('1 区間の途中の値（UI-05、AD-20）', () => {
  it.each(SAMPLE_IDS)('%s: 結果は advance() とビットまで同じで、点は進む向きに並ぶ', (id) => {
    const engine = engineOf(sample(id));
    const { period } = engine;
    const found = traces(engine, 300);
    // ベルトのずれの実験は、11 区間目で弁が当たって終わる（付録 G.3）
    expect(found.length).toBeGreaterThan(id === BELT ? 10 : 20);
    for (const { from, traced } of found) {
      const { next, events, balance, returned, points, elapsed } = traced;
      expect(JSON.stringify({ type: 'moved', next, events, balance, returned })).toBe(JSON.stringify(advance(engine, from)));
      expect(points[0]).toEqual({ elapsed: 0, state: from });
      expect(points.at(-1)).toEqual({ elapsed, state: next });
      expect(points.at(-1)?.state).toBe(next);
      expect(elapsed).toBeGreaterThan(0);
      expect(elapsed).toBeCloseTo(next.time - from.time, 12);

      const direction = Math.sign(totalAngle(next, period) - totalAngle(from, period));
      const { delay, shapeAt } = engine.chambers[0];
      /** 一気に燃えた後の、圧力の山の点。間引く間隔によらず入れる（7.5） */
      const isPeak = ({ state: { angle, chambers } }: Point | { state: State }): boolean => traced.surges[0]?.highest === pressureOf(engine.gas, chambers[0].energy, shapeAt(cylinderAngle(angle, delay, period)).volume);
      // 刻みの組は約 0.5° なので、1° にわずかに届かないと、次の組まで延びる
      points.forEach(({ state, elapsed: at }, index) => {
        const before = points[index - 1];
        if (before === undefined) return;
        const gap = direction * (totalAngle(state, period) - totalAngle(before.state, period));
        // できごとの角度は、その気筒のもの。クランクの角度に直すと、100 万分の 1° の格子に乗る（AD-14）
        // 水素では、値が一瞬で変わる所の直前と直後と、着火の進みが動き出す前の点も残す（2cR-03。hydrogen.test.ts で確かめる）
        const isInstant = isHydrogen(engine) && at === before.elapsed && gap === 0;
        const isPlain = !isHydrogen(engine) && index < points.length - 1 && !isPeak({ state }) && !isPeak(before) && !events.some(({ angle, cylinder }) => Math.abs((cylinder === null ? angle : crankAngle(angle, engine.chambers[cylinder]!.delay, period)) - state.angle) < 1e-6);
        if (!isInstant && !(at > before.elapsed && gap > (isPlain ? 1 - 1e-9 : 0) && gap < 1.6 && state.time >= before.state.time)) throw new Error(JSON.stringify([before, points[index]]));
      });
      expect(points.length).toBeLessThan(25);
      expect(isDeepFrozen(traced)).toBe(true);
    }
  });

  it('できごとの点を必ず残し、そこでは、できごとを済ませた後の値になっている（1A-08・1B-09）', () => {
    let sparks = 0;
    let burnEnds = 0;
    let valves = 0;
    for (const engine of [early, engineOf(sample('idle-1'))]) {
      for (const { traced: { points, events } } of traces(engine, 200)) {
        for (const { kind, angle } of events) {
          const index = points.findIndex(({ state }) => state.angle === angle);
          const burn = points[index]?.state.chambers[0].burn;
          const before = points[index - 1]?.state.chambers[0].burn;
          expect(index, `${kind} ${angle}`).toBeGreaterThan(0);
          if (kind === 'spark') {
            expect([before, burn?.age, (burn?.duration ?? 0) > 1e-3]).toEqual([null, 0, true]);
            sparks += 1;
          } else if (kind === 'burn-end') {
            expect(burn).toBeNull();
            expect(before).not.toBeNull();
            burnEnds += 1;
          } else if (/^(intake|exhaust)/.test(kind)) valves += 1;
        }
      }
    }
    expect([sparks > 3, burnEnds > 3, valves > 20]).toEqual([true, true, true]);
  });

  it('点火と燃え終わりが、同じ区間に入っても、両方の点がある', () => {
    const quick: Engine = { ...early, fuel: { ...early.fuel, burn: { ...early.fuel.burn, angle: 2 } } };
    const both = traces(quick, 60).find(({ traced: { events } }) => events.some(({ kind }) => kind === 'spark') && events.some(({ kind }) => kind === 'burn-end'));
    const burns = both?.traced.points.map(({ state }) => state.chambers[0].burn?.age ?? null) ?? [];
    expect(burns).toContain(0);
    expect(burns.at(-1)).toBeNull();
  });

  it.each([
    ['早すぎる点火', early, 200],
    ['軽いはずみ車', light, 99],
    ['とても軽いはずみ車', veryLight, 99],
    ['バランサーの有無', engineOf(sample('balancer-1')), 60],
  ] as const)('%s: 途中の値が、細かい刻みの答えと合う', (_, engine, count) => {
    const values = ({ elapsed, state }: Point) => {
      const { pressure: gas, temperature } = inspect(engine, state);
      return [elapsed, totalAngle(state), state.omega, gas, temperature, state.chambers[0].fuel];
    };
    let compared = 0;
    for (const { from, traced: { points, highestPressure } } of traces(engine, count)) {
      const fine = allPoints(engine, from, { angle: 0.25 / 8, time: 5e-5 / 8 }).map(values);
      const [mass] = from.chambers;
      const speed = most(fine.map((value) => Math.abs(value[2] as number)));
      const scales = [0, 1, speed, 0, 0, mass.mass];
      let at = 1;
      for (const point of points.slice(1, -1)) {
        const [elapsed, ...actual] = values(point) as [number, ...number[]];
        while (at < fine.length - 1 && (fine[at]?.[0] as number) < elapsed) at += 1;
        const low = fine[at - 1] as number[];
        const high = fine[at] as number[];
        const share = (elapsed - (low[0] as number)) / ((high[0] as number) - (low[0] as number));
        actual.forEach((value, index) => {
          const expected = (low[index + 1] as number) + share * ((high[index + 1] as number) - (low[index + 1] as number));
          const scale = scales[index + 1] || expected;
          if (Math.abs(value - expected) > 2e-5 * scale) throw new Error(`${totalAngle(point.state)}° の ${index} 番目: ${value} と ${expected}`);
          compared += 1;
        });
      }
      const peak = most(fine.map((value) => value[3] as number));
      expect(Math.abs(highestPressure / peak - 1)).toBeLessThan(1e-3);
    }
    expect(compared).toBeGreaterThan(500);
  });

  it('最高圧力と、台を揺らす力の最大は、間引く前の点から取る（1A-08・1R-09）', () => {
    let hiddenPressure = 0;
    let hiddenForce = 0;
    for (const engine of [early, light, engineOf(sample('balancer-1'))]) {
      for (const { from, traced: { points, highestPressure, strongestShake } } of traces(engine, 100)) {
        const all = allPoints(engine, from);
        // 刻みの組は約 0.5°。抜けた点があれば、間が空く
        all.forEach(({ state }, index) => expect(Math.abs(totalAngle(state) - totalAngle(all[index - 1]?.state ?? from))).toBeLessThan(0.6));
        expect(highestPressure).toBe(most(all.map(({ state }) => pressure(engine, state))));
        expect(strongestShake).toBe(most(all.map(({ state }) => force(engine, state))));
        if (highestPressure > most(points.map(({ state }) => pressure(engine, state)))) hiddenPressure += 1;
        if (strongestShake > most(points.map(({ state }) => force(engine, state)))) hiddenForce += 1;
      }
    }
    expect(hiddenPressure).toBeGreaterThan(0);
    expect(hiddenForce).toBeGreaterThan(0);
  });

  it('長く動かした後の、時刻が増えない短い区間でも、かかった時間は正（1R-03）', () => {
    const idle = engineOf(sample('idle-1'));
    const from = withState(initialState(idle), { time: 900_000, omega: 1e-10 });
    const traced = trace(idle, from);
    expect(traced?.next).toMatchObject({ time: 900_000, omega: 0 });
    expect(traced?.elapsed).toBeGreaterThan(0);
  });

  it('進めないときは null', () => {
    const stopped = withState(initialState(early), { omega: 0 });
    expect(advance(early, stopped).type).toBe('stopped');
    expect(trace(early, stopped)).toBeNull();
    const kick = engineOf(sample('kick-start-1'));
    const wild: Engine = { ...kick, fuel: { ...kick.fuel, heat: kick.fuel.heat * 3000 } };
    const { state, halt } = run(wild, initialState(wild), () => false);
    expect(halt).toBe('out-of-range');
    expect(trace(wild, state)).toBeNull();
  });
});
