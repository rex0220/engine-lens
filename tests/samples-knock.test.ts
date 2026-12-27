import { describe, expect, it } from 'vitest';
import { type Engine, initialState } from '../src/engine';
import { advance } from '../src/engine/section';
import { isBalanced, type Json, knocking, rpmOf, TWENTY_SEVEN, variedIgnition } from './helpers';

/** `cycles` サイクル回して、サイクルごとのノッキングの強さ（起きなければ 0）を並べる。 */
function strengths(engine: Engine, cycles: number) {
  let state = initialState(engine);
  const found: number[] = Array.from({ length: cycles }, () => 0);
  while (state.cycle < cycles) {
    const { cycle } = state;
    const result = advance(engine, state);
    if (result.type !== 'moved' || result.next.omega <= 0) throw new Error(`${cycle + 1} サイクル目に、止まるか逆転した`);
    if (!isBalanced(result.balance)) throw new Error(`${cycle + 1} サイクル目に、収支が合わない`);
    for (const event of result.events) if (event.kind === 'knock') found[cycle] = event.left;
    state = result.next;
  }
  return { found, rpm: rpmOf(state) };
}

describe('ノッキングの実験の結末は、摩擦・発熱・着火の遅れを 10% 変えても同じ（TST-07、設計書 7.4）', () => {
  it.each(TWENTY_SEVEN)('毎回起き続け、60 サイクル回り続ける（摩擦 %d・発熱 %d・遅れ %d）', (friction, heat, delay) => {
    const { found, rpm } = strengths(variedIgnition(knocking(), friction, heat, delay), 60);
    // 発熱 0.9・遅れ 1.1 の 3 通りだけは、始めの 3 サイクルのうちに、起きない回がある（付録 E.5）
    expect(found.every((left, i) => left > 0 || (heat === 0.9 && delay === 1.1 && i < 3))).toBe(true);
    expect(found.at(-1)).toBeGreaterThan(0.02);
    expect(found.at(-1)).toBeLessThan(0.22);
    expect(rpm).toBeGreaterThan(1400);
    expect(rpm).toBeLessThan(1900);
  });

  it.each<[string, (json: Json) => void]>([
    ['オクタン価を 100 に', (json) => (json.octane = 100)],
    ['進角を 5° に', (json) => (json.start.advance = 5)],
    ['圧縮比を 10 に', (json) => (json.cylinders[0].compressionRatio = 10)],
  ])('%s替えると、60 サイクルで 1 回も起きない（2bA-05）', (_, change) => {
    expect(strengths(variedIgnition(knocking(change), 1, 1, 1), 60).found.every((left) => left === 0)).toBe(true);
  });

  it('負荷を 12 N·m に替えると、始めは起きるが、回転が上がると起きなくなる（2bA-05）', () => {
    const { found } = strengths(variedIgnition(knocking((json) => (json.start.load = 12)), 1, 1, 1), 60);
    expect(found.lastIndexOf(found.filter((left) => left > 0).at(-1) ?? 0)).toBe(16); // 17 サイクル目が最後
    expect(found.slice(0, 3).every((left) => left > 0.05)).toBe(true);
  });

  it('落ち着いた後の強さ（付録 E.2）', () => {
    const { found, rpm } = strengths(variedIgnition(knocking(), 1, 1, 1), 120);
    [8.49, 7.59, 7.68].forEach((percent, i) => expect((found[i] ?? 0) * 100).toBeCloseTo(percent, 1));
    expect((found[119] ?? 0) * 100).toBeCloseTo(10.54, 1);
    expect(rpm).toBeCloseTo(1648, -0.5);
  });
});
