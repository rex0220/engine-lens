import { describe, expect, it } from 'vitest';
import { NINE, outcome, rpmOf, varied } from './helpers';

// 直列 6 気筒の結末（TST-03、設計書 6.9）。同時に動くように、samples-multi.test.ts と分ける。

/** 標準の値で、30 サイクル動かした後の回転数。気筒が多いほど低い（設計書 6.4、付録 D.2） */
const SPEEDS = { 'six-1': 750.257 } as const;

describe('多気筒の実験は、摩擦と発熱を 10% 変えても回り続ける（TST-03）', () => {
  it.each((['six-1'] as const).flatMap((id) => NINE.map(([friction, heat]) => [id, friction, heat] as const)))('%s（摩擦 %d・発熱 %d）', (id, friction, heat) => {
    const { end, turnedAt, lowest, slowest, state } = outcome(varied(id, friction, heat));
    expect([end, turnedAt, lowest]).toEqual(['30 サイクル', null, 0]);
    expect(slowest).toBeGreaterThan(400);
    if (friction === 1 && heat === 1) expect(rpmOf(state)).toBeCloseTo(SPEEDS[id], 3);
  });
});
