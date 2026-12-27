import { describe, expect, it } from 'vitest';
import { type Engine, initialState } from '../src/engine';
import { coldDiesel, diesel, ENOUGH, rpmOf, run, TWENTY_SEVEN, variedIgnition } from './helpers';

/** `cycles` サイクル回す。途中で終われば、そこまで。 */
const turned = (engine: Engine, cycles: number) => {
  const { state, events, halt } = run(engine, initialState(engine), ({ cycle }) => cycle === cycles);
  const count = (kind: string): number => events.filter((event) => event.kind === kind).length;
  return { rpm: rpmOf(state), halt, injections: count('injection'), ignitions: count('ignition'), reversals: count('reversed') };
};

describe('ディーゼルの実験の結末は、摩擦・発熱・着火の遅れを 10% 変えても同じ（TST-07、設計書 7.4）', () => {
  it.each(TWENTY_SEVEN)('アイドルは、毎回火が付き、60 サイクル回り続ける（摩擦 %d・発熱 %d・遅れ %d）', (friction, heat, delay) => {
    const { rpm, ...others } = turned(variedIgnition(diesel(), friction, heat, delay), 60);
    expect(others).toEqual({ halt: null, injections: 60, ignitions: 60, reversals: 0 });
    expect(rpm).toBeGreaterThan(850);
    expect(rpm).toBeLessThan(1450);
  });

  it.each(TWENTY_SEVEN)('冷えた始動は、圧縮比 10 では 1 回も付かずに止まり、18 では毎回付いて回り続ける（摩擦 %d・発熱 %d・遅れ %d）', (friction, heat, delay) => {
    const failed = turned(variedIgnition(coldDiesel(), friction, heat, delay), ENOUGH);
    expect(failed).toMatchObject({ halt: 'stopped', ignitions: 0 });
    expect(failed.injections).toBeGreaterThanOrEqual(10);
    expect(failed.injections).toBeLessThanOrEqual(13);
    expect(failed.reversals).toBeGreaterThan(0);

    const { rpm, ...others } = turned(variedIgnition(coldDiesel((json) => (json.cylinders[0].compressionRatio = 18)), friction, heat, delay), 25);
    expect(others).toEqual({ halt: null, injections: 25, ignitions: 25, reversals: 0 });
    expect(rpm).toBeGreaterThan(800);
    expect(rpm).toBeLessThan(1100);
  });
});
