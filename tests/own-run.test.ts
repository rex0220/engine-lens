import { describe, expect, it } from 'vitest';
import { advance, type Controls, initialState, parseEngine, restoreState, shake } from '../src/engine';
import { build, settingsFrom } from '../src/share/experiment';
import { cycleName, tellStory, textFor } from '../src/text';
import { createComparer } from '../src/ui/model/compare';
import { createPlayer } from '../src/ui/model/player';
import { createRecent } from '../src/ui/model/recent';
import { createTeller } from '../src/ui/model/teller';
import { createTrials, type Trial } from '../src/ui/model/trials';
import { KINDS, randomDefinition } from './definitions';
import { isBalanced, picker, randomNumbers, rpmOf } from './helpers';

// 「作る」で組めるエンジンを、動かす（ENG-05・ENG-07・BLD-06、docs/architecture.md 11.6・11.9）。欄に書ける範囲の全部から選ぶ。

/** 続けられないときの、わけ（ENG-07） */
const REASONS: readonly unknown[] = ['out-of-range', 'step-limit'];

/** 中の数が、すべて有限か */
const isFinite = (value: unknown): boolean => (typeof value === 'object' && value !== null ? Object.values(value).every(isFinite) : typeof value !== 'number' || Number.isFinite(value));

describe('でたらめな定義（ENG-05・ENG-07）', () => {
  it.each(KINDS)('%s: 数でない値が出ず、収支が合い、できた状態は渡された状態の検査も通る。解説にも、数でない値が出ない', (kind) => {
    const random = randomNumbers(1400 + KINDS.indexOf(kind));
    const pick = picker(random);
    let moved = 0;
    // 気筒や部屋の多いものは、1 区間に時間がかかる
    for (let i = 0; i < (['4', '6', 'rotary'].includes(kind) ? 4 : 8); i += 1) {
      const json = randomDefinition(kind, random);
      const parsed = parseEngine(json);
      if (!parsed.ok) continue;
      const { engine } = parsed;
      let state = initialState(engine);
      const context = (): string => JSON.stringify([json, state]);
      for (let k = 0; k < 50; k += 1) {
        const result = advance(engine, state);
        if (result.type !== 'moved') {
          if (result.type === 'failed') {
            expect(REASONS).toContain(result.reason);
            if (result.reason === 'out-of-range' && Math.abs(rpmOf(state)) < 15_000) throw new Error(context());
          }
          break;
        }
        if (!isBalanced(result.balance)) throw new Error(`収支が合わない ${context()}`);
        state = result.next;
        moved += 1;
        if (!isFinite(state)) throw new Error(`数でない ${context()}`);
        if (restoreState(engine, state) === null) throw new Error(`検査を通らない ${context()}`);
        const { vertical, horizontal } = shake(engine, state);
        if (!Number.isFinite(vertical + horizontal)) throw new Error(`揺れが数でない ${context()}`);
      }

      const player = createPlayer(engine);
      const teller = createTeller(player, createRecent(player), engine.chambers.length - 1);
      const comparer = createComparer(player, settingsFrom(engine.definition));
      for (let k = 0; k < 24; k += 1) {
        if (k === 10) player.control({ load: pick(0, 100), advance: pick(-20, 60) } as Partial<Controls>);
        player.step();
        player.setAnimated(false);
        for (const language of ['ja', 'en'] as const) {
          const told = JSON.stringify(tellStory(teller.story!, textFor(language, engine, true)));
          if (/NaN|undefined|Infinity/.test(told)) throw new Error(`${told} ${JSON.stringify(json)}`);
        }
      }
      const { average, highestPressure, strongestShake } = comparer.outcome;
      expect([average.rpm, highestPressure, strongestShake].every((each) => each === null || Number.isFinite(each))).toBe(true);
      expect(cycleName(comparer.outcome.cycle, textFor('ja', engine, true))).not.toContain('NaN');
    }
    expect(moved).toBeGreaterThan(80);
  });
});

describe('動かした結果を覚える（AD-64）', () => {
  const trialOf = (sample: 'idle-1' | 'six-1', inertia: number, steps: number): Trial => {
    const { settings, engine } = build(sample, { ...build(sample).settings, inertia });
    const player = createPlayer(engine);
    for (let i = 0; i < steps; i += 1) player.step();
    return { origin: { sample, settings }, engine, outcome: createComparer(player, settings).outcome };
  };
  it('実験と、組み替えの値のすべてが同じものだけを返す。同じものは、後のもので置き換える', () => {
    const trials = createTrials();
    const [first, heavy, six] = [trialOf('idle-1', 0.05, 3), trialOf('idle-1', 0.3, 3), trialOf('six-1', 0.05, 3)];
    expect(trials.of(first.origin)).toBeNull();
    for (const each of [first, heavy, six]) trials.keep(each);
    for (const each of [first, heavy, six]) expect(trials.of({ ...each.origin, settings: { ...each.origin.settings } })).toBe(each);
    const again = trialOf('idle-1', 0.05, 6);
    trials.keep(again);
    expect([trials.of(first.origin), trials.of(heavy.origin)]).toEqual([again, heavy]);
    expect(trials.of({ sample: 'idle-1', settings: { ...first.origin.settings, load: 1 } })).toBeNull();
  });

  it('1 区間でも動かしたかを、再生が覚えている。操作だけ、始めに戻した後、開いただけのものは、動かしていない', () => {
    const { engine } = build('idle-1');
    const player = createPlayer(engine);
    player.control({ load: 1 });
    expect(player.hasRun).toBe(false);
    player.step();
    expect(player.hasRun).toBe(true);
    player.stepBack();
    expect(player.hasRun).toBe(true);
    player.reset();
    expect(player.hasRun).toBe(false);
    player.nextStroke();
    expect(player.hasRun).toBe(true);
    player.reset();
    player.skip(10);
    expect(player.hasRun).toBe(false);
    player.advance(0.016, () => false);
    expect(player.hasRun).toBe(true);
    player.pause();
    player.reset();
    player.run();
    player.advance(0.016, () => true);
    expect(player.hasRun).toBe(true);
    const from = createPlayer(engine);
    from.step();
    const opened = createPlayer(engine, { opening: { state: from.record.state, before: from.recordAt(0).state } });
    expect([opened.latest, opened.hasRun]).toEqual([1, false]);
    opened.step();
    expect(opened.hasRun).toBe(true);
  });
});
