import { describe, expect, it } from 'vitest';
import { type Engine, initialState } from '../src/engine';
import { hydrogen, type Json, rpmOf, run, TWENTY_SEVEN, variedIgnition } from './helpers';

/** `cycles` サイクル回す。途中で終われば、そこまで。 */
const turned = (engine: Engine, cycles: number) => {
  const { state, events, halt } = run(engine, initialState(engine), ({ cycle }) => cycle === cycles);
  const fires = events.filter(({ kind }) => kind === 'intake-ignition');
  return { rpm: rpmOf(state), halt, fires: fires.length, reversals: events.filter(({ kind }) => kind === 'reversed').length };
};
const straight = (json: Json): void => void (json.supply = 'direct');

// 付録 F.3 の「結末」。バックファイアの実験は、samples-backfire.test.ts
describe('水素のアイドルの結末は、摩擦・発熱・着火の遅れを 10% 変えても同じ（TST-07、設計書 8.4）', () => {
  it.each(TWENTY_SEVEN)('アイドルは、吸気管への噴射でも直噴でも、火が付かずに 60 サイクル回り続ける（摩擦 %d・発熱 %d・遅れ %d）', (friction, heat, delay) => {
    for (const [json, low, high] of [[hydrogen(), 840, 1115], [hydrogen(straight), 1027, 1343]] as const) {
      const { rpm, halt, fires, reversals } = turned(variedIgnition(json, friction, heat, delay), 60);
      expect({ halt, fires, reversals }).toEqual({ halt: null, fires: 0, reversals: 0 });
      expect(rpm).toBeGreaterThan(low - 1);
      expect(rpm).toBeLessThan(high);
    }
  });
});
