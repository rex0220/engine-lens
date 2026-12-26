import { describe, expect, it } from 'vitest';
import { initialState } from '../src/engine';
import type { StepLimits } from '../src/engine/section';
import { MODELS } from '../src/samples';
import { engineOf, run, sample } from './helpers';

// 多気筒の実験の結末と、刻みの粗さ（ENG-05、設計書 6.9）。同時に動くように、section.test.ts と分ける。

describe('刻みの粗さ（ENG-05）', () => {
  it.each(MODELS.multi)('%s の結末は、刻みを 1/4 にしても変わらない', (id) => {
    const engine = engineOf(sample(id));
    const ending = (limits?: StepLimits) => {
      const { events, halt } = run(engine, initialState(engine), ({ cycle }) => cycle >= 30, limits);
      return [halt, events.find(({ kind }) => kind === 'reversed' || kind === 'stopped')];
    };
    expect(ending({ angle: 0.25 / 4, time: 5e-5 / 4 })).toEqual(ending());
  });
});
