import { describe, expect, it } from 'vitest';
import { type Engine, initialState, trace } from '../src/engine';
import { delayOf, happenedIn, type IgnitionPhase, marksIn, phaseOf, waitsIn } from '../src/explain';
import { decodeShare, encodeShare } from '../src/share';
import { sampleEngine, settingsOf } from '../src/share/experiment';
import { FIRST_LOOK } from '../src/share/look';
import { createPlayer, type Player } from '../src/ui/model/player';
import { createRecent } from '../src/ui/model/recent';
import { coldDiesel, diesel, engineOf, type Json, knocking, sample, SHARED_IDS, UNSHARED, withState } from './helpers';
import { problem, start } from './shared';

// 自然着火の実験（7.4）と、図に出すものの読み取り（7.5、UI-17）。画面は tests/ui/ignition.test.tsx。

const playerAt = (engine: Engine, steps: number): Player => {
  const player = createPlayer(engine);
  for (let i = 0; i < steps; i += 1) player.step();
  return player;
};
type Ignited = Parameters<typeof delayOf>[2];
const ignited = (angle: number, waited: Ignited['waited']): Ignited => ({ kind: 'ignition', angle, cylinder: 0, waited });

describe('自然着火を見る 3 つの実験（DEF-12・DEF-13、設計書 7.4）', () => {
  it('JSON の値は、結末を確かめた値と同じ（TST-07）', () => {
    const nameless = (json: Json): Json => ({ ...json, name: '' });
    for (const [id, json] of [['knock-1', knocking()], ['diesel-idle-1', diesel()], ['diesel-cold-1', coldDiesel()]] as const) expect(nameless(sample(id)), id).toEqual(nameless(json));
  });

  it('共有 URL は、まだ作らず、開きもしない。公開済みの実験は、これまでどおり（SHR-01、7.10）', () => {
    for (const id of UNSHARED) {
      const engine = sampleEngine(id);
      expect([id, encodeShare({ sample: id, settings: settingsOf(id), engine, opening: { state: initialState(engine) }, look: FIRST_LOOK }), decodeShare(start(id))]).toEqual([id, null, { ok: false, problem: 'unknown-sample' }]);
    }
    for (const id of SHARED_IDS) {
      expect([id, problem(start(id))]).toEqual([id, 'ok']);
      // その実験に無い値は、書き方の違うものとして断る
      for (const item of ['octane:90', 'octane:100', 'wall:27', 'amount:0.3', 'injection:0']) expect(problem(`${start(id)}&set=${item}`), `${id} ${item}`).toBe('unreadable');
    }
  });
});

describe('いまのようすと、区間で起きたこと（UI-17）', () => {
  it('着火待ちは、噴いてから付くまで。付いた後は、次に 180° を通るまで続く。計算しない実験では、いつも無い', () => {
    const engine = engineOf(diesel());
    const player = createPlayer(engine);
    const seen: string[] = [];
    for (let i = 0; i < 62; i += 1) {
      const from = player.record.state;
      for (const { state } of trace(engine, from)!.points) {
        const phase = String(phaseOf(state.chambers[0]));
        if (seen.at(-1) !== phase) seen.push(phase);
      }
      player.step();
    }
    expect(seen).toEqual(['null', 'waiting', 'lit', 'null']);
    const usual = playerAt(sampleEngine('idle-1'), 26);
    expect(phaseOf(usual.record.state.chambers[0])).toBeNull();
    expect(happenedIn(usual.record, 0)).toEqual({ spark: false, injection: false, ignition: null, knock: null });
  });

  it('同じ区間で噴いて付いたとき、途中では、もう起きたことだけを出す（2bB-04）', () => {
    const player = playerAt(engineOf(diesel()), 24);
    const { events } = player.record;
    const from = player.recordAt(23).state;
    const seen = trace(player.engine, from)!.points.map(({ state }) => {
      const { injection, ignition } = happenedIn({ state, events }, 0);
      return `${injection ? '噴射' : '-'} ${ignition === null ? '-' : '着火'}`;
    });
    expect([...new Set(seen)]).toEqual(['- -', '噴射 -', '噴射 着火']);
    expect(happenedIn(player.record, 0).ignition).toBe(events.find(({ kind }) => kind === 'ignition'));
  });

  it('ノッキングは、起きた後の点からだけ出る', () => {
    const player = playerAt(engineOf(knocking()), 26);
    const { events } = player.record;
    const knock = events.find(({ kind }) => kind === 'knock')!;
    for (const { state } of trace(player.engine, player.recordAt(25).state)!.points) {
      expect(happenedIn({ state, events }, 0).knock).toBe(state.angle >= knock.angle ? knock : null);
    }
  });
});

describe('着火の遅れ（PHY-13、UI-17）', () => {
  const engine = engineOf(diesel());
  const at = (angle: number, omega: number) => withState(initialState(engine), { angle, omega });

  it('噴いた角度から付いた角度までと、時間。火花より前のガソリンの自然着火には、遅れが無い', () => {
    const waited = { angle: 350, age: 0.00086 };
    expect(delayOf(engine, at(360, 100), ignited(355, waited), 0)).toEqual({ angle: 5, age: 0.00086 });
    // 着いた目盛りちょうどで付いた
    expect(delayOf(engine, at(355, 100), ignited(355, waited), 0)).toEqual({ angle: 5, age: 0.00086 });
    expect(delayOf(engine, at(360, 100), ignited(355, null), 0)).toBeNull();
  });

  it('逆向きに回っていて付いたら、角度の差は出さず、時間だけにする（2bR-02）', () => {
    const waited = { angle: 350, age: 0.004 };
    expect(delayOf(engine, at(345, -100), ignited(348, waited), 0)).toEqual({ angle: null, age: 0.004 });
    expect(delayOf(engine, at(348, -100), ignited(348, waited), 0)).toEqual({ angle: null, age: 0.004 });
    // 押し返されて付いた後、区間の終わりで速さが 0 になっていても、逆向きと分かる
    expect(delayOf(engine, at(345, 0), ignited(348, waited), 0)).toEqual({ angle: null, age: 0.004 });
  });

  it('できごとに書いた遅れが、途中の値から測ったものと同じ', () => {
    const player = playerAt(engine, 24);
    const ignition = player.record.events.find((event) => event.kind === 'ignition') as Ignited;
    const { points } = trace(engine, player.recordAt(23).state)!;
    const [injected, lit] = ['waiting', 'lit'].map((phase) => points.find(({ state }) => phaseOf(state.chambers[0]) === phase)!);
    const delay = delayOf(engine, player.record.state, ignition, 0)!;
    expect(delay.angle).toBeCloseTo(lit!.state.angle - injected!.state.angle, 9);
    expect(delay.age).toBeCloseTo(lit!.elapsed - injected!.elapsed, 12);
  });
});

describe('波形の印と帯（UI-17）', () => {
  it('印は、選んだ気筒の自然着火とノッキング。火花より前の自然着火は、名前を分ける', () => {
    const events = [
      { kind: 'spark', angle: 346, cylinder: 0 }, { kind: 'knock', left: 0.1, angle: 380, cylinder: 0 }, ignited(355, { angle: 350, age: 0.001 }),
      ignited(340, null), { kind: 'knock', left: 0.1, angle: 20, cylinder: 1 }, { kind: 'reversed', angle: 300, cylinder: null },
    ] as const;
    expect(marksIn(events, 0)).toEqual([{ kind: 'knock', angle: 380 }, { kind: 'ignition', angle: 355 }, { kind: 'early', angle: 340 }]);
    expect(marksIn(events, 1)).toEqual([{ kind: 'knock', angle: 20 }]);
    expect(marksIn([], 0)).toEqual([]);
  });

  it('帯は、待っている間に通った角度。付いた・待っている・付かなかったを分ける', () => {
    const points = (text: string) => text.split(' ').map((each) => {
      const [angle, mark] = each.split(/(?=[wl])/);
      return { angle: Number(angle), ignition: ({ w: 'waiting', l: 'lit' } as const)[mark ?? ''] ?? null as IgnitionPhase };
    });
    expect(waitsIn(points('345 350w 352w 355l 360l'))).toEqual([{ from: 350, to: 355, result: 'lit' }]);
    expect(waitsIn(points('345 350w 352w'))).toEqual([{ from: 350, to: 352, result: 'waiting' }]);
    expect(waitsIn(points('345 350w 450w 495 510'))).toEqual([{ from: 350, to: 495, result: 'unlit' }]);
    // 押し返されると、噴いた角度より手前まで広がる。付いた角度で終わらない
    expect(waitsIn(points('345 350w 356w 340w 338l 330l'))).toEqual([{ from: 338, to: 356, result: 'lit' }]);
    // 前のサイクルのものと、いまのもの
    expect(waitsIn(points('350w 355l 540 0 350w'))).toEqual([{ from: 350, to: 355, result: 'lit' }, { from: 350, to: 350, result: 'waiting' }]);
    expect(waitsIn([])).toEqual([]);
  });

  it('冷えた始動では、排気弁が開くまで待って、付かずに終わる。アイドルでは、毎回付く', () => {
    const waitsOf = (id: 'diesel-idle-1' | 'diesel-cold-1', steps: number) => {
      const player = playerAt(sampleEngine(id), steps);
      return waitsIn(createRecent(player).at(player.latest).near.flatMap(({ samples }) => samples));
    };
    const { exhaust } = sampleEngine('diesel-cold-1').definition;
    expect(waitsOf('diesel-cold-1', 12)).toEqual([{ from: 350, to: 360, result: 'waiting' }]);
    expect(waitsOf('diesel-cold-1', 30)).toEqual([{ from: 350, to: exhaust.open, result: 'unlit' }]);
    const [lit, ...others] = waitsOf('diesel-idle-1', 30);
    expect([lit!.from, lit!.result, lit!.to > 353 && lit!.to < 357, others]).toEqual([350, 'lit', true, []]);
  });
});
