import { describe, expect, it } from 'vitest';
import { advance, initialState, restoreState } from '../src/engine';
import { engineOf, isBalanced, type Json, picker, randomDefinition, randomNumbers, repeated, rpmOf, withState } from './helpers';

describe('多気筒の、範囲の中のでたらめな定義と操作（ENG-07・DEF-07・PHY-07・SHR-02、設計書 6.9）', () => {
  it.each([
    ['2-360', 40, 61],
    ['2-180', 40, 62],
    ['4', 40, 63],
    ['6', 24, 64],
  ] as const)('並び %s、%d 台: 範囲を超えず、収支が合い、できた状態は、渡された状態の検査も通る', (name, engines, seed) => {
    const random = randomNumbers(seed);
    const pick = picker(random);
    const ends: Record<string, number> = {};
    for (let i = 0; i < engines; i += 1) {
      const json: Json = repeated(randomDefinition(random), name);
      json.start.from = 'running';
      const engine = engineOf(json);
      let state = initialState(engine);
      let end = 'moved';
      for (let k = 0; k < 50 && end === 'moved'; k += 1) {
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
      }
      ends[end] = (ends[end] ?? 0) + 1;
    }
    expect(ends['out-of-range'] ?? 0).toBeLessThanOrEqual(1);
    // 大きな弁が開いた小さい容積では、刻みが縮む。どれかの気筒がいつもそこにあるので、遅い回転で上限に届くことがある。
    // 画面で選べる値では、釣り合ってじわじわ動くときだけだった（付録 D.6）
    expect(ends['step-limit'] ?? 0).toBeLessThanOrEqual(2);
    expect([(ends.moved ?? 0) > 3, (ends.stopped ?? 0) > 3]).toEqual([true, true]);
  });
});
