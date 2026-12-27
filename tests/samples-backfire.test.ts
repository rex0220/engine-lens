import { describe, expect, it } from 'vitest';
import { type Engine, initialState } from '../src/engine';
import { backfire, ENOUGH, type Json, rpmOf, run, TWENTY_SEVEN, variedIgnition } from './helpers';

/** `cycles` サイクル回す。途中で終われば、そこまで。 */
const turned = (engine: Engine, cycles: number) => {
  const { state, events, halt } = run(engine, initialState(engine), ({ cycle }) => cycle === cycles);
  const fires = events.filter(({ kind }) => kind === 'intake-ignition');
  return { rpm: rpmOf(state), cycle: state.cycle, halt, fires: fires.length, first: fires[0]?.angle ?? Infinity, reversals: events.filter(({ kind }) => kind === 'reversed').length };
};
const straight = (json: Json): void => void (json.supply = 'direct');

// 付録 F.3 の「結末」。アイドルは、samples-hydrogen.test.ts
describe('バックファイアの実験の結末は、摩擦・発熱・着火の遅れを 10% 変えても同じ（TST-07、設計書 8.4）', () => {
  it.each(TWENTY_SEVEN)('バックファイアの実験は、始めの吸気から火が付き、13〜14 サイクル目に、逆転せずに止まる（摩擦 %d・発熱 %d・遅れ %d）', (friction, heat, delay) => {
    const { halt, cycle, fires, first, reversals } = turned(variedIgnition(backfire(), friction, heat, delay), ENOUGH);
    expect({ halt, reversals }).toEqual({ halt: 'stopped', reversals: 0 });
    expect([13, 14]).toContain(cycle + 1);
    expect(fires).toBeGreaterThan(30);
    expect(first).toBeLessThan(180);
  });

  it.each(TWENTY_SEVEN)('直噴に替えるか、熱い所を 400 ℃ にすると、1 回も付かず、40 サイクル後も回り続ける（摩擦 %d・発熱 %d・遅れ %d）', (friction, heat, delay) => {
    for (const [json, low, high] of [[backfire(straight), 1987, 2284], [backfire((each) => (each.hotSpot = 400)), 1638, 1977]] as const) {
      const { rpm, halt, fires, reversals } = turned(variedIgnition(json, friction, heat, delay), 40);
      expect({ halt, fires, reversals }).toEqual({ halt: null, fires: 0, reversals: 0 });
      expect(rpm).toBeGreaterThan(low - 1);
      expect(rpm).toBeLessThan(high);
    }
  });
});
