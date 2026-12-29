import { describe, expect, it } from 'vitest';
import { cylinderAngle, strokeAt } from '../src/engine';
import type { Story } from '../src/explain';
import { type SampleId } from '../src/samples';
import { build, sampleEngine, settingsOf } from '../src/share/experiment';
import { createPlayer, type Player, type PlayerOptions, type Slowness } from '../src/ui/model/player';
import { createRecent } from '../src/ui/model/recent';
import { createTeller, KEEP_SECONDS, type Teller } from '../src/ui/model/teller';
import { CYCLE } from './helpers';

const FRAME = 1 / 60;
interface Playing {
  readonly player: Player;
  readonly teller: Teller;
  /** 画面と同じ順に、操作する */
  act(change: (player: Player) => void): void;
  /** 1 回の描画 */
  frame(seconds?: number): void;
}
function open(id: SampleId, options?: PlayerOptions, engine = sampleEngine(id)): Playing {
  const player = createPlayer(engine, options);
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
      const now = strokeAt(player.recordAt(elapsed === null ? position : position - 1).state.angle, CYCLE);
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

describe('見る気筒を替えたら、解説もすぐ書き直す（UI-11、2aB-04）', () => {
  const seatOf = (story: Story | null): number | undefined => story?.seat?.number;
  /** はずみ車が軽く、点火の早すぎる 4 気筒。12 番の記録で、2 番の圧縮に押し返されて逆転する */
  const turning = (options?: PlayerOptions): Playing => open('idle-1', options, build('idle-1', { ...settingsOf('idle-1'), layout: '4', inertia: 0.001, advance: 40 }).engine);
  const ZERO = 12;

  it('止まっている間・操作の後・過去の記録・まとめて進めた後。記録は変わらない', () => {
    const { player, teller, act, frame } = open('six-1');
    const check = (kind: string): void => {
      const { record } = player;
      for (const cylinder of [2, 5, 0]) {
        teller.see(cylinder);
        const { story } = teller;
        expect([seatOf(story), story?.headline.kind]).toEqual([cylinder + 1, kind]);
        expect(player.record).toBe(record);
        teller.see(cylinder); // 同じ気筒なら、作り直さない
        expect(teller.story).toBe(story);
      }
      teller.see(2);
    };
    check('start');
    act((p) => p.step());
    check('section');
    expect(teller.story?.headline).toMatchObject({ start: 480, end: 495 });
    act((p) => p.control({ load: 2 }));
    check('control');
    act((p) => p.skip(10));
    teller.see(4);
    expect(teller.story).toBeNull(); // まとめて進めている間は、進み具合だけを出す
    while (player.motion === 'skip') frame();
    expect(teller.story).toMatchObject({ seat: { number: 5, count: 6 }, headline: { kind: 'section', cycle: 10 } });
    act((p) => p.seek(100));
    check('section');
  });

  it('`Run` の間は、1 秒を待たずに、図が見せ終えた区間について書き直す。その後は、また 1 秒残す', () => {
    const { player, teller, act, frame } = open('six-1');
    act((p) => p.setSlowness(50));
    act((p) => p.run());
    teller.see(2);
    expect(teller.story).toMatchObject({ seat: { number: 3 }, headline: { kind: 'start', angle: 480 } }); // まだ 1 区間も見せていない
    for (let i = 0; i < 200; i += 1) frame();
    for (let count = 0; count < 12; count += 1) {
      const cylinder = [0, 4, 2][count % 3]!;
      const { finished } = player;
      teller.see(cylinder);
      const { story } = teller;
      const delay = player.engine.chambers[cylinder]!.delay;
      const { cycle, angle } = player.recordAt(finished).state;
      expect(story).toMatchObject({ seat: { number: cylinder + 1 }, headline: { kind: 'stroke', cycle, stroke: strokeAt(cylinderAngle(angle, delay, CYCLE), CYCLE) } });
      let kept = 0;
      while (teller.story === story && kept < 2) {
        frame();
        kept += FRAME;
      }
      expect(kept).toBeGreaterThanOrEqual(KEEP_SECONDS - 1e-9);
      for (let i = 0; i < count; i += 1) frame(); // 解説を書いてからの時間を、いろいろにする
    }
  });

  it.each([10, 50] as const)('`Run`（1/%d）の逆転の直後なら、同じ逆転を、その気筒から書き直す。残しておく秒数は、数え直さない', (slowness) => {
    const watchZero = (isSwitched: boolean): number => {
      const { player, teller, act, frame } = turning();
      act((p) => p.setSlowness(slowness));
      act((p) => p.run());
      while (player.finished < ZERO) frame();
      const zero = player.finished;
      expect([endingOf(teller.story), seatOf(teller.story)]).toEqual(['reversed', 1]);
      let kept = 0;
      for (; endingOf(teller.story) === 'reversed' && teller.story?.headline.kind === 'section' && kept < 3; kept += FRAME) {
        if (isSwitched) {
          const cylinder = Math.round(kept / FRAME) % 4;
          teller.see(cylinder);
          const { delay } = player.engine.chambers[cylinder]!;
          const { angle } = player.recordAt(zero).state;
          // 次の逆転が来るまでは、初めの逆転のまま
          if (player.finished === zero) expect(teller.story).toMatchObject({ seat: { number: cylinder + 1 }, headline: { ending: 'reversed', end: cylinderAngle(angle, delay, CYCLE) } });
        }
        frame();
      }
      return kept;
    };
    expect(watchZero(true)).toBeCloseTo(watchZero(false), 9);
  });

  it('`Run` の間に、図が区間の途中へ戻っていても、書いてあった区間までの解説にする（1S-02）', () => {
    const { player, teller, act, frame } = open('six-1');
    act((p) => p.setSlowness(200));
    act((p) => p.run());
    // クランクの 60° は、4 番の下死点。ここまで見せていれば、次に進む圧縮行程を書く
    while (player.shown.position < 4) frame();
    frame();
    act((p) => p.setAnimated(false));
    const seen = player.finished;
    act((p) => p.setAnimated(true));
    expect([seen, player.finished]).toEqual([4, 3]);
    teller.see(3);
    const { cycle, angle } = player.recordAt(seen).state;
    expect(teller.story).toMatchObject({ seat: { number: 4 }, headline: { cycle, stroke: 'compression' } });
    expect(cylinderAngle(angle, 600, CYCLE)).toBe(180);
  });

  it('逆転の記録が捨てられた後に替えても、例外を出さず、いまの行程を書く', () => {
    const seen: unknown[] = [];
    for (const limit of [1, 2, 3, 4]) {
      const { player, teller, act, frame } = turning({ limit });
      act((p) => p.setSlowness(10));
      act((p) => p.run());
      while (player.finished < ZERO) frame();
      const isTold = endingOf(teller.story) === 'reversed';
      while (player.oldest < ZERO && player.motion === 'run') frame();
      seen.push([limit, isTold, endingOf(teller.story)]);
      teller.see(2);
      expect([seatOf(teller.story), endingOf(teller.story)]).toEqual([3, null]);
      if (limit === 4) expect(teller.story?.headline.kind).toBe('stroke');
      frame();
      expect(seatOf(teller.story)).toBe(3);
    }
    // 逆転の解説を残している間に、その記録が捨てられるところを通っている
    expect(seen).toContainEqual([4, true, 'reversed']);
  });

  it('6 気筒の `Run` でも、解説は、いつも選んでいる気筒のもの', () => {
    const playing = start('six-1', 10);
    let cylinder = 0;
    for (let i = 0; i < 400; i += 1) {
      if (i % 37 === 0) playing.teller.see((cylinder = (cylinder + 5) % 6));
      playing.frame();
      expect(seatOf(playing.teller.story)).toBe(cylinder + 1);
    }
  });
});
