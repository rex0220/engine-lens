import { describe, expect, it } from 'vitest';
import { createSession, inspect } from '../src/engine';
import { advance } from '../src/engine/section';
import { checkRoundTrip, engineOf, isBalanced, picker, randomDefinition, randomNumbers, rpmOf } from './helpers';

// ±8 コマずらした、でたらめな定義と操作（ENG-05・ENG-07・DEF-07・PHY-07・STP-15、設計書 9.9）
describe('範囲の中のでたらめな定義と、ベルトのずれ', () => {
  it.each([1, 2, 3, 4])('種 %d: NaN が出ず、収支が合う。どの状態も、外へ出して読み戻せる。当たらずに、弁とピストンが重なることは無い', (seed) => {
    const random = randomNumbers(1100 + seed);
    const pick = picker(random);
    const counts: Record<string, number> = {};
    const count = (key: string): void => void (counts[key] = (counts[key] ?? 0) + 1);
    for (let i = 0; i < 90; i += 1) {
      const json = randomDefinition(random);
      if (random() < 0.6) json.cylinders[0].compressionRatio = pick(12, 25); // 当たりやすくする
      if (random() < 0.6) json.crankshaft.inertia = pick(0.02, 1);
      if (random() < 0.6) Object.assign(json.start, { load: pick(0, 20), rpm: pick(200, 3000) });
      json.belt = { slip: Math.floor(random() * 17) - 8, lift: random() < 0.3 ? 15 : pick(1, 15) };
      const session = createSession(engineOf(json));
      const states = [session.current.state];
      let end = 'moved';
      for (let k = 0; k < 110 && end === 'moved'; k += 1) {
        if (random() < 0.05) {
          const change = [{ throttle: pick(0, 1) }, { load: pick(0, 1000) }, { advance: pick(-20, 60) }, { spark: random() < 0.5 }][Math.floor(random() * 4)]!;
          if (session.control(change)) states.push(session.current.state);
        }
        const from = session.current.state;
        const result = advance(session.engine, from);
        const wrong = (message: string): Error => new Error(`${message}: ${JSON.stringify([json, from, result])}`);
        const halt = session.step();
        if (halt !== null || result.type !== 'moved') {
          end = halt ?? result.type;
          if (halt === 'out-of-range' && Math.abs(rpmOf(from)) < 15_000) throw wrong('回転数の上限に遠いのに、範囲を超えた');
          break;
        }
        const { next, events, balance } = result;
        states.push(next);
        if (!isBalanced(balance)) throw wrong('収支が合わない');
        const { valves, pressure, temperature } = inspect(session.engine, next);
        const { exhaust, intake, collision } = valves!;
        if (![next.omega, next.time, next.cycleEnergy, pressure, temperature, exhaust.lift, exhaust.clearance, intake.lift, intake.clearance].every(Number.isFinite)) throw wrong('ありえない値');
        // 端は 10^-6° にそろえるので、そのぶん（10^-9 m ほど）までは、負になってよい
        if (Math.min(exhaust.clearance, intake.clearance) < -1e-9) throw wrong('当たらずに、重なった');
        const hits = events.filter(({ kind }) => kind === 'collision');
        if (hits.length !== (collision === null ? 0 : 1) || (hits.length === 1 && events.at(-1) !== hits[0])) throw wrong('衝突のできごとが、合わない');
        if (collision !== null) count(collision.isBackward ? '逆転で当たる' : '正転で当たる');
      }
      count(`終わり: ${end}`);
      checkRoundTrip(session.engine, states);
    }
    expect(counts['終わり: collided'], JSON.stringify(counts)).toBe((counts['正転で当たる'] ?? 0) + (counts['逆転で当たる'] ?? 0));
    expect(counts['正転で当たる']).toBeGreaterThan(15);
    expect(counts['終わり: moved']).toBeGreaterThan(5);
    expect(counts['終わり: stopped']).toBeGreaterThan(5);
    expect(counts['終わり: out-of-range'] ?? 0).toBeLessThanOrEqual(1);
    expect(counts['終わり: step-limit'] ?? 0).toBeLessThanOrEqual(2);
  });
});
