import { describe, expect, it } from 'vitest';
import { type Engine, initialState } from '../src/engine';
import { advance } from '../src/engine/section';
import { belted, engineOf, isBalanced, NINE, rpmOf } from './helpers';

/** 摩擦の 2 つの項を同じ割合で、発熱と一緒に変えたエンジン */
function varied(slip: number, friction: number, heat: number): Engine {
  const engine = engineOf(belted(slip, ({ crankshaft }) => {
    crankshaft.friction *= friction;
    crankshaft.frictionPerSpeed *= friction;
  }));
  return { ...engine, fuel: { ...engine.fuel, heat: engine.fuel.heat * heat } };
}
/** 100 サイクルか、進めなくなるまで動かす。初めに速さが 0 になったできごとと、その後の区間の数、終わり方 */
function ending(engine: Engine) {
  let state = initialState(engine);
  let zero: string | null = null;
  let after = 0;
  for (;;) {
    if (state.cycle >= 100) return { zero, after, end: '回り続ける', rpm: rpmOf(state), cycle: state.cycle };
    const result = advance(engine, state);
    if (result.type !== 'moved') return { zero, after, end: result.type, rpm: rpmOf(state), cycle: state.cycle };
    if (!isBalanced(result.balance)) throw new Error('収支が合わない');
    state = result.next;
    if (zero !== null) after += 1;
    else if (state.omega === 0) zero = result.events.at(-1)?.kind ?? '無し';
  }
}

describe('ベルトの実験の結末は、摩擦と発熱を 10% 変えても同じ（TST-03・TST-07、設計書 9.9・付録 G.4）', () => {
  it.each([[5, 704.980649], [-5, 716.902589]])('%d コマは、9 通りとも同じ角度で当たり、その後は進めない', (slip, angle) => {
    for (const [friction, heat] of NINE) {
      const engine = varied(slip, friction, heat);
      expect(engine.valveTrain?.contacts[0]?.from.angle).toBe(angle);
      expect(ending(engine)).toMatchObject({ zero: null, end: 'collided', cycle: 0 });
    }
  });

  it.each([0, 1, -1])('%d コマは、9 通りとも、100 サイクル回り続ける', (slip) => {
    const rpms = NINE.map(([friction, heat]) => {
      const { zero, end, rpm } = ending(varied(slip, friction, heat));
      expect([zero, end]).toEqual([null, '回り続ける']);
      return rpm;
    });
    expect(Math.min(...rpms)).toBeGreaterThan(1100);
    expect(Math.max(...rpms)).toBeLessThan(1850);
  });

  it('4 コマ遅れは、9 通りとも速さが 0 になる。6 通りはその場で止まり、3 通りは逆転した後に止まる', () => {
    const found = NINE.map(([friction, heat]) => ending(varied(4, friction, heat)));
    for (const { zero, after, end, cycle } of found) {
      expect(end).toBe('stopped');
      expect(cycle).toBeGreaterThan(20);
      expect(cycle).toBeLessThan(40);
      if (zero === 'stopped') expect(after).toBe(0);
      else expect(after).toBeLessThanOrEqual(17);
    }
    expect(found.map(({ zero }) => zero).sort()).toEqual([...Array<string>(3).fill('reversed'), ...Array<string>(6).fill('stopped')]);
  });
});
