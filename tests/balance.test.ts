import { describe, expect, it } from 'vitest';
import { type Engine, initialState, type State } from '../src/engine';
import { rateOf, rungeKutta } from '../src/engine/motion';
import { advance, type StepLimits } from '../src/engine/section';
import { gasTorque } from '../src/engine/state';
import { changed, engineOf, type Json, randomNumbers, run, totalAngle, withState, ZERO } from './helpers';

describe('釣り合いの近く（PHY-05〜07、付録 A.7）', () => {
  const LIMITS = (micro: number): StepLimits => ({ angle: 0.25, time: micro * 1e-6 });
  /** 4 区間までの、時間・角度・止まったかどうか。収支も確かめる */
  const follow = (engine: Engine, from: State, limits: StepLimits) => {
    const path: { time: number; angle: number; zero: boolean }[] = [];
    let state = from;
    for (let i = 0; i < 4; i += 1) {
      const result = advance(engine, state, limits);
      if (result.type === 'failed') return { path, failed: true };
      if (result.type === 'stopped') break;
      for (const { error, scale } of [result.balance.mechanical, result.balance.chamber]) {
        if (Math.abs(error) > Math.max(1e-6 * scale, 1e-18)) throw new Error(`収支が合わない: ${error} / ${scale}`);
      }
      state = result.next;
      path.push({ time: state.time - from.time, angle: state.cycle * 720 + state.angle, zero: state.omega === 0 });
    }
    return { path, failed: false };
  };

  /** 刻みの上限が 50 µs と 4 µs の計算を比べる。食い違いの数と、すぐまた止まった数を返す。 */
  const compare = (engine: Engine, zero: State, difference: number): 'same' | 'hump' | 'different' | 'skipped' => {
    const load = Math.abs(gasTorque(engine, zero)) - engine.friction - difference;
    if (load < 0) return 'skipped';
    const state = withState(zero, { controls: { ...zero.controls, load } });
    const rough = follow(engine, state, LIMITS(50));
    const fine = follow(engine, state, LIMITS(4));
    if (rough.failed) return 'different';
    const pairs = rough.path.slice(0, fine.path.length);
    const same =
      (fine.failed || rough.path.length === fine.path.length) &&
      pairs.every(({ time, angle, zero: stopped }, i) => {
        const other = fine.path[i];
        return other !== undefined && stopped === other.zero && Math.abs(time - other.time) <= 1e-6 * other.time + 2e-9 && Math.abs(angle - other.angle) < 1e-5;
      });
    if (!same) return 'different';
    return rough.path[0]?.zero === true ? 'hump' : 'same';
  };
  const tally = (seed: number, count: number, make: (random: () => number) => 'same' | 'hump' | 'different' | 'skipped') => {
    const random = randomNumbers(seed);
    const found = { same: 0, hump: 0, different: 0, skipped: 0 };
    while (found.same + found.hump + found.different < count) {
      found[make(random)] += 1;
      if (found.skipped > 100 * count) throw new Error('条件に合うエンジンを作れない');
    }
    return found;
  };
  const kicked = (random: () => number, start: Json) =>
    changed('kick-start', (json) => {
      Object.assign(json.crankshaft, { inertia: 10 ** (random() * 3.3 - 3), friction: 10 ** (random() * 3 - 1) });
      Object.assign(json.start, { rpm: 200 + 500 * random(), ...start });
    });
  /** 初めて速さが 0 になった状態。`end`（通算の角度）まで進んでも 0 にならなければ null */
  const turned = (engine: Engine, from = initialState(engine), end = 3 * 720): State | null => {
    const { state } = run(engine, from, (now) => now.omega === 0 || totalAngle(now) >= end);
    return state.omega === 0 ? state : null;
  };

  it.each([1, 2])('種 %d: 広く選んだ負荷で、細かい刻みと同じ結末になる', (seed) => {
    const found = tally(seed, 80, (random) => {
      const engine = engineOf(kicked(random, { advance: -5 + 50 * random() }));
      const zero = turned(engine);
      return zero === null ? 'skipped' : compare(engine, zero, 10 ** (random() * 12 - 11) * (random() < 0.1 ? -1 : 1));
    });
    expect(found.different).toBe(0);
    expect(found.hump).toBeGreaterThan(40);
  });

  it.each([1, 2])('種 %d: 燃え始めで、止まってまた動きやすい条件を狙っても、見逃さない（0R-01）', (seed) => {
    const found = tally(seed, 60, (random) => {
      const json = kicked(random, { spark: false });
      const unlit = engineOf(json);
      const at = turned(unlit);
      if (at === null || at.angle < 300.5 || at.angle > 379) return 'skipped';
      // 毎回キックから計算し直さず、点火の前の目盛りから続ける
      const notch = Math.floor((at.angle - 0.6) / 15) * 15;
      const near = run(unlit, initialState(unlit), ({ angle }) => angle === notch).state;
      const lit = (before: number): State | null =>
        turned(unlit, withState(near, { controls: { ...near.controls, spark: true, advance: 360 - at.angle + before } }), at.angle + 15);
      /** 反転した瞬間に、ガスのトルクの大きさが増えているか */
      const isRising = (before: number): boolean => {
        const zero = lit(before);
        if (zero === null) return true; // 点火が早くて、止まらずに回り続けた
        const [{ mass, energy, fuel, burn }] = zero.chambers;
        const { next } = rungeKutta(rateOf({ ...unlit, inertia: 1e30 }, zero.controls, 1, burn), { ...ZERO, angle: zero.angle, mass, energy, fuel }, 1e-8);
        return Math.abs(gasTorque(unlit, withState(zero, {}, next))) > Math.abs(gasTorque(unlit, zero));
      };
      let low = 0;
      let high = 0.5;
      for (let i = 0; i < 24; i += 1) {
        const middle = (low + high) / 2;
        if (isRising(middle)) high = middle;
        else low = middle;
      }
      if (360 - at.angle + low * 1.1 > 60) return 'skipped';
      const zero = lit(low * (1 - (random() < 0.2 ? -1 : 1) * 10 ** (random() * 4 - 5)));
      return zero === null ? 'skipped' : compare(unlit, zero, 10 ** (random() * 7 - 9));
    });
    expect(found.different).toBe(0);
    expect(found.hump).toBeGreaterThan(10);
  });
});
