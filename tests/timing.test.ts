import { describe, expect, it } from 'vitest';
import { type Engine, sparkAngle, strokeAt, valveAreaAt } from '../src/engine';
import { SAMPLE_IDS } from '../src/samples';
import { sampleEngine } from '../src/share/experiment';
import { openSpans, timingOf } from '../src/ui/model/timing';
import { belted, changed, diesel, engineOf, type Json, rotary } from './helpers';

// 「作る」の、時期の図の値（BLD-02、docs/architecture.md 11.5）。描いた帯は、ui/own-figures.test.tsx。

const ENGINES: readonly (readonly [string, Engine])[] = [
  ...SAMPLE_IDS.map((id) => [id, sampleEngine(id)] as const),
  ...[5, -5].map((slip) => [`ベルトのずれ ${slip} コマ`, engineOf(belted(slip))] as const),
  ...([[-60, 280, 440, 780], [40, 150, 570, 680], [0, 220, 500, 720], [0, 220, 500, 721]] as const).map(([open, close, from, to]) => [`吸気 ${open}〜${close}°・排気 ${from}〜${to}°`, engineOf(changed('idle-1', (json: Json) => {
    Object.assign(json.intake, { open, close });
    Object.assign(json.exhaust, { open: from, close: to });
  }))] as const),
  ...([[-60, 380, 640, 1080], [0, 310, 735, 1118], [80, 250, 800, 1180]] as const).map(([open, close, from, to]) => [`ロータリー 吸気 ${open}〜${close}°・排気 ${from}〜${to}°`, engineOf(rotary((json: Json) => {
    Object.assign(json.intake, { open, close });
    Object.assign(json.exhaust, { open: from, close: to });
  }))] as const),
];

describe('時期の図の値（BLD-02、11.5）', () => {
  it.each(ENGINES)('%s: 帯の中にある角度と、エンジンの計算で弁か口が開いている角度が、同じ', (_, engine) => {
    const { chambers: [chamber], period } = engine;
    const timing = timingOf(engine);
    for (const valve of ['intake', 'exhaust'] as const) {
      const spans = timing[valve];
      for (const { from, to } of spans) expect([from >= 0, to <= period, from < to]).toEqual([true, true, true]);
      expect(spans.reduce((sum, { from, to }) => sum + to - from, 0)).toBeCloseTo(chamber[valve].close - chamber[valve].open, 9);
      // 開閉の角度ちょうどを避けて、0.5° おきに見る
      for (let angle = 0.2503; angle < period; angle += 0.5) expect(spans.some(({ from, to }) => angle > from && angle < to), `${valve} ${angle}°`).toBe(valveAreaAt(chamber[valve], angle, period) > 0);
    }
  });

  it.each(ENGINES)('%s: 行程の帯は、1 サイクルを切れ目なく覆い、エンジンの行程と同じ', (_, engine) => {
    const { strokes } = timingOf(engine);
    expect([strokes[0]!.from, strokes.at(-1)!.to]).toEqual([0, engine.period]);
    for (const [i, { from, to, stroke }] of strokes.entries()) expect([from, stroke]).toEqual([i === 0 ? 0 : strokes[i - 1]!.to, strokeAt((from + to) / 2, engine.period)]);
  });

  it('1 サイクルの端をまたぐときだけ 2 つに分け、端ちょうどなら分けない', () => {
    expect(openSpans({ open: 10, close: 220 }, 720)).toEqual([{ from: 10, to: 220 }]);
    expect(openSpans({ open: 0, close: 220 }, 720)).toEqual([{ from: 0, to: 220 }]);
    expect(openSpans({ open: 500, close: 720 }, 720)).toEqual([{ from: 500, to: 720 }]);
    expect(openSpans({ open: -10, close: 220 }, 720)).toEqual([{ from: 710, to: 720 }, { from: 0, to: 220 }]);
    expect(openSpans({ open: 500, close: 730 }, 720)).toEqual([{ from: 500, to: 720 }, { from: 0, to: 10 }]);
    // ずれて、まるごと次のサイクルに入ったもの
    expect(openSpans({ open: 725, close: 900 }, 720)).toEqual([{ from: 5, to: 180 }]);
    expect(openSpans({ open: -30, close: 0 }, 720)).toEqual([{ from: 690, to: 720 }]);
  });

  it('点火か噴射の角度は、エンジンの計算と同じ。切ってあれば無い', () => {
    for (const [name, engine] of ENGINES) expect(timingOf(engine).spark, name).toBe(sparkAngle(engine.definition.start, engine.period));
    expect(timingOf(sampleEngine('idle-1')).spark).toBe(350);
    for (const json of [changed('idle-1', (each) => (each.start.spark = false)), diesel((each) => (each.start.injection = false)), rotary((each) => (each.start.spark = false))]) expect(timingOf(engineOf(json)).spark).toBeNull();
  });
});
