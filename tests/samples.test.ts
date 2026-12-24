import { describe, expect, it } from 'vitest';
import { type Engine, initialState } from '../src/engine';
import { advance } from '../src/engine/section';
import { changed, engineOf, ENOUGH, rpmOf, type SAMPLES, totalAngle } from './helpers';

type Name = (typeof SAMPLES)[number];

/** 終わりまで動かし、最初の反転と、その後を調べる（設計書 3.8）。 */
function outcome(engine: Engine) {
  let state = initialState(engine);
  let turnedAt: number | null = null;
  let fired = false;
  let lowest = 0;
  let end = '30 サイクル';
  for (let count = 0; state.cycle < 30; count += 1) {
    if (count > ENOUGH) throw new Error(`${ENOUGH} 区間進めても終わらない`);
    const result = advance(engine, state);
    if (result.type !== 'moved') {
      end = result.type === 'stopped' ? '止まった' : result.reason;
      break;
    }
    state = result.next;
    lowest = Math.min(lowest, rpmOf(state));
    if (turnedAt === null) fired ||= result.events.some(({ kind }) => kind === 'spark');
    if (turnedAt === null && state.omega === 0) turnedAt = totalAngle(state);
  }
  return { end, turnedAt, fired, lowest, state };
}
/** 摩擦の 2 つの項を同じ割合で、発熱と一緒に変える。 */
function varied(name: Name, friction: number, heat: number): Engine {
  const engine = engineOf(
    changed(name, ({ crankshaft }) => {
      crankshaft.friction *= friction;
      crankshaft.frictionPerSpeed *= friction;
    }),
  );
  return { ...engine, fuel: { ...engine.fuel, heat: engine.fuel.heat * heat } };
}
const NINE = [0.9, 1, 1.1].flatMap((friction) => [0.9, 1, 1.1].map((heat) => [friction, heat] as const));

describe('見本の結末は、摩擦と発熱を 10% 変えても同じ（TST-03）', () => {
  it.each(NINE)('アイドルとキックは、速さが 0 にならずに 30 サイクル回る（摩擦 %d・発熱 %d）', (friction, heat) => {
    for (const name of ['idle', 'kick-start'] as const) {
      expect(outcome(varied(name, friction, heat)), name).toMatchObject({ end: '30 サイクル', turnedAt: null });
    }
  });

  it.each(NINE)('軽いはずみ車は、最初の圧縮で点火の前に反転し、止まる（摩擦 %d・発熱 %d）', (friction, heat) => {
    const { end, turnedAt, fired, state } = outcome(varied('light-flywheel', friction, heat));
    expect([end, fired]).toEqual(['止まった', false]);
    expect(turnedAt).toBeGreaterThan(320);
    expect(turnedAt).toBeLessThan(335);
    expect(totalAngle(state)).toBeGreaterThan(290);
    expect(totalAngle(state)).toBeLessThan(300);
  });

  it.each(NINE)('早すぎる点火は、最初の圧縮で点火の後に反転し、逆向きに何回転もして止まる（摩擦 %d・発熱 %d）', (friction, heat) => {
    const { end, turnedAt, fired, lowest, state } = outcome(varied('early-spark', friction, heat));
    expect([end, fired]).toEqual(['止まった', true]);
    expect(turnedAt).toBeGreaterThan(340);
    expect(turnedAt).toBeLessThan(350);
    expect(lowest).toBeLessThan(-1100);
    expect(totalAngle(state)).toBeLessThan(-15 * 360);
  });
});

describe('見本の値（設計書 付録 A.9）', () => {
  // 試作（付録 A.3）との差は、ごく弱い流れの式（AD-18）による
  it('標準の値での、回転数と止まる角度', () => {
    expect(rpmOf(outcome(varied('idle', 1, 1)).state)).toBeCloseTo(955.598, 3);
    expect(totalAngle(outcome(varied('light-flywheel', 1, 1)).state)).toBeCloseTo(292.69, 2);
    const early = outcome(varied('early-spark', 1, 1));
    expect(totalAngle(early.state)).toBeCloseTo(-6702.82, 1);
    expect(early.lowest).toBeCloseTo(-1180, -1);
  });
});
