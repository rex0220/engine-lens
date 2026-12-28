import { describe, expect, it } from 'vitest';
import { AMBIENT, type ChamberState, type EngineEvent, initialState, inspect, type State, trace, type Trace } from '../src/engine';
import { type Charge, type HydrogenNews, isBackfire, newsIn, type Story, type Topic } from '../src/explain';
import { SAMPLE_IDS } from '../src/samples';
import { build, type Settings, settingsOf } from '../src/share/experiment';
import { LANGUAGES, type Language, returnedText, tellStory, TEXTS } from '../src/text';
import * as f from '../src/text/format';
import { createPlayer, type Player } from '../src/ui/model/player';
import { createRecent } from '../src/ui/model/recent';
import { createTeller } from '../src/ui/model/teller';
import { backfire, engineOf, HYDROGEN, toldEvents, withState } from './helpers';

// 水素の、吸気中の着火・バックファイア・直噴の解説（docs/architecture.md 8.6、GEN-04・UI-18・PHY-15）。

const BOTH = Object.keys(LANGUAGES) as Language[];
type HydrogenId = 'backfire-1' | 'hydrogen-idle-1';
type TopicOf<K extends Topic['kind']> = Extract<Topic, { readonly kind: K }>;

interface Watched {
  readonly player: Player;
  readonly story: () => Story;
  /** 見出し・話題・できごとの行 */
  readonly lines: (language?: Language) => readonly string[];
}
function watching(player: Player): Watched {
  const teller = createTeller(player, createRecent(player));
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
/** 組み替えて、`count` 区間進める */
function watch(changes: Partial<Settings> = {}, count = 0, id: HydrogenId = 'backfire-1'): Watched {
  const player = createPlayer(build(id, { ...settingsOf(id), ...changes }).engine);
  for (let i = 0; i < count; i += 1) player.step();
  return watching(player);
}
/** いまの記録の区間を、計算し直したもの */
function tracedOf({ player }: Watched): Trace {
  const result = trace(player.engine, player.recordAt(player.record.position - 1).state);
  if (result === null) throw new Error('計算し直せません');
  return result;
}
const topicOf = <K extends Topic['kind']>({ story }: Watched, kind: K): TopicOf<K> => {
  const found = story().topics.find((topic) => topic.kind === kind);
  if (found === undefined) throw new Error(`${kind} の話題がありません`);
  return found as TopicOf<K>;
};
const pressureIn = ({ player }: Watched, state: State): number => inspect(player.engine, state).pressure;
const kinds = (events: readonly EngineEvent[]): readonly string[] => events.map(({ kind }) => kind);

/** 直噴で、火花を切ったもの。前の回の、燃えていない水素に、次の吸気で火が付く */
const UNLIT = { supply: 'direct', spark: false } as const;
/** 900 ℃ の重いはずみ車を、ゆっくり回す。1 区間に、何度も火が付く */
const HOT = { spot: 900, rpm: 100, inertia: 5 } as const;
/** 逆転して、吸気弁がまた開いた後にも火が付き、火が付いた区間で止まる（`hydrogen-idle-1`） */
const BACK = { from: 'kick', spot: 900, rpm: 100, inertia: 0.2, advance: 60, load: 0 } as const;
/** 火は付かず、前の区間の火でガスが戻っている間に止まる（`hydrogen-idle-1`） */
const STUCK = { from: 'kick', spot: 900, rpm: 100, inertia: 0.05, load: 5 } as const;

describe('吸気中の着火とバックファイアの文（8.6、GEN-04、2cB-01・2cR-04）', () => {
  it.each<[string, Partial<Settings>, number, readonly string[], readonly string[]]>([
    ['火が付き、同じ区間でガスが戻った', {}, 3,
      ['31.2° で、熱い所に触れた混合気に火が付きました。吸気弁は、まだ開いています。圧力は 0.082 MPa から 0.188 MPa に上がり、7.8 mg のガスが吸気側へ戻りました（バックファイア）。'],
      ['At 31.2°, the mixture touching the hot spot ignited. The intake valve is still open. The pressure rose from 0.082 MPa to 0.188 MPa, and 7.8 mg of gas went back into the intake (backfire).']],
    ['続きの区間で燃え終わり、ガスが戻った', {}, 4,
      ['47.9° で燃え終わりました。火が付いてから 1.9 ms です。この区間で、3.6 mg のガスが吸気側へ戻りました（バックファイア）。'],
      ['The burn ended at 47.9°, 1.9 ms after the fuel ignited. In this section, 3.6 mg of gas went back into the intake (backfire).']],
    ['付いたばかりで、まだ何も変わっていない', {}, 9,
      ['134.2° で、熱い所に触れた混合気に火が付きました。吸気弁は、まだ開いています。'],
      ['At 134.2°, the mixture touching the hot spot ignited. The intake valve is still open.']],
    ['できごとの無い、続きの区間で戻った', {}, 10,
      ['この区間で、5.5 mg のガスが吸気側へ戻りました（バックファイア）。'],
      ['In this section, 5.5 mg of gas went back into the intake (backfire).']],
    ['下死点に着いた区間で戻った', {}, 12,
      ['この区間で、0.3 mg のガスが吸気側へ戻りました（バックファイア）。', '180° で下死点に着きました。'],
      ['In this section, 0.3 mg of gas went back into the intake (backfire).', 'The piston reached bottom dead center at 180°.']],
    ['戻ったのは 0.1 mg 未満で、まだ燃えている', {}, 14,
      ['204.1° で、熱い所に触れた混合気に火が付きました。吸気弁は、まだ開いています。圧力は、この区間の終わりまでに 0.102 MPa に上がりました。吸気側へ戻ったガスは、0.1 mg 未満です。残りは、まだ燃えています。'],
      ['At 204.1°, the mixture touching the hot spot ignited. The intake valve is still open. The pressure rose to 0.102 MPa by the end of this section. The gas that went back into the intake was less than 0.1 mg. The rest is still burning.']],
    ['吸気弁が閉じてから燃え終わり、その前に戻っていた', {}, 15,
      ['220° で吸気弁が閉じました。吸気の間に火が付いて、空気も使いました。残った空気は 0.2 mg です。水素は、体積の 0.1% です。', '220.8° で燃え終わりました。火が付いてから 1.9 ms です。この区間で、0.2 mg のガスが吸気側へ戻りました（バックファイア）。'],
      ['The intake valve closed at 220°. The mixture had ignited during the intake and used up air, so 0.2 mg of air is left. Hydrogen is 0.1% of the volume.', 'The burn ended at 220.8°, 1.9 ms after the fuel ignited. In this section, 0.2 mg of gas went back into the intake (backfire).']],
    ['火花を出したが、水素が残っていない', {}, 24,
      ['355° で点火しましたが、燃える水素は、ほとんどありません。吸気の間に、もう燃えています。'],
      ['The spark fired at 355°, but there is almost no hydrogen to burn. It had already burned during the intake.']],
    ['燃え終わったが、1 度も戻らなかった', { rpm: 1000, throttle: 0.124 }, 105,
      ['120.2° で、熱い所に触れた混合気に火が付きました。吸気弁は、まだ開いています。圧力は 0.071 MPa までで、大気圧を超えず、ガスは吸気側へ戻りませんでした。'],
      ['At 120.2°, the mixture touching the hot spot ignited. The intake valve is still open. The pressure reached only 0.071 MPa, below atmospheric pressure, so no gas went back into the intake.']],
    ['まだ燃えていて、戻った量がちょうど 0。戻らなかったとは、まだ書かない', { spot: 530 }, 7,
      ['102.4° で、熱い所に触れた混合気に火が付きました。吸気弁は、まだ開いています。圧力は、この区間の終わりまでに 0.074 MPa に上がりました。残りは、まだ燃えています。'],
      ['At 102.4°, the mixture touching the hot spot ignited. The intake valve is still open. The pressure rose to 0.074 MPa by the end of this section. The rest is still burning.']],
    ['直噴', { supply: 'direct' }, 15,
      ['220° で吸気弁が閉じ、水素を 6.4 mg 噴きました。圧力は 0.100 MPa から 0.142 MPa に上がりました。空気は、もう 220.3 mg 入っています。'],
      ['The intake valve closed at 220°, and 6.4 mg of hydrogen was injected. The pressure rose from 0.100 MPa to 0.142 MPa. The 220.3 mg of air was already in.']],
    ['火が付かずに、吸気弁が閉じた', { spot: 400 }, 15,
      ['220° で吸気弁が閉じました。空気は 169.3 mg です。水素が体積の 28.1% を占め、そのぶん空気が入れません。'],
      ['The intake valve closed at 220°, with 169.3 mg of air inside. Hydrogen takes up 28.1% of the volume, which keeps that much air out.']],
    ['1 区間に 2 回付き、前の火も続いていた', HOT, 2,
      ['18.8° で燃え終わりました。火が付いてから 13.8 ms です。', 'この区間で 2 回、熱い所に触れた混合気に火が付きました。最後は 28.2° です。吸気弁は、まだ開いています。圧力は 0.100 MPa から 0.101 MPa に上がりました。この区間で、4.2 mg のガスが吸気側へ戻りました（バックファイア）。'],
      ['The burn ended at 18.8°, 13.8 ms after the fuel ignited.', 'The mixture touching the hot spot ignited 2 times in this section, the last time at 28.2°. The intake valve is still open. The pressure rose from 0.100 MPa to 0.101 MPa. In this section, 4.2 mg of gas went back into the intake (backfire).']],
    ['付いたのは 1 回で、前の火が燃え終わった後。戻った量には、前の火の分も入る', { rpm: 300 }, 2,
      ['18.7° で燃え終わりました。火が付いてから 6.1 ms です。', '24.0° で、熱い所に触れた混合気に火が付きました。吸気弁は、まだ開いています。圧力は 0.099 MPa から 0.112 MPa に上がりました。この区間で、7.4 mg のガスが吸気側へ戻りました（バックファイア）。'],
      ['The burn ended at 18.7°, 6.1 ms after the fuel ignited.', 'At 24.0°, the mixture touching the hot spot ignited. The intake valve is still open. The pressure rose from 0.099 MPa to 0.112 MPa. In this section, 7.4 mg of gas went back into the intake (backfire).']],
    ['前の火は無く、この区間で 2 回付いた', { from: 'kick', rpm: 500 }, 38,
      ['この区間で 2 回、熱い所に触れた混合気に火が付きました。最後は 28.9° です。吸気弁は、まだ開いています。圧力は 0.100 MPa から 0.101 MPa に上がりました。この区間で、7.3 mg のガスが吸気側へ戻りました（バックファイア）。'],
      ['The mixture touching the hot spot ignited 2 times in this section, the last time at 28.9°. The intake valve is still open. The pressure rose from 0.100 MPa to 0.101 MPa. In this section, 7.3 mg of gas went back into the intake (backfire).']],
    ['付いた後、同じ区間で吸気弁が閉じた', { rpm: 1000, throttle: 0.124 }, 15,
      ['217.5° で、熱い所に触れた混合気に火が付きました。吸気弁が閉じる前です。圧力は、この区間の終わりまでに 0.058 MPa に上がりました。残りは、まだ燃えています。'],
      ['At 217.5°, the mixture touching the hot spot ignited. The intake valve had not closed yet. The pressure rose to 0.058 MPa by the end of this section. The rest is still burning.']],
  ])('%s', (_, changes, count, ja, en) => {
    const watched = watch(changes, count);
    expect(watched.lines().slice(1, 1 + ja.length)).toEqual(ja);
    expect(watched.lines('en').slice(1, 1 + en.length)).toEqual(en);
  });

  it('この区間で付いて燃え終わったものは、話題にせず、できごとの行に書く。前の火の燃え終わりだけが、話題になる', () => {
    const watched = watch({ rpm: 100 }, 2);
    expect(tracedOf(watched).events.map(({ kind }) => kind)).toEqual(['burn-end', 'intake-ignition', 'burn-end', 'intake-ignition']);
    expect(watched.story().topics.map(({ kind }) => kind)).toEqual(['burnt', 'intake-lit', 'torque']);
    expect(watched.lines().at(-1)).toBe('できごと: 28.7° 燃え終わり');
  });

  it('180° より前に弁が閉じても、前の回の火花から数えて「点火から」と書かない', () => {
    // 吸気弁が 150° で閉じるエンジン。2 サイクル目より後は、180° まで、前の回の火花の印が残っている
    const engine = engineOf(backfire((json) => {
      json.hotSpot = 560;
      json.intake.close = 150;
      json.start.rpm = 800;
    }));
    const player = createPlayer(engine);
    for (let i = 0; i < 107; i += 1) player.step();
    const watched = watching(player);
    expect(player.recordAt(106).state.chambers[0]).toMatchObject({ fired: true });
    expect(watched.lines()[1]).toMatch(/^155\.6° で燃え終わりました。火が付いてから [\d.]+ ms です。/);
  });

  it('逆向きに回って付いたら、「まだ開いています」とは書かない。もう 1 度開いたところなので', () => {
    const watched = watch(BACK, 16, 'hydrogen-idle-1');
    expect(watched.lines().slice(0, 2)).toEqual(['1 サイクル目の圧縮行程の角度を、燃えながら逆向きに（225° → 210°）', '210.5° で、熱い所に触れた混合気に火が付きました。吸気弁は、開いています。圧力は、この区間の終わりまでに 0.084 MPa に上がりました。残りは、まだ燃えています。']);
    expect(watched.lines('en')[1]).toContain('The intake valve is open.');
    expect(watched.lines().at(-1)).toBe('できごと: 220° 吸気弁が開く');
  });

  it('圧力の文は、火が付いた区間では、トルクの文に替える。直噴の区間では、書かない。どちらも、もう書いてある', () => {
    const topics = (changes: Partial<Settings>, count: number): readonly string[] => watch(changes, count).story().topics.map(({ kind }) => kind);
    expect([topics({}, 3), topics({}, 4), topics({}, 10), topics({ supply: 'direct' }, 15), topics({ spot: 400 }, 15)]).toEqual([
      ['intake-lit', 'torque', 'energy'], ['burnt', 'pressure', 'energy'], ['returned', 'pressure', 'energy'], ['charged', 'account', 'energy'], ['charged', 'account', 'pressure'],
    ]);
  });

  it('吸い込んでいるガスを、「燃えているガス」とは書かない', () => {
    let count = 0;
    for (const changes of [{}, HOT, { rpm: 1000, throttle: 0.124 }, UNLIT]) {
      const watched = watch(changes);
      for (let i = 0; i < 100 && watched.player.halt === null; i += 1) {
        watched.player.step();
        const pressure = watched.story().topics.find((topic) => topic.kind === 'pressure');
        if (pressure?.way !== 'draw-in') continue;
        if (tracedOf(watched).points.some(({ state }) => state.chambers[0].burn !== null)) count += 1;
        expect(watched.lines().join()).not.toContain('燃えているガスを吸い込み');
      }
    }
    expect(count).toBeGreaterThan(3);
  });

  it('戻った量は 3 通り。ちょうど 0 は「0 mg」、0.1 mg に届かなければ「0.1 mg 未満」（2cR-04）', () => {
    expect([0, 1e-12, 0.99999e-7, 1e-7, 7.78e-6].map((mass) => returnedText(mass, TEXTS.ja))).toEqual(['0 mg', '0.1 mg 未満', '0.1 mg 未満', '0.1 mg', '7.8 mg']);
    expect(returnedText(1e-9, TEXTS.en)).toBe('less than 0.1 mg');
  });

  it('圧力が上がったかどうかは、書いた桁（0.001 MPa）で決める。戻った量と、燃え終わったかとの組み合わせ（GEN-04）', () => {
    const lit: TopicOf<'intake-lit'> = { kind: 'intake-lit', angle: 31.2, count: 1, valve: 'open', from: 0.0821e6, highest: 0.188e6, isLow: false, isOver: true, isOnly: true, returned: 0 };
    const told = (changes: Partial<typeof lit>): string => tellStory({ ...watch().story(), topics: [{ ...lit, ...changes }] }, TEXTS.ja).topics[0]!.split('。').slice(2, -1).join('。');
    const same = { highest: 0.0824e6, isLow: true };
    expect([
      told({ returned: 1e-6 }), told({ returned: 1e-6, isOver: false }), told({ returned: 1e-6, isOnly: false }), told({ returned: 1e-6, ...same }),
      told({ returned: 1e-9 }), told({ returned: 1e-9, isOver: false }), told({ returned: 1e-9, ...same }), told({ returned: 1e-9, isOver: false, ...same }),
      told({}), told({ isOver: false }), told(same), told({ isOver: false, ...same }), told({ highest: 0.0824e6 }),
    ]).toEqual([
      '圧力は 0.082 MPa から 0.188 MPa に上がり、1.0 mg のガスが吸気側へ戻りました（バックファイア）',
      '圧力は 0.082 MPa から 0.188 MPa に上がり、1.0 mg のガスが吸気側へ戻りました（バックファイア）',
      '圧力は 0.082 MPa から 0.188 MPa に上がりました。この区間で、1.0 mg のガスが吸気側へ戻りました（バックファイア）',
      'この区間で、1.0 mg のガスが吸気側へ戻りました（バックファイア）',
      '圧力は 0.082 MPa から 0.188 MPa に上がりました。吸気側へ戻ったガスは、0.1 mg 未満です',
      '圧力は、この区間の終わりまでに 0.188 MPa に上がりました。吸気側へ戻ったガスは、0.1 mg 未満です。残りは、まだ燃えています',
      '吸気側へ戻ったガスは、0.1 mg 未満です',
      '吸気側へ戻ったガスは、0.1 mg 未満です。残りは、まだ燃えています',
      '圧力は 0.082 MPa から 0.188 MPa に上がりました。ガスは、吸気側へ戻りませんでした',
      '圧力は、この区間の終わりまでに 0.188 MPa に上がりました。残りは、まだ燃えています',
      '圧力は 0.082 MPa までで、大気圧を超えず、ガスは吸気側へ戻りませんでした',
      '',
      'ガスは、吸気側へ戻りませんでした',
    ]);
  });
});

describe('吸気弁が閉じたときと、火花の文（8.6、2cB-02・2cB-03）', () => {
  it('残った空気の理由は、火が付いたかと、入れ方で分ける。直噴では、どちらの理由も書かない', () => {
    for (const [changes, count, said] of [[{}, 15, 'used'], [{ spot: 400 }, 15, 'room'], [{ supply: 'direct' }, 15, null], [UNLIT, 63, null]] as const) {
      const watched = watch(changes, count);
      const text = watched.lines().join();
      expect([changes, topicOf(watched, 'charged').charge.isLit]).toEqual([changes, said === 'used' || changes === UNLIT]);
      expect([changes, text.includes('空気も使いました'), text.includes('そのぶん空気が入れません')]).toEqual([changes, said === 'used', said === 'room']);
    }
  });

  it('絞りが全閉で、水素も空気も入っていなければ、水素のせいで空気が入れないとは書かない（2cD-03）', () => {
    const watched = watch({ throttle: 0 }, 15);
    const { charge } = topicOf(watched, 'charged');
    expect([charge.air, charge.share, charge.isLit, charge.injection]).toEqual([0, 0, false, null]);
    expect(watched.lines()[1]).toBe('220° で吸気弁が閉じました。空気は 0.0 mg です。水素は、体積の 0.0% です。');
    expect(watched.lines('en')[1]).toBe('The intake valve closed at 220°, with 0.0 mg of air inside. Hydrogen is 0.0% of the volume.');
    // 0.1% と出るなら、場所を取っている。境目は、画面に出す桁
    const told = (share: number, language: Language): string => tellStory({ ...watched.story(), topics: [{ ...topicOf(watched, 'charged'), charge: { ...charge, share } }] }, TEXTS[language]).topics.join();
    expect([0.00049, 0.00051].map((share) => told(share, 'ja').includes('そのぶん空気が入れません'))).toEqual([false, true]);
    expect([0.00049, 0.00051].map((share) => told(share, 'en').includes('keeps that much air out'))).toEqual([false, true]);
  });

  it('直噴の前と後の圧力は、吸気弁の閉じる角度が、区間の終わりのどれだけ近くにあっても、同じ時刻に並ぶ 2 点の値（2cC-01）', () => {
    for (const close of [195.000001, 209.9, 209.999998, 209.999999, 209.9999995, 210, 210.0000005, 210.000001, 220, 224.999999, 225]) {
      const player = createPlayer(engineOf(backfire((json) => { json.supply = 'direct'; json.intake.close = close; })));
      const isInjected = (): boolean => kinds(player.record.events).includes('injection');
      while (!isInjected()) player.step();
      const watched = watching(player);
      const { points, next } = tracedOf(watched);
      const pairs = points.flatMap(({ state }, i) => (i > 0 && state.time === points[i - 1]!.state.time ? [[points[i - 1]!.state, state] as const] : []));
      expect([close, pairs.length]).toEqual([close, 1]);
      const [before, after] = pairs[0]!;
      expect([before.chambers[0].fuel < after.chambers[0].fuel, before.angle, next.angle - before.angle <= 15]).toEqual([true, after.angle, true]);
      const { charge } = topicOf(watched, 'charged');
      expect([close, charge.injection?.from, charge.injection?.to]).toEqual([close, pressureIn(watched, before), pressureIn(watched, after)]);
      expect(charge.injection!.to / charge.injection!.from).toBeGreaterThan(1.3);
    }
  });

  it('同じ区間で、火が付いてから噴いても、読むのは、水素が増えたほうの 2 点（2cC-01）', () => {
    const player = createPlayer(engineOf(backfire((json) => { json.supply = 'direct'; json.intake.close = 160; json.hotSpot = 504; json.cylinders[0].compressionRatio = 4; })));
    player.control({ spark: false });
    const isBoth = (): boolean => ['intake-ignition', 'injection'].every((kind) => kinds(player.record.events).includes(kind));
    for (let count = 0; count < 100 && !isBoth(); count += 1) player.step();
    expect(isBoth()).toBe(true);
    const watched = watching(player);
    const { points } = tracedOf(watched);
    const pairs = points.flatMap(({ state }, i) => (i > 0 && state.time === points[i - 1]!.state.time ? [[points[i - 1]!.state, state] as const] : []));
    expect(pairs.map(([before, after]) => before.chambers[0].fuel < after.chambers[0].fuel)).toEqual([false, true]);
    const { charge } = topicOf(watched, 'charged');
    expect([charge.injection?.from, charge.injection?.to]).toEqual(pairs[1]!.map((state) => pressureIn(watched, state)));
  });

  it('噴射の無いときの空気の量と水素の割合は、閉じた後も燃えていても、弁の閉じた瞬間の値（2cS-01）', () => {
    for (const close of [195.000001, 209.9, 209.999998, 209.999999, 210, 210.000001, 220]) {
      const player = createPlayer(engineOf(backfire((json) => { json.intake.close = close; })));
      const closed = (): EngineEvent | undefined => player.record.events.find(({ kind }) => kind === 'intake-close');
      while (closed() === undefined) player.step();
      const watched = watching(player);
      const { points } = tracedOf(watched);
      const airAt = (state: State) => { const { air, share } = inspect(player.engine, state).hydrogen!; return [air, share]; };
      const at = points.filter(({ state }) => state.angle === close).at(-1)!;
      const { charge } = topicOf(watched, 'charged');
      expect([close, charge.isLit, charge.injection, charge.air, charge.share]).toEqual([close, true, null, ...airAt(at.state)]);
      // 区間の終わりの直前で閉じた例では、終わりの値と違う。同じなら、取り違えても分からない
      if (close === 209.999999) expect(airAt(points.at(-1)!.state)[0]).toBeLessThan(charge.air);
    }
  });

  it('440〜700 ℃ の、どの温度でも、言うことが中身と合う', () => {
    const seen: string[] = [];
    for (let spot = 440; spot <= 700; spot += 10) {
      const watched = watch({ spot }, 15);
      const { charge } = topicOf(watched, 'charged');
      const text = watched.lines().join();
      expect([spot, text.includes('空気も使いました'), text.includes('そのぶん空気が入れません')]).toEqual([spot, charge.isLit, !charge.isLit]);
      for (let i = 0; i < 9; i += 1) watched.player.step();
      const spark = watched.lines().find((line) => line.startsWith('355° で点火しました')) ?? '';
      // 火花の直前の水素が、理論混合気の 1% に満たないときだけ、そう書く
      const at = tracedOf(watched).points.find(({ state }) => state.angle === 355)!.state.chambers[0];
      const isEmpty = at.fuel < (0.01 * 0.028292) * at.mass;
      expect([spot, spark.includes('ほとんどありません'), spark.includes('吸気の間に、もう燃えています'), spark.includes('かけて燃えます')]).toEqual([spot, isEmpty, isEmpty && charge.isLit, !isEmpty]);
      seen.push(`${spot} ${charge.isLit ? '付いた' : '付かない'} ${isEmpty ? '残らない' : '残る'}`);
    }
    // 530 ℃ は、付いても残る。600 ℃ は、付いて残らない
    expect(seen).toContain('530 付いた 残る');
    expect(seen).toContain('600 付いた 残らない');
    expect(new Set(seen.map((each) => each.slice(4)))).toEqual(new Set(['付かない 残る', '付いた 残る', '付いた 残らない']));
  });

  it('水素がほとんど無くても、吸気中に火が付いていなければ、「もう燃えています」とは書かない', () => {
    const { player } = watch({ spot: 400 }, 23);
    const { state } = player.record;
    const empty = withState(state, {}, { fuel: 0 });
    const other = watching(createPlayer(player.engine, { opening: { state: empty } }));
    other.player.step();
    expect(other.lines()[1]).toBe('355° で点火しましたが、燃える水素は、ほとんどありません。');
    expect(other.lines('en')[1]).toBe('The spark fired at 355°, but there is almost no hydrogen to burn.');
    expect(other.lines()[0]).not.toContain('燃焼中');
  });

  it('燃え終わりの「点火から」は、火花で付いた火だけ', () => {
    const since = (changes: Partial<Settings>, count: number, id?: HydrogenId): string => topicOf(watch(changes, count, id), 'burnt').since;
    expect([since({ supply: 'direct' }, 25), since({}, 4), since({}, 15), since(UNLIT, 50)]).toEqual(['spark', 'ignition', 'ignition', 'ignition']);
    // 2 サイクル目の吸気でも、前の回に火花を出している（`fired` が真）が、「点火から」とは書かない
    const watched = watch({}, 48);
    expect(watched.player.record.state.chambers[0].fired).toBe(true);
    do watched.player.step(); while (!watched.story().topics.some(({ kind }) => kind === 'burnt'));
    expect([watched.player.record.state.angle < 180, watched.player.record.state.chambers[0].fired, topicOf(watched, 'burnt').since]).toEqual([true, true, 'ignition']);
    expect(watch({ supply: 'direct' }, 25).lines()[1]).toBe('371.5° で燃え終わりました。点火から 1.9 ms です。');
  });

  it('吸気中の火が燃え残ったまま、同じ区間で火花が出ても、火花のことは、火花のときの中身で決める', () => {
    // 285° で、吸気中に付いた火がもうすぐ燃え終わる。火花は 300° で、水素は残っていない
    const { player } = watch({ rpm: 4000, advance: 60 }, 19);
    const { state } = player.record;
    expect(state.angle).toBe(285);
    const duration = 0.002;
    const burning = withState(state, {}, { burn: { age: duration * 0.9, duration }, fuel: 0.012 * 0.028292 * state.chambers[0].mass, hydrogen: { burned: state.chambers[0].hydrogen!.burned, lit: 'settled' } });
    const other = watching(createPlayer(player.engine, { opening: { state: burning } }));
    other.player.step();
    expect(kinds(other.player.record.events)).toEqual(['burn-end', 'spark']);
    expect(other.lines().slice(1, 3)).toEqual([expect.stringMatching(/^2\d\d\.\d° で燃え終わりました。火が付いてから 2\.0 ms です。$/), '300° で点火しましたが、燃える水素は、ほとんどありません。吸気の間に、もう燃えています。']);
  });
});

/** 1 区間の、書いた数と、書いたできごとを、計算し直した値と比べる */
function checkSection(watched: Watched): { readonly isBack: boolean } {
  const { player } = watched;
  const { events, points, returned } = tracedOf(watched);
  const mass = returned[0]!;
  const story = watched.story();
  const where = `${player.record.position}: ${watched.lines().join(' | ')}`;
  // 「バックファイア」は、0.1 mg 以上戻った区間だけに、1 回だけ
  for (const [language, word] of [['ja', 'バックファイア'], ['en', 'backfire']] as const) expect(watched.lines(language).join().split(word).length - 1, where).toBe(mass >= 1e-7 ? 1 : 0);
  if (mass >= 1e-7) expect(where).toContain(`${f.mass(mass)} のガスが吸気側へ戻りました`);
  // できごとは、見出しか話題か、できごとの行に、必ず 1 回だけ出る。燃えるものの無い火花の、燃え終わりは書かない
  const named = (kind: string): string => (kind === 'injection' ? 'hydrogen-injection' : kind);
  const isEmpty = points.every(({ state }) => state.chambers[0].burn === null || !inspect(player.engine, state).burning);
  const expected = kinds(events).filter((kind) => !(isEmpty && kind === 'burn-end')).map(named).sort();
  expect([...toldEvents(story), ...story.events.map(({ kind }) => kind)].sort(), where).toEqual(expected);
  expect(story.topics.length, where).toBeGreaterThan(0);
  expect(story.topics.length, where).toBeLessThanOrEqual(3);
  for (const topic of story.topics) {
    if (topic.kind === 'intake-lit') {
      const lit = events.filter(({ kind }) => kind === 'intake-ignition');
      // 燃え始めた点のうち、最後のもの
      const at = points.map(({ state }) => state.chambers[0].burn?.age === 0).lastIndexOf(true);
      const pressures = points.slice(at).map(({ state }) => pressureIn(watched, state));
      expect([topic.count, topic.angle, topic.returned], where).toEqual([lit.length, lit.at(-1)!.angle || 720, mass]);
      expect(points[at]!.state.angle, where).toBeCloseTo(lit.at(-1)!.angle, 9);
      expect([topic.from, topic.highest], where).toEqual([pressures[0], Math.max(...pressures)]);
      expect(topic.isLow, where).toBe(topic.highest <= AMBIENT.pressure);
      expect(topic.isOver, where).toBe(player.record.state.chambers[0].burn === null);
    }
    if (topic.kind === 'charged') {
      // 閉じた角度の点のうち、最後のもの
      const { state } = points.filter((point) => point.state.angle === topic.angle).at(-1)!;
      const { hydrogen } = inspect(player.engine, state);
      expect([topic.charge.air, topic.charge.share, topic.charge.isLit], where).toEqual([hydrogen!.air, hydrogen!.share, state.chambers[0].hydrogen!.lit !== 'none']);
      const { injection } = topic.charge;
      const injected = events.find((event) => event.kind === 'injection');
      expect(injection?.mass, where).toBe(injected?.kind === 'injection' ? injected.injected : undefined);
      if (injection !== null) {
        // 噴く直前の点は、同じ時刻で、水素がちょうどそのぶん少ない
        const before = points.filter((point) => point.state.angle === topic.angle).at(-2)!.state;
        expect(state.chambers[0].fuel - before.chambers[0].fuel, where).toBeCloseTo(injection.mass, 15);
        expect([injection.from, injection.to], where).toEqual([before, state].map((each) => pressureIn(watched, each)));
      }
    }
  }
  return { isBack: mass >= 1e-7 };
}
/** 水素では使わない言葉（2cB-05） */
const UNUSED = /ノッキング|軽油|自然に火が付|自然着火|着火待ち|燃える燃料|調速機|先で、|knock|diesel|by itself|not lit yet|fuel to burn|governor/;

describe('書いた数と、計算した値（8.6、GEN-04・UI-18、2cB-01・2cB-05）', () => {
  it.each<[string, HydrogenId, Partial<Settings>, number, number | null]>([
    ['水素のアイドル', 'hydrogen-idle-1', {}, 200, 0],
    ['バックファイア。止まるまで', 'backfire-1', {}, 700, 128],
    ['直噴', 'backfire-1', { supply: 'direct' }, 200, 0],
    ['直噴で、火花なし。止まるまでに書く区間は 25（2cR-02）', 'backfire-1', UNLIT, 700, 25],
    ['530 ℃', 'backfire-1', { spot: 530 }, 200, null],
    ['1 区間に何度も付く', 'backfire-1', HOT, 100, null],
    ['1,000 rpm・絞り 12.4%', 'backfire-1', { rpm: 1000, throttle: 0.124 }, 300, null],
    ['逆転した後にも付き、付いた区間で止まる', 'hydrogen-idle-1', BACK, 100, null],
    ['戻っている間に止まる', 'hydrogen-idle-1', STUCK, 100, null],
  ])('%s', (_, id, changes, limit, back) => {
    const watched = watch(changes, 0, id);
    const { player } = watched;
    let count = 0;
    while (player.halt === null && player.record.position < limit) {
      const before = player.record;
      player.step();
      if (player.record === before) break;
      if (checkSection(watched).isBack) count += 1;
      for (const language of BOTH) expect(watched.lines(language).join('\n')).not.toMatch(UNUSED);
      expect(watched.lines().join()).not.toMatch(/NaN|undefined|null|Infinity/);
    }
    if (back !== null) expect(count).toBe(back);
  });

  it('直噴で火花なしの、5 サイクル目の 210° → 225° で、押し戻されただけのガスを、バックファイアとは書かない（2cR-02）', () => {
    const watched = watch(UNLIT, 4 * 48 + 15);
    expect([watched.player.record.state.cycle, watched.player.record.state.angle, tracedOf(watched).returned[0]]).toEqual([4, 225, 0]);
    expect(watched.lines().join()).not.toContain('戻り');
  });

  it('1 つ戻っても、2 つの記録だけから始めても、同じ文になる（8.6）', () => {
    for (const [changes, count] of [[{}, 3], [{}, 4], [{}, 10], [{}, 14], [{}, 15], [{}, 24], [{ supply: 'direct' }, 15], [HOT, 2]] as const) {
      const watched = watch(changes, count);
      const first = watched.lines()[1];
      watched.player.step();
      watched.player.stepBack();
      expect(watched.lines()[1]).toBe(first);
      const { player } = watched;
      const other = watching(createPlayer(player.engine, { opening: { state: player.record.state, before: player.recordAt(count - 1).state } }));
      expect([changes, count, other.lines()[1]]).toEqual([changes, count, first]);
    }
  });
});

describe('速さが 0 になったところ（8.6、7.6）', () => {
  it('収支の次に、火が付いたことを書く', () => {
    const watched = watch(BACK, 19, 'hydrogen-idle-1');
    expect(watched.lines()[0]).toBe('1 サイクル目の吸気行程の角度で停止（180° → 169.3°）');
    expect(watched.story().topics.map(({ kind }) => kind)).toEqual(['held', 'account', 'intake-lit']);
    expect(watched.lines()[3]).toMatch(/^この区間で 4 回、.*最後は 169\.4° です。吸気弁は、開いています。.*（バックファイア）。$/);
  });

  it('火は付かず、戻っただけなら、そのことを書く', () => {
    const watched = watch(STUCK, 2, 'hydrogen-idle-1');
    expect(watched.story().topics.map(({ kind }) => kind)).toEqual(['held', 'account', 'returned']);
    expect(watched.lines()[3]).toBe('この区間で、13.2 mg のガスが吸気側へ戻りました（バックファイア）。');
  });

  it('行程の初めの記録が無くて、入りきらなければ、収支の断りより、火が付いたことを残す', () => {
    for (const [changes, count, kind] of [[BACK, 19, 'intake-lit'], [STUCK, 2, 'returned']] as const) {
      const { player } = watch(changes, count, 'hydrogen-idle-1');
      // 直前の記録の無い共有 URL と同じに、この区間の初めから始める。下死点から始まる区間は、途中の角度から
      const from = player.recordAt(count - 1).state;
      const middle = from.angle % 180 === 0 ? trace(player.engine, from)!.points[1]!.state : from;
      const other = watching(createPlayer(player.engine, { opening: { state: middle } }));
      other.player.step();
      expect(other.player.record.state.omega).toBe(0);
      expect(other.story().topics.map((topic) => topic.kind)).toEqual(['held', 'account', kind]);
      checkSection(other);
    }
    // 火が付いていなければ、いままでどおり、断りを書く
    const { player } = watch({ from: 'kick', rpm: 100, supply: 'direct', spot: 200 }, 0);
    player.step();
    const other = watching(createPlayer(player.engine, { opening: { state: trace(player.engine, player.record.state)!.points[1]!.state } }));
    while (other.player.record.state.omega !== 0) other.player.step();
    expect(other.story().topics.map(({ kind }) => kind)).toEqual(['held', 'account', 'partial']);
  });

  it('圧縮の途中で止まれば、点火の前か後かを、ガソリンと同じ言葉で書く', () => {
    const watched = watch({ from: 'kick', spot: 900, rpm: 200, inertia: 0.2, advance: 40 }, 11);
    expect(watched.lines()[0]).toBe('1 サイクル目の圧縮行程で逆転（330° → 340.9°）');
    expect(watched.lines()[2]).toBe('320° での点火の後です。圧力は 0.51 MPa まで上がりました。');
  });
});

describe('始まりと、`Run` の間（8.6、GEN-04）', () => {
  it('始まりに、仮の値と、計算していない 2 つのことを書く。2 つの言語とも。ほかの実験には書かない', () => {
    for (const id of SAMPLE_IDS) {
      const player = createPlayer(build(id).engine);
      const has = (language: Language): boolean => watching(player).lines(language).join('\n').includes(TEXTS[language].story.hydrogen.assumed);
      expect([id, ...BOTH.map(has)]).toEqual([id, HYDROGEN.includes(id), HYDROGEN.includes(id)]);
    }
    for (const id of HYDROGEN as readonly HydrogenId[]) {
      expect(watch({}, 0, id).lines()[2]).toBe('熱い所の温度は、仮の値です。吸気管の中の燃え広がりと、吸気弁が閉じた後の早すぎる着火は、計算していません。');
      expect(watch({}, 0, id).lines('en')[2]).toMatch(/assumed value\..*intake pipe.*too early after the intake valve closes.*not calculated\.$/);
      expect(watch({ supply: 'direct' }, 0, id).lines().join()).not.toMatch(/起きません|起きない/);
    }
  });

  it('直近の大きなできごとに、吸気中の着火と、水素の噴射を書く。軽油の「噴射」とは、名前を分ける', () => {
    const running = (changes: Partial<Settings>): ReadonlySet<string> => {
      const player = createPlayer(build('backfire-1', { ...settingsOf('backfire-1'), ...changes }).engine);
      const teller = createTeller(player, createRecent(player));
      player.setSlowness(200);
      player.run();
      const seen = new Set<string>();
      for (let i = 0; i < 60 * 60; i += 1) {
        player.advance(1 / 60, () => true);
        teller.advance(1 / 60);
        const topic = teller.story?.topics.at(-1);
        if (topic?.kind !== 'latest') continue;
        seen.add(tellStory(teller.story!, TEXTS.ja).topics.at(-1)!);
        expect(tellStory(teller.story!, TEXTS.en).topics.at(-1)).toContain({ 'intake-ignition': 'ignition during intake', 'hydrogen-injection': 'hydrogen injection', spark: 'spark' }[topic.event as string]);
      }
      return seen;
    };
    const [port, direct] = [running({}), running({ supply: 'direct' })];
    expect([...port].some((line) => /^直近の吸気中の着火は、1 サイクル目の \d+\.\d° です。$/.test(line))).toBe(true);
    expect([...direct]).toContain('直近の水素の噴射は、1 サイクル目の 220° です。');
    expect([...port, ...direct].filter((line) => /直近の噴射|自然着火/.test(line))).toEqual([]);
  });
});

describe('途中の値からの読み取り（UI-18、8.5）', () => {
  it('水素でない実験では、何も読まない（SHR-05）', () => {
    for (const id of SAMPLE_IDS) {
      const { engine } = build(id);
      expect([id, newsIn(engine, trace(engine, initialState(engine))!, 0) === null]).toEqual([id, !HYDROGEN.includes(id)]);
    }
  });

  it('逆向きに回って 710° で弁が閉じたときは、「閉じたときの空気」にしない', () => {
    const { player } = watch({ spot: 400 }, 1);
    const from = withState(player.record.state, { angle: 0, omega: -60 });
    const result = trace(player.engine, from)!;
    expect([kinds(result.events), result.next.angle]).toEqual([['intake-close'], 705]);
    const { charge, fire, spark, returned } = newsIn(player.engine, result, 0) as HydrogenNews;
    expect([charge, fire, spark, returned]).toEqual([null, null, null, 0]);
    // 220° を逆向きに通るのは、「開く」
    const opened = trace(player.engine, withState(player.record.state, { angle: 225, omega: -60 }))!;
    expect([kinds(opened.events), newsIn(player.engine, opened, 0)?.charge]).toEqual([['intake-open'], null]);
  });

  it('速さ 0 から正転で閉じても読む。直噴でなければ、噴いたものは無い', () => {
    const { player } = watch({ spot: 400 }, 14, 'hydrogen-idle-1');
    const content = player.record.state.chambers[0] as ChamberState;
    const from = withState(player.record.state, { angle: 219, omega: 0 }, { energy: content.energy / 3 });
    const { charge } = newsIn(player.engine, trace(player.engine, from)!, 0) as HydrogenNews;
    expect(charge).toMatchObject({ isLit: false, injection: null } satisfies Partial<Charge>);
    expect([charge!.air > 2e-5, charge!.air < 1e-4, charge!.share > 0.2]).toEqual([true, true, true]);
  });

  it('火花の燃える時間は、火花のときの値。火花の無い区間では null', () => {
    const watched = watch({ supply: 'direct' }, 24);
    const result = tracedOf(watched);
    const at = result.points.filter(({ state }) => state.chambers[0].burn?.age === 0).at(-1)!.state;
    expect(newsIn(watched.player.engine, result, 0)!.spark).toEqual({ duration: at.chambers[0].burn!.duration, isReal: true });
    expect(newsIn(watched.player.engine, tracedOf(watch({}, 3)), 0)!.spark).toBeNull();
    expect(newsIn(watched.player.engine, tracedOf(watch({}, 24)), 0)!.spark?.isReal).toBe(false);
  });

  it('`isBackfire` の境目と、文の「0.1 mg」は、同じ値', () => {
    expect([isBackfire(1e-7), f.mass(1e-7)]).toEqual([true, '0.1 mg']);
  });
});
