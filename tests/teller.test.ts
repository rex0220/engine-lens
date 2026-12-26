import { describe, expect, it } from 'vitest';
import { strokeAt } from '../src/engine';
import type { Story } from '../src/explain';
import { type SampleId } from '../src/samples';
import { sampleEngine } from '../src/share/experiment';
import { createPlayer, type Player, type PlayerOptions, type Slowness } from '../src/ui/model/player';
import { createRecent } from '../src/ui/model/recent';
import { createTeller, KEEP_SECONDS, type Teller } from '../src/ui/model/teller';

const FRAME = 1 / 60;
interface Playing {
  readonly player: Player;
  readonly teller: Teller;
  /** 画面と同じ順に、操作する */
  act(change: (player: Player) => void): void;
  /** 1 回の描画 */
  frame(seconds?: number): void;
}
function open(id: SampleId, options?: PlayerOptions): Playing {
  const player = createPlayer(sampleEngine(id), options);
  const teller = createTeller(player, createRecent(player));
  return {
    player,
    teller,
    act(change) {
      change(player);
      teller.advance(0);
    },
    frame(seconds = FRAME) {
      player.advance(seconds, () => true);
      teller.advance(seconds);
    },
  };
}
/** `Run` を、止まるか `seconds` 秒たつまで続け、書き換えた時刻と解説を返す */
function watch({ player, teller, frame }: Playing, seconds: number) {
  const told: { readonly at: number; readonly story: Story | null; readonly shown: number }[] = [];
  for (let count = 0; count * FRAME < seconds && player.motion === 'run'; count += 1) {
    if (told.at(-1)?.story !== teller.story) told.push({ at: count * FRAME, story: teller.story, shown: player.shown.position });
    frame();
  }
  return told;
}
const start = (id: SampleId, slowness: Slowness, steps = 0): Playing => {
  const playing = open(id);
  for (let i = 0; i < steps; i += 1) playing.act((p) => p.step());
  playing.act((p) => p.setSlowness(slowness));
  playing.act((p) => p.run());
  return playing;
};
const endingOf = (story: Story | null): unknown => (story?.headline.kind === 'section' ? story.headline.ending : null);

describe('解説を書き換えるとき（UI-04、GEN-04）', () => {
  it('止まっている間は、いまの記録の解説を出す。Step は、図が追いつくのを待たない', () => {
    const { player, teller, act, frame } = open('idle-1');
    expect(teller.story?.headline).toEqual({ kind: 'start', angle: 0 });
    act((p) => p.step());
    expect(player.shown.elapsed).toBe(0);
    const { story } = teller;
    expect(story?.headline).toMatchObject({ kind: 'section', start: 0, end: 15 });
    frame();
    expect(teller.story).toBe(story); // 同じ記録なら、作り直さない
    act((p) => p.nextStroke());
    expect(teller.story?.headline).toMatchObject({ start: 165, end: 180 });
    act((p) => p.stepBack());
    expect(teller.story?.headline).toMatchObject({ start: 150, end: 165 });
    act((p) => p.control({ load: 2 }));
    expect(teller.story).toMatchObject({ headline: { kind: 'control' }, topics: [{ changes: [{ key: 'load', from: 0, to: 2 }] }] });
    act((p) => p.reset());
    expect(teller.story?.headline).toEqual({ kind: 'start', angle: 0 });
  });

  it('まとめて進めている間は、解説を出さない。終われば、着いた記録の解説を出す', () => {
    const { player, teller, act, frame } = open('idle-1');
    act((p) => p.skip(10));
    expect(teller.story).toBeNull();
    while (player.motion === 'skip') frame();
    expect(teller.story?.headline).toMatchObject({ kind: 'section', cycle: 9, start: 705, end: 720 });
  });

  it.each([10, 50, 200] as const)('`Run`（1/%d）では、行程の説明を出し、1 秒たつまで書き換えない', (slowness) => {
    const told = watch(start('idle-1', slowness), 12);
    expect(told[0]?.story?.headline).toEqual({ kind: 'start', angle: 0 });
    const later = told.slice(1);
    expect(later.length).toBeGreaterThan(slowness === 200 ? 1 : 6);
    for (const { story } of later) expect(story?.headline.kind).toBe('stroke');
    later.slice(1).forEach(({ at }, i) => expect(at - later[i]!.at).toBeGreaterThanOrEqual(KEEP_SECONDS - 1e-9));
  });

  it('`Run` の途中から始めたら、すぐ行程の説明に替える。前にあった逆転は、出し直さない', () => {
    const { teller } = start('light-flywheel-1', 50, 24);
    expect(teller.story).toMatchObject({ headline: { kind: 'stroke', stroke: 'compression', isBackward: true }, topics: [{ kind: 'account' }, { event: 'reversed' }] });
    expect(start('idle-1', 50, 20).teller.story?.headline).toMatchObject({ kind: 'stroke', stroke: 'compression' });
  });

  it.each([10, 50, 200] as const)('`Run`（1/%d）の逆転は、図が着いたときに、待たずに書き、1 秒は残す', (slowness) => {
    const playing = start('light-flywheel-1', slowness);
    const { player, teller, frame } = playing;
    const zero = 22; // 327.8° で逆転した記録
    let before: Story | null = null;
    while (player.shown.position <= zero) {
      before = teller.story;
      if (player.shown.position === zero) expect(endingOf(teller.story)).toBeNull(); // 図より先に知らせない
      frame();
    }
    expect(endingOf(before)).toBeNull();
    expect(teller.story?.headline).toMatchObject({ kind: 'section', ending: 'reversed', end: player.recordAt(zero).state.angle });
    expect(teller.story?.topics.map(({ kind }) => kind)).toEqual(['account', 'ignition', 'worst']);
    const { story } = teller;
    let kept = 0;
    while (teller.story === story) {
      frame();
      kept += FRAME;
    }
    // 1/10 では、次の折り返しのほうが先に来る。それも、待たずに書く
    if (slowness === 10) expect([kept < KEEP_SECONDS, endingOf(teller.story)]).toEqual([true, 'reversed']);
    else expect([kept >= KEEP_SECONDS - 1e-9, kept < KEEP_SECONDS + 0.1, teller.story?.headline]).toMatchObject([true, true, { kind: 'stroke', isBackward: true }]);
  });

  it('行程が替わったとき、前に書いてから 1 秒たっていれば、待たずに書き換える', () => {
    const { player, teller, frame } = start('idle-1', 50);
    let [stroke, wait, age, due] = ['', 0, 0, 0];
    for (let i = 0; i < 900; i += 1) {
      frame();
      age += 1;
      const { position, elapsed } = player.shown;
      const now = strokeAt(player.recordAt(elapsed === null ? position : position - 1).state.angle);
      const { headline } = teller.story!;
      if (now !== stroke) {
        // 前の行程の解説を書いてから、1 秒たっているか
        if (stroke !== '' && (age - wait) * FRAME > KEEP_SECONDS + FRAME) {
          due += 1;
          expect([i, headline]).toMatchObject([i, { stroke: now }]);
        }
        [stroke, wait, age] = [now, 0, 0];
      }
      if (headline.kind !== 'stroke' || headline.stroke !== stroke) wait += 1;
    }
    expect(due).toBeGreaterThan(3);
  });

  it('過去の記録をたどる `Run` でも、図が着くまで、逆転を書かない', () => {
    const { player, teller, act, frame } = start('light-flywheel-1', 50, 24);
    const zero = 22;
    act((p) => p.seek(zero - 2));
    act((p) => p.run());
    while (player.finished < zero) {
      expect(endingOf(teller.story)).toBeNull();
      frame();
    }
    expect([player.latest, endingOf(teller.story)]).toEqual([24, 'reversed']);
  });

  it('「視差効果を減らす」を入れて切り、図が区間の途中に戻ったら、図が着くまで、逆転の解説のままにする（1S-02）', () => {
    const { player, teller, act, frame } = start('light-flywheel-1', 200, 21);
    const zero = 22; // 327.8° で逆転した記録
    frame();
    expect([player.shown.position, player.finished, endingOf(teller.story)]).toEqual([zero, zero - 1, null]);
    act((p) => p.setAnimated(false));
    expect(endingOf(teller.story)).toBe('reversed');
    act((p) => p.setAnimated(true));
    let count = 0;
    for (; player.finished < zero; count += 1) {
      expect(endingOf(teller.story)).toBe('reversed');
      frame();
    }
    expect(count * FRAME).toBeGreaterThan(KEEP_SECONDS); // 解説を書き換えてよいときが、途中にある
    expect(teller.story?.headline).toMatchObject({ kind: 'stroke', isBackward: true }); // 1 秒はもうたっているので、着いたら次へ
  });

  it('同じ記録のままでも、進めなかった理由が変われば、書き直す', () => {
    const player = createPlayer(sampleEngine('idle-1'));
    let halt: Player['halt'] = null;
    const teller = createTeller(Object.create(player, { halt: { get: () => halt } }) as Player, createRecent(player));
    expect(teller.story?.topics[0]?.kind).toBe('standing');
    halt = 'step-limit';
    expect(teller.story?.topics[0]).toEqual({ kind: 'failed', reason: 'step-limit' });
  });

  it('1 回の描画の間に、逆転を通り過ぎても、逆転を書く', () => {
    const { player, teller, frame } = start('light-flywheel-1', 10, 20);
    while (player.shown.position < 24) frame(0.1);
    expect(endingOf(teller.story)).toBe('reversed');
  });

  it('止まったら、`Run` が終わり、止まったわけを書く', () => {
    const playing = start('light-flywheel-1', 10);
    watch(playing, 60);
    expect([playing.player.motion, playing.teller.story?.topics[0]?.kind]).toEqual(['still', 'held']);
  });

  it('Pause と Reset では、すぐ止まっているときの解説に戻る。もう一度の `Run` は、始めから書く', () => {
    const { teller, act, frame } = start('idle-1', 50);
    for (let i = 0; i < 200; i += 1) frame();
    expect(teller.story?.headline.kind).toBe('stroke');
    act((p) => p.pause());
    expect(teller.story?.headline.kind).toBe('section');
    act((p) => p.run());
    expect(teller.story?.headline.kind).toBe('stroke');
    act((p) => p.reset());
    act((p) => p.run());
    expect(teller.story?.headline).toEqual({ kind: 'start', angle: 0 });
  });

  it('`Run` の間に操作しても、行程の説明を続ける', () => {
    const { teller, act, frame } = start('idle-1', 50);
    for (let i = 0; i < 200; i += 1) frame();
    const { story } = teller;
    act((p) => p.control({ load: 5 }));
    expect(teller.story).toBe(story);
    for (let i = 0; i < 200; i += 1) {
      frame();
      expect(teller.story?.headline.kind).toBe('stroke');
    }
  });

  it('記録の上限がごく小さくても、例外を出さない', () => {
    for (const limit of [1, 2, 3]) {
      const playing = open('idle-1', { limit });
      playing.act((p) => p.run());
      expect(watch(playing, 5).length).toBeGreaterThan(0);
      playing.act((p) => p.pause());
      expect(playing.teller.story).not.toBeNull();
    }
  });
});
