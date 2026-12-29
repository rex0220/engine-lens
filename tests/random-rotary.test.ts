import { describe, expect, it } from 'vitest';
import { advance, initialState, restoreState, shake } from '../src/engine';
import { rotarySizeOf } from '../src/engine/definition/compile';
import { compressionLimits, mouthAreaOf } from '../src/engine/rotary';
import { snapAngle } from '../src/engine/units';
import { isBalanced, type Json, engineOf, picker, randomNumbers, rotary, rpmOf, withState } from './helpers';

/** 範囲の中の、でたらめなロータリーの定義。形で決まる上限と下限にも合わせる。 */
function randomRotary(random: () => number): Json {
  const pick = picker(random);
  const eccentricity = pick(3, 25);
  const radius = Math.min(Math.max(eccentricity * pick(5, 11), 20), 250);
  const width = pick(15, 200);
  const size = rotarySizeOf({ eccentricity, radius, width });
  const { flat, touching } = compressionLimits(size);
  // 口の広さの上限は、組み立てるときの格子（AD-14）で決まる。ちょうどの値も選ぶので、同じ格子の角度で求める（3aC-02）
  const open = snapAngle(pick(640, 800));
  const close = snapAngle(open + pick(365, 450));
  const face = Math.sqrt(3) * radius * width;
  const most = Math.min(0.15 * face, mouthAreaOf(size, open, close) * 1e6 * (1 - 1e-9));
  return rotary((json) => {
    Object.assign(json.crankshaft, { inertia: pick(0.001, 10), friction: pick(0.1, 100), frictionPerSpeed: pick(0.0001, 0.1) });
    Object.assign(json.rotor, { eccentricity, radius, width, compressionRatio: pick(Math.max(4, flat + 1e-6), touching - 1e-9), mass: pick(0.01, 5) });
    json.balancer.counterweight = pick(0, 1);
    Object.assign(json.intake, { open: pick(-60, 80), close: pick(250, 380), area: face * pick(0.005, 0.15), throttleArea: face * pick(0.00005, 0.15) });
    Object.assign(json.exhaust, { open, close, area: pick(face * 0.005, most) });
    Object.assign(json.start, { rpm: pick(100, 6000), throttle: random() < 0.1 ? 0 : pick(0.01, 1), load: random() < 0.3 ? 0 : pick(0.1, 1000), advance: pick(-20, 60) });
  });
}

describe('範囲の中のでたらめなロータリーの定義と操作（ENG-05・ENG-07・DEF-07・DEF-16・PHY-07・SHR-02、設計書 10.9）', () => {
  it.each([71, 72, 73, 74])('種 %d、30 台: 範囲を超えず、収支が合い、できた状態は、渡された状態の検査も通る', (seed) => {
    const random = randomNumbers(seed);
    const pick = picker(random);
    const ends: Record<string, number> = {};
    for (let i = 0; i < 30; i += 1) {
      const json = randomRotary(random);
      const engine = engineOf(json);
      let state = initialState(engine);
      let end = 'moved';
      for (let k = 0; k < 90 && end === 'moved'; k += 1) {
        const context = (): string => JSON.stringify([json, state]);
        if (random() < 0.05) state = withState(state, { controls: { ...state.controls, throttle: pick(0, 1), load: random() < 0.5 ? 0 : pick(0, 1000), spark: random() < 0.8 } });
        const result = advance(engine, state);
        if (result.type !== 'moved') {
          end = result.type === 'failed' ? result.reason : result.type;
          if (end === 'out-of-range' && Math.abs(rpmOf(state)) < 15_000) throw new Error(context());
          break;
        }
        if (!isBalanced(result.balance)) throw new Error(`収支が合わない ${context()}`);
        state = result.next;
        if (restoreState(engine, state) === null) throw new Error(`検査を通らない ${context()}`);
        if (state.chambers.some(({ mass, energy, fuel }) => !(mass > 0 && energy > 0 && fuel >= 0))) throw new Error(context());
        const { vertical, horizontal } = shake(engine, state);
        if (!Number.isFinite(vertical + horizontal)) throw new Error(`揺れが数でない ${context()}`);
      }
      ends[end] = (ends[end] ?? 0) + 1;
    }
    expect(ends['out-of-range'] ?? 0).toBeLessThanOrEqual(1);
    // 125 台で 1 台が、刻みの数の上限に届いた（付録 H.8）
    expect(ends['step-limit'] ?? 0).toBeLessThanOrEqual(2);
    expect([(ends.moved ?? 0) > 3, (ends.stopped ?? 0) > 3]).toEqual([true, true]);
  }, 120_000);
});
