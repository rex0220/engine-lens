import { describe, expect, it } from 'vitest';
import { type Engine, initialState, inspect, type State, trace } from '../src/engine';
import { collisionMarksIn, collisionOf, hasEnded, narrowerOf } from '../src/explain';
import { MODELS } from '../src/samples';
import { decodeShare, encodeShare } from '../src/share';
import { BUILD_KEYS, build, buildEngine, type Settings, settingsOf, SLIPS } from '../src/share/experiment';
import { clearanceText, type Language, LANGUAGES, TEXTS, writeSetting } from '../src/text';
import { bodyOf, LIFT, poseOf } from '../src/ui/model/cutaway';
import { createPlayer, type Player } from '../src/ui/model/player';
import { createRecent } from '../src/ui/model/recent';
import { createTeller } from '../src/ui/model/teller';
import { BELT, belted, engineOf, type Json, overlapped, sample, SAMPLE_IDS, SHARED_IDS, withState } from './helpers';

// ベルトのずれの実験（9.4）と、図と再生が読むもの（9.2・9.5、UI-19）。画面は tests/ui/belt.test.tsx。

const FRAME = 1 / 60;
const rebuilt = (changes: Partial<Settings>): Engine => build(BELT, { ...settingsOf(BELT), ...changes }).engine;
const playerAt = (engine: Engine, steps: number): Player => {
  const player = createPlayer(engine);
  for (let i = 0; i < steps; i += 1) player.step();
  return player;
};
const at = (engine: Engine, angle: number, omega = 100): State => withState(initialState(engine), { angle, omega });
const ratio = (compressionRatio: number) => (json: Json): void => void (json.cylinders[0].compressionRatio = compressionRatio);

describe('ベルトのずれを見る実験（DEF-15、設計書 9.4）', () => {
  it('JSON の値は、結末を確かめた値と同じ（TST-07）。「単気筒」のいちばん後に並ぶ', () => {
    expect({ ...sample(BELT), name: '' }).toEqual({ ...belted(), name: '' });
    expect(MODELS.single.at(-1)).toBe(BELT);
  });

  it('Step の 11 回目と、「次の行程」の 1 回で、排気弁がピストンに当たる（付録 G.3）', () => {
    const stepped = playerAt(build(BELT).engine, 10);
    expect(collisionOf(stepped.engine, stepped.record.state)).toBeNull();
    stepped.step();
    expect(collisionOf(stepped.engine, stepped.record.state)).toMatchObject({ valves: ['exhaust'], angle: 704.980649, stroke: 'exhaust', cycle: 0, isBackward: false });
    const player = createPlayer(build(BELT).engine);
    player.nextStroke();
    while (player.isBusy) player.advance(FRAME, () => true);
    expect([player.latest, player.record.state, player.halt]).toEqual([11, stepped.record.state, null]);
  });

  it('ずれは、この実験にだけ当てはまる。±8 コマの整数だけを通し、揚程は変えない（DEF-12・DEF-15）', () => {
    for (const id of SAMPLE_IDS) {
      const settings = settingsOf(id);
      expect([id, 'slip' in settings, buildEngine(id, { ...settings, slip: 2 }).ok]).toEqual([id, id === BELT, id === BELT]);
    }
    expect(SLIPS).toEqual([-8, -7, -6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8]);
    for (const slip of SLIPS) expect(rebuilt({ slip }).definition).toMatchObject({ belt: { slip, lift: 9 } });
    for (const slip of [-9, 9, 0.5, -4.999]) expect([slip, buildEngine(BELT, { ...settingsOf(BELT), slip }).ok]).toEqual([slip, false]);
    expect(BUILD_KEYS.indexOf('slip')).toBe(BUILD_KEYS.indexOf('spot') + 1);
  });

  it('ずれの書き方。どちらの言語でも、17 個が違う名前になる', () => {
    const names = (language: Language): readonly string[] => SLIPS.map((slip) => writeSetting(TEXTS[language], 'slip', slip));
    expect([names('ja')[0], names('ja')[7], names('ja')[8], names('ja')[9], names('ja')[13]]).toEqual(['8 コマ早い', '1 コマ早い', 'ずれなし', '1 コマ遅れ', '5 コマ遅れ']);
    expect([names('en')[0], names('en')[7], names('en')[8], names('en')[9], names('en')[13]]).toEqual(['8 teeth early', '1 tooth early', 'No slip', '1 tooth late', '5 teeth late']);
    for (const language of Object.keys(LANGUAGES) as Language[]) expect(new Set(names(language)).size).toBe(SLIPS.length);
  });

  it('共有 URL は、まだ作らず、開かない（9.10 の 4 で無くす）', () => {
    const { settings, engine } = build(BELT);
    const look = { figure: 'section', wave: 'torque', tab: 'details', cylinder: 0 } as const;
    expect(encodeShare({ sample: BELT, settings, engine, opening: { state: initialState(engine) }, look } as unknown as Parameters<typeof encodeShare>[0])).toBeNull();
    expect(decodeShare(`v=1&e=${BELT}`)).toEqual({ ok: false, problem: 'unknown-sample' });
  });
});

describe('図に出すものの読み取り（UI-19、9.5）', () => {
  it('ほかの実験では、何も読まない', () => {
    for (const id of SHARED_IDS) {
      const { engine } = build(id);
      const state = initialState(engine);
      expect([id, narrowerOf(engine, state), collisionOf(engine, state), collisionMarksIn(engine, state)]).toEqual([id, null, null, []]);
    }
  });

  it('すき間の狭いほうの弁。同じ狭さなら、360° 未満は吸気弁、360° からは排気弁', () => {
    const engine = engineOf(belted(0));
    const valveAt = (angle: number) => narrowerOf(engine, at(engine, angle))?.valve;
    // 両方が閉じている間は、同じ狭さ
    expect([230, 300, 359.999999, 360, 360.000001, 499].map(valveAt)).toEqual(['intake', 'intake', 'intake', 'exhaust', 'exhaust', 'exhaust']);
    expect([100, 600].map(valveAt)).toEqual(['intake', 'exhaust']);
    for (let angle = 0; angle < 720; angle += 7.5) {
      const { intake, exhaust } = inspect(engine, at(engine, angle)).valves!;
      const gap = narrowerOf(engine, at(engine, angle))!;
      expect([angle, gap.clearance, gap.isHit]).toEqual([angle, Math.min(intake.clearance, exhaust.clearance), false]);
      expect(gap).toMatchObject({ intake, exhaust }[gap.valve]);
    }
  });

  it('当たっていれば、当たった弁。両方なら、吸気弁', () => {
    for (const [slip, valve] of [[5, 'exhaust'], [-5, 'intake']] as const) {
      const engine = engineOf(belted(slip));
      expect(narrowerOf(engine, at(engine, engine.valveTrain!.contacts[0]!.from.angle))).toMatchObject({ valve, isHit: true });
    }
    // 逆に回ると、15° で、2 つの弁が一緒に当たる（付録 G.3）
    const both = engineOf(overlapped(1, 6.725317815201886));
    const state = at(both, 15, -50);
    expect([collisionOf(both, state)?.valves.length, narrowerOf(both, state)]).toMatchObject([2, { valve: 'intake', isHit: true, clearance: 0 }]);
    // 左右を入れ替えると、705° で一緒に当たる。360° 以上でも、吸気弁のほう
    const mirrored = engineOf(overlapped(-1, 6.725317815201886));
    const early = at(mirrored, 705, 50);
    expect([collisionOf(mirrored, early)?.valves.length, narrowerOf(mirrored, early)]).toMatchObject([2, { valve: 'intake', isHit: true, clearance: 0 }]);
  });

  it('当たっていれば 0.00 mm、当たっていなければ 0.00 mm と書かない。どちらの言語でも', () => {
    const { ja, en } = TEXTS;
    // 5 コマ早いほうの端は、計算では 0 よりわずかに大きい
    const early = engineOf(belted(-5));
    const hit = narrowerOf(early, at(early, early.valveTrain!.contacts[0]!.from.angle))!;
    expect([hit.isHit, hit.clearance >= 0, clearanceText(hit, ja), clearanceText(hit, en)]).toEqual([true, true, '0.00 mm', '0.00 mm']);
    const written = (clearance: number, isHit = false) => clearanceText({ clearance, isHit }, ja);
    expect([1.053e-3, 1e-5, 0.6e-5, 0.4e-5, 1e-12, 0, -1e-15, -3e-3].map((each) => written(each))).toEqual(['1.05 mm', '0.01 mm', '0.01 mm', ...Array.from({ length: 5 }, () => '0.01 mm 未満')]);
    expect([written(0, true), written(-1e-9, true), written(1e-9, true)]).toEqual(['0.00 mm', '0.00 mm', '0.00 mm']);
    expect(clearanceText({ clearance: 0, isHit: false }, en)).toBe('under 0.01 mm');
  });

  it('ごく狭く擦り抜ける定義（圧縮比 22.96、2 コマ遅れ）を 1 サイクル進めても、当たらず、0.00 mm と書く瞬間が無い', () => {
    const engine = rebuilt({ slip: 2, ratio: 22.96 });
    const player = playerAt(engine, 0);
    let isTight = false;
    for (let i = 0; i < 48; i += 1) {
      const from = player.record.state;
      player.step();
      for (const { state } of trace(engine, from)!.points) {
        const written = clearanceText(narrowerOf(engine, state)!, TEXTS.ja);
        expect(written).not.toBe('0.00 mm');
        isTight ||= written === '0.01 mm 未満';
      }
      expect(hasEnded(engine, player.record.state)).toBe(false);
    }
    expect(isTight).toBe(true);
  });

  it('断面図の弁は、定義の揚程で動き、図のすき間は、計算のすき間と同じ。ほかの実験の揚程は、模式の 9 mm のまま', () => {
    const { json, engine } = ((each) => ({ json: each, engine: engineOf(each) }))(belted(4, (each) => (each.belt.lift = 7.5)));
    expect(json.belt.lift).toBe(7.5);
    const { head } = bodyOf(engine);
    const heights = { intake: 0, exhaust: 0 };
    for (let angle = 0.3; angle < 720; angle += 5) {
      const state = at(engine, angle);
      const pose = poseOf(engine, state);
      const { valves } = inspect(engine, state);
      for (const valve of ['intake', 'exhaust'] as const) {
        heights[valve] = Math.max(heights[valve], pose[valve]);
        expect(pose.crown - (head + pose[valve])).toBeCloseTo(valves![valve].clearance * 1000, 9);
        expect(pose[valve]).toBeCloseTo(valves![valve].lift * 1000, 9);
      }
    }
    for (const height of Object.values(heights)) expect(height).toBeCloseTo(7.5, 1);
    const plain = build('idle-1').engine;
    expect(poseOf(plain, at(plain, 105)).intake).toBe(LIFT);
  });

  it('波形の印は、当たった角度に 1 つ。0° で当たったら、手前のサイクルの 720° に描く（2dR-06）', () => {
    const marksOf = (engine: Engine) => collisionMarksIn(engine, playerAt(engine, 14).record.state);
    expect([marksOf(engineOf(belted(5))), marksOf(engineOf(belted(-5))), marksOf(engineOf(belted(4)))]).toEqual([[{ kind: 'collision', angle: 704.980649 }], [{ kind: 'collision', angle: 716.902589 }], []]);
    const engine = engineOf(belted(-5, ratio(9.58483698)));
    const { state } = playerAt(engine, 14).record;
    expect([state.angle, state.cycle, marksOf(engine)]).toEqual([0, 1, [{ kind: 'collision', angle: 720 }]]);
    expect(collisionOf(engine, state)).toMatchObject({ stroke: 'exhaust', cycle: 0 });
  });
});

describe('当たった後の再生（STP-08・STP-15、9.2・9.5）', () => {
  /** 当たる記録の番号 */
  const HIT = 11;
  const { engine } = build(BELT);
  const isEnded = ({ motion, shown, record, isBusy }: Player): boolean => motion === 'still' && !isBusy && shown.state === record.state && shown.position === record.position && shown.elapsed === null;
  const settle = (player: Player, seconds = FRAME): number => {
    let count = 0;
    for (; player.isBusy; count += 1) {
      if (count > 10_000) throw new Error('動きが終わりません');
      player.advance(seconds, () => true);
    }
    return count;
  };
  /** 当たる区間の手前から `Run` して、その区間を見せる秒数 */
  const lastSeconds = (): number => {
    const { points } = trace(engine, playerAt(engine, HIT - 1).record.state)!;
    return Math.min(points.at(-1)!.elapsed * 10, 3);
  };

  it.each([['余る', 1.5], ['ちょうど使い切る', 1], ['細かく刻む', 1 / 7]])('`Run` は、当たった区間を見せたら終わる。そのフレームの時間が%s ときも、もう 1 回進もうとしない（2dR-04）', (_, share) => {
    const player = playerAt(engine, HIT - 1);
    player.setSlowness(10);
    player.run();
    settle(player, lastSeconds() * share);
    expect([player.latest, player.halt, isEnded(player)]).toEqual([HIT, null, true]);
  });

  it('始めから `Run` しても、過去の記録をたどっても、「視差効果を減らす」でも同じ', () => {
    const player = createPlayer(engine);
    player.setSlowness(10);
    player.run();
    settle(player);
    expect([player.latest, player.halt, isEnded(player)]).toEqual([HIT, null, true]);
    for (const isAnimated of [true, false]) {
      player.setAnimated(isAnimated);
      player.seek(3);
      player.run();
      settle(player);
      expect([player.record.position, player.latest, player.halt, isEnded(player)]).toEqual([HIT, HIT, null, true]);
    }
  });

  it('当たる区間を見せている間に操作しても、その記録で終わる', () => {
    const player = playerAt(engine, HIT - 1);
    player.setSlowness(200);
    player.run();
    player.advance(FRAME, () => true);
    expect([player.motion, player.latest]).toEqual(['run', HIT]);
    player.control({ load: 0 });
    settle(player);
    expect([player.latest, player.record.cause.type, player.halt, isEnded(player)]).toEqual([HIT + 1, 'control', null, true]);
    expect(collisionOf(engine, player.record.state)?.angle).toBe(704.980649);
  });

  it.each([10, 100] as const)('%d サイクルは、当たった記録で終わる。過去の記録をたどるときも同じ', (cycles) => {
    const player = createPlayer(engine);
    for (let count = 0; count < 2; count += 1) {
      player.seek(0);
      player.skip(cycles);
      settle(player);
      expect([player.record.position, player.latest, player.halt, isEnded(player)]).toEqual([HIT, HIT, null, true]);
    }
  });

  it('当たった後は、どの進め方でも、記録が増えず、わけが残る。負荷を 0 にしても動かない', () => {
    const player = playerAt(engine, HIT);
    expect(player.halt).toBeNull();
    for (const change of [null, { load: 0 }, { spark: false }] as const) {
      if (change !== null) player.control(change);
      const { latest } = player;
      for (const go of [player.step, player.nextStroke, player.run, () => player.skip(10)]) {
        player.seek(latest);
        expect(player.halt).toBeNull();
        go();
        settle(player);
        expect([player.latest, player.halt, isEnded(player)]).toEqual([latest, 'collided', true]);
      }
    }
  });

  it('Step Back の後の Step で、ビットまで同じ記録に着く', () => {
    const player = playerAt(engine, HIT);
    const { record } = player;
    player.stepBack();
    expect([player.record.position, player.halt, collisionOf(engine, player.record.state)]).toEqual([HIT - 1, null, null]);
    player.control({ load: 15 }); // 値の変わらない操作は、記録にしない
    expect(player.latest).toBe(HIT);
    player.step();
    expect(player.record).toEqual(record);
    // 記録を捨てて計算し直しても同じ
    const again = playerAt(engine, HIT - 1);
    again.step();
    expect(again.record).toEqual(record);
  });

  it.each([true, false])('`Run` の間の解説は、図が当たったところに着いたら、待たずに書き換える（動きを見せる: %s）', (isAnimated) => {
    const player = playerAt(engine, HIT - 2);
    const teller = createTeller(player, createRecent(player));
    player.setAnimated(isAnimated);
    player.setSlowness(200);
    player.run();
    teller.advance(0);
    const isTold = (): boolean => teller.story !== null && teller.story.headline.kind === 'section' && teller.story.headline.end === 704.980649;
    let seen = 0;
    while (player.isBusy) {
      player.advance(FRAME, () => true);
      teller.advance(FRAME);
      // 図の角度が当たったところなら、書いてある。まだなら、書いていない
      expect(isTold()).toBe(collisionOf(engine, player.shown.state) !== null);
      seen += Number(isTold());
    }
    expect([seen > 0, player.halt, isTold()]).toEqual([true, null, true]);
  });
});
