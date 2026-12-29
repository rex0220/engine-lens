import { describe, expect, it } from 'vitest';
import { createSession, type Engine, type HistoryRecord, inspect, type State, trace } from '../src/engine';
import { type SampleId } from '../src/samples';
import { build, sampleEngine, settingsOf } from '../src/share/experiment';
import { type Landmark, landmarksOf } from '../src/ui/model/landmarks';
import { createPlayer, KEY_SECONDS, type Player, type PlayerOptions, SLOWNESSES } from '../src/ui/model/player';
import { stateAt, totalAngle } from '../src/ui/model/reel';
import { backfire, BELT, coldDiesel, CYCLE, diesel, engineOf, HYDROGEN, hydrogen, knocking, randomNumbers, SAMPLE_IDS } from './helpers';

const FRAME = 1 / 60;
const always = (): boolean => true;
/** 1 回の描画で、`count` 件まで計算してよい */
const atMost = (count: number): (() => boolean) => {
  let left = count;
  return () => (left -= 1) > 0;
};

const playerOf = (id: SampleId, options?: PlayerOptions): Player => createPlayer(sampleEngine(id), options);
/** `seconds` 秒進める。 */
function pass(player: Player, seconds: number, frame = FRAME): void {
  for (let left = seconds; left > 1e-12; left -= frame) player.advance(Math.min(frame, left), always);
}
/** 動きが終わるまで進め、かかった描画の回数を返す。 */
function settle(player: Player, budget: () => () => boolean = () => always): number {
  for (let count = 0; ; count += 1) {
    if (!player.isBusy) return count;
    if (count > 100_000) throw new Error('動きが終わりません');
    player.advance(FRAME, budget());
  }
}
const recordsOf = (player: Player): readonly HistoryRecord[] => Array.from({ length: player.latest - player.oldest + 1 }, (_, i) => player.recordAt(player.oldest + i));
/** 記録の列といまの位置。2 つの再生を比べるため */
const historyOf = (player: Player) => ({ at: player.record.position, records: recordsOf(player) });
/** エンジンだけで `count` 件進めた記録。 */
function direct(id: SampleId, count: number): readonly HistoryRecord[] {
  const session = createSession(sampleEngine(id));
  while (session.latest < count) if (session.step() !== null) break;
  return Array.from({ length: session.latest + 1 }, (_, i) => session.record(i));
}
/** 図が、いまの記録をそのまま見せているか */
const isSettled = ({ motion, shown, record }: Player): boolean =>
  motion === 'still' && shown.state === record.state && shown.events === record.events && shown.position === record.position && shown.elapsed === null;

describe('Step・Step Back・次の行程（UI-02、AD-19）', () => {
  it('Step は、記録をすぐ進め、図を 0.4 秒で追いつかせる', () => {
    const player = playerOf('idle-1');
    const first = player.record.state;
    player.step();
    expect([player.record.position, player.motion, player.shown.state]).toEqual([1, 'follow', first]);
    pass(player, 0.2);
    expect(player.shown.state.time).toBeCloseTo(player.record.state.time / 2, 9);
    pass(player, 0.19);
    expect(player.motion).toBe('follow');
    pass(player, 0.02);
    expect(isSettled(player)).toBe(true);
    expect(player.record.state).toEqual(direct('idle-1', 1)[1]!.state);
  });

  it('ちょうど 0.4 秒進めたら、次の描画を待たずに、その場で見せ終える', () => {
    const player = playerOf('idle-1');
    player.step();
    player.advance(0.4, always);
    expect(isSettled(player)).toBe(true);
  });

  it('Step Back は、来た道を 0.4 秒で戻る。初めの記録では、何もしない', () => {
    const player = playerOf('idle-1');
    player.step();
    settle(player);
    const after = player.record.state;
    player.stepBack();
    expect([player.record.position, player.shown.state]).toEqual([0, after]);
    pass(player, 0.1);
    expect(player.shown.state.time).toBeCloseTo((after.time * 3) / 4, 9);
    pass(player, 0.31);
    expect(isSettled(player)).toBe(true);
    player.stepBack();
    expect([isSettled(player), player.record.position]).toEqual([true, 0]);
  });

  it('次の行程は、行程の終わりまでの区間を、角度の割合で分けて 1.6 秒で見せる', () => {
    const player = playerOf('idle-1');
    player.nextStroke();
    expect([player.record.position, player.record.state.angle, player.shown.state.angle]).toEqual([12, 180, 0]);
    for (const angle of [45, 90, 135]) {
      pass(player, 0.4, 0.4);
      expect(player.shown.state.angle).toBeCloseTo(angle, 6);
    }
    pass(player, 0.39, 0.39);
    expect(player.motion).toBe('follow');
    pass(player, 0.02, 0.02);
    expect(isSettled(player)).toBe(true);
  });

  it('次の行程は、途中で速さが 0 になれば、そこまでを 1.6 秒で見せる（軽いはずみ車）', () => {
    const player = playerOf('light-flywheel-1');
    for (let i = 0; i < 2; i += 1) player.nextStroke();
    expect(player.record.state.angle).toBeCloseTo(327.8, 1);
    expect(player.record.state.omega).toBe(0);
    // 15° の区間が 9 つと、半端な 12.8° の区間が 1 つ。半端な区間には、そのぶん短い時間を使う
    const share = 135 / (player.record.state.angle - 180);
    pass(player, 1.6 * share, 1.6 * share);
    expect(player.shown.state.angle).toBeCloseTo(315, 6);
    pass(player, 1.6 * (1 - share) - 0.01, 0.01);
    expect(player.motion).toBe('follow');
    pass(player, 0.02, 0.01);
    expect(isSettled(player)).toBe(true);
  });

  it('過去の記録をたどるときは、残っている記録へ移る。操作の記録は、見せるものが無いので、すぐ移る', () => {
    const player = playerOf('idle-1');
    player.step();
    player.control({ load: 1 });
    player.step();
    player.seek(1);
    const later = player.recordAt(2);
    player.step();
    expect([player.record, isSettled(player), player.latest]).toEqual([later, true, 3]);
    player.stepBack();
    expect([player.record.position, isSettled(player)]).toEqual([1, true]);
    player.seek(0);
    player.nextStroke();
    expect([player.record.position, player.latest]).toEqual([13, 13]);
    pass(player, 0.8, 0.8);
    expect(player.shown.state.angle).toBeCloseTo(90, 6);
  });

  it('初めて速さが 0 になった記録は、残っている記録の中から探す。履歴の上限で捨てたものは入れない（UI-06・STP-04）', () => {
    const player = playerOf('light-flywheel-1', { limit: 5 });
    let dropped = 0;
    for (let i = 0, last: number | null = null; player.halt === null; i += 1) {
      player.step();
      const kept = Array.from({ length: player.latest - player.oldest + 1 }, (_, k) => player.oldest + k);
      const first = kept.find((position) => {
        const { events, state } = player.recordAt(position);
        return events.length > 0 && state.omega === 0;
      });
      expect([i, player.firstZero]).toEqual([i, first ?? null]);
      // いちばん古い記録は、状態だけが残り、できごとは残らない（5.3）
      if (last !== null && last <= player.oldest) dropped += 1;
      last = player.firstZero;
    }
    expect(dropped).toBeGreaterThan(1);
  });

  it('履歴の上限で、始めたところの記録が消えても動く', () => {
    const player = playerOf('idle-1', { limit: 4 });
    player.nextStroke();
    expect([player.record.state.angle, player.oldest, player.latest]).toEqual([180, 9, 12]);
    settle(player);
    expect(isSettled(player)).toBe(true);
    player.nextStroke();
    expect(player.record.state.angle).toBe(360);
  });
});

describe('Run と Pause（UI-02）', () => {
  it.each(SLOWNESSES)('計算の中の時間の 1/%d の速さで動き、区間を見せ始めるときに記録が進む', (slowness) => {
    const player = playerOf('idle-1');
    player.setSlowness(slowness);
    player.run();
    const seconds = 0.05 * slowness;
    pass(player, seconds);
    expect(player.shown.state.time).toBeCloseTo(0.05, 9);
    expect(player.record.state.time).toBeGreaterThan(0.05);
    expect(player.recordAt(player.latest - 1).state.time).toBeLessThanOrEqual(0.05);
    expect(recordsOf(player)).toEqual(direct('idle-1', player.latest));
  });

  it('止まる直前の長い区間は、3 秒で見せる', () => {
    const player = playerOf('light-flywheel-1');
    player.setSlowness(200);
    const long = direct('light-flywheel-1', 100).findIndex(({ state }, i, all) => i > 0 && state.time - all[i - 1]!.state.time > 3 / 200);
    expect(long).toBeGreaterThan(0);
    for (let i = 1; i < long; i += 1) player.step();
    player.run();
    pass(player, 1.5);
    const from = player.recordAt(long - 1).state;
    expect(player.record.position).toBe(long);
    expect(player.shown.state.time).toBeCloseTo((from.time + player.record.state.time) / 2, 9);
    pass(player, 1.4);
    expect(player.record.position).toBe(long);
    pass(player, 0.2);
    expect(player.record.position).toBe(long + 1);
  });

  it('Pause は、見せている区間の残りを 0.15 秒で見せて、記録の角度で止まる', () => {
    const player = playerOf('idle-1');
    player.run();
    pass(player, 0.05);
    const [from, { record }] = [player.shown.state.time, player];
    player.pause();
    expect([player.motion, player.shown.state.time]).toEqual(['follow', from]);
    pass(player, 0.075, 0.075);
    expect(player.shown.state.time).toBeCloseTo((from + record.state.time) / 2, 9);
    pass(player, 0.074, 0.074);
    expect(player.motion).toBe('follow');
    pass(player, 0.01, 0.01);
    expect([isSettled(player), player.record]).toEqual([true, record]);
    player.pause();
    expect(isSettled(player)).toBe(true);
  });

  it('押してすぐ、まだ何も見せていないうちに Pause しても止まる', () => {
    const player = playerOf('idle-1');
    player.run();
    player.pause();
    expect([isSettled(player), player.latest]).toEqual([true, 0]);
  });

  it('逆転しても続き、止まって進めなくなったら終わり、理由が残る。次の操作で消える', () => {
    const player = playerOf('light-flywheel-1');
    player.setSlowness(10);
    player.run();
    settle(player);
    expect([isSettled(player), player.halt, inspect(player.engine, player.record.state).stopped]).toEqual([true, 'stopped', true]);
    expect(recordsOf(player)).toEqual(direct('light-flywheel-1', 1000));
    for (const go of [player.step, player.nextStroke, player.run]) {
      player.stepBack();
      expect(player.halt).toBeNull();
      player.seek(player.latest);
      go();
      settle(player);
      expect([player.halt, isSettled(player)]).toEqual(['stopped', true]);
    }
    player.reset();
    expect([player.halt, isSettled(player), player.latest]).toEqual([null, true, 0]);
  });

  it('過去の記録からの Run は、記録をたどり、最新の記録に着いたら計算を続ける（STP-04）', () => {
    const player = playerOf('idle-1');
    for (let i = 0; i < 10; i += 1) player.step();
    player.control({ throttle: 0.3 });
    player.step();
    const before = recordsOf(player);
    player.seek(5);
    const { time } = player.record.state;
    player.run();
    pass(player, 1);
    expect(player.latest).toBeGreaterThan(12);
    expect(recordsOf(player).slice(0, 12)).toEqual(before.slice(0, 12));
    // 途中の操作の記録（11 番）を通るときに、時間を使わない
    expect(player.shown.state.time).toBeCloseTo(time + 1 / 50, 9);
  });

  it('見せている途中で速さを変えても、いまの瞬間から続く', () => {
    const player = playerOf('idle-1');
    player.run();
    pass(player, 0.05);
    const at = player.shown.state.time;
    player.setSlowness(200);
    expect([player.shown.state.time, player.motion]).toEqual([at, 'run']);
    pass(player, 0.1);
    expect(player.shown.state.time).toBeCloseTo(at + 0.1 / 200, 9);
  });

  it('計算が追いつかないときは、残りの時間を捨てて、止まらずに続く', () => {
    const player = playerOf('balancer-1');
    player.setSlowness(10);
    player.run();
    for (let i = 0; i < 10; i += 1) player.advance(1, atMost(3));
    expect(player.motion).toBe('run');
    expect(player.latest).toBeLessThan(40);
    expect(recordsOf(player)).toEqual(direct('balancer-1', player.latest));
  });

  it('追いつかなかった描画の残りの時間を、次の描画へ繰り越さない（1S-01）', () => {
    const player = playerOf('idle-1');
    player.run();
    player.advance(0.05, atMost(1)); // 1 件も計算できない
    expect(player.latest).toBe(0);
    player.advance(0.05, always);
    expect([player.latest, player.shown.position]).toEqual([1, 1]);
    expect(player.shown.elapsed).toBeCloseTo(0.05 / 50, 12);
  });

  it('「視差効果を減らす」では、途中を見せず、記録の角度だけを出す（UI-10）', () => {
    const player = playerOf('idle-1');
    player.setAnimated(false);
    for (const go of [player.step, player.step, player.stepBack, player.nextStroke]) {
      go();
      expect(player.shown.state).toBe(player.record.state);
    }
    player.run();
    for (let i = 0; i < 60; i += 1) {
      player.advance(FRAME, always);
      expect(player.shown.state).toBe(player.record.state);
    }
    expect(player.record.state.time).toBeGreaterThan(0.01);
    player.setAnimated(true);
    expect(player.shown.state.time).toBeLessThan(player.record.state.time);
  });
});

describe('まとめて進める（UI-02）', () => {
  const skipped = (player: Player, cycles: number, budget?: () => () => boolean): Player => {
    player.skip(cycles);
    settle(player, budget);
    return player;
  };

  it('10 サイクルは、step() の繰り返しとビットまで同じで、7,200° に届いた区間で終わる', () => {
    const player = skipped(playerOf('idle-1'), 10);
    expect([player.latest, player.record.state.cycle, player.record.state.angle, isSettled(player)]).toEqual([480, 10, 0, true]);
    expect(recordsOf(player)).toEqual(direct('idle-1', 480));
    skipped(player, 100);
    expect([player.latest, player.record.state.cycle]).toEqual([5280, 110]);
  });

  it('行程の途中からでも 7,200° 進む', () => {
    const player = playerOf('idle-1');
    for (let i = 0; i < 7; i += 1) player.step();
    expect(totalAngle(skipped(player, 10).record.state, CYCLE)).toBe(7305);
  });

  it.each([['light-flywheel-1', 327.8], ['early-spark-1', 344.9]] as const)('%s は、%d° の逆転で終わる。過去の記録をたどるときも同じ', (id, angle) => {
    const player = skipped(playerOf(id), 100);
    const end = player.record;
    expect([end.state.angle.toFixed(1), end.state.omega, end.events.at(-1)?.kind, player.halt]).toEqual([String(angle), 0, 'reversed', null]);
    player.step(); // 逆転の先へ
    player.seek(0);
    skipped(player, 10);
    expect([player.record, player.latest]).toEqual([end, end.position + 1]);
    // もう一度押すと、逆向きに進み、次に速さが 0 になったところで終わる
    skipped(player, 100);
    expect([player.record.position > end.position + 1, player.record.state.omega]).toEqual([true, 0]);
  });

  it('逆向きに回っている間も、進んだ角度の大きさで数える', () => {
    // 早すぎる点火は、逆転した後、逆向きに約 7,157° 回って止まる
    const player = skipped(playerOf('early-spark-1'), 10);
    const from = totalAngle(player.record.state, CYCLE);
    skipped(player, 1);
    // 344.9° から目盛りまでの半端のぶん、最後の区間で 720° を少し超える
    const moved = from - totalAngle(player.record.state, CYCLE);
    expect([moved >= 720, moved < 735, player.record.state.omega < 0]).toEqual([true, true, true]);
    skipped(player, 100);
    expect([player.record.state.omega, Math.round(from - totalAngle(player.record.state, CYCLE))]).toEqual([0, 7157]);
  });

  it('速さ 0 のところで操作した記録では、終わらない', () => {
    const player = skipped(playerOf('light-flywheel-1'), 10);
    const at = player.record.position;
    player.control({ load: 0.1 });
    player.step();
    player.seek(at);
    skipped(player, 10);
    expect(player.record.position).toBeGreaterThan(at + 1);
  });

  it('途中は見せず、進んだサイクルの数だけを出す。計算の区切り方を変えても、結果は同じ', () => {
    const player = playerOf('idle-1');
    player.step();
    settle(player);
    const [before, random, seen] = [player.shown, randomNumbers(5), new Set<number>()];
    player.skip(10);
    for (let count = 0; player.motion === 'skip'; count += 1) {
      expect([player.shown, count < 1000]).toEqual([before, true]);
      expect(player.progress!.whole).toBe(10);
      seen.add(player.progress!.done);
      player.advance(FRAME, atMost(1 + Math.floor(random() * 40)));
    }
    expect([...seen]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect([isSettled(player), player.progress]).toEqual([true, null]);
    expect(recordsOf(player)).toEqual(direct('idle-1', 481));
  });

  it('「止める」で、そこまでの記録で終わる', () => {
    const player = playerOf('idle-1');
    player.skip(100);
    for (let i = 0; i < 5; i += 1) player.advance(FRAME, atMost(20));
    player.pause();
    expect([isSettled(player), player.latest]).toEqual([true, 100]);
    expect(recordsOf(player)).toEqual(direct('idle-1', 100));
  });

  it('止まっていれば、何も進まず、理由が残る', () => {
    const player = playerOf('light-flywheel-1');
    while (player.halt === null) player.step();
    const { latest } = player;
    skipped(player, 10);
    expect([player.latest, player.halt, isSettled(player)]).toEqual([latest, 'stopped', true]);
  });
});

describe('操作のつまみ（STP-07、5.5）', () => {
  it('つかんでいる間は記録にせず、離したときに 1 件だけ記録にする', () => {
    const player = playerOf('idle-1');
    for (const value of [0.2, 0.3, 0.4]) player.adjust('throttle', value, true);
    expect([player.draft?.value, player.isBusy]).toEqual([0.4, false]);
    pass(player, 5);
    expect(player.latest).toBe(0);
    player.release();
    expect([player.latest, player.record.cause, player.draft]).toEqual([1, { type: 'control', changes: { throttle: 0.4 } }, null]);
    player.release();
    expect(player.latest).toBe(1);
  });

  it('キーで動かしたら、最後に押してから 0.3 秒後に記録にする', () => {
    const player = playerOf('idle-1');
    player.adjust('advance', 11, false);
    pass(player, 0.2);
    player.adjust('advance', 12, false);
    pass(player, 0.29);
    expect([player.latest, player.isBusy]).toEqual([0, true]);
    pass(player, 0.02);
    expect([player.latest, player.record.cause, player.isBusy]).toEqual([1, { type: 'control', changes: { advance: 12 } }, false]);
  });

  it('別のつまみを動かしたら、前のつまみの値を先に記録にする', () => {
    const player = playerOf('idle-1');
    player.adjust('advance', 11, false);
    player.adjust('load', 3, false);
    expect(player.record.state.controls).toMatchObject({ advance: 11, load: 0 });
    settle(player);
    expect(recordsOf(player).map(({ cause }) => cause)).toEqual([{ type: 'initial' }, { type: 'control', changes: { advance: 11 } }, { type: 'control', changes: { load: 3 } }]);
  });

  it('元の値に戻したら、記録にせず、図の動きも打ち切らない', () => {
    const player = playerOf('idle-1');
    player.step();
    pass(player, 0.1);
    const { shown } = player;
    player.adjust('load', 5, true);
    player.adjust('load', 0, true);
    player.release();
    player.control({ spark: true });
    expect([player.latest, player.motion, player.shown]).toEqual([1, 'follow', shown]);
  });

  it('Run の間は、Run を続けたまま記録を足し、見せている区間の次から効く', () => {
    const player = playerOf('idle-1');
    player.run();
    pass(player, 0.05);
    const [at, { shown }] = [player.record.position, player];
    player.adjust('throttle', 1, true);
    player.release();
    expect([player.motion, player.record.position, player.shown]).toEqual(['run', at + 1, shown]);
    pass(player, 0.3);
    expect(player.recordAt(at + 1).cause.type).toBe('control');
    expect(player.recordAt(at + 2).state.controls).toMatchObject({ throttle: 1 });
  });

  it('過去の記録で操作すると、後の記録は捨てられる', () => {
    const player = playerOf('idle-1');
    for (let i = 0; i < 5; i += 1) player.step();
    player.seek(2);
    player.control({ spark: false });
    expect([player.record.position, player.latest]).toEqual([3, 3]);
  });
});

describe('操作が重なったとき（5.5 の表）', () => {
  /** 記録を動かすこと。「進めている途中」の決まりは、どれも同じ */
  const MOVING: Readonly<Record<string, (player: Player) => void>> = {
    Run: (p) => p.run(),
    Step: (p) => p.step(),
    'Step Back': (p) => p.stepBack(),
    次の行程: (p) => p.nextStroke(),
    '10 サイクル': (p) => p.skip(10),
    履歴: (p) => p.seek(1),
    直前へ: (p) => p.goBefore('spark'),
    点火の切り替え: (p) => p.control({ spark: false }),
    つまみ: (p) => {
      p.adjust('load', 2, true);
      p.release();
    },
  };
  /** 点火を 1 回過ぎたところ。直前の図の動きは終わっている */
  const ready = (): Player => {
    const player = playerOf('idle-1');
    for (let i = 0; i < 30; i += 1) player.step();
    settle(player);
    return player;
  };
  const state = (player: Player) => ({ ...historyOf(player), motion: player.motion, shown: player.shown, halt: player.halt, draft: player.draft });

  it.each(Object.entries(MOVING))('図が追いつく途中の「%s」は、図を記録まで進めてから始める', (_, go) => {
    const [player, other] = [ready(), ready()];
    for (const each of [player, other]) each.step();
    pass(player, 0.1);
    settle(other);
    go(player);
    go(other);
    expect(state(player)).toEqual(state(other));
    for (const each of [player, other]) pass(each, 0.2);
    expect(state(player)).toEqual(state(other));
  });

  it.each(Object.entries(MOVING).filter(([name]) => !['Run', '点火の切り替え', 'つまみ'].includes(name)))('Run の途中の「%s」は、Run を終えてから行う', (_, go) => {
    const [player, other] = [ready(), ready()];
    player.run();
    pass(player, 0.5);
    while (other.latest < player.latest) other.step();
    settle(other);
    go(player);
    go(other);
    expect(state(player)).toEqual(state(other));
    expect(player.motion).not.toBe('run');
  });

  it.each(Object.entries(MOVING))('まとめて進めている途中の「%s」は、効かない', (_, go) => {
    const player = playerOf('idle-1');
    for (let i = 0; i < 30; i += 1) player.step();
    player.skip(10);
    player.advance(FRAME, atMost(20));
    const before = state(player);
    go(player);
    expect(state(player)).toEqual(before);
    settle(player);
    expect(player.latest).toBe(510);
  });

  it.each(Object.entries(MOVING))('「%s」の前に、つまみの値を記録にする', (_, go) => {
    const [player, other] = [ready(), ready()];
    player.adjust('throttle', 0.5, false);
    pass(player, 0.1);
    other.control({ throttle: 0.5 });
    go(player);
    go(other);
    expect(state(player)).toEqual(state(other));
  });

  it('過去の記録でつまみの値が残っているときに履歴を先へ動かすと、捨てられた記録へは移らず、いちばん新しい記録へ移る', () => {
    const player = ready();
    player.seek(5);
    player.adjust('throttle', 0.5, false);
    player.seek(20);
    expect([player.record.position, player.latest]).toEqual([6, 6]);
  });

  it.each(['still', 'follow', 'run', 'skip'] as const)('Reset は、%s のどこからでも初めに戻し、つまみの値を捨てる', (motion) => {
    const player = ready();
    if (motion === 'follow') player.step();
    if (motion === 'run') player.run();
    if (motion === 'skip') player.skip(10);
    else player.adjust('throttle', 0.5, false);
    player.advance(FRAME, atMost(5));
    expect(player.motion).toBe(motion);
    player.setSlowness(200);
    player.reset();
    expect([isSettled(player), player.isBusy, player.latest, player.draft, player.slowness]).toEqual([true, false, 0, null, 200]);
    pass(player, 1);
    expect(player.latest).toBe(0);
  });

  it('速さと「視差効果を減らす」は、記録も、つまみの待ち時間も、図の動きも変えない', () => {
    const player = ready();
    player.step();
    player.adjust('throttle', 0.5, false);
    pass(player, 0.1);
    const before = state(player);
    player.setSlowness(10);
    player.setAnimated(false);
    player.setAnimated(true);
    expect(state(player)).toEqual(before);
    pass(player, KEY_SECONDS - 0.1 - 0.01);
    expect(player.draft?.value).toBe(0.5);
    pass(player, 0.02);
    expect(player.record.state.controls).toMatchObject({ throttle: 0.5 });
  });

  it.each([[0.3, 1], [0.1, 3], [0.05, 6], [1 / 60, 18], [1 / 120, 36], [0.3 / 7, 7]])('%d 秒の描画 %d 回で、ちょうど 0.3 秒たてば、同じつまみをもう一度動かしても、前の値は記録になる（1D-02）', (frame, count) => {
    const player = playerOf('idle-1');
    player.adjust('load', 5, false);
    for (let i = 0; i < count; i += 1) player.advance(frame, always);
    expect([player.draft, player.record.state.controls.load]).toEqual([null, 5]);
    player.adjust('load', 6, false);
    pass(player, 0.4);
    expect([player.latest, player.record.state.controls.load]).toEqual([2, 6]);
    player.stepBack();
    expect(player.record.state.controls.load).toBe(5);
    // 0.3 秒に足りなければ、1 つの操作になる
    const early = playerOf('idle-1');
    early.adjust('load', 5, false);
    early.advance(KEY_SECONDS - 1e-6, always);
    early.adjust('load', 6, false);
    pass(early, 0.4);
    expect(early.latest).toBe(1);
  });

  it('つまみの待ち時間と、`Run` の区間が、丸めのぶんだけ前後して終わっても、つまみの値が先に記録になる（1D-02）', () => {
    for (const shift of [-1e-15, 0, 1e-15]) {
      const player = playerOf('idle-1');
      player.run();
      player.advance(1e-6, always);
      const { state: from } = player.recordAt(0);
      const whole = trace(player.engine, from)!.elapsed * 50;
      // 区間の終わる 0.3 秒前まで、または初めから。区間は 0.3 秒より短いので、待ち時間が区間 2 つ目以降の終わりと重なるまで進める
      const ends = [whole];
      for (let state = trace(player.engine, from)!.next; ends.at(-1)! < 1; ) {
        const next = trace(player.engine, state)!;
        ends.push(ends.at(-1)! + next.elapsed * 50);
        state = next.next;
      }
      const at = ends.findIndex((end) => end > 0.4);
      player.advance(ends[at]! - KEY_SECONDS - 1e-6 + shift, always);
      player.adjust('load', 5, false);
      player.advance(KEY_SECONDS, always);
      expect([player.record.cause.type, player.record.position], String(shift)).toEqual(['control', at + 2]);
    }
  });

  describe('区間の切れ目のすぐ後で、描画を何度切っても、過ぎた時間が同じなら、記録の列は同じ（1S-01）', () => {
    const NANO = 1e-9;
    /** 1/50 の `Run` で、初めからの区間を、1 つずつ見せ終える時刻（秒） */
    const ends: readonly number[] = (() => {
      const player = playerOf('idle-1');
      const times: number[] = [];
      for (let state = player.record.state; times.length < 12; ) {
        const next = trace(player.engine, state)!;
        times.push((times.at(-1) ?? 0) + next.elapsed * 50);
        state = next.next;
      }
      return times;
    })();
    /** 時刻 `cuts` で描画を切りながら、`until` 秒まで進める */
    const playTo = (player: Player, from: number, until: number, cuts: readonly number[]): void => {
      let at = from;
      for (const cut of [...cuts.filter((each) => each > from && each < until).sort((a, b) => a - b), until]) {
        player.advance(cut - at, always);
        at = cut;
      }
    };
    /** 切れ目のそれぞれの、すぐ後を狙った時刻と、ほかの時刻 */
    const cutsBy = (random: () => number): readonly number[] => [
      ...ends.flatMap((end) => [end + random() * 2 * NANO, end + random() * 2 * NANO]).filter(() => random() < 0.7),
      ...Array.from({ length: 6 }, () => random() * ends.at(-1)!),
    ];

    it('10 億分の 1 秒ずつ過ぎた時間も、足し合わせる', () => {
      const player = playerOf('idle-1');
      player.run();
      player.advance(0.4 * NANO, always);
      expect(player.latest).toBe(0); // まだ、何も見せていない
      for (let count = 0; count < 3; count += 1) player.advance(0.4 * NANO, always);
      expect(player.latest).toBe(1);
    });

    it.each([-1e-15, 0, 1e-15, 0.3 * NANO, 0.9 * NANO, 1.5 * NANO, 5 * NANO, 1e-7])('切れ目から %d 秒の操作', (late) => {
      const random = randomNumbers(21);
      for (let index = 1; index < ends.length - 1; index += 1) {
        for (let count = 0; count < 20; count += 1) {
          const player = playerOf('idle-1');
          player.run();
          playTo(player, 0, ends[index]! + late, cutsBy(random));
          player.control({ load: 5 });
          // 10^-9 秒までは、切れ目と同時とみなす
          expect(player.record.position, `${index}`).toBe(index + (late > NANO ? 3 : 2));
        }
      }
    });

    it.each([0, 0.5 * NANO, 1.5 * NANO])('つまみの待ち時間が、切れ目から %d 秒で終わるとき', (late) => {
      const random = randomNumbers(22);
      for (let index = 3; index < ends.length - 1; index += 1) {
        const [moved, due] = [ends[index]! + late - KEY_SECONDS, ends[index]! + late];
        const near = [due - 0.6 * NANO, due - 1.7 * NANO, due + 0.6 * NANO, due + 3 * NANO];
        const histories = Array.from({ length: 20 }, () => {
          const player = playerOf('idle-1');
          player.run();
          playTo(player, 0, moved, cutsBy(random));
          player.adjust('load', 5, false);
          const after = ends[index + 1]! + 0.7 * NANO;
          playTo(player, moved, after, [...cutsBy(random), ...near.filter(() => random() < 0.5)]);
          player.control({ throttle: 0.6 });
          return historyOf(player);
        });
        const [first] = histories;
        expect(first!.records.filter(({ cause }) => cause.type === 'control').length).toBe(2);
        for (const each of histories) expect(each).toEqual(first);
      }
    });

    it('図の動きを打ち切ったら、残りの時間は繰り越さない', () => {
      const player = playerOf('idle-1');
      player.run();
      player.advance(ends[0]! + 0.9 * NANO, always);
      player.step();
      player.advance(0.4 - 0.5 * NANO, always);
      expect(player.motion).toBe('follow');
      player.advance(2 * NANO, always);
      expect(isSettled(player)).toBe(true);
    });
  });

  it('描画の間隔をでたらめに変えても、同じ時刻に同じ操作をすれば、記録の列は同じ', () => {
    const script: readonly (readonly [seconds: number, go: (player: Player) => void])[] = [
      [0.37, (p) => p.run()],
      [1.11, (p) => p.adjust('throttle', 0.6, false)],
      [0.83, (p) => p.adjust('advance', 25, false)],
      [0.17, (p) => p.adjust('advance', 26, false)],
      [1.9, (p) => p.setSlowness(10)],
      [0.7, (p) => p.adjust('load', 8, true)],
      [0.4, (p) => p.release()],
      [0.9, (p) => p.pause()],
      [0.06, (p) => p.nextStroke()],
      [0.5, (p) => p.run()],
      [1.3, (p) => p.goBefore('spark')],
      [0.2, (p) => p.run()],
      [2.2, (p) => p.pause()],
    ];
    const play = (frame: () => number) => {
      const player = playerOf('kick-start-1');
      for (const [seconds, go] of script) {
        for (let left = seconds; left > 0; ) {
          const step = Math.min(frame(), left);
          player.advance(step, always);
          left -= step;
        }
        go(player);
      }
      settle(player);
      return historyOf(player);
    };
    const expected = play(() => 0.001);
    expect(expected.records.length).toBeGreaterThan(200);
    const random = randomNumbers(11);
    for (const frame of [() => 10, () => FRAME, () => 0.001 + 0.2 * random() ** 3, () => 0.001 + 0.05 * random()]) expect(play(frame)).toEqual(expected);
  });
});

describe('見せている瞬間（5.5）', () => {
  /** 途中なら、`position` の記録までの区間の、初めから `elapsed` 秒のところ。止まっていれば、いまの記録 */
  function check(player: Player): boolean {
    const { state, events, position, elapsed } = player.shown;
    if (elapsed === null) {
      const record = player.recordAt(position);
      expect([state === record.state, events === record.events]).toEqual([true, true]);
      return false;
    }
    const traced = trace(player.engine, player.recordAt(position - 1).state)!;
    expect(state).toEqual(stateAt(traced.points, elapsed, CYCLE));
    expect(events).toEqual(traced.events);
    return true;
  }

  it.each([
    ['Step', (player: Player) => player.step(), [31]],
    ['Step Back', (player: Player) => player.stepBack(), [30]],
    ['次の行程', (player: Player) => player.nextStroke(), [31, 32, 33, 34, 35, 36]],
    ['Run', (player: Player) => player.run(), [31, 32, 33]],
  ] as const)('%s の途中では、どの記録までの区間の、何秒のところかが分かる', (_, go, positions) => {
    const player = playerOf('idle-1');
    for (let count = 0; count < 30; count += 1) player.step();
    settle(player);
    expect([player.shown.position, player.shown.elapsed]).toEqual([30, null]);
    go(player);
    const seen = new Set<number>();
    for (let count = 0; count < 100 && seen.size <= positions.length && player.isBusy; count += 1) {
      if (check(player)) seen.add(player.shown.position);
      player.advance(FRAME, always);
    }
    expect([...seen].slice(0, positions.length)).toEqual(positions);
    player.pause();
    settle(player);
    expect([check(player), isSettled(player)]).toEqual([false, true]);
  });

  it('操作の記録を挟んでも、番号がずれない', () => {
    const player = playerOf('idle-1');
    player.step();
    for (const load of [1, 2]) player.control({ load });
    player.step();
    player.seek(0);
    player.nextStroke();
    const seen = new Set<number>();
    while (player.isBusy) {
      if (check(player)) seen.add(player.shown.position);
      player.advance(FRAME, always);
    }
    expect([...seen].slice(0, 3)).toEqual([1, 4, 5]);
    expect(isSettled(player)).toBe(true);
  });
});

describe('できごとの直前へ（UI-06）', () => {
  const stateBefore = (player: Player): State => player.recordAt(player.record.position + 1).state;

  it('止まった・逆転した・点火した区間の直前へ移り、続けて押すと、さらに前のものへ移る', () => {
    const player = playerOf('early-spark-1');
    while (player.halt === null) player.step();
    const all = recordsOf(player);
    for (const kind of landmarksOf(player.engine)) {
      player.seek(player.latest);
      const found: number[] = [];
      while (player.hasBefore(kind)) {
        player.goBefore(kind);
        expect(isSettled(player)).toBe(true);
        expect(player.recordAt(player.record.position + 1).events.some((event) => event.kind === kind)).toBe(true);
        found.push(player.record.position + 1);
      }
      expect([kind, found]).toEqual([kind, all.filter(({ events }) => events.some((event) => event.kind === kind)).map(({ position }) => position).reverse()]);
      expect(found.length).toBeGreaterThan(0);
      const { record } = player;
      player.goBefore(kind); // もう無ければ、何もしない
      expect(player.record).toBe(record);
    }
  });

  it('点火は、選んだ気筒のものを探す。逆転と停止は、どの気筒でも同じ（STP-11）', () => {
    const player = playerOf('four-1');
    for (let i = 0; i < 110; i += 1) player.step();
    const all = recordsOf(player);
    const firsts = player.engine.chambers.map((_, cylinder) => {
      player.seek(player.latest);
      const found: number[] = [];
      while (player.hasBefore('spark', cylinder)) {
        player.goBefore('spark', cylinder);
        found.push(player.record.position + 1);
      }
      expect(found).toEqual(all.filter(({ events }) => events.some((event) => event.kind === 'spark' && event.cylinder === cylinder)).map(({ position }) => position).reverse());
      expect(found.length).toBeGreaterThan(1);
      return found.at(-1);
    });
    expect(new Set(firsts).size).toBe(4);

    // はずみ車が軽く、点火の早すぎる 4 気筒
    const { engine } = build('idle-1', { ...settingsOf('idle-1'), layout: '4', inertia: 0.001, advance: 40 });
    const turned = createPlayer(engine);
    while (turned.halt === null) turned.step();
    for (const kind of ['stopped', 'reversed'] as const) {
      const found = turned.engine.chambers.map((_, cylinder) => {
        turned.seek(turned.latest);
        turned.goBefore(kind, cylinder);
        return turned.record.position;
      });
      expect([new Set(found).size, found[0]! < turned.latest]).toEqual([1, true]);
    }
  });

  it('いまの位置より後のできごとは、探さない', () => {
    const player = playerOf('idle-1');
    player.skip(10);
    settle(player);
    player.seek(100);
    player.goBefore('spark');
    expect([player.record.state.cycle, player.record.state.angle, stateBefore(player).angle]).toEqual([1, 345, 360]);
    player.seek(5);
    expect(player.hasBefore('spark')).toBe(false);
  });

  it('後の記録が捨てられたら、そのできごとも忘れ、作り直した記録から探す', () => {
    const player = playerOf('idle-1');
    player.skip(10);
    settle(player);
    expect(player.hasBefore('spark')).toBe(true);
    player.seek(30);
    player.control({ spark: false });
    player.skip(10);
    settle(player);
    player.goBefore('spark');
    expect(player.record.state.cycle).toBe(0);
    expect(player.hasBefore('spark')).toBe(false);
  });

  it('後の記録を捨ててから計算し直した記録の、できごとを見つける', () => {
    const player = playerOf('idle-1');
    player.skip(10);
    settle(player);
    expect(player.hasBefore('spark')).toBe(true);
    player.seek(62); // 1 サイクル目の 210°
    player.control({ advance: 40 });
    player.nextStroke();
    // 進角 40° なので、点火は 720° + 320°。315° からの区間に入る
    player.goBefore('spark');
    expect([player.record.state.cycle, player.record.state.angle]).toEqual([1, 315]);
  });

  it('Reset の後は、前の記録のできごとを残さない', () => {
    const player = playerOf('idle-1');
    player.skip(10);
    settle(player);
    expect(player.hasBefore('spark')).toBe(true);
    player.reset();
    player.control({ spark: false });
    for (let i = 0; i < 40; i += 1) player.step();
    expect(landmarksOf(player.engine).map((kind) => player.hasBefore(kind))).toEqual([false, false, false]);
    player.reset();
    for (let i = 0; i < 40; i += 1) player.step();
    player.goBefore('spark');
    expect([player.record.state.cycle, player.record.state.angle]).toEqual([0, 345]);
  });

  it('いちばん古い記録と、古い記録が捨てられた後は、直前の記録が残っているものだけ', () => {
    // 点火した区間の記録（25 番）が、いちばん古い記録になるまで進める
    const player = playerOf('idle-1', { limit: 10 });
    while (player.oldest < 23) player.step();
    expect([player.recordAt(24).events.map(({ kind }) => kind), player.hasBefore('spark')]).toEqual([['spark', 'top-dead-center'], true]);
    player.goBefore('spark');
    expect(player.record.position).toBe(23);
    player.seek(player.latest);
    player.step();
    expect([player.oldest, player.hasBefore('spark')]).toEqual([24, false]);
  });
});

describe('ノッキングと自然着火の直前へ（STP-13、7.5、2bB-09）', () => {
  /** 直前へ移り続けて、見つけた記録の番号。新しい順 */
  function foundOf(player: Player, kind: Landmark): number[] {
    player.seek(player.latest);
    const found: number[] = [];
    while (player.hasBefore(kind)) {
      player.goBefore(kind);
      found.push(player.record.position + 1);
    }
    return found;
  }
  const having = (player: Player, ...kinds: readonly string[]): number[] => recordsOf(player).filter(({ events }) => events.some((event) => kinds.includes(event.kind))).map(({ position }) => position).reverse();
  const advanced = (engine: Engine, count: number): Player => {
    const player = createPlayer(engine);
    for (let i = 0; i < count; i += 1) player.step();
    return player;
  };

  it('選べるもの: 公開済みの実験では 3 つのまま。ノッキング・水素・ベルトのずれの実験では 4 つ、軽油では、点火の代わりに自然着火', () => {
    for (const id of SAMPLE_IDS) {
      const expected = id === BELT ? ['stopped', 'reversed', 'spark', 'collision'] : id === 'knock-1' ? ['stopped', 'reversed', 'spark', 'knock'] : HYDROGEN.includes(id) ? ['stopped', 'reversed', 'spark', 'backfire'] : id.startsWith('diesel') ? ['stopped', 'reversed', 'ignition'] : ['stopped', 'reversed', 'spark'];
      expect([id, landmarksOf(sampleEngine(id))]).toEqual([id, expected]);
    }
  });

  it('ノッキングした区間の直前へ移り、続けて押すと、さらに前へ移る。点火とは、取り違えない', () => {
    const player = advanced(engineOf(knocking()), 130);
    expect(foundOf(player, 'knock')).toEqual([122, 74, 26]);
    expect(foundOf(player, 'spark')).toEqual(having(player, 'spark'));
    player.goBefore('knock');
    expect(player.record.position).toBe(foundOf(player, 'spark').at(-1)! - 1);
  });

  it('火花より前の自然着火も「ノッキング」で探す。1 つ進めると、実際の名前の解説になる', () => {
    const player = advanced(engineOf(knocking((json) => {
      json.octane = 80;
      json.cylinders[0].compressionRatio = 25;
      json.start.spark = false;
    })), 60);
    const found = foundOf(player, 'knock');
    expect(found).toEqual(having(player, 'ignition', 'knock'));
    expect(found.at(-1)).toBe(25);
    player.step();
    expect(player.record.events.map(({ kind }) => kind)).toContain('ignition');
  });

  it('軽油では、火が付いた区間を探す。付かなければ、押せない', () => {
    expect(foundOf(advanced(engineOf(diesel()), 100), 'ignition')).toEqual([72, 24]);
    expect(foundOf(advanced(engineOf(coldDiesel()), 100), 'ignition')).toEqual([]);
  });

  it('水素: 吸気中に火が付いた区間を探す。ガスが戻らなかったものも探し、続きの区間は探さない（STP-14）', () => {
    const player = advanced(engineOf(backfire()), 60);
    const found = foundOf(player, 'backfire');
    expect(found).toEqual(having(player, 'intake-ignition'));
    // 9 と 14 は、戻ったガスが 0.1 mg に届かない。10〜12 は、続きの火で戻った区間
    expect(found.filter((position) => position < 48)).toEqual([14, 9, 6, 3]);
    player.goBefore('backfire');
    expect(player.hasBefore('backfire')).toBe(false);
    player.step();
    expect([player.record.position, player.record.events.map(({ kind }) => kind)]).toEqual([3, ['intake-ignition']]);
    for (const engine of [engineOf(hydrogen()), engineOf(backfire((json) => { json.supply = 'direct'; }))]) expect(foundOf(advanced(engine, 100), 'backfire')).toEqual([]);
  });

  it('後の記録が捨てられたら忘れ、作り直した記録から探す。Reset の後も、残さない', () => {
    const player = advanced(engineOf(knocking()), 80);
    expect(foundOf(player, 'knock')).toEqual([74, 26]);
    player.seek(60);
    player.control({ spark: false });
    for (let i = 0; i < 60; i += 1) player.step();
    expect([foundOf(player, 'knock'), foundOf(player, 'spark')]).toEqual([[26], [24]]);
    player.reset();
    expect(player.hasBefore('knock')).toBe(false);
    for (let i = 0; i < 30; i += 1) player.step();
    expect(foundOf(player, 'knock')).toEqual([26]);
  });
});
