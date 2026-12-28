import { describe, expect, it } from 'vitest';
import { type Engine, inspect, trace } from '../src/engine';
import { build, type Settings, settingsOf } from '../src/share/experiment';
import { type Contact, createComparer, type Outcome } from '../src/ui/model/compare';
import { createPlayer, type Player, type PlayerOptions } from '../src/ui/model/player';
import { backingIn, barely, BELT, belted, engineOf, hittingAtZero, overlapped, SAMPLE_IDS } from './helpers';

// 「前と後」に出す、弁とピストンの結果と、「直前へ」の衝突（docs/architecture.md 9.2・9.5、STP-15・UI-06・UI-08）。

const engineWith = (changes: Partial<Settings> = {}): Engine => build(BELT, { ...settingsOf(BELT), ...changes }).engine;
/** 前と後の結果。組み立てた値は、ここでは見ない */
const outcomeOf = (player: Player): Outcome => createComparer(player, settingsOf(BELT)).outcome;
function playerAt(engine: Engine, count: number, options: PlayerOptions = {}): Player {
  const player = createPlayer(engine, options);
  for (let i = 0; i < count; i += 1) player.step();
  return player;
}
/** 当たるまで進める */
function crash(engine: Engine, options: PlayerOptions = {}): Player {
  const player = createPlayer(engine, options);
  for (let i = 0; i < 2000; i += 1) {
    player.step();
    if (player.halt !== null) break;
    if (inspect(engine, player.record.state).valves!.collision !== null) return player;
  }
  throw new Error('当たらない');
}
const stateBefore = ({ record, recordAt }: Player) => recordAt(record.position - 1).state;

describe('弁とピストン（9.5 の「前と後」の表）', () => {
  it('当たっていれば、当たったところ。足りなければ「まだ求められない」。720° あれば、いちばん狭いすき間', () => {
    expect([0, 1, 10].map((count) => outcomeOf(playerAt(engineWith(), count)).contact)).toEqual([{ kind: 'unknown' }, { kind: 'unknown' }, { kind: 'unknown' }]);
    expect(outcomeOf(playerAt(engineWith(), 11)).contact).toEqual({ kind: 'hit', valves: ['exhaust'], angle: 704.980649, stroke: 'exhaust', cycle: 0, isBackward: false });
    const late = playerAt(engineWith({ slip: 4 }), 47);
    expect(outcomeOf(late).contact).toEqual({ kind: 'unknown' });
    late.step();
    const { contact } = outcomeOf(late);
    expect(contact).toEqual({ kind: 'apart', valves: ['exhaust'], clearance: expect.closeTo(0.73e-3, 5) });
    // 直近の 720° の、すべての区間の中で、いちばん狭いところ
    const gaps = Array.from({ length: 48 }, (_, i) => trace(late.engine, late.recordAt(late.record.position - 48 + i).state)!.narrowest!.clearance);
    expect(contact?.kind === 'apart' && contact.clearance).toBe(Math.min(...gaps));
  });

  it('衝突は、状態から求める。後で操作しても、直前の記録が無くても、履歴の上限で捨てられても、逆転で当たっても、同じことを書く', () => {
    for (const engine of [engineWith(), engineWith({ slip: -5 }), engineOf(backingIn()), engineOf(hittingAtZero()), engineOf(overlapped(1, 15)), engineOf(overlapped(-1, 6.725317815201886))]) {
      const player = crash(engine);
      const { state } = player.record;
      const { contact } = outcomeOf(player);
      const { collision } = inspect(engine, state).valves!;
      expect(contact).toEqual({ kind: 'hit', ...collision });
      const same = (other: Player): void => expect(outcomeOf(other).contact).toEqual(contact);
      same(createPlayer(engine, { opening: { state, before: stateBefore(player) } }));
      same(createPlayer(engine, { opening: { state } }));
      same(crash(engine, { limit: 1 }));
      player.control({ load: 3 });
      same(player);
      same(createPlayer(engine, { opening: { state: player.record.state, before: state } }));
      same(createPlayer(engine, { opening: { state: player.record.state } }));
      // 過去を見ていても、いちばん新しい記録の値（5.11）
      player.seek(0);
      same(player);
    }
  });

  it('逆転で当たったら、逆向き。0° で当たっても、1 サイクル目の排気行程', () => {
    expect(outcomeOf(crash(engineOf(backingIn()))).contact).toMatchObject({ kind: 'hit', isBackward: true });
    expect(outcomeOf(crash(engineOf(hittingAtZero()))).contact).toMatchObject({ kind: 'hit', angle: 720, stroke: 'exhaust', cycle: 0, isBackward: false } satisfies Partial<Contact>);
  });

  it('ほかの実験では null（SHR-05）', () => {
    for (const id of SAMPLE_IDS) {
      const player = createPlayer(build(id).engine);
      player.step();
      expect([id, createComparer(player, settingsOf(id)).outcome.contact === null]).toEqual([id, id !== BELT]);
    }
  });
});

describe('速さが 0 になったところ（9.2・9.5、付録 G.6）', () => {
  it('当たるのと同時に 0 になったら、「逆転」とも「停止」ともせず、着いた行程と角度を書く', () => {
    const player = crash(barely((rpm) => belted(5, (json) => (json.start.rpm = rpm))).engine);
    expect(player.record.state.omega).toBe(0);
    expect(player.firstZero).toBe(player.record.position);
    expect(outcomeOf(player).zero).toEqual({ kind: 'collided', cycle: 0, stroke: 'exhaust', angle: 704.980649, isBackward: false, ignition: null });
    const atZero = crash(barely((rpm) => hittingAtZero((json) => (json.start.rpm = rpm))).engine);
    expect(outcomeOf(atZero).zero).toEqual({ kind: 'collided', cycle: 0, stroke: 'exhaust', angle: 720, isBackward: false, ignition: null });
    // 後で操作しても、変わらない
    player.control({ load: 3 });
    expect(outcomeOf(player).zero).toMatchObject({ kind: 'collided', angle: 704.980649 });
  });

  it('速さが残ったまま当たったら、0 にはなっていない', () => {
    const player = crash(engineWith());
    expect([player.firstZero, outcomeOf(player).zero]).toEqual([null, null]);
  });

  it('逆転してから当たったら、初めに 0 になったのは逆転', () => {
    const player = crash(engineOf(backingIn()));
    expect(outcomeOf(player).zero).toMatchObject({ kind: 'reversed' });
    expect(player.firstZero).toBeLessThan(player.record.position);
  });
});

describe('「直前へ」の衝突（STP-15・UI-06）', () => {
  it('当たる区間の直前へ移り、そこから進めば、ビットまで同じところで当たる', () => {
    for (const engine of [engineWith(), engineOf(backingIn()), engineOf(hittingAtZero())]) {
      const player = createPlayer(engine);
      expect(player.hasBefore('collision')).toBe(false);
      while (inspect(engine, player.record.state).valves!.collision === null) {
        expect(player.hasBefore('collision')).toBe(false);
        player.step();
      }
      const { record } = player;
      player.control({ load: 3 });
      player.control({ load: 4 });
      player.goBefore('collision');
      expect(player.record.position).toBe(record.position - 1);
      expect(inspect(engine, player.record.state).valves!.collision).toBeNull();
      expect(player.hasBefore('collision')).toBe(false);
      player.step();
      expect(player.record).toBe(record);
      expect(player.hasBefore('collision')).toBe(true);
    }
  });

  it('戻って操作を変え、当たらずに進んだら、探さない。始めからやり直しても同じ', () => {
    const player = crash(engineWith());
    player.goBefore('collision');
    player.control({ load: 3 });
    expect(player.hasBefore('collision')).toBe(false);
    player.step();
    expect(player.hasBefore('collision')).toBe(true);
    player.reset();
    expect(player.hasBefore('collision')).toBe(false);
  });

  it('直前の記録が残っている区間だけを探す（履歴の上限、直前の記録の無い状態から）', () => {
    const engine = engineWith();
    const { state } = crash(engine).record;
    const before = stateBefore(crash(engine));
    expect(createPlayer(engine, { opening: { state } }).hasBefore('collision')).toBe(false);
    const linked = createPlayer(engine, { opening: { state, before } });
    expect(linked.hasBefore('collision')).toBe(true);
    linked.goBefore('collision');
    expect(linked.record.state).toEqual(before);

    const short = crash(engine, { limit: 3 });
    expect(short.hasBefore('collision')).toBe(true);
    for (let load = 1; short.oldest < 11; load += 1) short.control({ load });
    expect(short.hasBefore('collision')).toBe(false);
  });
});

describe('当たっている状態を開いたとき（9.5）', () => {
  it('初めから「当たっていて進めない」。記録を動かせば消え、`Reset` でも消える。当たっていなければ null', () => {
    const engine = engineWith();
    const hit = crash(engine);
    const { state } = hit.record;
    const before = stateBefore(hit);
    const player = createPlayer(engine, { opening: { state, before } });
    expect([player.halt, createPlayer(engine, { opening: { state } }).halt, createPlayer(engine, { opening: { state: before } }).halt, createPlayer(engine).halt]).toEqual(['collided', 'collided', null, null]);
    player.stepBack();
    expect(player.halt).toBeNull();
    player.step();
    expect(player.halt).toBeNull();
    const other = createPlayer(engine, { opening: { state, before } });
    other.reset();
    expect([other.halt, other.record.state.angle]).toEqual([null, 540]);
  });
});
