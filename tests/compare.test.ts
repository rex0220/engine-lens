import { describe, expect, it } from 'vitest';
import { initialState, inspect, shake, type State, strokeAt, withControls } from '../src/engine';
import { type SampleId } from '../src/samples';
import { sampleEngine, type Settings, settingsOf } from '../src/share/experiment';
import { type Comparer, createComparer, differencesBetween, type Outcome } from '../src/ui/model/compare';
import { createPlayer, type Player, type PlayerOptions } from '../src/ui/model/player';
import { averageOf, createRecent, lastCycleOf } from '../src/ui/model/recent';
import { move, SAMPLE_IDS, totalAngle } from './helpers';

const always = (): boolean => true;
function settle(player: Player): void {
  while (player.isBusy) player.advance(1, always);
}
/** 再生ごとの、組み立てた値（AD-29） */
const built = new WeakMap<Player, Settings>();
function playerOf(id: SampleId, options?: PlayerOptions): Player {
  const player = createPlayer(sampleEngine(id), options);
  built.set(player, settingsOf(id));
  return player;
}
const comparerOf = (player: Player): Comparer => createComparer(player, built.get(player)!);
function skipped(id: SampleId, cycles: number, options?: PlayerOptions): Player {
  const player = playerOf(id, options);
  player.skip(cycles);
  settle(player);
  return player;
}
/** 止まるまで進める */
function untilHalt(player: Player): Player {
  for (let count = 0; player.halt === null; count += 1) {
    if (count > 5000) throw new Error('止まりません');
    player.step();
  }
  settle(player);
  return player;
}
const outcomeOf = (player: Player): Outcome => comparerOf(player).outcome;

describe('直近の 720° ぶん（1A-07）', () => {
  it('平均の回転数は、進んだ角度の大きさ ÷ かかった時間。軽いはずみ車が止まるまでなら 447° と 267 rpm', () => {
    const player = untilHalt(playerOf('light-flywheel-1'));
    const { near, far } = createRecent(player).at(player.latest);
    expect(far).toEqual([]);
    const { degrees, rpm } = averageOf(near);
    expect([Math.round(degrees), Math.round(rpm!)]).toEqual([447, 267]);
    const [first, last] = [player.recordAt(0).state, player.record.state];
    expect(rpm!).toBeCloseTo(degrees / 6 / (last.time - first.time), 6);
    expect(averageOf([])).toEqual({ degrees: 0, rpm: null });
  });

  it('続いた区間の終わりから、720° に初めて届くところまでを取る。途中の区間で終わっても同じ', () => {
    const player = skipped('kick-start-1', 5);
    const recent = createRecent(player);
    const whole = recent.at(player.latest);
    const sections = [...whole.far, ...whole.near];
    expect(lastCycleOf(sections)).toEqual(whole.near);
    expect(lastCycleOf(sections.slice(0, -1))).toEqual(createRecent(player).at(player.latest - 1).near);
    expect(lastCycleOf(sections.slice(0, 7))).toEqual(sections.slice(0, 7));
    expect(lastCycleOf([])).toEqual([]);
  });
});

describe('動かした結果（UI-08、5.11）', () => {
  it.each(SAMPLE_IDS)('%s: 履歴のいちばん新しい記録の値。過去を見ていても同じ', (id) => {
    const player = skipped(id, 3);
    if (player.record.state.omega === 0) untilHalt(player);
    const outcome = outcomeOf(player);
    // 直近の 720° を、記録から別に数える
    let first = player.latest;
    for (let sum = 0; first > 0 && sum < 720; first -= 1) sum += Math.abs(totalAngle(player.recordAt(first).state) - totalAngle(player.recordAt(first - 1).state));
    const states = Array.from({ length: player.latest - first + 1 }, (_, i) => player.recordAt(first + i).state);
    const seconds = states.at(-1)!.time - states[0]!.time;
    expect(outcome.average.rpm! / (outcome.average.degrees / 6 / seconds)).toBeCloseTo(1, 9);
    // 途中の値も見るので、記録の角度だけの最大より小さくはならない
    expect(outcome.highestPressure!).toBeGreaterThanOrEqual(Math.max(...states.map((state) => inspect(player.engine, state).pressure)));
    expect(outcome.strongestShake!).toBeGreaterThanOrEqual(Math.max(...states.map((state) => shake(player.engine, state)).map(({ vertical, horizontal }) => Math.hypot(vertical, horizontal))));
    const { near } = createRecent(player).at(player.latest);
    expect([outcome.highestPressure, outcome.strongestShake]).toEqual([Math.max(...near.map((each) => each.highestPressure)), Math.max(...near.map((each) => each.strongestShake))]);
    expect(outcome.controls).toBe(player.recordAt(player.latest).state.controls);
    player.seek(2);
    expect(outcomeOf(player)).toEqual(outcome);
  });

  it('何サイクル目の値かは、最後の区間のサイクル。0° に着いた記録でも、終わったばかりのサイクルになる', () => {
    expect([skipped('idle-1', 3), skipped('kick-start-1', 3)].map((player) => [outcomeOf(player).cycle, player.record.state.cycle, player.record.state.angle])).toEqual([[2, 3, 0], [3, 3, 180]]);
  });

  it('まだ進めていなければ、求められない。操作しただけでも同じ', () => {
    const player = playerOf('idle-1');
    const nothing = { zero: null, isCut: false, cycle: 0, average: { degrees: 0, rpm: null }, highestPressure: null, strongestShake: null };
    expect(outcomeOf(player)).toMatchObject({ ...nothing, isControlled: false });
    player.control({ load: 3 });
    expect(outcomeOf(player)).toMatchObject({ ...nothing, isControlled: true, controls: { load: 3 }, settings: { load: 0 } });
    player.reset();
    expect(outcomeOf(player).isControlled).toBe(false);
  });

  it('速さが 0 になったところは、いちばん初めのもの。点火の前か後かは、正転の圧縮だけに付ける', () => {
    const light = untilHalt(playerOf('light-flywheel-1'));
    const zero = outcomeOf(light).zero!;
    expect({ ...zero, angle: zero.angle.toFixed(1) }).toEqual({ kind: 'reversed', cycle: 0, stroke: 'compression', angle: '327.8', isBackward: false, ignition: 'before' });
    expect(light.recordAt(light.latest).state.omega).toBe(0); // 後にも、速さが 0 になったところがある
    expect(light.latest).toBeGreaterThan(light.firstZero!);
    expect(outcomeOf(skipped('early-spark-1', 3)).zero).toMatchObject({ kind: 'reversed', stroke: 'compression', ignition: 'after' });

    const off = playerOf('light-flywheel-1');
    off.control({ spark: false });
    expect(outcomeOf(untilHalt(off)).zero).toMatchObject({ stroke: 'compression', ignition: 'off' });

    // 大きな負荷なら、吸気の途中で止まる
    const loaded = playerOf('idle-1');
    loaded.step();
    loaded.control({ load: 1000 });
    const { zero: stop } = outcomeOf(untilHalt(loaded));
    expect([stop!.kind, stop!.stroke, stop!.stroke === strokeAt(stop!.angle), stop!.ignition]).toEqual(['stopped', 'intake', true, null]);
  });

  it('逆向きに回っていて速さが 0 になれば、逆向きと分かる', () => {
    const player = playerOf('early-spark-1', { limit: 60 });
    // 初めの逆転が捨てられた後に、もう一度速さが 0 になるまで
    while (player.oldest < 20 || player.firstZero === null) player.step();
    settle(player);
    const { zero, isCut } = outcomeOf(player);
    expect(isCut).toBe(true);
    expect([zero!.isBackward, zero!.ignition]).toEqual([true, null]);
    expect(zero!.cycle).toBeLessThan(0);
    // 圧縮行程の角度で、正転に戻るときも、点火のことは書かない
    const light = playerOf('light-flywheel-1', { limit: 5 });
    while (light.oldest < 23 || light.firstZero === null) light.step();
    settle(light);
    expect(outcomeOf(light).zero).toMatchObject({ kind: 'reversed', stroke: 'compression', isBackward: true, ignition: null });
  });

  it('古い記録が捨てられていれば、残っている記録だけから答える', () => {
    const player = skipped('early-spark-1', 3);
    expect([outcomeOf(player).zero === null, outcomeOf(player).isCut]).toEqual([false, false]);
    const cut = playerOf('early-spark-1', { limit: 60 });
    for (let count = 0; count < 100; count += 1) cut.step();
    settle(cut);
    expect([outcomeOf(cut).zero, outcomeOf(cut).isCut]).toEqual([null, true]);
  });

  it('途中で操作を変えたかは、操作の記録が捨てられた後も分かる。戻して別に進めれば、消える', () => {
    const player = playerOf('idle-1', { limit: 20 });
    player.step();
    player.control({ load: 1 });
    // 元に戻してから捨てられると、残った記録の操作の値は、定義の初めの値と同じになる（1C-03）
    player.control({ load: 0 });
    for (let count = 0; count < 40; count += 1) player.step();
    expect(player.oldest).toBeGreaterThan(3);
    expect(player.recordAt(player.oldest).state.controls).toEqual(playerOf('idle-1').record.state.controls);
    expect(outcomeOf(player)).toMatchObject({ isControlled: true, isCut: true, controls: { load: 0 } });
    player.reset();
    expect(outcomeOf(player).isControlled).toBe(false);

    const again = playerOf('idle-1');
    again.step();
    again.control({ load: 1 });
    expect([again.firstControl, outcomeOf(again).isControlled]).toEqual([2, true]);
    again.control({ load: 0 });
    expect(outcomeOf(again).isControlled).toBe(true);
    // 前の操作より後で操作しても、初めの操作は残る。前へ戻って操作すれば、その番号に替わる
    again.step();
    again.control({ load: 2 });
    expect(again.firstControl).toBe(2);
    again.seek(0);
    again.control({ load: 3 });
    expect([again.firstControl, again.latest]).toEqual([1, 1]);
    again.reset();
    expect([again.firstControl, outcomeOf(again).isControlled]).toEqual([null, false]);
  });

  it('共有 URL で途中から始めたら、始めからの記録がそろっていないと分かる。Reset すると、そろう（SHR-04）', () => {
    const player = playerOf('idle-1');
    player.step();
    const { state: before } = player.record;
    player.step();
    const from = (state: State, last?: State): Player => playerOf('idle-1', { opening: { state, before: last } });
    const other = from(player.record.state, before);
    expect(outcomeOf(other)).toMatchObject({ isOpened: true, isCut: true, isControlled: false, zero: null });
    other.control({ load: 3 });
    expect([other.firstControl, outcomeOf(other).isControlled]).toEqual([2, true]);
    other.reset();
    expect(outcomeOf(other)).toMatchObject({ isOpened: false, isCut: false, isControlled: false });
    // 直前の記録が「始まり」なら、すべてそろっている
    expect(outcomeOf(from(before, initialState(other.engine)))).toMatchObject({ isOpened: false, isCut: false });
    expect(outcomeOf(from(initialState(other.engine)))).toMatchObject({ isOpened: false, isCut: false });
  });

  it('途中から始めた記録の操作の値が、初めの値と違えば、もう操作を変えている（SHR-04）', () => {
    const start = initialState(sampleEngine('idle-1'));
    const from = (state: State, before?: State): number | null => playerOf('idle-1', { opening: { state, before } }).firstControl;
    for (const changes of [{ throttle: 0.5 }, { load: 3 }, { advance: 0 }, { spark: false }]) {
      const changed = withControls(start, changes);
      expect([from(changed), from(changed, start), from(withControls(changed, { load: 7 }), changed), from(start, changed)]).toEqual([0, 1, 0, 0]);
    }
    expect([from(start), from(move(sampleEngine('idle-1'), start).next, start)]).toEqual([null, null]);
    // それより前へ戻って操作しても、初めから変えてあったことは変わらない
    const player = playerOf('idle-1', { opening: { state: withControls(start, { load: 3 }) } });
    player.control({ load: 0 });
    expect([player.firstControl, outcomeOf(player).isControlled]).toEqual([0, true]);
    player.reset();
    expect(player.firstControl).toBeNull();
  });

  it('`Run` の間は、図が見せ終えた記録まで。逆転を、図より先に知らせない', () => {
    const player = playerOf('light-flywheel-1');
    const comparer = comparerOf(player);
    player.run();
    let isEarly = false;
    for (let count = 0; player.isBusy; count += 1) {
      if (count > 5000) throw new Error('終わりません');
      player.advance(1 / 60, always);
      const { outcome } = comparer;
      if (player.firstZero !== null && player.motion === 'run' && player.shown.elapsed !== null && player.firstZero === player.shown.position) {
        isEarly = true;
        expect(outcome.zero).toBeNull();
      }
      if (player.firstZero !== null && player.finished >= player.firstZero) expect(outcome.zero).not.toBeNull();
    }
    expect(isEarly).toBe(true);
    // `Step` では、図が追いつく前に、着いた先を答える（解説と同じ）
    const step = playerOf('light-flywheel-1');
    while (step.firstZero === null) step.step();
    expect([step.shown.elapsed === null, comparerOf(step).outcome.zero === null]).toEqual([false, false]);
    // `Run` を止めた後の `Step` でも同じ
    const paused = playerOf('light-flywheel-1');
    while (paused.record.state.angle < 300) paused.step();
    paused.run();
    paused.advance(1 / 60, always);
    paused.pause();
    settle(paused);
    while (paused.firstZero === null) paused.step();
    expect([paused.shown.elapsed === null, comparerOf(paused).outcome.zero === null]).toEqual([false, false]);
  });

  it('`Run` の間に操作しても、見せている途中の区間と、その後の操作は、まだ入れない', () => {
    const player = playerOf('light-flywheel-1');
    while (player.record.state.angle < 315) player.step();
    player.run();
    player.advance(0.05, always);
    player.control({ load: 2 });
    expect([player.motion, player.firstZero !== null, player.record.cause.type]).toEqual(['run', true, 'control']);
    expect(outcomeOf(player)).toMatchObject({ zero: null, isControlled: false, controls: { load: 0 } });
    player.pause();
    settle(player);
    expect(outcomeOf(player)).toMatchObject({ zero: { kind: 'reversed' }, isControlled: true, controls: { load: 2 } });
  });

  it('過去の記録から `Run` している間も、いちばん新しい記録の値', () => {
    const player = skipped('idle-1', 2);
    const { cycle, average } = outcomeOf(player);
    player.seek(3);
    player.run();
    player.advance(0.3, always);
    expect(player.shown.position).toBeLessThan(player.latest);
    expect(outcomeOf(player)).toMatchObject({ cycle, average });
  });

  it('逆転までを初めから `Run` で見直しても、もう見せた逆転は、一度も消えない（1D-03）', () => {
    const player = skipped('light-flywheel-1', 10);
    const { latest } = player;
    const comparer = comparerOf(player);
    const { zero, average } = comparer.outcome;
    expect(zero).not.toBeNull();
    player.seek(0);
    player.run();
    let isLast = false;
    for (let count = 0; player.motion === 'run' && player.latest === latest; count += 1) {
      if (count > 5000) throw new Error('終わりません');
      expect(comparer.outcome).toMatchObject({ zero, average });
      isLast ||= player.record.position === latest && player.shown.elapsed !== null; // 逆転する区間を見直している
      player.advance(1 / 60, always);
    }
    expect(isLast).toBe(true);
    // その先は、計算したばかりなので、見せ終えるまで入れない
    expect([player.latest, player.seen]).toEqual([latest + 1, latest]);
  });

  it('`Run` の途中で「視差効果を減らす」を入れて切っても、もう見せた逆転は消えない。次の区間からは、また図を待つ（1S-02）', () => {
    const player = playerOf('early-spark-1');
    const zero = untilHalt(playerOf('early-spark-1')).firstZero!;
    while (player.record.position < zero - 1) player.step();
    settle(player);
    const comparer = comparerOf(player);
    player.run();
    player.advance(0.001, always);
    expect([player.seen, comparer.outcome.zero]).toEqual([zero - 1, null]);
    player.setAnimated(false);
    const { outcome } = comparer;
    expect([player.seen, outcome.zero?.kind]).toEqual([zero, 'reversed']);
    player.setAnimated(true);
    expect([player.shown.elapsed, player.finished]).toEqual([expect.any(Number), zero - 1]); // 図は、区間の途中に戻る
    expect([player.seen, comparer.outcome]).toEqual([zero, outcome]);
    while (player.shown.position === zero) {
      expect(player.seen).toBe(zero);
      player.advance(1 / 60, always);
    }
    expect([player.record.position, player.seen]).toEqual([zero + 1, zero]);
    player.pause(); // `Run` が終われば、解説と同じく、すぐいちばん新しい記録の値にする
    expect([player.motion, player.finished, player.seen]).toEqual(['follow', zero, zero + 1]);
  });

  it('点火の角度を過ぎてから進角を変えた逆転は、点火の前と分ける（1C-06）', () => {
    const player = playerOf('light-flywheel-1');
    while (player.record.state.angle < 315) player.step();
    player.control({ advance: 60 });
    player.step();
    settle(player);
    expect(outcomeOf(player).zero).toMatchObject({ kind: 'reversed', ignition: 'missed' });
  });
});

describe('前と後の、違う値（1B-07）', () => {
  it('組み替えの値、操作の初めの値、終わりの操作の値を分ける', () => {
    const one = outcomeOf(playerOf('idle-1'));
    expect(differencesBetween(one, one)).toEqual([]);
    const player = playerOf('kick-start-1');
    player.control({ load: 4, throttle: 0.124 });
    expect(differencesBetween(one, outcomeOf(player)).map(({ kind, key }) => `${kind} ${key}`)).toEqual(['setting from', 'setting rpm', 'start throttle', 'end load']);
  });
});

describe('組み替える前の片付け（5.5）', () => {
  it('動いている図を打ち切り、つまみの値を記録にする。まとめて進めている間は、何もしない', () => {
    const player = playerOf('idle-1');
    player.run();
    player.advance(0.05, always);
    player.adjust('load', 5, true);
    expect(player.finish()).toBe(true);
    expect([player.motion, player.draft, player.record.cause.type, player.record.state.controls.load, player.shown.state === player.record.state]).toEqual(['still', null, 'control', 5, true]);
    player.skip(10);
    expect([player.finish(), player.motion]).toEqual([false, 'skip']);
  });
});
