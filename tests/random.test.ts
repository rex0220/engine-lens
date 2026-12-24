import { describe, expect, it } from 'vitest';
import { createSession, type Engine, initialState, withControls } from '../src/engine';
import { advance } from '../src/engine/section';
import { changed, engineOf, isBalanced, type Json, randomNumbers, rpmOf, sample, untilHalt, withState } from './helpers';

/** lo〜hi の数。端の値を多めにし、正の範囲は桁でならす。 */
const picker = (random: () => number) => (lo: number, hi: number): number => {
  const u = random();
  if (u < 0.15) return lo;
  if (u > 0.85) return hi;
  return lo > 0 ? lo * (hi / lo) ** random() : lo + (hi - lo) * random();
};

/** 範囲の中の、でたらめな定義。 */
function randomDefinition(random: () => number): Json {
  const pick = picker(random);
  const bore = pick(20, 200);
  const stroke = pick(20, 200);
  const piston = (Math.PI * bore ** 2) / 4;
  const share = (lo: number, hi: number) => piston * pick(lo, hi) * (1 + 1e-9 * (random() - 0.5));
  const within = (area: number, lo: number, hi: number) => Math.min(Math.max(area, piston * lo), piston * hi);
  return changed('idle', (json) => {
    Object.assign(json.crankshaft, { inertia: pick(0.001, 10), friction: pick(0.1, 100), frictionPerSpeed: pick(0.0001, 0.1) });
    Object.assign(json.cylinders[0], { bore, stroke, rod: stroke * pick(1, 5), compressionRatio: pick(4, 25), reciprocatingMass: pick(0.01, 5) });
    Object.assign(json.intake, { open: pick(-60, 40), close: pick(150, 280), area: within(share(0.01, 0.3), 0.01, 0.3), throttleArea: within(share(0.0001, 0.3), 0.0001, 0.3) });
    Object.assign(json.exhaust, { open: pick(440, 570), close: pick(680, 780), area: within(share(0.01, 0.3), 0.01, 0.3) });
    Object.assign(json.start, {
      from: random() < 0.5 ? 'running' : 'kick',
      rpm: pick(100, 6000),
      throttle: random() < 0.1 ? 0 : pick(0.01, 1),
      load: random() < 0.3 ? 0 : pick(0.1, 1000),
      advance: pick(-20, 60),
    });
  });
}

describe('範囲の中のでたらめな定義と操作（ENG-07・DEF-07・PHY-07）', () => {
  it.each([1, 2, 3, 4])('種 %d: 範囲を超えず、NaN・無限大・負の質量が出ない。収支も合う', (seed) => {
    const random = randomNumbers(seed);
    const pick = picker(random);
    const ends: Record<string, number> = {};
    for (let i = 0; i < 100; i += 1) {
      const json = randomDefinition(random);
      const session = createSession(engineOf(json));
      let end = 'moved';
      for (let k = 0; k < 110 && end === 'moved'; k += 1) {
        if (random() < 0.05) {
          const change = [{ throttle: pick(0, 1) }, { load: pick(0, 1000) }, { advance: pick(-20, 60) }, { spark: random() < 0.5 }][Math.floor(random() * 4)];
          session.control(change ?? {});
        }
        const before = session.latest;
        const result = advance(session.engine, session.current.state);
        if (result.type === 'moved' && !isBalanced(result.balance)) throw new Error(JSON.stringify([json, session.current, result.balance]));
        const halt = session.step();
        if (halt !== null) {
          end = halt;
          if (session.latest !== before) throw new Error('進めないのに、記録が増えた');
          // 範囲を超えてよいのは、本当に回転数が上限に近いときだけ（付録 A.8）
          if (halt === 'out-of-range' && Math.abs(rpmOf(session.current.state)) < 15_000) throw new Error(JSON.stringify([json, session.current]));
        }
        const { omega, angle, time, cycleEnergy, chambers: [{ mass, energy, fuel, burn }] } = session.current.state;
        const numbers = [omega, angle, time, cycleEnergy, mass, energy, fuel, burn?.age ?? 0, burn?.duration ?? 0];
        if (!numbers.every(Number.isFinite) || mass <= 0 || energy <= 0 || fuel < 0 || angle < 0 || angle >= 720) throw new Error(JSON.stringify([json, session.current]));
      }
      ends[end] = (ends[end] ?? 0) + 1;
    }
    expect(ends['out-of-range'] ?? 0).toBeLessThanOrEqual(1);
    expect(ends['step-limit'] ?? 0).toBeLessThanOrEqual(2); // 釣り合ってじわじわ動く定義は、ごくまれにある（付録 A.4）
    expect(ends.moved).toBeGreaterThan(10);
    expect(ends.stopped).toBeGreaterThan(10);
  });
});

describe('計算できないとき（ENG-07、設計書 3.4）', () => {
  const engine = engineOf(sample('kick-start'));

  it('範囲を超えたら、状態も履歴も変えずに理由を返す', () => {
    // 発熱をけた違いに大きくして、20,000 rpm を超えさせる
    const wild: Engine = { ...engine, fuel: { ...engine.fuel, heat: engine.fuel.heat * 3000 } };
    const session = createSession(wild);
    expect(untilHalt(session)).toBe('out-of-range');
    const { current, latest } = session;
    expect(current.position).toBe(latest);
    expect(session.step()).toBe('out-of-range');
    expect(session.nextStroke()).toBe('out-of-range');
    expect(session.current).toBe(current);
    expect(session.latest).toBe(latest);
    expect(session.stepBack()).toBe(true); // 戻ることはできる
  });

  it('刻みの上限に届いたら、その理由を返し、操作を変えれば続けられる', () => {
    // ごくゆっくり回っているところ。刻みの長さは 0.05 ms までなので、15° に 50,000 刻みでは足りない
    const smooth: Engine = { ...engine, inertia: 0.05, friction: 1e-9, frictionPerSpeed: 0 };
    const crawling = withState(initialState(smooth), { angle: 540, omega: 0.05, controls: { throttle: 0, load: 0, advance: 10, spark: false } });
    const before = JSON.stringify(crawling);
    expect(advance(smooth, crawling)).toEqual({ type: 'failed', reason: 'step-limit' });
    expect(JSON.stringify(crawling)).toBe(before);
    expect(advance(smooth, withControls(crawling, { load: 1 })).type).toBe('moved'); // エンジンは変えない（0D-05）
  });
});
