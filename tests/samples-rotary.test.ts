import { describe, expect, it } from 'vitest';
import { arranged, engineOf, rotary, settled, variedFrom } from './helpers';

// ロータリーのアイドルの結末（設計書 10.4・10.9）。時間がかかるので、摩擦を変えたものは samples-rotary-light・heavy に分ける。

describe('ロータリーのアイドルは、摩擦と発熱を 10% 変えても回り続ける（TST-03）', () => {
  // 出力軸の 90 回転 = 30 サイクル
  it.each([0.9, 1, 1.1])('摩擦 1・発熱 %d', (heat) => {
    const { end, slowest, rpm, state } = settled(variedFrom(rotary(), 1, heat), 90, 18);
    expect([end, state.cycle]).toEqual([null, 30]);
    expect(slowest).toBeGreaterThan(400);
    expect(rpm).toBeGreaterThan(550);
    expect(rpm).toBeLessThan(900);
  }, 120_000);

  it('10.4 の表の値。同じ条件のピストンより遅く、壁へ逃げる熱の割合が多い', () => {
    const rows = [arranged('1'), arranged('2-360'), rotary()].map((json) => {
      const { rpm, wall, work } = settled(engineOf(json), 90, 18);
      return [Math.round(rpm), (wall * 100).toFixed(1), (work * 100).toFixed(1)];
    });
    expect(rows).toEqual([[939, '56.5', '19.2'], [860, '60.6', '17.3'], [711, '74.9', '10.6']]);
  }, 120_000);
});
