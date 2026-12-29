import { describe, expect, it } from 'vitest';
import { AMBIENT, CYCLE, type Engine, initialState, inspect, type Opening, type State, trace } from '../src/engine';
import { explainRun, type Story, type Topic, type ValveNews, valveNewsIn } from '../src/explain';
import { build, type Settings, settingsOf } from '../src/share/experiment';
import { clearanceText, type Language, LANGUAGES, tellStory, TEXTS } from '../src/text';
import * as f from '../src/text/format';
import { createPlayer, type Player, type PlayerOptions } from '../src/ui/model/player';
import { createRecent } from '../src/ui/model/recent';
import { createTeller } from '../src/ui/model/teller';
import { backingIn, barely, BELT, belted, engineOf, hittingAtZero, type Json, numbersIn, overlapped, SAMPLE_IDS, toldEvents } from './helpers';

// 弁とピストンの衝突と、狭くなったすき間と、ずれのためのガスの出入りの解説（docs/architecture.md 9.6、GEN-04・STP-15・UI-05・UI-19）。

const BOTH = Object.keys(LANGUAGES) as Language[];
type TopicOf<K extends Topic['kind']> = Extract<Topic, { readonly kind: K }>;
const BELT_TOPICS = ['narrow', 'flow', 'opened-early'] as const;

interface Watched {
  readonly player: Player;
  readonly story: () => Story;
  /** 見出し・話題・できごとの行 */
  readonly lines: (language?: Language) => readonly string[];
}
function watching(engine: Engine, count = 0, options: PlayerOptions = {}): Watched {
  const player = createPlayer(engine, options);
  const teller = createTeller(player, createRecent(player));
  for (let i = 0; i < count; i += 1) player.step();
  const story = (): Story => teller.story as Story;
  return {
    player,
    story,
    lines: (language = 'ja') => {
      const { headline, topics, events } = tellStory(story(), TEXTS[language]);
      return [headline, ...topics, ...(events === null ? [] : [events])];
    },
  };
}
const rebuilt = (changes: Partial<Settings> = {}): Engine => build(BELT, { ...settingsOf(BELT), ...changes }).engine;
const watch = (changes: Partial<Settings> = {}, count = 0): Watched => watching(rebuilt(changes), count);
/** 当たるまで進める */
function crash(engine: Engine): Watched {
  const watched = watching(engine);
  for (let i = 0; i < 2000; i += 1) {
    watched.player.step();
    if (inspect(engine, watched.player.record.state).valves?.collision) return watched;
  }
  throw new Error('当たらない');
}
const topicsOf = <K extends Topic['kind']>({ story }: Watched, kind: K): readonly TopicOf<K>[] => story().topics.filter((topic): topic is TopicOf<K> => topic.kind === kind);
const kindsOf = ({ story }: Watched): readonly string[] => story().topics.map(({ kind }) => kind);

const BLOCKED = '弁がピストンに当たっているので、進めません。操作を変えても同じです。「◀ Step Back」で戻るか、「組み替え」でずれを変えて、始めからやり直してください。';
const HIT = 11;
const HIT_TEXT = '704.98° で、排気弁がピストンに当たりました。弁は 8.63 mm 下がっていて、ピストンは上死点の 1.41 mm 下まで来ています。ベルトが 5 コマ遅れ、排気弁がまだ閉じていないためです。ぶつかる力と、この後の動きは、計算していません。';
const ACCOUNT = '排気行程の初めからここまでに、ガスを押し出すのに差し引き 0.46 J、摩擦と負荷に 49.3 J 使い、勢いは 2,467.4 J から 2,417.6 J になりました。';

describe('始まりの解説（9.6）', () => {
  it.each<[number, string, string]>([
    [5, 'ベルトが 5 コマ遅れています。', 'The belt is 5 teeth late.'],
    [1, 'ベルトが 1 コマ遅れています。', 'The belt is 1 tooth late.'],
    [-3, 'ベルトが 3 コマ早くなっています。', 'The belt is 3 teeth early.'],
    [0, 'ベルトは、ずれていません。', 'The belt has not slipped.'],
  ])('ずれ %d: 向きとコマ数、1 コマの角度、仮の値、計算していないことを書き、使い方も残す', (slip, ja, en) => {
    const watched = watch({ slip });
    expect(kindsOf(watched)).toEqual(['standing', 'belt', 'guide']);
    expect(watched.lines()[2]).toBe(`${ja}1 コマは、クランクの 15° です。コマの角度、弁の揚程、弁とピストンの形（閉じた弁は天井とそろい、ピストンは平ら）は、仮のものです。弁がピストンにぶつかる力と、その後の動きは、計算していません。`);
    expect(watched.lines('en')[2]).toBe(`${en} 1 tooth is 15° of crank rotation. The angle of a tooth, the valve lift, and the shapes (closed valves flush with the roof, a flat piston) are assumed. The force of a collision and the motion after it are not calculated.`);
  });

  it('ほかの実験の始まりには出さない（SHR-05）', () => {
    for (const id of SAMPLE_IDS) expect([id, watching(build(id).engine).story().topics.some(({ kind }) => kind === 'belt')]).toEqual([id, id === BELT]);
  });
});

describe('衝突した後の操作（9.5 の表、STP-08・STP-15、UI-05）', () => {
  const engine = rebuilt();
  const hit = watching(engine, HIT);
  const { state } = hit.player.record;
  const before = hit.player.recordAt(HIT - 1).state;
  const opened = (opening: Opening): Watched => watching(engine, 0, { opening });

  it('着いた区間では、当たったことと、行程の途中までの収支を書く。進めないわけは書かない', () => {
    expect(hit.lines()).toEqual(['1 サイクル目の排気行程で衝突（690° → 705.0°）', HIT_TEXT, ACCOUNT]);
    expect(hit.lines('en')).toEqual([
      'Cycle 1, valve hit the piston during exhaust (690° → 705.0°)',
      'At 704.98°, the exhaust valve hit the piston. The valve was 8.63 mm open, and the piston was 1.41 mm below top dead center. The belt is 5 teeth late, so the exhaust valve had not closed yet. The force of the collision and the motion after it are not calculated.',
      'So far in the exhaust stroke, pushing the gas out used a net 0.46 J, and friction and load used 49.3 J. The energy went from 2,467.4 J to 2,417.6 J.',
    ]);
  });

  it('次に進めようとすると、わけを、いちばん上に書く。どの進め方でも同じ。戻れば消える', () => {
    const watched = watching(engine, HIT);
    const { player } = watched;
    for (const go of [player.step, player.nextStroke, player.run, () => player.skip(10)]) {
      player.seek(HIT);
      expect(kindsOf(watched)).toEqual(['hit', 'account']);
      go();
      while (player.isBusy) player.advance(1, () => true);
      expect(watched.lines()).toEqual(['1 サイクル目の排気行程で衝突（690° → 705.0°）', BLOCKED, HIT_TEXT, ACCOUNT]);
      expect(player.latest).toBe(HIT);
    }
    expect(watched.lines('en')[1]).toBe('A valve is touching the piston, so the crank cannot move. Changing the controls does not help. Press “◀ Step Back”, or change the belt slip under “Rebuild” and start again.');
    player.stepBack();
    expect(watched.lines().join('')).not.toMatch(/進めません|当たり/);
    player.step();
    expect(kindsOf(watched)).toEqual(['hit', 'account']);
  });

  it('「次の行程」・`Run`・10 サイクルで着いたときも、`Step` で着いたときと同じ文', () => {
    for (const go of [(p: Player) => p.nextStroke(), (p: Player) => p.run(), (p: Player) => p.skip(10)]) {
      const watched = watching(engine);
      go(watched.player);
      while (watched.player.isBusy) watched.player.advance(1 / 60, () => true);
      expect([watched.player.record.position, watched.lines()]).toEqual([HIT, hit.lines()]);
    }
  });

  it('操作を変えると、操作の記録にも、わけを書く。取り消すと、当たった区間の文に戻る', () => {
    const watched = watching(engine, HIT);
    watched.player.control({ load: 0 });
    expect(watched.lines()).toEqual(['1 サイクル目の 705.0° で操作', BLOCKED, '負荷を 15 N·m から 0 N·m に変えました。時間は進んでいません。']);
    watched.player.stepBack();
    expect(watched.lines()).toEqual(hit.lines());
  });

  it('当たった状態を開いたら、わけを書く。直前の記録があれば、その区間の文も続ける。戻ってまた進めば、わけは書かない', () => {
    const linked = opened({ state, before });
    expect(linked.lines()).toEqual(['1 サイクル目の排気行程で衝突（690° → 705.0°）', BLOCKED, HIT_TEXT, `690° から 705.0° までに、ガスを押し出すのに 0.01 J 未満、摩擦と負荷に 4.5 J 使い、勢いは 2,422.1 J から 2,417.6 J になりました。`, TEXTS.ja.story.only + TEXTS.ja.story.partial]);
    // 開いた人が見られるのは、直前の区間の収支だけなので、わけが付いても、そのことを省かない（SHR-04）
    expect(linked.lines('en').at(-1)).toMatch(/^This covers only the last section\./);
    linked.player.stepBack();
    linked.player.step();
    expect(kindsOf(linked)).toEqual(['hit', 'account', 'partial']);

    // 直前の記録が無ければ、戻れないので、戻るようには勧めない
    const alone = opened({ state });
    expect(alone.lines()).toEqual(['共有 URL で開いた状態（705.0°）', BLOCKED.replace('「◀ Step Back」で戻るか、', ''), '回転数は 1,485 rpm、勢い（運動エネルギー）は 2,417.6 J です。']);
    expect(alone.lines('en')[1]).toBe('A valve is touching the piston, so the crank cannot move. Changing the controls does not help. Change the belt slip under “Rebuild” and start again.');
    // 当たっていない状態なら、書かない
    expect(kindsOf(opened({ state: before }))).toEqual(['standing']);
  });

  it('残っているいちばん古い記録が、当たった状態でも、わけを書く（STP-05）', () => {
    const watched = watching(engine, HIT, { limit: 1 });
    watched.player.control({ load: 0 });
    watched.player.control({ load: 5 });
    expect(watched.player.oldest).toBeGreaterThanOrEqual(HIT);
    expect(kindsOf(watched)[0]).toBe('blocked');
    watched.player.seek(watched.player.oldest);
    expect(kindsOf(watched)[0]).toBe('blocked');
  });
});

describe('当たったことの文（9.6、GEN-04・PHY-17）', () => {
  it.each<[string, Engine]>([
    ['5 コマ遅れ', rebuilt()], ['5 コマ早い', rebuilt({ slip: -5 })], ['0°', engineOf(hittingAtZero())], ['逆転', engineOf(backingIn())],
    ['上死点の後（圧縮比 23 の 2 コマ早い）', rebuilt({ slip: -2, ratio: 23 })], ['両方の弁', engineOf(overlapped(1, 15))],
  ])('%s: 弁の下がった長さと、ピストンの下がった長さは、クランクとコンロッドの長さと、弁の動きから求めた値と同じ', (_, engine) => {
    const watched = crash(engine);
    const [hit] = topicsOf(watched, 'hit');
    const { cylinders: [{ stroke, rod, compressionRatio }], belt } = engine.definition as unknown as { cylinders: [{ stroke: number; rod: number; compressionRatio: number }]; belt: { lift: number } };
    const { angle, valves, depth, lift } = hit!;
    const turned = (angle * Math.PI) / 180;
    const radius = stroke / 2;
    expect(depth * 1000).toBeCloseTo(radius * (1 - Math.cos(turned)) + rod - Math.sqrt(rod ** 2 - (radius * Math.sin(turned)) ** 2), 9);
    for (const valve of valves) {
      const { open, close } = engine.chambers[0][valve];
      const since = (((angle - open) % CYCLE) + CYCLE) % CYCLE;
      expect(lift * 1000).toBeCloseTo(belt.lift * Math.sin((Math.PI * since) / (close - open)) ** 2, 6);
    }
    // 触れているので、弁の揚程は、天井とピストンの間と同じ
    expect(lift * 1000).toBeCloseTo(stroke / (compressionRatio - 1) + depth * 1000, 5);
  });

  it.each<[string, Engine, string, string]>([
    ['早まる向き', rebuilt({ slip: -5 }),
      '716.90° で、吸気弁がピストンに当たりました。弁は 7.28 mm 下がっていて、ピストンは上死点の 0.06 mm 下まで来ています。ベルトが 5 コマ早く、そのぶん吸気弁が早く開いているためです。',
      'At 716.90°, the intake valve hit the piston. The valve was 7.28 mm open, and the piston was 0.06 mm below top dead center. The belt is 5 teeth early, so the intake valve opened that much earlier.'],
    ['ちょうど上死点', engineOf(hittingAtZero()),
      '720° で、吸気弁がピストンに当たりました。弁は 7.57 mm 下がっていて、ピストンは上死点にあります。ベルトが 5 コマ早く、そのぶん吸気弁が早く開いているためです。',
      'At 720°, the intake valve hit the piston. The valve was 7.57 mm open, and the piston was at top dead center. The belt is 5 teeth early, so the intake valve opened that much earlier.'],
    ['上死点の、すぐ近く', rebuilt({ slip: -4, ratio: 12 }),
      '719.19° で、吸気弁がピストンに当たりました。弁は 5.91 mm 下がっていて、ピストンは、ほぼ上死点にあります。ベルトが 4 コマ早く、そのぶん吸気弁が早く開いているためです。',
      'At 719.19°, the intake valve hit the piston. The valve was 5.91 mm open, and the piston was almost at top dead center. The belt is 4 teeth early, so the intake valve opened that much earlier.'],
    ['上死点を過ぎてから', rebuilt({ slip: -2, ratio: 23 }),
      '8.76° で、吸気弁がピストンに当たりました。弁は 3.44 mm 下がっていて、ピストンは上死点の 0.48 mm 下にあります。ベルトが 2 コマ早く、そのぶん吸気弁が早く開いているためです。',
      'At 8.76°, the intake valve hit the piston. The valve was 3.44 mm open, and the piston was 0.48 mm below top dead center. The belt is 2 teeth early, so the intake valve opened that much earlier.'],
    ['逆転', rebuilt({ from: 'kick', rpm: 300, inertia: 0.05, load: 0 }),
      '3.10° で、逆向きに回って、排気弁がピストンに当たりました。弁は 7.28 mm 下がっていて、ピストンは上死点の 0.06 mm 下まで来ています。ベルトが 5 コマ遅れ、ピストンが上死点に近いところで、排気弁が開いているためです。',
      'At 3.10°, the exhaust valve hit the piston while the crank was turning backward. The valve was 7.28 mm open, and the piston was 0.06 mm below top dead center. The belt is 5 teeth late, so the exhaust valve is open while the piston is near top dead center.'],
  ])('%s: わけは、弁と、ずれの向きと、回る向きに合わせる', (_, engine, ja, en) => {
    const watched = crash(engine);
    expect(watched.lines()[1]).toBe(`${ja}ぶつかる力と、この後の動きは、計算していません。`);
    expect(watched.lines('en')[1]).toBe(`${en} The force of the collision and the motion after it are not calculated.`);
  });

  it('両方の弁なら、両方の名前。ずれていなければ、ずれのせいにしない', () => {
    const both = crash(engineOf(overlapped(1, 6.725317815201886)));
    const [hit] = topicsOf(both, 'hit');
    // この揚程では、逆転すると、両方が同じ角度で当たる
    expect(hit === undefined ? [] : hit.valves.length).toBeGreaterThan(0);
    const forward = crash(engineOf(overlapped(-1, 6.725317815201886)));
    expect(topicsOf(forward, 'hit')[0]).toMatchObject({ valves: ['exhaust', 'intake'], why: 'open' });
    expect(forward.lines()[1]).toContain('排気弁と吸気弁がピストンに当たりました。');
    expect(forward.lines()[1]).toContain('ベルトが 1 コマ早く、ピストンが上死点に近いところで、排気弁と吸気弁が開いているためです。');
    expect(forward.lines('en')[1]).toMatch(/the exhaust and intake valves hit the piston\. The valves were .* The belt is 1 tooth early, so the exhaust and intake valves are open while the piston is near top dead center\./);
    const straight = crash(engineOf(overlapped(0, 15)));
    expect(topicsOf(straight, 'hit')[0]).toMatchObject({ slip: 0, why: null });
    for (const language of BOTH) expect(straight.lines(language)[1]).not.toMatch(/ベルト|コマ|belt|tooth|teeth/);
  });

  it('正転でも、「まだ閉じていない」「早く開いている」と書くのは、遅れた排気弁と、早い吸気弁だけ', () => {
    // 圧縮の終わりにも弁が開いている、極端な定義。画面からは作れない
    const extreme = (slip: number, side: 'intake' | 'exhaust', timing: { open: number; close: number }): Watched =>
      crash(
        engineOf(
          belted(slip, (json) => {
            json.belt.lift = 15;
            json.cylinders[0].compressionRatio = 25;
            Object.assign(json[side], timing);
            Object.assign(json.start, { from: 'kick', spark: false });
          }),
        ),
      );
    const late = extreme(8, 'intake', { open: 40, close: 280 });
    expect(topicsOf(late, 'hit')[0]).toMatchObject({ valves: ['intake'], isBackward: false, slip: 8, why: 'open' });
    expect(late.lines()[1]).toContain('ベルトが 8 コマ遅れ、ピストンが上死点に近いところで、吸気弁が開いているためです。');
    const early = extreme(-8, 'exhaust', { open: 440, close: 680 });
    expect(topicsOf(early, 'hit')[0]).toMatchObject({ valves: ['exhaust'], isBackward: false, slip: -8, why: 'open' });
    expect(early.lines()[1]).toContain('ベルトが 8 コマ早く、ピストンが上死点に近いところで、排気弁が開いているためです。');
    // 遅れて、両方の弁が正転で当たる定義は見つからないので、当たる弁だけを書き換える
    const engine = rebuilt();
    const train = engine.valveTrain!;
    const both: Engine = { ...engine, valveTrain: { ...train, contacts: train.contacts.map(({ from, to }) => ({ from: { ...from, valves: ['exhaust', 'intake'] as const }, to })) } };
    expect(topicsOf(crash(both), 'hit')[0]).toMatchObject({ valves: ['exhaust', 'intake'], isBackward: false, slip: 5, why: 'open' });
  });

  it('当たるのと同時に速さが 0 になっても、「逆転」「停止」とは書かない。勢いが無くなったことは、収支に書く', () => {
    const { engine } = barely((rpm) => belted(5, (json) => (json.start.rpm = rpm)));
    const watched = crash(engine);
    expect(watched.player.record.state.omega).toBe(0);
    expect(watched.story().headline).toMatchObject({ kind: 'section', stroke: 'exhaust', ending: 'collided', isBackward: false });
    for (const language of BOTH) expect(watched.lines(language).join('\n')).not.toMatch(/逆転|停止|止まっています|reversed|stopped/);
    expect(kindsOf(watched)).toEqual(['hit', 'account']);
    expect(watched.lines()[2]).toMatch(/無くなりました。$/);
    watched.player.step();
    expect(kindsOf(watched)[0]).toBe('blocked');
  });
});

describe('`Run` の間の解説（9.6、UI-05・STP-15）', () => {
  const runStory = ({ player }: Watched): readonly string[] => {
    const { near, far } = createRecent(player).at(player.record.position);
    const { headline, topics } = tellStory(explainRun(player.engine, [...far, ...near], 0)!, TEXTS.ja);
    return [headline, ...topics];
  };

  it('見出しは、当たった行程。0° で当たっても、次の吸気行程とは書かない。収支は「1 つ前の」としない', () => {
    expect(runStory(crash(rebuilt()))).toEqual(['1 サイクル目の排気行程', ACCOUNT, '直近の衝突は、1 サイクル目の 704.98° です。']);
    const [headline, account, latest] = runStory(crash(engineOf(hittingAtZero())));
    expect([headline, latest]).toEqual(['1 サイクル目の排気行程', '直近の衝突は、1 サイクル目の 720° です。']);
    expect(account).toMatch(/^排気行程では、/);
  });

  it('逆転で当たったら、逆向きに回っていた行程。当たるのと同時に速さが 0 でも、着いた向き', () => {
    const [headline, , latest] = runStory(crash(rebuilt({ from: 'kick', rpm: 300, inertia: 0.05, load: 0 })));
    expect([headline, latest]).toEqual(['1 サイクル目の吸気行程の角度を、逆向きに', '直近の衝突は、1 サイクル目の 3.10° です。']);
    // 5 コマ遅れでは、ガスの押す向きは決め手にならない
    const { engine } = barely((rpm) => belted(5, (json) => (json.start.rpm = rpm)));
    expect(runStory(crash(engine))[0]).toBe('1 サイクル目の排気行程');
  });

  it('当たる前の `Run` は、いままでと同じ書き方', () => {
    const watched = watch({ slip: 3 }, 13);
    expect(runStory(watched)[1]).toMatch(/^1 つ前の排気行程では、/);
  });
});

/** 区間の間に、弁が、いちばん大きくどれだけ開くか（面積、m²）。0.25° ごとに見る */
function openIn(engine: Engine, valve: 'intake' | 'exhaust', start: number, end: number): { readonly most: number; readonly last: number } {
  const { open, close, area } = engine.chambers[0][valve];
  const at = (angle: number): number => {
    const since = (((angle - open) % CYCLE) + CYCLE) % CYCLE;
    return since < close - open ? area * Math.sin((Math.PI * since) / (close - open)) ** 2 : 0;
  };
  const count = 60;
  const areas = Array.from({ length: count + 1 }, (_, i) => at(start + ((end - start) * i) / count));
  return { most: Math.max(...areas), last: areas.at(-1)! };
}

describe('狭くなったすき間・ガスの出入り・早く開いた排気弁の文（9.6 の表、GEN-04、付録 G.5）', () => {
  it.each<[string, Partial<Settings>, number, string, string]>([
    ['4 コマ遅れ、いちばん狭い角度を通る', { slip: 4 }, 12,
      'この区間の 711.7° で、排気弁とピストンのすき間が 0.73 mm まで狭くなりました。',
      'At 711.7° in this section, the clearance between the exhaust valve and the piston narrowed to 0.73 mm.'],
    ['圧縮比 22.96 の 2 コマ遅れ。0.00 mm とは書かない', { slip: 2, ratio: 22.96 }, 12,
      'で、排気弁とピストンのすき間が 0.01 mm 未満まで狭くなりました。',
      'the clearance between the exhaust valve and the piston narrowed to under 0.01 mm.'],
    ['3 コマ遅れの 15°→30°', { slip: 3 }, 14,
      '吸気弁がまだ開かず、開いたままの排気弁から、ガスを、差し引きで 13.1 mg 吸い戻しました。',
      'The intake valve has not opened yet, so a net 13.1 mg of gas was drawn back in through the exhaust valve, which is still open.'],
    ['3 コマ遅れの 225°→240°', { slip: 3 }, 28,
      '吸気弁がまだ閉じていないので、ガスが、差し引きで 7.9 mg、吸気側へ押し戻されました。',
      'The intake valve has not closed yet, so a net 7.9 mg of gas was pushed back into the intake.'],
    ['3 コマ早い 455°', { slip: -3 }, 43,
      '455° で、排気弁が、ずれの無いときより 45° 早く、膨張の途中で開きました。圧力は、まだ 0.448 MPa あります。ピストンを押せるガスが、ここから排気側へ出ていきます。',
      'At 455°, the exhaust valve opened partway through the expansion, 45° earlier than it would without the slip. The pressure is still 0.448 MPa. From here, gas that could still push the piston escapes.'],
    ['3 コマ早い 705°→720°', { slip: -3 }, 60,
      '排気弁はもう閉じ、開き始めた吸気弁から、ガスが、差し引きで 13.0 mg、吸気側へ出ました。',
      'The exhaust valve has already closed, and a net 13.0 mg of gas left through the intake valve, which has begun to open.'],
  ])('%s: いちばん上に書く', (_, changes, count, ja, en) => {
    const watched = watch(changes, count);
    expect(watched.lines()[1]!.endsWith(ja), watched.lines()[1]).toBe(true);
    expect(watched.lines('en')[1]!.endsWith(en), watched.lines('en')[1]).toBe(true);
  });

  const CASES = [-4, -3, -2, -1, 0, 1, 2, 3, 4].flatMap((slip) => [
    { slip }, { slip, spark: false }, { slip, throttle: 0.124, load: 0, rpm: 1000 }, { slip, throttle: 0.124, load: 0, rpm: 1000, spark: false }, { slip, from: 'kick', rpm: 400, inertia: 0.05, load: 0 }, { slip, ratio: 25 },
  ] satisfies readonly Partial<Settings>[]);

  it('画面からは作れない弁の時期でも、膨張行程で吸気弁から出るガスと、区間の途中で弁が閉じたときの出入りは書かない', () => {
    const steps = (slip: number, change: (json: Json) => void): ReadonlyMap<number, readonly [gained: number, ways: readonly string[]]> => {
      const watched = watching(
        engineOf(
          belted(slip, (json) => {
            json.belt.lift = 1;
            json.cylinders[0].compressionRatio = 5;
            json.start.spark = false;
            change(json);
          }),
        ),
      );
      return new Map(
        Array.from({ length: 40 }, () => {
          const from = watched.player.record.state;
          watched.player.step();
          return [from.angle, [(watched.player.record.state.chambers[0].mass - from.chambers[0].mass) * 1e6, topicsOf(watched, 'flow').map(({ way }) => way)]] as const;
        }),
      );
    };
    // 吸気弁が 400° まで開いている。圧縮行程では書き、膨張行程では、同じように減っても書かない
    const late = steps(8, (json) => (json.intake.close = 280));
    expect([late.get(345)![1], late.get(360)![1]]).toEqual([['pushed-back'], []]);
    expect(late.get(360)![0]).toBeLessThan(-10);
    // 排気弁が 40° で閉じ、吸気弁は 70° まで開かない
    const apart = steps(2, (json) => (json.intake.open = 40));
    expect([apart.get(15)![1], apart.get(30)![1]]).toEqual([['drawn-back'], []]);
    expect(apart.get(30)![0]).toBeGreaterThan(0.1);
  });

  it('量は質量の差と同じで、もう片方の弁が区間の間ずっと閉じているときだけ。ほかの区間では書かない。逆転でも書かない', () => {
    const seen: Record<string, number> = {};
    for (const changes of CASES) {
      const watched = watch(changes);
      const { player } = watched;
      const { engine } = player;
      const { slip } = changes;
      for (let i = 0; i < 145; i += 1) {
        const from = player.record.state;
        player.step();
        if (player.halt !== null || inspect(engine, player.record.state).valves!.collision !== null) break;
        const { state: next, events } = player.record;
        const where = JSON.stringify([changes, i, from.angle, next.angle]);
        const [flow, opened] = [topicsOf(watched, 'flow'), topicsOf(watched, 'opened-early')];
        const start = from.angle;
        const end = next.angle + (next.cycle - from.cycle) * CYCLE;
        const gained = next.chambers[0].mass - from.chambers[0].mass;
        const isForward = end > start;
        const [intake, exhaust] = [openIn(engine, 'intake', start, end), openIn(engine, 'exhaust', start, end)];
        const expected = ((): readonly Pick<TopicOf<'flow'>, 'way' | 'mass'>[] => {
          if (!isForward || next.omega === 0) return [];
          const middle = (start + end) / 2;
          if (slip > 0 && middle < 180 && intake.most === 0 && exhaust.last > 0 && gained >= 1e-7) return [{ way: 'drawn-back', mass: gained }];
          if (slip > 0 && middle > 180 && middle < 360 && exhaust.most === 0 && intake.last > 0 && gained <= -1e-7) return [{ way: 'pushed-back', mass: -gained }];
          if (slip < 0 && middle > 540 && exhaust.most === 0 && intake.last > 0 && gained <= -1e-7) return [{ way: 'let-out', mass: -gained }];
          return [];
        })();
        expect(flow.map(({ way, mass }) => ({ way, mass })), where).toEqual(expected);
        for (const { way } of expected) seen[way] = (seen[way] ?? 0) + 1;
        // 排気弁が早く開いたこと: 正転の膨張で、大気圧より高く、開いた後にガスが 0.1 mg 以上減ったとき（2dS-01）
        const opening = events.find(({ kind }) => kind === 'exhaust-open');
        const at = opening === undefined ? null : trace(engine, from)!.points.find(({ state }) => state.angle === opening.angle)!.state;
        const pressure = at === null ? null : inspect(engine, at).pressure;
        const isHigh = slip < 0 && isForward && next.omega !== 0 && opening !== undefined && opening.angle < 540 && pressure! > AMBIENT.pressure;
        const isEarly = isHigh && at!.chambers[0].mass - next.chambers[0].mass >= 1e-7;
        expect(opened, where).toEqual(isEarly ? [{ kind: 'opened-early', angle: opening.angle, lead: -15 * slip, pressure }] : []);
        if (isEarly) seen['opened-early'] = (seen['opened-early'] ?? 0) + 1;
        if (isHigh && !isEarly) seen['高い圧力で開いたが、出ていかなかった'] = (seen['高い圧力で開いたが、出ていかなかった'] ?? 0) + 1;
        if (opening !== undefined && slip < 0 && isForward && pressure! <= AMBIENT.pressure) seen['低い圧力で開いた'] = (seen['低い圧力で開いた'] ?? 0) + 1;
        if (!isForward) seen['逆転'] = (seen['逆転'] ?? 0) + 1;
        // どのできごとも、話題か、できごとの行に、1 回だけ書く
        const { story } = watched;
        expect([...toldEvents(story()), ...story().events.map(({ kind }) => kind)].sort(), where).toEqual(events.map(({ kind }) => kind).sort());
        // 2 つの言語で、同じ数を書く
        const [ja, en] = BOTH.map((language) => watched.lines(language).join('\n')) as [string, string];
        expect(numbersIn(ja), `${where}\n${ja}`).toEqual(numbersIn(en));
        // 燃えたガスの量は計算していないので、出入りしたガスを、そうは呼ばない
        const told = BELT_TOPICS.flatMap((kind) => topicsOf(watched, kind)).length;
        expect(watched.lines().slice(1, 1 + told).join(''), where).not.toMatch(/燃え|力が落ち/);
      }
    }
    expect(Object.keys(seen).sort()).toEqual(['drawn-back', 'let-out', 'opened-early', 'pushed-back', '低い圧力で開いた', '高い圧力で開いたが、出ていかなかった', '逆転'].sort());
  }, 60_000);

  it('ずれても排気行程に入ってから開くなら、「膨張の途中で開きました」と書かない（画面からは作れない弁の時期）', () => {
    // 排気弁が、ずれ無しで 565°、1 コマ早まっても 550° で開く。圧力と出ていく量は、文を書く条件に合う
    const watched = watching(engineOf(belted(-1, (json) => (json.exhaust.open = 565))));
    // 1 回目は、動かし始めたばかりで、まだ燃えていない
    const isBurnt = ({ state, events }: Player['record']): boolean => state.cycle === 1 && events.some(({ kind }) => kind === 'exhaust-open');
    while (!isBurnt(watched.player.record)) watched.player.step();
    const { engine, record } = watched.player;
    const { state: from } = watched.player.recordAt(record.position - 1);
    expect([from.angle, inspect(engine, from).pressure > 2 * AMBIENT.pressure, from.chambers[0].mass - record.state.chambers[0].mass > 1e-7]).toEqual([540, true, true]);
    expect(topicsOf(watched, 'opened-early')).toEqual([]);
  });

  it('大気圧より高いうちに開いても、ガスが入るなら、「出ていきます」と書かない（2dS-01）。5 コマ早い、圧縮比 4、絞り 5%', () => {
    const watched = watch({ slip: -5, ratio: 4, throttle: 0.05 }, 40);
    const { engine, record: { state: from } } = watched.player;
    watched.player.step();
    const { state: next } = watched.player.record;
    const opened = trace(engine, from)!.points.find(({ state }) => state.angle === 425)!.state;
    // 開いた瞬間だけ、大気圧をわずかに越えている。すぐに下回り、排気側からガスが入る
    expect([from.angle, next.angle, inspect(engine, opened).pressure > AMBIENT.pressure, inspect(engine, next).pressure < AMBIENT.pressure, next.chambers[0].mass - opened.chambers[0].mass > 4e-7]).toEqual([420, 435, true, true, true]);
    const [ja, en] = BOTH.map((language) => watched.lines(language).join('\n')) as [string, string];
    expect(kindsOf(watched)).toContain('passed');
    expect(ja).toContain('425° で排気弁が開きました。');
    expect(ja).not.toMatch(/早く|排気側へ|押せる/);
    expect(en).toContain('The exhaust valve opened at 425°.');
    expect(en).not.toMatch(/earlier|escapes|could still push/);
  });

  it.each<[string, Partial<Settings>]>([['進角 −10°・1,500 rpm', { advance: -10 }], ['進角 0°・3,000 rpm', { advance: 0, rpm: 3000 }]])('燃えている間に開いて、その後に圧力が上がるなら、押す力が減るとは書かない（2dD-02）。8 コマ早い、圧縮比 8、%s', (_, changes) => {
    const watched = watch({ slip: -8, ratio: 8, ...changes }, 37);
    const { engine, record: { state: from } } = watched.player;
    watched.player.step();
    const [{ angle, pressure }] = topicsOf(watched, 'opened-early') as [TopicOf<'opened-early'>];
    const { state: next } = watched.player.record;
    // 開いた後にガスは減っていくのに、圧力は上がる
    const opened = trace(engine, from)!.points.find(({ state }) => state.angle === angle)!.state;
    expect([angle, next.angle, next.chambers[0].mass < opened.chambers[0].mass * 0.99, inspect(engine, next).pressure > pressure * 1.1]).toEqual([380, 390, true, true]);
    expect(watched.lines().join()).toMatch(/圧力は、まだ 0\.\d+ MPa あります。ピストンを押せるガスが、ここから排気側へ出ていきます。/);
    expect(watched.lines().join()).not.toMatch(/押す力|抜け|弱ま/);
    expect(watched.lines('en').join()).not.toMatch(/fades|the push/);
  });

  it('点火なし・絞り 12.4%・3 コマの両方の向きで、「燃えた」「押す力」と書かない', () => {
    for (const slip of [3, -3]) {
      const watched = watch({ slip, spark: false, throttle: 0.124, rpm: 1500, load: 0 });
      for (let i = 0; i < 150; i += 1) {
        watched.player.step();
        const told = BELT_TOPICS.flatMap((kind) => topicsOf(watched, kind)).length;
        const text = watched.lines().slice(1, 1 + told).join('');
        expect(text, watched.lines().join('\n')).not.toMatch(/燃え|押す力|押せる/);
      }
    }
  });

  it('すき間のことを書くのは、弁が開いていて、いちばん狭い角度を、区間の中で通り、3 mm より狭いとき。値は、総当たりで探した値と同じ', () => {
    let count = 0;
    for (const changes of [...CASES, { slip: 5, ratio: 9 }, { slip: -5, ratio: 9 }, { slip: 8, ratio: 4 }, { slip: -8, ratio: 4 }, { slip: 0, ratio: 4 }, { slip: 3, ratio: 7 }] satisfies readonly Partial<Settings>[]) {
      const watched = watch(changes);
      const { player } = watched;
      const { engine } = player;
      const { valveTrain } = engine;
      for (let i = 0; i < 100; i += 1) {
        const from = player.record.state;
        player.step();
        const { state: next } = player.record;
        if (player.halt !== null || inspect(engine, next).valves!.collision !== null) break;
        const [start, end] = [from.angle, next.angle + (next.cycle - from.cycle) * CYCLE];
        const steps = 3000;
        const at = (valve: 'intake' | 'exhaust', step: number): number => valveTrain!.clearanceAt(valve, (((start + ((end - start) * step) / steps) % CYCLE) + CYCLE) % CYCLE);
        const lows = (['exhaust', 'intake'] as const).map((valve) => {
          const gaps = Array.from({ length: steps + 1 }, (_, step) => at(valve, step));
          const clearance = Math.min(...gaps);
          return { valve, clearance, step: gaps.indexOf(clearance) };
        });
        const isOpen = ({ valve, step }: (typeof lows)[number]): boolean => valveTrain!.liftAt(valve, start + ((end - start) * step) / steps) > 1e-9;
        const [low] = [...lows].sort((a, b) => a.clearance - b.clearance);
        // 端に近すぎて、総当たりでは決まらないものは、見ない
        if (low!.step > 0 && low!.step < 3) continue;
        const isTold = next.omega !== 0 && low!.step > 0 && low!.step < steps && low!.clearance < 3e-3 && isOpen(low!);
        const told = topicsOf(watched, 'narrow');
        const where = JSON.stringify([changes, i, start, end, low]);
        expect(told.length, where).toBe(Number(isTold));
        if (!isTold) continue;
        count += 1;
        expect(told[0]!.valve, where).toBe(low!.valve);
        expect(Math.abs(told[0]!.clearance - low!.clearance), where).toBeLessThan(1e-8);
        expect(watched.lines()[1], where).toContain(clearanceText({ clearance: told[0]!.clearance, isHit: false }, TEXTS.ja));
        // もう片方の弁の、狭い角度を、書き落としていない（どちらも 3 mm 未満の区間は無い）
        const other = lows.find(({ valve }) => valve !== low!.valve)!;
        expect(other.step > 0 && other.step < steps && other.clearance < 3e-3 && isOpen(other), where).toBe(false);
      }
    }
    expect(count).toBeGreaterThan(20);
  }, 60_000);

  it('逆転して通っても、すき間のことは書く。早い・遅いのことは書かない', () => {
    // 4 コマ遅れを、弱く蹴る。圧縮の途中で逆転し、吸気の初めへ戻って、上死点を逆向きに越える
    const watched = watch({ slip: 4, from: 'kick', rpm: 300, inertia: 0.05, load: 0 });
    const texts: string[] = [];
    for (let i = 0; i < 80 && watched.player.halt === null; i += 1) {
      watched.player.step();
      if (watched.player.record.state.omega < 0) texts.push(...BELT_TOPICS.flatMap((kind) => topicsOf(watched, kind).map(({ kind }) => kind)));
    }
    expect(new Set(texts)).toEqual(new Set(['narrow']));
  });

  it('区間の読み取り: 当たって終われば、当たった弁の 0。ベルトの無い実験では null（SHR-05）', () => {
    const read = (engine: Engine, from: State): ValveNews | null => valveNewsIn(engine, trace(engine, from)!);
    const both = crash(engineOf(overlapped(-1, 6.725317815201886))).player;
    expect(read(both.engine, both.recordAt(both.record.position - 1).state)?.narrowest).toMatchObject({ valves: ['exhaust', 'intake'], clearance: 0, isHit: true });
    const late = rebuilt({ slip: 4 });
    const { player } = watching(late, 11);
    expect(read(late, player.record.state)).toEqual({ narrowest: { valves: ['exhaust'], angle: expect.closeTo(711.7, 1), clearance: expect.closeTo(0.73e-3, 5), isHit: false }, opened: null });
    for (const id of SAMPLE_IDS) {
      if (id === BELT) continue;
      const { engine } = build(id);
      expect([id, read(engine, initialState(engine))]).toEqual([id, null]);
    }
  });
});

describe('角度の書き方（9.6）', () => {
  it('当たった角度は 2 桁。目盛りの上なら、小数を書かない', () => {
    expect([704.980649, 716.902589, 720, 3.1].map(f.fineDegrees)).toEqual(['704.98°', '716.90°', '720°', '3.10°']);
  });
});
