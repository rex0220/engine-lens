import { describe, expect, it } from 'vitest';
import { NINE, outcome, rpmOf, sample, totalAngle, varied } from './helpers';

describe('見本の結末は、摩擦と発熱を 10% 変えても同じ（TST-03）', () => {
  it.each(NINE)('アイドルとキックは、速さが 0 にならずに 30 サイクル回る（摩擦 %d・発熱 %d）', (friction, heat) => {
    for (const name of ['idle-1', 'kick-start-1'] as const) {
      expect(outcome(varied(name, friction, heat)), name).toMatchObject({ end: '30 サイクル', turnedAt: null });
    }
  });

  it.each(NINE)('軽いはずみ車は、最初の圧縮で点火の前に反転し、止まる（摩擦 %d・発熱 %d）', (friction, heat) => {
    const { end, turnedAt, fired, state } = outcome(varied('light-flywheel-1', friction, heat));
    expect([end, fired]).toEqual(['止まった', false]);
    expect(turnedAt).toBeGreaterThan(320);
    expect(turnedAt).toBeLessThan(335);
    expect(totalAngle(state)).toBeGreaterThan(290);
    expect(totalAngle(state)).toBeLessThan(300);
  });

  it.each(NINE)('早すぎる点火は、最初の圧縮で点火の後に反転し、逆向きに何回転もして止まる（摩擦 %d・発熱 %d）', (friction, heat) => {
    const { end, turnedAt, fired, lowest, state } = outcome(varied('early-spark-1', friction, heat));
    expect([end, fired]).toEqual(['止まった', true]);
    expect(turnedAt).toBeGreaterThan(340);
    expect(turnedAt).toBeLessThan(350);
    expect(lowest).toBeLessThan(-1100);
    expect(totalAngle(state)).toBeLessThan(-15 * 360);
  });
});

describe('バランサーの有無（TST-03、設計書 5.4）', () => {
  it.each(NINE)('3,000 rpm の前後で、30 サイクル回り続ける（摩擦 %d・発熱 %d）', (friction, heat) => {
    const { end, turnedAt, lowest, slowest } = outcome(varied('balancer-1', friction, heat));
    expect([end, turnedAt, lowest]).toEqual(['30 サイクル', null, 0]);
    expect(slowest).toBeGreaterThan(2700);
  });

  it('アイドルとの違いは、回転数・絞り・バランサー軸だけ', () => {
    const [idle, balancer] = [sample('idle-1'), sample('balancer-1')];
    expect(balancer).toEqual({ ...idle, name: balancer.name, balancer: { counterweight: 0.5, shaft: 0.5 }, start: { ...idle.start, rpm: 3000, throttle: 0.47 } });
  });
});

describe('見本の値（設計書 付録 A.9）', () => {
  // 試作（付録 A.3）との差は、ごく弱い流れの式（AD-18）による
  it('標準の値での、回転数と止まる角度', () => {
    expect(rpmOf(outcome(varied('idle-1', 1, 1)).state)).toBeCloseTo(955.598, 3);
    expect(totalAngle(outcome(varied('light-flywheel-1', 1, 1)).state)).toBeCloseTo(292.69, 2);
    const early = outcome(varied('early-spark-1', 1, 1));
    expect(totalAngle(early.state)).toBeCloseTo(-6702.82, 1);
    expect(early.lowest).toBeCloseTo(-1180, -1);
  });
});
