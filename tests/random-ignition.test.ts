import { describe, expect, it } from 'vitest';
import { createSession, inspect } from '../src/engine';
import { advance } from '../src/engine/section';
import { checkRoundTrip, engineOf, isBalanced, picker, randomIgnition, randomNumbers, rpmOf, totalAngle } from './helpers';

// 自然着火を計算する、2 つの燃料の、でたらめな定義と操作（ENG-07・DEF-07・PHY-07、設計書 7.9）
describe.each(['gasoline', 'diesel'] as const)('範囲の中のでたらめな定義と操作（%s）', (fuel) => {
  it.each([1, 2, 3])('種 %d: NaN と負の値が出ず、収支が合う。噴射は 1 回の圧縮に 1 回まで。どの状態も、外へ出して読み戻せる', (seed) => {
    const random = randomNumbers((fuel === 'diesel' ? 900 : 700) + seed);
    const pick = picker(random);
    const counts: Record<string, number> = {};
    const count = (key: string): void => void (counts[key] = (counts[key] ?? 0) + 1);
    for (let i = 0; i < 80; i += 1) {
      const json = randomIgnition(random, fuel);
      const session = createSession(engineOf(json));
      const states = [session.current.state];
      let end = 'moved';
      let injections = 0;
      for (let k = 0; k < 100 && end === 'moved'; k += 1) {
        if (random() < 0.05) {
          const [amount, flip] = [pick(0, 1), random() < 0.5];
          const change = [fuel === 'diesel' ? { amount } : { throttle: amount }, { load: pick(0, 1000) }, { advance: pick(-20, 60) }, fuel === 'diesel' ? { injection: flip } : { spark: flip }][Math.floor(random() * 4)]!;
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
        const { next, events } = result;
        states.push(next);
        const [{ mass, energy, fuel: left, burn, autoignition }] = next.chambers;
        const { progress, delay, endGas } = inspect(session.engine, next).autoignition!;
        const numbers = [next.omega, next.time, next.cycleEnergy, mass, energy, left, burn?.age ?? 0, burn?.duration ?? 0, progress, autoignition?.reference ?? 0, autoignition?.injected?.age ?? 0, delay ?? 0, endGas ?? 0];
        if (!numbers.every((value) => Number.isFinite(value)) || mass <= 0 || energy <= 0 || left < 0 || progress < 0 || progress > 1) throw wrong('ありえない値');
        for (const event of events) {
          count(event.kind);
          if (event.kind === 'bottom-dead-center' && event.angle === 180) injections = 0;
          if (event.kind === 'injection') injections += 1;
          if (event.kind === 'injection' && !(event.injected > 0 && next.omega >= 0)) throw wrong('おかしな噴射');
          if (event.kind === 'knock' && !(event.left > 0.0067 && event.left <= 1)) throw wrong('おかしなノッキング');
          if (event.kind === 'ignition' && (event.waited === null) !== (fuel === 'gasoline')) throw wrong('おかしな着火');
        }
        if (injections > 1) throw wrong('1 回の圧縮に 2 回噴いた');
      }
      count(`終わり: ${end}`);
      count(session.engine.definition.fuel);
      checkRoundTrip(session.engine, states);
      if (totalAngle(states.at(-1)!) < 0) count('逆向きに 1 回転');
    }
    expect(counts[fuel]).toBe(80);
    expect(counts['終わり: moved']).toBeGreaterThan(10);
    expect(counts['終わり: out-of-range'] ?? 0).toBeLessThanOrEqual(1);
    expect(counts['終わり: step-limit'] ?? 0).toBeLessThanOrEqual(2);
    for (const kind of fuel === 'gasoline' ? ['spark', 'knock'] : ['injection', 'ignition', 'burn-end']) expect(counts[kind] ?? 0, `${kind} ${JSON.stringify(counts)}`).toBeGreaterThan(10);
  });
});
