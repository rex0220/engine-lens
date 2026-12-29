import { describe, expect, it } from 'vitest';
import { rotary, settled, variedFrom } from './helpers';

// 9 通りのうち、摩擦を 10% 増やした 3 つ。同時に動くように、samples-rotary.test.ts と分ける。

describe('ロータリーのアイドルは、摩擦と発熱を 10% 変えても回り続ける（TST-03）', () => {
  // 出力軸の 90 回転 = 30 サイクル
  it.each([0.9, 1, 1.1])('摩擦 1.1・発熱 %d', (heat) => {
    const { end, slowest, rpm, state } = settled(variedFrom(rotary(), 1.1, heat), 90, 18);
    expect([end, state.cycle]).toEqual([null, 30]);
    expect(slowest).toBeGreaterThan(400);
    expect(rpm).toBeGreaterThan(550);
    expect(rpm).toBeLessThan(900);
  }, 120_000);
});
