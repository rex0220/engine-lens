import { describe, expect, it } from 'vitest';
import { type Engine, inspect, type State } from '../src/engine';
import { explain, explainRun, type Passage, type Story, type Topic, type Way } from '../src/explain';
import { wayOf } from '../src/explain/way';
import { type SampleId } from '../src/samples';
import { sampleEngine } from '../src/share/experiment';
import { tellStory, TEXTS } from '../src/text';
import { createPlayer, type Player } from '../src/ui/model/player';
import { createRecent, type Recent } from '../src/ui/model/recent';
import { changed, engineOf, move, SINGLES, withState } from './helpers';

const steps = (player: Player, count: number): Player => {
  for (let i = 0; i < count; i += 1) player.step();
  return player;
};
const started = (id: SampleId, count = 0): Player => steps(createPlayer(sampleEngine(id)), count);
/** 速さが 0 になるまで進める */
function untilZero(player: Player): Player {
  for (let i = 0; i < 200; i += 1) {
    player.step();
    if (player.record.state.omega === 0) return player;
  }
  throw new Error('速さが 0 になりません');
}
const recents = new WeakMap<Player, Recent>();
const sectionsOf = (player: Player): readonly Passage[] => {
  const recent = recents.get(player) ?? createRecent(player);
  recents.set(player, recent);
  const { near, far } = recent.at(player.record.position);
  return [...far, ...near];
};
/** いまの記録の解説 */
function storyOf(player: Player): Story {
  const { engine, record, halt, oldest } = player;
  const before = record.position > oldest ? player.recordAt(record.position - 1).state.controls : null;
  return explain(engine, { record, before, sections: sectionsOf(player), halt }, 0);
}
const topic = <K extends Topic['kind']>({ topics }: Story, kind: K): Extract<Topic, { kind: K }> => {
  const found = topics.find((each) => each.kind === kind);
  if (found === undefined) throw new Error(`話題 ${kind} がありません: ${topics.map((each) => each.kind).join()}`);
  return found as Extract<Topic, { kind: K }>;
};
const kinds = ({ topics }: Story): readonly string[] => topics.map(({ kind }) => kind);
const energy = (engine: Engine, state: State): number => inspect(engine, state).kineticEnergy;
const words = (player: Player): string => {
  const { headline, topics, events } = tellStory(storyOf(player), TEXTS.ja);
  return [headline, ...topics, events ?? ''].join('\n');
};
const headlineOf = (player: Player): string => tellStory(storyOf(player), TEXTS.ja).headline;

describe('ガスの仕事の言い分け（GEN-04、1B-04・1R-05）', () => {
  /** 設計書 5.9 の表。容積、仕事の符号、質量の順 */
  const TABLE: readonly (readonly [way: Way, from: number, to: number, work: number, mass: number])[] = [
    ['compress', 270, 285, -1, 1],
    ['push-out', 270, 285, -1, 0.9],
    ['push-against', 270, 285, -1, 1.1],
    ['stretch', 285, 270, -1, 1],
    ['draw-in', 285, 270, -1, 1.1],
    ['pull', 285, 270, -1, 0.9],
    ['expand', 285, 270, 1, 1],
    ['expand', 285, 270, 1, 0.9],
    ['atmosphere', 270, 285, 1, 1],
    ['atmosphere', 270, 285, 1, 1.1],
  ];
  it.each(TABLE)('%s: %d° → %d°、仕事 %d、質量 %d 倍', (way, start, end, work, mass) => {
    const engine = sampleEngine('idle-1');
    const { state } = started('idle-1').record;
    const { balance } = move(engine, state);
    const from = withState(state, { angle: start });
    const next = withState(from, { angle: end }, { mass: from.chambers[0].mass * mass });
    expect(wayOf(engine, { from, next, balance: { ...balance, chambers: [{ ...balance.chambers[0], gasWork: work }] } }, 0)).toBe(way);
  });

  it('軽いはずみ車が 300° → 285° に戻る間は、弁が閉じているので「吸い込む」と書かない', () => {
    const player = started('light-flywheel-1', 25);
    expect(headlineOf(player)).toBe('1 サイクル目の圧縮行程の角度を、逆向きに（300° → 285°）');
    expect(topic(storyOf(player), 'pressure').way).toBe('stretch');
    expect(words(player)).not.toContain('吸い込');
  });

  it('アイドルの排気に「押し縮める」と書かない。どの記録でも「混合気」と書かない', () => {
    const player = started('idle-1');
    for (let i = 0; i < 100; i += 1) {
      player.step();
      const text = words(player);
      if (text.includes('排気行程')) expect(text).not.toContain('押し縮め');
      expect(text).not.toContain('混合気');
    }
  });

  it('行程の収支は、合計と同じ符号の区間のうち、いちばん大きいものの言い方にする', () => {
    // 膨張の終わりには、ガスを引き伸ばし、開いた排気弁から吸い込む
    const player = started('idle-1', 36);
    const { account } = topic(storyOf(player), 'account');
    expect([account.stroke, account.way, account.isNet]).toEqual(['expansion', 'expand', true]);
    const parts = sectionsOf(player).slice(-12).map(({ balance }) => balance.gasWork);
    expect(account.gas).toBeCloseTo(parts.reduce((sum, work) => sum + work, 0), 9);
    expect(parts.some((work) => work < 0)).toBe(true);
    // 吸気は、ずっと吸い込むだけ
    expect(topic(storyOf(started('idle-1', 12)), 'account').account).toMatchObject({ stroke: 'intake', way: 'draw-in', isNet: false, count: 12 });
  });
});

describe('逆転と停止（GEN-04、UI-04）', () => {
  it('軽いはずみ車: 圧縮の初めの勢いと、使った相手と、いちばん勢いを失った行程を書く', () => {
    const player = untilZero(started('light-flywheel-1'));
    const { engine, record } = player;
    const story = storyOf(player);
    expect(kinds(story)).toEqual(['account', 'ignition', 'worst']);
    const { account, extent } = topic(story, 'account');
    // 状態から別に求めた、運動エネルギーの差と合う
    const [start, bottom] = [player.recordAt(0).state, player.recordAt(12).state];
    expect([bottom.angle, extent, account.after]).toEqual([180, 'whole', 0]);
    expect(account.before).toBe(energy(engine, bottom));
    expect(account.gas - account.resistance).toBeCloseTo(energy(engine, record.state) - energy(engine, bottom), 6);
    expect(topic(story, 'ignition').phase).toBe('before');
    const worst = topic(story, 'worst');
    expect([worst.ago, worst.among, worst.account.stroke]).toEqual([1, 2, 'intake']);
    expect(worst.account.before - worst.account.after).toBeCloseTo(energy(engine, start) - energy(engine, bottom), 9);
    expect(tellStory(story, TEXTS.ja)).toEqual({
      headline: '1 サイクル目の圧縮行程で逆転（315° → 327.8°）',
      topics: [
        '圧縮行程の初めに 4.3 J あった勢いは、ガスを押し縮めるのに差し引き 0.51 J、摩擦と負荷に 3.8 J 使われて、無くなりました。',
        '点火の前です。',
        '直近の 2 つの行程で、いちばん勢いを失ったのは、1 つ前の吸気行程です。27.4 J のうち、23.1 J を失いました。',
      ],
      events: null,
    });
  });

  it('早すぎる点火: 点火した角度と、そこからの最高圧力を書く。いまの行程がいちばん失ったなら、比べは書かない', () => {
    const player = untilZero(started('early-spark-1'));
    const story = storyOf(player);
    expect(kinds(story)).toEqual(['account', 'ignition']);
    const ignition = topic(story, 'ignition');
    if (ignition.phase !== 'after') throw new Error('点火の後です');
    expect(ignition.angle).toBe(320);
    expect(ignition.highest).toBe(Math.max(...sectionsOf(player).map(({ highestPressure }) => highestPressure)));
    expect(topic(story, 'account').account).toMatchObject({ way: 'compress', isNet: false });
    // 燃え終わりは、残りのできごとに書く。逆転は、見出しに書いてある
    expect(story.events.map(({ kind }) => kind)).toEqual(['burn-end']);
    expect(words(player)).toContain('320° での点火の後です。圧力は 9.35 MPa まで上がりました。');
  });

  it('逆向きに回る区間: トルクが負でも、ガスが勢いを足したと書く（1B-04）', () => {
    const player = steps(untilZero(started('light-flywheel-1')), 1);
    const { engine } = player;
    const story = storyOf(player);
    expect(story.headline).toMatchObject({ kind: 'section', stroke: 'compression', isBackward: true, ending: null, end: 315 });
    expect(topic(story, 'pressure').way).toBe('expand');
    const torque = topic(story, 'torque');
    expect(torque).toMatchObject({ relation: 'far-above', isBackward: true });
    expect(torque.net).toBeLessThan(0);
    const { change, after } = topic(story, 'energy');
    expect(change).toBeGreaterThan(2);
    expect([change, after]).toEqual([energy(engine, player.record.state), energy(engine, player.record.state)]);
    expect(words(player)).toContain('正味トルクは -6.5 N·m（負が逆向き）です。');
  });

  it('逆向きから正転に戻る、逆向きのまま止まる', () => {
    const player = untilZero(untilZero(started('light-flywheel-1')));
    expect(headlineOf(player)).toBe('1 サイクル目の圧縮行程の角度で、正転に戻る（270° → 261.8°）');
    const story = storyOf(player);
    // 点火の前か後かは、正転の圧縮だけに書く
    expect(kinds(story)).toEqual(['account', 'worst']);
    expect(topic(story, 'account').account.before).toBe(0);
    expect(words(player)).toContain('速さ 0 から、ガスが膨らんで押したぶんの差し引き 1.56 J を受け取り、摩擦と負荷に 1.56 J 使い、また速さが 0 になりました。');
    untilZero(untilZero(player));
    expect(headlineOf(player)).toBe('1 サイクル目の圧縮行程の角度で停止（300° → 292.7°）');
    expect(kinds(storyOf(player))).toEqual(['held', 'account', 'worst']);
    expect(words(player)).toContain('3 つ前の圧縮行程です。4.3 J を、すべて失いました。');
  });

  it('燃えながらの逆転: 逆向きに燃え終わる区間も書く', () => {
    const player = untilZero(createPlayer(engineOf(changed('early-spark-1', (json) => Object.assign(json.start, { rpm: 400, advance: 60 })))));
    expect(player.record.state.chambers[0].burn).not.toBeNull();
    expect(storyOf(player).headline).toMatchObject({ ending: 'reversed', isBurning: true });
    expect(words(player)).toContain('300° での点火の後です。');
    player.step();
    const story = storyOf(player);
    expect(kinds(story)).toEqual(['burnt', 'pressure', 'energy']);
    expect(topic(story, 'pressure')).toMatchObject({ way: 'expand', isBurning: true });
    expect(words(player)).toContain('燃えているガスが膨らんで押し、圧力は 3.03 から 2.21 MPa に下がりました。');
  });

  it('燃えながら逆向きに回る区間の見出し', () => {
    const player = untilZero(createPlayer(engineOf(changed('early-spark-1', (json) => Object.assign(json.start, { rpm: 400, advance: 50 })))));
    player.step();
    expect(player.record.state.chambers[0].burn).not.toBeNull();
    expect(headlineOf(player)).toMatch(/^1 サイクル目の圧縮行程の角度を、燃えながら逆向きに（/);
  });

  it('負荷での停止: 書く限度は摩擦＋負荷で、inspect() の抵抗ではない（1B-05）。弁が開いたままでも書ける', () => {
    const player = started('idle-1', 5);
    player.control({ load: 1000 });
    untilZero(player);
    const { engine, record } = player;
    const { torque, stopped } = inspect(engine, record.state);
    const story = storyOf(player);
    expect([stopped, headlineOf(player)]).toEqual([true, '1 サイクル目の吸気行程で停止（75° → 90.0°）']);
    expect(topic(story, 'held')).toEqual({ kind: 'held', gas: Math.abs(torque.gas), limit: engine.friction + 1000 });
    expect(Math.abs(torque.resistance)).toBeLessThan(20);
    const { account } = topic(story, 'account');
    expect(account.before).toBe(energy(engine, player.recordAt(0).state));
    expect(account).toMatchObject({ stroke: 'intake', way: 'draw-in', after: 0 });
    expect(words(player)).toContain('摩擦と負荷で支えられる 1,001.2 N·m を越えません。');
  });

  it('ガスが勢いを足しても止まったときは、足したぶんも書く', () => {
    const player = started('idle-1', 30);
    player.control({ load: 300 });
    untilZero(player);
    expect(topic(storyOf(player), 'account').account.gas).toBeGreaterThan(30);
    expect(words(player)).toContain('膨張行程の初めに 246.4 J あった勢いは、ガスが膨らんで押したぶんの差し引き 36.2 J を足しても、摩擦と負荷に 282.6 J 使われて、無くなりました。');
    expect(words(player)).toContain('できごと: 500° 排気弁が開く');
  });

  it('点火の角度は、いまの圧縮行程から取る。前のサイクルの点火と取り違えない', () => {
    const player = started('kick-start-1', 50);
    player.control({ advance: 60, load: 20 });
    untilZero(player);
    expect(player.record.state).toMatchObject({ cycle: 2 });
    const sparks = sectionsOf(player).flatMap(({ events }) => events).filter(({ kind }) => kind === 'spark').map(({ angle }) => angle);
    expect([sparks.length > 1, sparks[0] === 300]).toEqual([true, false]);
    expect(topic(storyOf(player), 'ignition')).toMatchObject({ phase: 'after', angle: 300 });
    expect(topic(storyOf(player), 'account').account.count).toBe(12);
  });

  it('点火を切ってあれば、そう書く', () => {
    const player = started('light-flywheel-1');
    player.control({ spark: false });
    untilZero(player);
    expect(topic(storyOf(player), 'ignition').phase).toBe('off');
  });

  it('比べるのは、直近の 4 行程だけ', () => {
    const player = started('idle-1', 104);
    player.control({ load: 20 });
    untilZero(player);
    const { ago, among, account } = topic(storyOf(player), 'worst');
    expect(headlineOf(player)).toContain('4 サイクル目の吸気行程で停止');
    // 直近の 4 行程（圧縮・膨張・排気・吸気）の中で、別に求めた失った量と比べる
    const { engine } = player;
    const all = [180, 360, 540, 720].map((angle) => {
      for (let at = player.record.position; at > 0; at -= 1) {
        const { state, cause } = player.recordAt(at);
        if (cause.type === 'section' && state.cycle * 720 + state.angle === 2 * 720 + angle) return energy(engine, state);
      }
      throw new Error('記録がありません');
    }) as [number, number, number, number];
    const lost = [all[0] - all[1], all[1] - all[2], all[2] - all[3], all[3]];
    const most = Math.max(...lost);
    expect([among, ago]).toEqual([4, 3 - lost.indexOf(most)]);
    expect(account.before - account.after).toBeCloseTo(most, 9);
  });
});

describe('記録が足りないとき（1A-10・1B-02）', () => {
  it('行程の初めまで届かなければ、届いた範囲だけを書き、Reset を案内する。その行程は比べに入れない', () => {
    const player = untilZero(createPlayer(sampleEngine('light-flywheel-1'), { limit: 5 }));
    const story = storyOf(player);
    expect(kinds(story)).toEqual(['account', 'partial', 'ignition']);
    expect(topic(story, 'account')).toMatchObject({ extent: 'part', account: { start: 270, count: 4 } });
    expect(topic(story, 'account').account.before).toBe(energy(player.engine, player.recordAt(player.oldest).state));
    expect(topic(story, 'partial').why).toBe('lost');
    expect(words(player)).toContain('270° で 6.9 J あった勢いは、');
    expect(words(player)).toContain('「Reset」で始めから動かすと見られます。途中で操作していれば、同じ動きにはなりません。');
  });

  it('欠けた行程は、いちばん勢いを失っていても、比べに入れない', () => {
    // 吸気行程の途中（45°）から残っている
    const player = untilZero(createPlayer(sampleEngine('light-flywheel-1'), { limit: 20 }));
    expect(sectionsOf(player)[0]!.from.angle).toBe(45);
    expect(kinds(storyOf(player))).toEqual(['account', 'ignition']);
  });

  it('直前の 1 区間しか無ければ、そう断る。弁の開閉では「○° から ○° までに」と書く', () => {
    const player = steps(createPlayer(sampleEngine('idle-1'), { limit: 2 }), 15);
    expect(topic(storyOf(player), 'partial').why).toBe('only');
    expect(words(player)).toContain('210° から 225° までに、');
    expect(words(player)).toContain('これは、直前の区間だけの収支です。');
  });

  it('いちばん古い記録と、渡された状態から始めた記録には、回転数と勢いだけを書く', () => {
    const player = steps(createPlayer(sampleEngine('idle-1'), { limit: 1 }), 5);
    expect(headlineOf(player)).toBe('残っている、いちばん古い記録（75°）');
    expect(kinds(storyOf(player))).toEqual(['standing']);
    const { record } = player;
    const opened = explain(player.engine, { record: { ...record, cause: { type: 'opened' } }, before: null, sections: [], halt: null }, 0);
    expect([opened.headline, kinds(opened)]).toEqual([{ kind: 'opened', angle: 75 }, ['standing']]);
  });
});

describe('見出し（UI-04、1B-11）', () => {
  it('0° に着く区間は 720° と書き、上死点も 720° とする', () => {
    const player = started('idle-1', 48);
    expect(player.record.state).toMatchObject({ cycle: 1, angle: 0 });
    expect(headlineOf(player)).toBe('1 サイクル目の排気行程（705° → 720°）');
    expect(words(player)).toContain('720° で上死点に着きました。');
    expect(headlineOf(steps(player, 1))).toBe('2 サイクル目の吸気行程（0° → 15°）');
  });

  it('180° に着く区間は吸気、180° から出る区間は圧縮', () => {
    expect(headlineOf(started('idle-1', 12))).toBe('1 サイクル目の吸気行程（165° → 180°）');
    expect(headlineOf(started('idle-1', 13))).toBe('1 サイクル目の圧縮行程（180° → 195°）');
  });

  it('始めた所より前は「n サイクル前」と書く', () => {
    const engine = sampleEngine('idle-1');
    const tellBackward = (cycle: number): string => {
      const from = withState(started('idle-1').record.state, { cycle, angle: 600, omega: -100 });
      const { next, events, balance } = move(engine, from);
      const section: Passage = { from, next, events, balance, highestPressure: 1e5, burn: null };
      const story = explain(engine, { record: { position: 1, cause: { type: 'section' }, state: next, events }, before: null, sections: [section], halt: null }, 0);
      return tellStory(story, TEXTS.ja).headline;
    };
    expect([1, 0, -1, -10].map(tellBackward)).toEqual([
      '2 サイクル目の排気行程の角度を、逆向きに（600° → 585°）',
      '1 サイクル目の排気行程の角度を、逆向きに（600° → 585°）',
      '始めた所より 1 サイクル前の排気行程の角度を、逆向きに（600° → 585°）',
      '始めた所より 10 サイクル前の排気行程の角度を、逆向きに（600° → 585°）',
    ]);
  });
});

describe('話題の選び方（UI-04）', () => {
  it('始まりには、回転数と勢いと、Step の使い方を書く', () => {
    const player = started('kick-start-1');
    expect(tellStory(storyOf(player), TEXTS.ja)).toEqual({
      headline: '始まり（180°）',
      topics: ['回転数は 700 rpm、勢い（運動エネルギー）は 134.3 J です。', '「Step ▶」を押すと、クランクが 15° 進みます。'],
      events: null,
    });
  });

  it('点火と燃え終わり: 角度と、燃える時間と、圧力の変化。上死点は、できごとの行に回す', () => {
    const player = started('idle-1', 24);
    const story = storyOf(player);
    expect(kinds(story)).toEqual(['spark', 'pressure', 'energy']);
    const { burn } = player.record.state.chambers[0];
    expect(topic(story, 'spark')).toEqual({ kind: 'spark', angle: 350, duration: burn!.duration });
    expect(story.events).toEqual([{ kind: 'top-dead-center', angle: 360, cylinder: null }]);
    expect(story.headline).toMatchObject({ isBurning: true });
    steps(player, 2);
    const later = storyOf(player);
    expect(kinds(later)).toEqual(['burnt', 'pressure', 'energy']);
    expect(topic(later, 'burnt').duration).toBe(burn!.duration);
    expect(later.headline).toMatchObject({ isBurning: false });
  });

  it('点火と燃え終わりが同じ区間にあれば、両方を書く', () => {
    // 遅い回転で、進角 14° なら、346° の点火から 360° までに燃え終わる
    const player = createPlayer(engineOf(changed('kick-start-1', (json) => Object.assign(json.start, { rpm: 720, advance: 14, throttle: 0.05 }))));
    for (let i = 0; i < 400 && !player.record.events.some(({ kind }) => kind === 'burn-end'); i += 1) player.step();
    const both = player.record.events.filter(({ kind }) => kind === 'spark' || kind === 'burn-end').length;
    expect(kinds(storyOf(player)).slice(0, both)).toEqual(['spark', 'burnt'].slice(2 - both));
  });

  it('燃える燃料が無ければ、点火してもそう書き、燃焼中とも、燃え終わったとも書かない', () => {
    const player = started('idle-1');
    player.control({ throttle: 0 });
    steps(player, 24);
    expect(player.record.state.chambers[0].burn).not.toBeNull();
    expect(topic(storyOf(player), 'spark').duration).toBeNull();
    expect(words(player)).not.toMatch(/燃焼中|燃えている/);
    for (let i = 0; i < 3; i += 1) {
      player.step();
      expect(words(player)).not.toMatch(/燃焼中|燃えて|燃え終わ/);
    }
  });

  it('弁の開閉では、行程の初めからの収支を書く。下死点では、行程の全体の収支を書く', () => {
    const valve = storyOf(started('idle-1', 15));
    expect(kinds(valve)).toEqual(['passed', 'account', 'pressure']);
    expect(valve.topics.slice(0, 2)).toMatchObject([{ event: 'intake-close', angle: 220 }, { extent: 'so-far', account: { start: 180, end: 225 } }]);
    const center = storyOf(started('idle-1', 12));
    expect(center.topics.slice(0, 2)).toMatchObject([{ event: 'bottom-dead-center', angle: 180 }, { extent: 'whole', account: { start: 0, end: 180 } }]);
    // 上死点と弁が両方あれば、上死点を文にする
    const top = storyOf(started('idle-1', 48));
    expect([topic(top, 'passed').event, top.events]).toEqual(['top-dead-center', [{ kind: 'intake-open', angle: 710, cylinder: null }]]);
  });

  it('ふつうの区間: 圧力と、トルクと、はずみ車の受け取り。値は、状態から読んだものと同じ', () => {
    const player = started('idle-1', 25);
    const { engine, record } = player;
    const story = storyOf(player);
    expect(story.seat).toBeNull();
    const [before, after] = [player.recordAt(24).state, record.state].map((state) => inspect(engine, state)) as [ReturnType<typeof inspect>, ReturnType<typeof inspect>];
    expect(story.topics).toEqual([
      { kind: 'pressure', from: before.pressure, to: after.pressure, way: 'expand', isBurning: true },
      { kind: 'torque', isBackward: false, gas: after.torque.gas, resistance: -after.torque.resistance, net: after.torque.net, relation: 'far-above' },
      { kind: 'energy', degrees: 15, change: after.kineticEnergy - before.kineticEnergy, after: after.kineticEnergy, works: null },
    ]);
  });

  it('トルクの比べ方: 5 倍以上なら「大きく」、差が 0.05 N·m 未満なら「ほぼ釣り合う」、0.05 N·m 未満なら「ほぼ 0」', () => {
    const player = started('idle-1');
    const seen = new Set<string>();
    const ratios: number[] = [];
    for (let i = 0; i < 96; i += 1) {
      if (i === 48) player.control({ load: 2 });
      player.step();
      const story = storyOf(player);
      const found = story.topics.find((each) => each.kind === 'torque');
      if (found === undefined) continue;
      const { gas, net } = inspect(player.engine, player.record.state).torque;
      const needed = gas - net;
      const expected = Math.abs(gas) < 0.05 ? 'none' : gas < 0 ? 'against' : Math.abs(net) < 0.05 ? 'even' : net < 0 ? 'below' : gas >= 5 * needed ? 'far-above' : 'above';
      expect(found.relation).toBe(expected);
      seen.add(found.relation);
      ratios.push(gas / needed);
    }
    expect(ratios.some((ratio) => ratio > 4 && ratio < 5)).toBe(true); // 境目の 5 倍のすぐ下を通っている
    expect([...seen].sort()).toEqual(['above', 'against', 'below', 'even', 'far-above', 'none']);
  });

  it('操作: 変えた値の前と後と、時間が進んでいないこと。止まっていれば、そのわけが先', () => {
    const player = started('idle-1', 4);
    player.control({ throttle: 0.5 });
    expect(tellStory(storyOf(player), TEXTS.ja)).toEqual({ headline: '1 サイクル目の 60° で操作', topics: ['絞りを 12.4% から 50.0% に変えました。時間は進んでいません。'], events: null });
    player.control({ spark: false, advance: 12 });
    expect(words(player)).toContain('進角を 10° から 12° に、点火をオンからオフに変えました。');
    // 前の記録が無ければ、後の値だけ
    const { engine, record } = player;
    const alone = explain(engine, { record, before: null, sections: [], halt: null }, 0);
    expect(tellStory(alone, TEXTS.ja).topics[0]).toContain('進角を 12° に、点火をオフに変えました。');
    const still = untilZero(untilZero(untilZero(untilZero(started('light-flywheel-1')))));
    still.control({ load: 3 });
    expect(kinds(storyOf(still))).toEqual(['held', 'changed']);
  });

  it('点火の前か後か。点火の角度を過ぎてから進角や点火を変えたら、過ぎていると書く（1C-06）', () => {
    const turned = (...changes: readonly Parameters<Player['control']>[0][]): Player => {
      const player = started('light-flywheel-1');
      while (player.record.state.angle < 315) player.step();
      for (const each of changes) player.control(each);
      return untilZero(player);
    };
    expect(words(turned())).toContain('点火の前です。');
    expect(topic(storyOf(turned({ advance: 60 })), 'ignition')).toEqual({ kind: 'ignition', phase: 'missed', angle: 300 });
    expect(words(turned({ advance: 60 }))).toContain('この圧縮では、点火していません。いまの点火の角度（300°）は、もう通り過ぎています。');
    // いまの角度（315°）ちょうどに替えても、点火しない。1° 先なら点火する
    expect(topic(storyOf(turned({ advance: 45 })), 'ignition')).toMatchObject({ phase: 'missed', angle: 315 });
    expect(topic(storyOf(turned({ advance: 44 })), 'ignition')).toMatchObject({ phase: 'after', angle: 316 });
    // 着いた角度（327.8°）より先なら、まだ前
    expect(topic(storyOf(turned({ advance: 32 })), 'ignition')).toEqual({ kind: 'ignition', phase: 'before' });
    expect(topic(storyOf(turned({ advance: 60 }, { spark: false })), 'ignition')).toEqual({ kind: 'ignition', phase: 'off' });
  });

  it('勢いの増減は、動く部品の全体のこと。はずみ車だけなら、逆に増えている区間がある（1C-02）', () => {
    const player = started('balancer-1');
    const { inertia } = player.engine.definition.crankshaft;
    let opposite = 0;
    for (let i = 0; i < 96; i += 1) {
      const { state: from } = player.record;
      player.step();
      const { state: to } = player.record;
      const change = energy(player.engine, to) - energy(player.engine, from);
      const flywheel = (inertia * (to.omega ** 2 - from.omega ** 2)) / 2;
      if (Math.sign(change) !== Math.sign(flywheel)) opposite += 1;
      const found = storyOf(player).topics.find((each) => each.kind === 'energy');
      if (found !== undefined) expect(found.change).toBeCloseTo(change, 9);
      for (const language of ['ja', 'en'] as const) {
        const { headline, topics } = tellStory(storyOf(player), TEXTS[language]);
        expect([headline, ...topics].join()).not.toMatch(/はずみ車|flywheel/);
      }
    }
    expect(opposite).toBeGreaterThan(20);
  });

  it('計算できないときは、理由を先に書く', () => {
    const player = started('idle-1', 25);
    const { engine, record } = player;
    const story = explain(engine, { record, before: null, sections: sectionsOf(player), halt: 'step-limit' }, 0);
    expect(kinds(story)).toEqual(['failed', 'pressure', 'torque']);
    expect(kinds(explain(engine, { record, before: null, sections: sectionsOf(player), halt: 'stopped' }, 0))[0]).toBe('pressure');
  });

  it.each(SINGLES)('%s: 話題は 1〜3 つで、できごとは、見出しか話題か、できごとの行に、必ず 1 回だけ出る', (id) => {
    const player = started(id);
    for (let i = 0; i < 150 && player.halt === null; i += 1) {
      player.step();
      const story = storyOf(player);
      expect(story.topics.length).toBeGreaterThan(0);
      expect(story.topics.length).toBeLessThanOrEqual(3);
      const told = story.topics.flatMap((each): readonly string[] => {
        if (each.kind === 'passed') return [each.event];
        if (each.kind === 'spark') return ['spark'];
        return each.kind === 'burnt' ? ['burn-end'] : [];
      });
      const ending = story.headline.kind === 'section' && story.headline.ending !== null ? [story.headline.ending] : [];
      expect([...told, ...ending, ...story.events.map(({ kind }) => kind)].sort()).toEqual(player.record.events.map(({ kind }) => kind).sort());
    }
  });
});

describe('`Run` の間の解説（UI-04）', () => {
  const runOf = (player: Player): Story => explainRun(player.engine, sectionsOf(player), 0)!;

  it('いまの行程を見出しに、終わったばかりの行程の収支と、直近の大きなできごとを書く', () => {
    expect(explainRun(sampleEngine('idle-1'), [], 0)).toBeNull();
    expect(runOf(started('idle-1', 5))).toMatchObject({ headline: { kind: 'stroke', cycle: 0, stroke: 'intake', isBackward: false }, topics: [{ kind: 'first-stroke' }] });
    expect(runOf(started('idle-1', 12))).toMatchObject({ headline: { stroke: 'compression' }, topics: [{ kind: 'account', isPrevious: true, account: { stroke: 'intake' } }] });
    const later = runOf(started('idle-1', 50));
    expect(later.headline).toEqual({ kind: 'stroke', cycle: 1, stroke: 'intake', isBackward: false });
    expect(later.topics).toMatchObject([{ account: { stroke: 'exhaust', start: 540, end: 720 } }, { kind: 'latest', event: 'spark', cycle: 0, angle: 350 }]);
    expect(tellStory(later, TEXTS.ja).topics[1]).toBe('直近の点火は、1 サイクル目の 350° です。');
  });

  it('逆転した後は、向きと、逆転した角度を書く', () => {
    const player = untilZero(started('light-flywheel-1'));
    // 速さが 0 になったところで、圧縮行程は終わっている
    expect(runOf(player)).toMatchObject({ headline: { stroke: 'compression', isBackward: true }, topics: [{ account: { stroke: 'compression', after: 0 } }, { event: 'reversed' }] });
    player.step();
    // 目盛りの途中から動き出した区間は、15° より短い
    expect(topic(storyOf(player), 'energy').degrees).toBeCloseTo(player.recordAt(player.record.position - 1).state.angle - 315, 9);
    const story = tellStory(runOf(player), TEXTS.ja);
    expect(story.headline).toBe('1 サイクル目の圧縮行程の角度を、逆向きに');
    expect(story.topics).toEqual([
      '1 つ前の圧縮行程の初めに 4.3 J あった勢いは、ガスを押し縮めるのに差し引き 0.51 J、摩擦と負荷に 3.8 J 使われて、無くなりました。',
      '直近の逆転は、1 サイクル目の 327.8° です。',
    ]);
  });

  it('1 つの区間に、点火と逆転の両方があれば、後の逆転を書く', () => {
    const player = untilZero(started('early-spark-1'));
    const sections = sectionsOf(player);
    const last = sections.at(-1)!;
    const reversed = last.events.find(({ kind }) => kind === 'reversed')!;
    const both: Passage = { ...last, events: [{ ...reversed, kind: 'spark', angle: 331 }, reversed] };
    expect(topic(explainRun(player.engine, [...sections.slice(0, -1), both], 0)!, 'latest')).toMatchObject({ event: 'reversed', angle: reversed.angle });
  });

  it('逆向きに 0° か 180° に着いたら、次に進む行程を書く', () => {
    const engine = sampleEngine('idle-1');
    const backTo = (angle: number): Story => {
      const from = withState(started('idle-1').record.state, { cycle: 1, angle: angle + 15, omega: -100 });
      const { next, events, balance } = move(engine, from);
      return explainRun(engine, [{ from, next, events, balance, highestPressure: 1e5, burn: null }], 0)!;
    };
    expect(backTo(180).headline).toMatchObject({ cycle: 1, stroke: 'intake', isBackward: true });
    expect(backTo(0).headline).toMatchObject({ cycle: 0, stroke: 'exhaust', isBackward: true });
    // 初めの記録が欠けた行程は、届いた範囲だけを書く
    expect(backTo(0).topics).toMatchObject([{ kind: 'account', extent: 'part' }]);
    expect(backTo(0).topics).toHaveLength(1);
  });
});
