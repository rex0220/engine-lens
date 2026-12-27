import { describe, expect, it } from 'vitest';
import { createSession, inspect, trace } from '../src/engine';
import { advance } from '../src/engine/section';
import { checkRoundTrip, engineOf, isBalanced, picker, randomHydrogen, randomNumbers, rpmOf } from './helpers';

// 水素の、でたらめな定義と操作（ENG-07・DEF-07・PHY-07・PHY-14・PHY-15、設計書 8.9）
describe('範囲の中のでたらめな定義と操作（水素）', () => {
  it.each([1, 2, 3, 4])('種 %d: NaN と負の値が出ず、収支が合い、成分の合計が全体を超えない。どの状態も、外へ出して読み戻せる', (seed) => {
    const random = randomNumbers(1100 + seed);
    const pick = picker(random);
    const counts: Record<string, number> = {};
    const count = (key: string): void => void (counts[key] = (counts[key] ?? 0) + 1);
    for (let i = 0; i < 80; i += 1) {
      const json = randomHydrogen(random);
      const session = createSession(engineOf(json));
      const states = [session.current.state];
      let end = 'moved';
      for (let k = 0; k < 100 && end === 'moved'; k += 1) {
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
        if (!isBalanced(result.balance)) throw wrong('収支が合わない');
        const { next, events, returned: [returned] } = result;
        states.push(next);
        const [{ mass, energy, fuel, burn, fired, autoignition, hydrogen }] = next.chambers;
        const { autoignition: progress, hydrogen: mixture, temperature } = inspect(session.engine, next);
        const numbers = [next.omega, next.time, next.cycleEnergy, mass, energy, fuel, hydrogen!.burned, burn?.age ?? 0, burn?.duration ?? 0, progress!.progress, progress!.delay ?? 0, mixture!.share, mixture!.air, returned ?? NaN, temperature];
        if (!numbers.every((value) => Number.isFinite(value)) || mass <= 0 || energy <= 0 || fuel < 0 || hydrogen!.burned < 0) throw wrong('ありえない値');
        if (35.3 * fuel + hydrogen!.burned > mass * (1 + 1e-9) || mixture!.share > 0.2954 || (returned ?? -1) < -1e-18) throw wrong('ありえない成分か、戻った量');
        if (progress!.progress < 0 || progress!.progress >= 1 || autoignition!.reference !== null || autoignition!.injected !== null) throw wrong('ありえない進み');
        if (next.angle === 180 && fired) throw wrong('180° で、点火が済みのまま');
        for (const event of events) {
          count(event.kind);
          if (event.kind === 'injection' && !(event.injected > 0 && json.supply === 'direct' && next.omega >= 0)) throw wrong('おかしな噴射');
          if (event.kind === 'intake-ignition' && !(event.hydrogen >= 0.04 * (1 - 2e-9) && event.hydrogen < 0.2954)) throw wrong('おかしな着火');
          if (event.kind === 'knock' || event.kind === 'ignition') throw wrong('水素には無いできごと');
        }
        if (returned! > 0) count('戻った区間');
        if (k % 10 === 0 && JSON.stringify(trace(session.engine, from)?.next) !== JSON.stringify(next)) throw wrong('trace() の結果が違う');
      }
      count(`終わり: ${end}`);
      count(json.supply);
      checkRoundTrip(session.engine, states);
    }
    expect((counts.port ?? 0) + (counts.direct ?? 0)).toBe(80);
    expect(counts['終わり: moved']).toBeGreaterThan(10);
    expect(counts['終わり: out-of-range'] ?? 0).toBeLessThanOrEqual(1);
    expect(counts['終わり: step-limit'] ?? 0).toBeLessThanOrEqual(2);
    for (const kind of ['port', 'direct', 'spark', 'injection', 'intake-ignition', 'burn-end', '戻った区間']) expect(counts[kind] ?? 0, `${kind} ${JSON.stringify(counts)}`).toBeGreaterThan(10);
  });
});
