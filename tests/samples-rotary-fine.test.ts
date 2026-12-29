import { describe, expect, it } from 'vitest';
import { initialState } from '../src/engine';
import type { StepLimits } from '../src/engine/section';
import { engineOf, rotary, rpmOf, run } from './helpers';

// ロータリーのアイドルの、刻みの粗さ（ENG-05、設計書 10.9）。時間がかかるので、結末のテストと分ける。

describe('刻みの粗さ（ENG-05）', () => {
  // 排気口が開き切る角度と閉じ始める角度で、開き方が折れる。15° の目盛りに乗る時期（735〜1,110°）と、乗らない時期で確かめる
  it.each([[735, 1118, 252], [735, 1110, 150], [737, 1120, 252]])('排気口が %d〜%d° なら、30 サイクルの結末は、刻みを 1/4 にしても変わらない。回転数は、1/8 にしたものと 10^-9 以内で合う', (open, close, area) => {
    const engine = engineOf(rotary((json) => Object.assign(json.exhaust, { open, close, area })));
    const ending = (limits?: StepLimits) => {
      const { state, events, halt } = run(engine, initialState(engine), ({ cycle }) => cycle >= 30, limits);
      return { rpm: rpmOf(state), end: [halt, events.find(({ kind }) => kind === 'reversed' || kind === 'stopped'), events.length] };
    };
    const [usual, quarter, eighth] = [ending(), ending({ angle: 0.25 / 4, time: 5e-5 / 4 }), ending({ angle: 0.25 / 8, time: 5e-5 / 8 })];
    expect(usual.end.slice(0, 2)).toEqual([null, undefined]);
    expect(quarter.end).toEqual(usual.end);
    expect(Math.abs(usual.rpm / eighth.rpm - 1)).toBeLessThan(1e-9);
  }, 180_000);
});
