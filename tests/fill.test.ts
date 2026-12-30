import { describe, expect, it } from 'vitest';
import { createSession, type Engine, trace } from '../src/engine';
import type { SampleId } from '../src/samples';
import { build, sampleEngine, settingsOf } from '../src/share/experiment';
import { createComparer } from '../src/ui/model/compare';
import { createPlayer, type Player } from '../src/ui/model/player';
import { createRecent, type Recent, type Section, type Shelf, type Span } from '../src/ui/model/recent';
import { retrace } from '../src/ui/model/retrace';
import { createTeller } from '../src/ui/model/teller';
import { belted, engineOf } from './helpers';

// 重いエンジンでも、画面を長く止めないように、計算を分けて進める（BLD-09・ENG-08、docs/architecture.md 11.6）。時間は、「あと何回進めてよいか」で表す。

const always = (): boolean => true;
const never = (): boolean => false;
/** `count` 回だけ、時間があると答える */
const only = (count: number) => (): boolean => (count -= 1) >= 0;
function settle(player: Player): void {
  while (player.isBusy) player.advance(1, always);
}
function skipped(id: SampleId, cycles: number, limit?: number): Player {
  const player = createPlayer(sampleEngine(id), limit === undefined ? {} : { limit });
  player.skip(cycles);
  settle(player);
  return player;
}
/** 求めている途中かどうかを、テストで決める */
function heldBy(recent: Recent): Recent & { isFilling: boolean } {
  return { at: recent.at, fill: recent.fill, isFilling: false };
}
const all = ({ near, far }: Span): readonly Section[] => [...far, ...near];

describe('直近の区間を、分けて求める（BLD-09）', () => {
  it.each(['idle-1', 'light-flywheel-1', 'six-1', 'rotary-1'] as const)('%s: 新しい順に、切れ目なく延び、そろうと、一度に求めたものと同じ', (id) => {
    const player = skipped(id, 3);
    const { latest } = player;
    const whole = createRecent(player).at(latest);
    const recent = createRecent(player);
    expect(recent.isFilling).toBe(false);
    for (let count = 0; count < all(whole).length; count += 5) {
      // 時間が残っていないと分かるまでは、そろったと言わない
      expect(recent.fill(latest, only(5))).toBe(count + 5 >= all(whole).length);
      const { near, far } = recent.at(latest);
      const found = Math.min(count + 5, all(whole).length);
      expect(all({ near, far })).toEqual(all(whole).slice(-found));
      expect(near).toEqual(whole.near.slice(-found));
      expect(recent.isFilling).toBe(found < all(whole).length);
    }
    expect([recent.fill(latest, never), recent.at(latest)]).toEqual([true, whole]);
  });

  it('時間が無ければ、決めた数だけ求める。求めている途中でなければ、at() がその場で全部を求める', () => {
    const player = skipped('idle-1', 2);
    const { latest } = player;
    const recent = createRecent(player);
    // 図の動きのために求めたばかりの区間は、時間が無くても入る。ここでは、別の区間を求めておく
    createRecent(player).at(3);
    recent.fill(latest, never);
    expect([all(recent.at(latest)).length, recent.isFilling]).toEqual([0, true]);
    for (const [least, length] of [[1, 1], [2, 3], [0, 3]] as const) {
      recent.fill(latest, never, least);
      expect([least, all(recent.at(latest)).length]).toEqual([least, length]);
    }
    expect(all(recent.at(latest - 1))).toHaveLength(latest - 1);
    expect(recent.isFilling).toBe(false);
  });

  it('図の動きのために求めた区間は、もう一度は求めない', () => {
    const player = skipped('idle-1', 1);
    player.step(); // 図に見せる途中の値を求めてある
    const recent = createRecent(player);
    recent.fill(player.latest, never);
    expect(all(recent.at(player.latest)).map(({ position }) => position)).toEqual([player.latest]);
  });

  it('途中で別の記録へ移っても、求めたものは残り、戻ればそこから続ける。控えは、増え続けない', () => {
    const player = skipped('idle-1', 20);
    const shelf: Shelf = [];
    const recent = createRecent(player, shelf);
    recent.fill(400, only(30));
    const found = all(recent.at(400));
    recent.fill(700, only(4));
    recent.fill(400, never);
    expect(recent.isFilling).toBe(true);
    all(recent.at(400)).forEach((section, i) => expect(section).toBe(found[i]));
    expect(all(recent.at(400))).toHaveLength(30);

    const isKept = (position: number): boolean => shelf[0]!(position, player.recordAt(position - 1).state) !== undefined;
    for (let position = 50; position <= 950; position += 50) recent.fill(position, only(48));
    expect([isKept(950), isKept(700), isKept(50)]).toEqual([true, true, false]);
    recent.at(960);
    expect([isKept(960), isKept(960 - 95), isKept(960 - 96)]).toEqual([true, true, false]);
  });

  it('途中でやめることをくり返しても、控えは 600 区間ほどまで。古いものから捨てる', () => {
    const player = skipped('idle-1', 20);
    const shelf: Shelf = [];
    const recent = createRecent(player, shelf);
    const keptCount = (): number => Array.from({ length: player.latest }, (_, i) => shelf[0]!(i + 1, player.recordAt(i).state)).filter((each) => each !== undefined).length;
    // 2 サイクル（96 区間）より離れた所へ、90 区間ずつ求めて移る
    for (let position = 100; position <= 900; position += 100) {
      recent.fill(position, only(90));
      expect(recent.isFilling).toBe(true);
    }
    expect(keptCount()).toBeLessThanOrEqual(600 + 90);
    expect(keptCount()).toBeGreaterThan(500);
    expect([100, 900].map((position) => shelf[0]!(position, player.recordAt(position - 1).state) !== undefined)).toEqual([false, true]);
  });

  it('同じ状態からでも、別のエンジンのものは使わない', () => {
    const [one, other] = [0.05, 0.3].map((inertia) => build('idle-1', { ...settingsOf('idle-1'), inertia }).engine) as [Engine, Engine];
    const { state } = createSession(one).current;
    retrace(one, state);
    expect(retrace(other, state)).toEqual(trace(other, state));
    expect(retrace(other, state)).not.toEqual(trace(one, state));
    expect(retrace(other, state)).toBe(retrace(other, state));
  });

  it('図と「前と後」は、求めたものを見せ合う。片方が離れた所へ移っても、もう片方のものは残る', () => {
    const player = skipped('idle-1', 10);
    const shelf: Shelf = [];
    const [figure, comparing] = [createRecent(player, shelf), createRecent(player, shelf)];
    const { near, far } = figure.at(480);
    expect(comparing.fill(480, never)).toBe(true);
    figure.at(200);
    expect(figure.fill(480, never)).toBe(true);
    all(figure.at(480)).forEach((section, i) => expect(section).toBe([...far, ...near][i]));
    // 見せ合わなければ、求め直す
    expect(createRecent(player).fill(480, never)).toBe(false);
  });

  it('始めた記録が、まとめて進めている間に消えても、前の線を保つ', () => {
    const player = skipped('idle-1', 10, 60);
    const recent = createRecent(player);
    const { latest } = player;
    recent.fill(latest, only(10));
    const before = recent.at(latest);
    player.skip(10);
    settle(player);
    expect(player.oldest).toBeGreaterThan(latest);
    expect([recent.fill(latest, always), recent.at(latest)]).toEqual([true, before]);
  });
});

describe('次の行程を、分けて進める（STP-11・BLD-09）', () => {
  it.each([['twin-1', 1], ['six-1', 1], ['six-1', 4], ['rotary-1', 1], ['rotary-1', 2]] as const)('%s の気筒 %i: 分けても分けなくても、その気筒の行程の終わりで止まる', (id, cylinder) => {
    const engine = sampleEngine(id);
    const session = createSession(engine);
    const [whole, parted] = [createPlayer(engine), createPlayer(engine)];
    for (let count = 0; count < 4; count += 1) {
      session.nextStroke(cylinder);
      whole.nextStroke(cylinder);
      parted.nextStroke(cylinder, never);
      for (const player of [whole, parted]) settle(player);
      const { position } = session.current;
      expect([whole.latest, parted.latest]).toEqual([position, position]);
    }
  });

  const PLACES = [['idle-1', 0, 5], ['six-1', 3, 7], ['rotary-1', 2, 0], ['early-spark-1', 0, 30]] as const;
  it.each(PLACES)('%s の気筒 %i、%i 区間から: 着く記録も、図の動きも、一度に進めたときと同じ。途中の図は、始めたところのまま', (id, cylinder, from) => {
    const [whole, parted] = [0, 1].map(() => {
      const player = createPlayer(sampleEngine(id));
      for (let count = 0; count < from; count += 1) player.step();
      settle(player);
      return player;
    }) as [Player, Player];
    for (let count = 0; count < 3; count += 1) {
      whole.nextStroke(cylinder);
      const { shown, latest } = parted;
      parted.nextStroke(cylinder, only(1));
      let frames = 0;
      while (parted.motion === 'skip') {
        expect([parted.progress, parted.isBusy, parted.shown]).toEqual([null, true, shown]);
        expect(parted.latest).toBe(latest + 2 + frames);
        parted.step(); // まとめて進めている間と同じで、ほかの操作は受け付けない
        parted.advance(0, never);
        frames += 1;
      }
      expect(frames).toBeGreaterThan(0);
      expect([parted.record, parted.halt, parted.motion, parted.hasRun]).toEqual([whole.record, whole.halt, whole.motion, true]);
      for (let at = 0; whole.isBusy; at += 1) {
        for (const player of [whole, parted]) player.advance(0.05, always);
        expect([at, parted.shown]).toEqual([at, whole.shown]);
      }
      expect(parted.isBusy).toBe(false);
    }
  });

  it('途中で止めると、そこまでの記録で終わる。Reset でも終わる', () => {
    const player = createPlayer(sampleEngine('idle-1'));
    player.nextStroke(0, only(2));
    player.pause();
    expect([player.motion, player.record.position, player.shown.position]).toEqual(['still', 3, 3]);
    player.nextStroke();
    settle(player);
    expect(player.record.position).toBe(12);
    player.nextStroke(0, never);
    player.reset();
    player.advance(1, always);
    expect([player.motion, player.latest]).toEqual(['still', 0]);
  });

  it('弁が当たって進めなくなる所でも、同じわけで終わる', () => {
    const engine = engineOf(belted(-5));
    const [whole, parted] = [createPlayer(engine), createPlayer(engine)];
    for (let count = 0; count < 4; count += 1) {
      whole.nextStroke();
      parted.nextStroke(0, never);
      while (parted.motion === 'skip') parted.advance(0, never);
      for (const player of [whole, parted]) settle(player);
      expect([parted.halt, parted.record]).toEqual([whole.halt, whole.record]);
    }
    expect(whole.halt).toBe('collided');
  });
});

describe('分けて求めている間の、解説と「前と後」（UI-04・UI-08）', () => {
  it('解説は、そろうまで出さない。そろうと、一度に求めたときと同じ', () => {
    const player = skipped('idle-1', 3);
    const recent = createRecent(player);
    const teller = createTeller(player, recent);
    recent.fill(player.latest, only(3));
    expect(teller.story).toBeNull();
    recent.fill(player.latest, always);
    expect(teller.story).toEqual(createTeller(player, createRecent(player)).story);
  });

  it('`Run` の間は、前の解説を残す。求めている間に止まった・逆転した区間も、そろった後に書く', () => {
    const player = createPlayer(sampleEngine('light-flywheel-1'));
    const recent = heldBy(createRecent(player));
    const teller = createTeller(player, recent);
    const plain = createTeller(player, createRecent(player));
    player.run();
    let isTested = false;
    for (let count = 0; count < 4000 && player.isBusy; count += 1) {
      player.advance(0.05, always);
      plain.advance(0.05);
      const isReversed = player.recordAt(player.finished).events.some(({ kind }) => kind === 'reversed');
      if (isReversed && !isTested) {
        isTested = true;
        const { story } = teller;
        recent.isFilling = true;
        teller.advance(0.05);
        expect(teller.story).toBe(story);
        recent.isFilling = false;
        teller.advance(0);
        expect(teller.story).toEqual(plain.story);
        expect(teller.story).not.toEqual(story);
        teller.see(0); // 同じ気筒なら、何も変わらない
        expect(teller.story).toEqual(plain.story);
      } else teller.advance(0.05);
    }
    expect(isTested).toBe(true);
  });

  it('求めている間に気筒を替えたら、そろってから、その気筒の解説を書く', () => {
    const player = createPlayer(sampleEngine('six-1'));
    player.skip(1);
    settle(player);
    player.run();
    player.advance(0.05, always);
    const recent = heldBy(createRecent(player));
    const teller = createTeller(player, recent);
    teller.advance(0.05);
    expect(teller.story).not.toBeNull();
    recent.isFilling = true;
    teller.see(4);
    expect(teller.story).toBeNull();
    recent.isFilling = false;
    expect(teller.story).toEqual(createTeller(player, createRecent(player), 4).story);
  });

  it('「前と後」は、求めた所までの結果を、何度ぶんかと一緒に出す。finish() は、残りを求める', () => {
    const { engine, settings } = build('idle-1', settingsOf('idle-1'));
    const player = createPlayer(engine);
    player.skip(3);
    settle(player);
    const whole = createComparer(player, settings).outcome;
    const comparer = createComparer(player, settings);
    expect(comparer.fill(only(4))).toBe(false);
    expect([comparer.isFilling, comparer.outcome.average.degrees, comparer.outcome.heat.kind]).toEqual([true, 60, 'unknown']);
    expect([comparer.finish(), comparer.isFilling]).toEqual([whole, false]);
    expect(whole.average.degrees).toBe(720);
  });

  it('まとめて進めている間の「前と後」は、図と同じく、始めたところのまま', () => {
    const { engine, settings } = build('idle-1', settingsOf('idle-1'));
    const player = createPlayer(engine);
    player.skip(1);
    settle(player);
    const comparer = createComparer(player, settings);
    const before = comparer.outcome;
    player.skip(10);
    for (let count = 0; count < 20; count += 1) player.advance(0.016, only(3));
    expect([player.motion, comparer.fill(never), comparer.outcome]).toEqual(['skip', true, before]);
    settle(player);
    expect(comparer.outcome.cycle).toBe(10);
  });
});
