import { describe, expect, it } from 'vitest';
import { trace } from '../src/engine';
import { sampleEngine } from '../src/share/experiment';
import { createPlayer } from '../src/ui/model/player';
import { areaOf, lineOf, partOf, strandsOf, ticksOf } from '../src/ui/model/plot';
import { createRecent, type Sample, sampleOf, type Section } from '../src/ui/model/recent';
import { stateAt } from '../src/ui/model/reel';
import { CYCLE, randomNumbers } from './helpers';

describe('目盛り（UI-05、5.8）', () => {
  it('1・2・5 刻みで、最小と最大を含み、いちばん細かいものを選ぶ', () => {
    expect(ticksOf(-17.8, 60.1, 6, 1)).toEqual({ low: -20, high: 80, step: 20, values: [-20, 0, 20, 40, 60, 80] });
    expect(ticksOf(0, 1.297, 4, 0.01)).toEqual({ low: 0, high: 1.5, step: 0.5, values: [0, 0.5, 1, 1.5] });
    expect(ticksOf(0, 278, 3, 1).values).toEqual([0, 100, 200, 300]);
    // 端がちょうど目盛りの上なら、余らせない。割り算の丸めも入れない
    expect(ticksOf(0, 0.3, 3, 0.01).values).toEqual([0, 0.1, 0.2, 0.3]);
    expect(ticksOf(0.3, 0.6, 3, 0.01).values).toEqual([0.3, 0.4, 0.5, 0.6]); // 0.3 / 0.1 は、3 よりわずかに小さい
    expect(ticksOf(0, 0.07, 7, 0.01).values).toHaveLength(8); // 0.07 / 0.01 は、7 よりわずかに大きい
    expect(ticksOf(-1000, -950, 5, 1).values).toEqual([-1000, -990, -980, -970, -960, -950]);
  });

  it('範囲がごく狭ければ、上へ広げる', () => {
    expect(ticksOf(999.7, 1000, 6, 10)).toMatchObject({ low: 998, high: 1010 });
    expect(ticksOf(0, 0, 4, 1)).toMatchObject({ low: 0, high: 1 });
  });

  it('でたらめな範囲 5,000 通りで、範囲を含み、区切りの数を超えず、1・2・5 の刻みになる', () => {
    const random = randomNumbers(5);
    for (let i = 0; i < 5000; i += 1) {
      const least = (random() - 0.5) * 10 ** (random() * 9 - 3);
      const most = least + random() * 10 ** (random() * 9 - 3);
      const count = 2 + Math.floor(random() * 7);
      const { low, high, step, values } = ticksOf(least, most, count, 0.01);
      const slack = step * 1e-6;
      expect(low <= least + slack && high >= Math.max(most, least + 0.01) - slack).toBe(true);
      expect(values.length - 1).toBeLessThanOrEqual(count);
      expect(['1', '2', '5']).toContain(step.toExponential(6).replace(/\.?0*e.*$/, ''));
      values.slice(1).forEach((value, k) => expect(value - values[k]!).toBeCloseTo(step, 6 - Math.floor(Math.log10(Math.max(Math.abs(high), Math.abs(low))))));
      // 1 つ細かい刻みでは、区切りの数を超える。端の丸めの幅は、計算と同じ
      const finer = step / (step.toExponential().startsWith('5') ? 2.5 : 2);
      expect(Math.ceil(Math.max(most, least + 0.01) / finer - 1e-9) - Math.floor(least / finer + 1e-9)).toBeGreaterThan(count);
    }
  });
});

describe('線（UI-05）', () => {
  const engine = sampleEngine('idle-1');
  const player = createPlayer(engine);
  for (let count = 0; count < 100; count += 1) player.step();
  player.seek(100);
  const { near, far } = createRecent(player).at(100);
  const sections = [...far, ...near];

  it('同じサイクル・同じ行程の間だけをつなぎ、点は 1 つも落とさない', () => {
    expect(strandsOf(sections, ({ cycle }) => cycle).map(({ key }) => key)).toEqual([0, 1, 2]);
    const strokes = strandsOf(near, ({ stroke }) => stroke);
    expect(strokes.map(({ key }) => key)).toEqual(['intake', 'compression', 'expansion', 'exhaust', 'intake']);
    expect(strokes.flatMap(({ samples }) => samples)).toEqual(near.flatMap(({ samples }) => samples));
    expect(strandsOf([], () => 0)).toEqual([]);
  });

  it('途中までの区間は、その瞬間の点で終わる。区間そのものは変えない', () => {
    const section: Section = near[5]!;
    const { points, elapsed } = trace(engine, section.from)!;
    const state = stateAt(points, elapsed * 0.4, CYCLE);
    const now = sampleOf(engine, section.cycle, state, elapsed * 0.4);
    const { samples } = partOf(section, elapsed * 0.4, now);
    expect(samples.at(-1)).toBe(now);
    expect(samples.length).toBeGreaterThan(3);
    expect(samples.length).toBeLessThan(section.samples.length);
    samples.slice(1).forEach(({ angle }, i) => expect(angle).toBeGreaterThan(samples[i]!.angle));
    // 区間の初めなら、その 1 点だけ
    expect(partOf(section, 0, sampleOf(engine, section.cycle, section.from, 0)).samples).toHaveLength(1);
    expect(partOf(section, null, section.samples.at(-1)!)).toBe(section);
    // 終わりで負荷を増やすと、同じ角度のまま、変えた後のトルクまでつなぐ（1D-01）
    const loaded = { ...section.samples.at(-1)!, torque: -50 };
    expect(partOf(section, null, loaded).samples).toEqual([...section.samples, loaded]);
  });

  it('線と、線から高さ `base` までの塗り', () => {
    const at = (angle: number, torque: number): Sample => ({ elapsed: 0, angle, torque, cylinderTorque: 0, volume: 0, pressure: 0, temperature: 0, speed: 0, ignition: null });
    const [x, y] = [({ angle }: Sample) => angle, ({ torque }: Sample) => 100 - torque];
    expect(lineOf([at(0, 1), at(10, 2.25)], x, y)).toBe('M0.0 99.0L10.0 97.8');
    expect(areaOf([at(0, 1), at(10, 2)], x, y, 100)).toBe('M0.0 100.0L0.0 99.0L10.0 98.0L10.0 100.0z');
    expect([lineOf([], x, y), areaOf([], x, y, 0)]).toEqual(['', '']);
  });
});
