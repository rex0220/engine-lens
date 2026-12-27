import { describe, expect, it } from 'vitest';
import { type ChamberState, type Engine, type EngineEvent, initialState, inspect, trace, type Trace } from '../src/engine';
import { explainRun, type Ignition, ignitionOf, knockingIn, lagIn, marksIn, type Story, unlitIn } from '../src/explain';
import { delayWords, LANGUAGES, type Language, tellStory, TEXTS } from '../src/text';
import * as f from '../src/text/format';
import { createPlayer, type Player } from '../src/ui/model/player';
import { createRecent, type Recent } from '../src/ui/model/recent';
import { createTeller } from '../src/ui/model/teller';
import { arranged, coldDiesel, diesel, engineOf, type Json, knocking, withState } from './helpers';

// 噴射・自然着火・ノッキングの解説（docs/architecture.md 7.6、GEN-04・UI-17）。

const BOTH = Object.keys(LANGUAGES) as Language[];
const start = (changes: object) => (json: Json): void => void Object.assign(json.start, changes);
const ratio = (value: number, changes: object = {}) => (json: Json): void => {
  json.cylinders[0].compressionRatio = value;
  Object.assign(json.start, changes);
};
/** 圧縮比 25・オクタン価 80。火花が無くても、上死点の後で全部に火が付く */
const hot = (changes: object) => knocking((json) => {
  json.octane = 80;
  ratio(25, changes)(json);
});

interface Watched {
  readonly player: Player;
  readonly recent: Recent;
  readonly story: () => Story;
  /** 見出し・話題・できごとの行 */
  readonly lines: (language?: Language) => readonly string[];
}
/** `count` 区間進める。途中で止まれば、間違いとする */
function watch(json: Json, count = 0): Watched {
  const player = createPlayer(engineOf(json));
  const recent = createRecent(player);
  const teller = createTeller(player, recent);
  for (let i = 0; i < count; i += 1) player.step();
  if (player.halt !== null) throw new Error(`止まりました: ${player.halt}`);
  const story = (): Story => teller.story as Story;
  return {
    player,
    recent,
    story,
    lines: (language = 'ja') => {
      const { headline, topics, events } = tellStory(story(), TEXTS[language]);
      return [headline, ...topics, ...(events === null ? [] : [events])];
    },
  };
}
const eventIn = <K extends EngineEvent['kind']>({ player }: Watched, kind: K): EngineEvent & { readonly kind: K } => {
  const found = player.record.events.find((event) => event.kind === kind);
  if (found === undefined) throw new Error(`${kind} がありません`);
  return found as EngineEvent & { readonly kind: K };
};
const contentOf = ({ player }: Watched): ChamberState => player.record.state.chambers[0];
/** いまの記録の区間を、計算し直したもの */
function tracedOf({ player }: Watched): Trace {
  const result = trace(player.engine, player.recordAt(player.record.position - 1).state);
  if (result === null) throw new Error('計算し直せません');
  return result;
}

describe('ノッキングの文（7.6、GEN-04、2bB-02・2bR-05）', () => {
  it.each<[string, Json, number, string, string]>([
    ['跳ね上がった', knocking(), 26,
      '379.8° で、炎がまだ届いていない 8.5% に、自然に火が付きました（ノッキング）。圧力は 5.80 MPa から 6.01 MPa に跳ね上がりました。',
      'At 379.8°, the 8.5% of the mixture that the flame had not reached ignited by itself (knock). The pressure jumped from 5.80 MPa to 6.01 MPa.'],
    ['上がらない', knocking((json) => { json.octane = 95; }), 26,
      '384.9° で、炎がまだ届いていない 2.3% に、自然に火が付きました（ノッキング）。膨張で下がるほうが速く、圧力は上がりませんでした。',
      'At 384.9°, the 2.3% of the mixture that the flame had not reached ignited by itself (knock). The expansion lowered the pressure faster, so the pressure did not rise.'],
    ['燃え残って、上がった', knocking(start({ advance: 17 })), 25,
      '374.1° で、炎がまだ届いていない 14.4% に、自然に火が付きました（ノッキング）。圧力は 6.82 MPa から、この区間の終わりまでに 7.44 MPa に上がりました。残りは、まだ燃えています。',
      'At 374.1°, the 14.4% of the mixture that the flame had not reached ignited by itself (knock). The pressure rose from 6.82 MPa to 7.44 MPa by the end of this section. The rest is still burning.'],
    ['燃え残って、上がっていない', knocking(start({ advance: 11 })), 26,
      '389.2° で、炎がまだ届いていない 1.7% に、自然に火が付きました（ノッキング）。残りは、まだ燃えています。',
      'At 389.2°, the 1.7% of the mixture that the flame had not reached ignited by itself (knock). The rest is still burning.'],
  ])('%s', (_, json, count, ja, en) => {
    const watched = watch(json, count);
    expect([watched.lines()[1], watched.lines('en')[1]]).toEqual([ja, en]);
    // 書いた数は、できごとと、計算し直した途中の値と同じ
    const { angle, left } = eventIn(watched, 'knock');
    const { highestPressures, surges } = tracedOf(watched);
    const isOver = contentOf(watched).burn === null;
    expect(watched.story().topics[0]).toEqual({ kind: 'knock', angle, left, ...surges[0], isOver });
    expect(surges[0]!.highest).toBeLessThanOrEqual(highestPressures[0]!);
    expect(ja).toContain(`${f.degrees(angle)} で、炎がまだ届いていない ${f.percent(left, 1)} に`);
  });

  it('同じ区間で燃え終わったことは、できごとの行に残す。次の区間で燃え終われば、角度だけを書く', () => {
    expect(watch(knocking(), 26).lines().at(-1)).toBe('できごと: 380.8° 燃え終わり');
    for (const [advance, count, angle] of [[17, 26, '375.1°'], [11, 27, '390.2°'], [30, 25, '360.6°']] as const) {
      const watched = watch(knocking(start({ advance })), count);
      expect([watched.lines()[1], watched.lines('en')[1], watched.lines().length]).toEqual([`${angle} で燃え終わりました。`, `The burn ended at ${angle}.`, 4]);
    }
    // ノッキングしなければ、点火からの時間も書く
    const calm = watch(knocking((json) => { json.octane = 100; }), 24);
    while (!calm.player.record.events.some(({ kind }) => kind === 'burn-end')) calm.player.step();
    expect(calm.lines()[1]).toBe(`${f.degrees(eventIn(calm, 'burn-end').angle)} で燃え終わりました。点火から 4.3 ms です。`);
  });

  it('1 区間に、点火とノッキングの両方があれば、起きた順に書く', () => {
    const watched = watch(hot({}), 24);
    expect(watched.lines().slice(1, 3)).toEqual([
      '346° で点火しました。ノッキングしなければ、4.3 ms かけて燃えます。',
      '358.5° で、炎がまだ届いていない 88.1% に、自然に火が付きました（ノッキング）。圧力は 7.97 MPa から 21.30 MPa に跳ね上がりました。',
    ]);
  });

  it('上がったかどうかは、書いた桁（0.01 MPa）で決める', () => {
    const watched = watch(knocking(), 26);
    const [knock] = watched.story().topics as [Extract<Story['topics'][number], { kind: 'knock' }>];
    const told = (from: number, highest: number, isOver: boolean): string => tellStory({ ...watched.story(), topics: [{ ...knock, from, highest, isOver }] }, TEXTS.ja).topics[0]!.split('。').slice(1, -1).join('。');
    expect([[5.804e6, 5.8049e6], [5.804e6, 5.8051e6], [5.804e6, 5.804e6]].flatMap(([from, highest]) => [true, false].map((isOver) => told(from!, highest!, isOver)))).toEqual([
      '膨張で下がるほうが速く、圧力は上がりませんでした', '残りは、まだ燃えています',
      '圧力は 5.80 MPa から 5.81 MPa に跳ね上がりました', '圧力は 5.80 MPa から、この区間の終わりまでに 5.81 MPa に上がりました。残りは、まだ燃えています',
      '膨張で下がるほうが速く、圧力は上がりませんでした', '残りは、まだ燃えています',
    ]);
  });

  it('1 つ戻っても、共有 URL のように 2 つの記録だけから始めても、同じ文になる', () => {
    for (const [json, count] of [[knocking(), 26], [knocking(start({ advance: 17 })), 25], [knocking(start({ advance: 17 })), 26], [diesel(), 24], [coldDiesel(ratio(18)), 13], [coldDiesel(), 22]] as const) {
      const watched = watch(json, count);
      const first = watched.lines()[1];
      watched.player.step();
      watched.player.stepBack();
      expect(watched.lines()[1]).toBe(first);
      const { player } = watched;
      const other = createPlayer(player.engine, { opening: { state: player.record.state, before: player.recordAt(count - 1).state } });
      expect(tellStory(createTeller(other, createRecent(other)).story as Story, TEXTS.ja).topics[0]).toBe(first);
    }
  });
});

describe('火花より前の自然着火の文（7.6、PHY-12）', () => {
  const early = (changes: object): Json => knocking((json) => {
    json.octane = 80;
    ratio(22, { rpm: 1000, load: 0, advance: 0, ...changes })(json);
  });
  /** 全部に火が付いた区間 */
  function lit(json: Json): Watched {
    const watched = watch(json);
    while (!watched.player.record.events.some(({ kind }) => kind === 'ignition')) watched.player.step();
    return watched;
  }

  it('点火の前なら「点火の前に」、火花が切なら「火花が無いのに」。圧力のことは書かない', () => {
    const before = lit(early({}));
    const { angle } = eventIn(before, 'ignition');
    expect(angle).toBeGreaterThan(330);
    expect(angle).toBeLessThan(360);
    expect([before.lines()[1], before.lines('en')[1]]).toEqual([
      `点火の前に、${f.degrees(angle)} で、混合気の全部に、自然に火が付きました。`,
      `Before the spark, all of the mixture ignited by itself at ${f.degrees(angle)}.`,
    ]);
    const off = lit(early({ spark: false }));
    expect([off.lines()[1], off.lines('en')[1]]).toEqual([
      `火花が無いのに、${f.degrees(eventIn(off, 'ignition').angle)} で、混合気の全部に、自然に火が付きました。`,
      `Without the spark, all of the mixture ignited by itself at ${f.degrees(eventIn(off, 'ignition').angle)}.`,
    ]);
  });

  it('点火の角度を過ぎてから火花を入れても、「点火の前に」とは書かない', () => {
    // 点火を切ったまま点火の角度を通り、その後で入れる。火花は出ない
    const watched = watch(hot({ spark: false }), 24);
    expect(watched.player.record.state.angle).toBe(360);
    watched.player.control({ spark: true });
    watched.player.step();
    expect(watched.lines()[1]).toBe('火花が無いのに、361.3° で、混合気の全部に、自然に火が付きました。');
  });
});

describe('軽油の、噴射と着火の文（7.6、GEN-04、2bB-03・2bR-02・2bR-03）', () => {
  it('同じ区間で付いた。数は、できごとと、噴いた瞬間の状態と同じ', () => {
    const watched = watch(diesel(), 24);
    expect(watched.lines()).toEqual([
      '1 サイクル目の圧縮行程・燃焼中（345° → 360°）',
      '350° で、軽油を 3.9 mg 噴き、4.8° 先の 354.8° で火が付きました。0.86 ms かかりました。噴いた瞬間の空気は 619 ℃ でした。',
      expect.stringMatching(/^燃えているガスを押し縮め、/),
      expect.stringMatching(/^この 15° で、/),
      expect.stringMatching(/^できごと: .*上死点$/),
    ]);
    expect(watched.lines('en')[1]).toBe('At 350°, 3.9 mg of diesel fuel was injected. It ignited 4.8° later, at 354.8°, after 0.86 ms. The air was at 619 ℃ when the fuel was injected.');
    const [injection, ignition] = [eventIn(watched, 'injection'), eventIn(watched, 'ignition')];
    const { engine } = watched.player;
    const at = tracedOf(watched).points.find(({ state }) => state.chambers[0].autoignition?.injected?.age === 0)!;
    expect(watched.story().topics[0]).toEqual({
      kind: 'injected', angle: injection.angle, mass: injection.injected, air: inspect(engine, at.state).temperature,
      lit: { angle: ignition.angle, delay: { angle: ignition.angle - injection.angle, age: ignition.waited!.age } }, hasFuel: true,
    });
    expect(at.state.angle).toBe(350);
    // できごとの行に、同じことを 2 回書かない
    expect(watched.lines().at(-1)).not.toMatch(/噴射|着火/);
  });

  it('噴射だけの区間と、着火だけの区間と、燃え終わり', () => {
    const json = coldDiesel(ratio(18));
    const injected = watch(json, 12);
    expect(injected.lines().slice(0, 2)).toEqual(['1 サイクル目の圧縮行程・着火待ち（345° → 360°）', '350° で、軽油を 4.5 mg 噴きました。噴いた瞬間の空気は 426 ℃ でした。まだ燃えていません。']);
    expect(injected.lines('en').slice(0, 2)).toEqual(['Cycle 1, compression, not lit yet (345° → 360°)', 'At 350°, 4.5 mg of diesel fuel was injected into air at 426 ℃. The fuel is not burning yet.']);
    const lit = watch(json, 13);
    expect(lit.lines().slice(0, 2)).toEqual(['1 サイクル目の膨張行程・燃焼中（360° → 375°）', '362.9° で、火が付きました。噴いた 350° から 12.9° 先で、3.42 ms かかりました。']);
    expect(lit.lines('en')[1]).toBe('The fuel ignited at 362.9°. It was injected at 350°, 12.9° earlier, and took 3.42 ms to ignite.');
    const over = watch(json, 15);
    expect([over.lines()[1], over.lines('en')[1]]).toEqual(['397.4° で燃え終わりました。火が付いてから 8.8 ms です。', 'The burn ended at 397.4°, 8.8 ms after the fuel ignited.']);
  });

  it('逆向きに回って付いたら、角度の差を書かない', () => {
    const json = coldDiesel(ratio(18, { rpm: 274, advance: 60 }));
    const [turned, lit] = [watch(json, 12), watch(json, 13)];
    expect([turned.lines()[0], turned.lines()[2], turned.lines('en')[2]]).toEqual(['1 サイクル目の圧縮行程で逆転（345° → 350.7°）', '300° での噴射の後で、着火の前です。', expect.stringContaining('300°')]);
    expect(lit.lines().slice(0, 2)).toEqual(['1 サイクル目の圧縮行程の角度を、燃えながら逆向きに（350.7° → 345°）', '348.8° で、逆向きに回りながら、火が付きました。噴いたのは 300° で、79.8 ms かかりました。']);
    expect(lit.lines('en')[1]).not.toMatch(/48\.8° (later|earlier)/);
  });

  it('逆転して、もう一度正転に戻り、噴いた所より手前で付いたときも、角度の差を書かない', () => {
    expect([{ angle: 12.9, age: 0.00342 }, { angle: 0, age: 0.042 }, { angle: -10.2, age: 0.042 }, { angle: null, age: 0.042 }].map(delayWords)).toEqual([
      { angle: '12.9°', time: '3.42 ms' }, { angle: null, time: '42.0 ms' }, { angle: null, time: '42.0 ms' }, { angle: null, time: '42.0 ms' },
    ]);
    const watched = watch(coldDiesel(ratio(18)), 13);
    const topic = { kind: 'lit', angle: 339.8, injected: 350, delay: { angle: -10.2, age: 0.042 }, isBackward: false, hasFuel: true } as const;
    const told = (language: Language): string => tellStory({ ...watched.story(), topics: [topic] }, TEXTS[language]).topics[0]!;
    expect(told('ja')).toBe('339.8° で、火が付きました。噴いたのは 350° で、42.0 ms かかりました。');
    expect(told('en')).not.toMatch(/-?10\.2/);
  });

  it('排気弁が開くまでに付かなければ、着火の進みを、小数を切り捨てて書く', () => {
    const watched = watch(coldDiesel(), 22);
    const { progress } = contentOf(watched).autoignition!;
    expect(f.progress(progress)).toBe('20%');
    expect(watched.lines().slice(0, 3)).toEqual(['1 サイクル目の膨張行程（495° → 510°）', '噴いた軽油に、火は付きませんでした。着火の進みは 20% までで、燃えずに排気されます。', '500° で排気弁が開きました。']);
    expect(watched.lines('en')[1]).toBe('The injected fuel never ignited. The ignition progress reached only 20%, and the fuel leaves unburned with the exhaust.');
    // その前と次の区間には書かない
    for (const count of [21, 23]) expect(watch(coldDiesel(), count).lines().join()).not.toContain('火は付きません');
  });

  it('わずかに足りずに付かなくても、「100%」とは書かない（7.6）', () => {
    const watched = watch(coldDiesel(ratio(15.425)));
    while (!watched.player.record.events.some(({ kind }) => kind === 'exhaust-open')) watched.player.step();
    const { progress } = contentOf(watched).autoignition!;
    expect(progress).toBeGreaterThan(0.99);
    expect(progress).toBeLessThan(1);
    expect(watched.lines()[1]).toBe('噴いた軽油に、火は付きませんでした。着火の進みは 99% までで、燃えずに排気されます。');
    expect([0, 0.0099, 0.29, 0.99999, 1].map(f.progress)).toEqual(['0%', '0%', '28%', '99%', '100%']);
  });

  it('付く前に逆転して、180° まで戻ったら、進みは書かず、燃えずに残ったと書く（2bR-03）', () => {
    const watched = watch(coldDiesel(ratio(10, { rpm: 200, advance: 60 })), 12);
    expect(watched.lines()[0]).toBe('1 サイクル目の圧縮行程の角度を、火を待ちながら逆向きに（335.6° → 330°）');
    while (contentOf(watched).autoignition!.injected !== null) watched.player.step();
    expect(watched.player.record.state.angle).toBe(180);
    const [ja, en] = [watched.lines(), watched.lines('en')];
    expect(ja[1]).toBe('逆転して、圧縮の始まる 180° まで戻ったので、火を待つのをやめました。噴いた軽油は、燃えずに残っています。');
    expect(en[1]).toMatch(/180°/);
    expect(ja[1]).not.toContain('%');
  });

  it('燃える燃料がほとんど無ければ、そう書き、「燃焼中」とも、燃え終わったとも書かない（GEN-04）', () => {
    const watched = watch(diesel(start({ amount: 0.005 })), 24);
    expect(watched.lines()[0]).toBe('1 サイクル目の圧縮行程（345° → 360°）');
    expect(watched.lines()[1]).toMatch(/火が付きました。.*燃える燃料は、ほとんどありません。$/);
    expect(watched.lines('en')[1]).toMatch(/There is almost no fuel to burn\.$/);
    for (let i = 0; i < 6; i += 1) {
      watched.player.step();
      expect(watched.lines().join()).not.toMatch(/燃焼中|燃え終わ|燃えている/);
    }
  });

  it.each([0.01, 0.02, 0.05])('噴く量 %d なら、付いてから燃え終わるまで、ずっと「燃焼中」。途中で行き来しない', (amount) => {
    const watched = watch(diesel(start({ amount })), 24);
    for (let i = 0; i < 200; i += 1) {
      const { burn } = contentOf(watched);
      expect([watched.player.record.position, watched.lines()[0]!.includes('・燃焼中')]).toEqual([watched.player.record.position, burn !== null]);
      watched.player.step();
    }
  });

  it('軽油の文では「混合気」と書かず、点火とも書かない', () => {
    for (const json of [diesel(), coldDiesel(), coldDiesel(ratio(18)), coldDiesel(ratio(18, { rpm: 274, advance: 60 }))]) {
      const watched = watch(json);
      for (let i = 0; i < 120 && watched.player.halt === null; i += 1) {
        const text = [...watched.lines(), ...tellStory(explainRunOf(watched) ?? watched.story(), TEXTS.ja).topics].join('\n');
        expect(text).not.toMatch(/混合気|点火|火花|ノッキング/);
        watched.player.step();
      }
    }
  });
});

/** 履歴のいちばん新しい区間までを、`Run` の間の解説にしたもの */
function explainRunOf({ player, recent }: Watched): Story | null {
  const { near, far } = recent.at(player.record.position);
  return explainRun(player.engine, [...far, ...near], 0);
}

describe('速さが 0 になったところ（7.6、5.9）', () => {
  /** 330° → 345° の区間として、終わりの操作の値と、気筒の中身を変えて調べる */
  function phaseWith(json: Json, controls: object, chamber: Partial<ChamberState>): Ignition | null {
    const engine = engineOf(json);
    const from = withState(initialState(engine), { angle: 330 });
    const next = withState(from, { angle: 345, omega: 0, controls: { ...from.controls, ...controls } as typeof from.controls }, chamber);
    return ignitionOf(engine, { from, next }, 0);
  }
  const waiting = { progress: 0.3, reference: null, injected: { angle: 340, age: 0.001 } };
  const over = { progress: 0.3, reference: null, injected: null };
  const lit = { progress: 1, reference: null, injected: null };

  it('軽油: 噴射の前か後か、着火の前か後か', () => {
    const told = (controls: object, chamber: Partial<ChamberState> = {}): Ignition | null => phaseWith(diesel(), controls, chamber);
    expect([
      told({ injection: false }), told({ amount: 0 }), told({}), told({ advance: 15 }), told({ advance: 30 }),
      told({}, { fired: true, autoignition: waiting }), told({}, { fired: true, autoignition: over }), told({}, { fired: true, autoignition: lit }),
      // 噴いた後で操作を変えても、起きたことを書く
      told({ injection: false }, { fired: true, autoignition: waiting }), told({ amount: 0 }, { fired: true, autoignition: lit }),
    ]).toEqual(['injection-off', 'injection-none', 'injection-before', 'injection-missed', 'injection-missed', 'waiting', 'unlit', 'lit', 'waiting', 'lit']);
  });

  it('ガソリン: いままでの 4 つと、自然に火が付いた後', () => {
    const told = (controls: object, chamber: Partial<ChamberState> = {}): Ignition | null => phaseWith(knocking(), controls, chamber);
    expect([told({ spark: false }), told({}), told({ advance: 20 }), told({}, { fired: true }), told({}, { fired: true, autoignition: lit })]).toEqual(['off', 'before', 'missed', 'after', 'lit']);
  });

  it('言葉は 2 つの言語とも、11 通りがすべて違う', () => {
    const phases = Object.keys(TEXTS.ja.story.ignition) as Ignition[];
    expect(phases).toHaveLength(11);
    for (const language of BOTH) {
      const { story, compare } = TEXTS[language];
      const told = phases.map((phase) => {
        const each: unknown = story.ignition[phase];
        return typeof each === 'function' ? (each as (...words: string[]) => string)('340°', '5.00 MPa') : (each as string);
      });
      expect(new Set(told).size).toBe(11);
      expect(new Set(phases.map((phase) => compare.zero.ignition[phase])).size).toBe(11);
    }
  });

  it('着火の後の逆転には、付いた角度と、行程の最高圧力。ノッキングした後でも、点火していれば点火の角度を書く', () => {
    /** 逆転するまで進める */
    function turned(json: Json): Watched {
      const watched = watch(json);
      while (watched.player.record.state.omega !== 0) watched.player.step();
      return watched;
    }
    const fired = turned(coldDiesel((json) => {
      json.wallTemperature = 147;
      ratio(22, { rpm: 340, advance: 60, amount: 1 })(json);
    }));
    expect([fired.lines()[2], fired.lines('en')[2]]).toEqual(['337.9° での着火の後です。圧力は 14.11 MPa まで上がりました。', expect.stringMatching(/337\.9°.*14\.11 MPa/)]);

    const spontaneous = turned(knocking((json) => {
      json.octane = 80;
      ratio(25, { from: 'kick', rpm: 380, spark: false })(json);
    }));
    expect(spontaneous.lines()[2]).toBe('345.2° での着火の後です。火花が無いのに、混合気の全部に、自然に火が付きました。圧力は 18.24 MPa まで上がりました。');
    expect(spontaneous.lines('en')[2]).toBe('The fuel had already ignited at 345.2°. Without the spark, all of the mixture ignited by itself. The pressure rose to 18.24 MPa.');

    const knocked = turned(knocking(start({ from: 'kick', rpm: 400, advance: 60 })));
    expect(knocked.lines()[2]).toMatch(/^300° での点火の後です。.*圧力は \d+\.\d\d MPa まで上がりました。$/);
  });

  it('速さが 0 になったのと同じ区間で火が付いたら、残りの割合と、着火の遅れも書く（2bD-02）', () => {
    const until = (json: Json): Watched => {
      const watched = watch(json);
      while (watched.player.record.state.omega !== 0) watched.player.step();
      return watched;
    };
    /** 共有 URL で開いたときと同じ、直前の区間だけの解説 */
    const alone = ({ player }: Watched, language: Language = 'ja'): readonly string[] => {
      const { state } = player.recordAt(player.record.position - 1);
      const opened = createPlayer(player.engine, { opening: { state: player.record.state, before: state } });
      return tellStory(createTeller(opened, createRecent(opened)).story as Story, TEXTS[language]).topics;
    };

    const knocked = until(knocking(start({ from: 'kick', rpm: 400, advance: 60 })));
    expect([knocked.lines().slice(2), knocked.lines('en').slice(2)]).toEqual([
      ['300° での点火の後です。323.1° で、炎がまだ届いていない 0.8% に、自然に火が付きました（ノッキング）。圧力は 5.83 MPa まで上がりました。', 'できごと: 323.2° 燃え終わり'],
      ['The spark had already fired at 300°. At 323.1°, the 0.8% of the mixture that the flame had not reached ignited by itself (knock). The pressure rose to 5.83 MPa.', 'Events: burn ends at 323.2°'],
    ]);
    // 点火した区間が無くても、ノッキングしたなら、点火の後
    expect([alone(knocked)[2], alone(knocked, 'en')[2]]).toEqual([
      '点火の後です。323.1° で、炎がまだ届いていない 0.8% に、自然に火が付きました（ノッキング）。圧力は 5.83 MPa まで上がりました。',
      'The spark had already fired. At 323.1°, the 0.8% of the mixture that the flame had not reached ignited by itself (knock). The pressure rose to 5.83 MPa.',
    ]);

    const lit = until(coldDiesel(ratio(18, { rpm: 278, advance: 60 })));
    const told = '352.4° での着火の後です。噴いた 300° から 52.4° 先で、68.4 ms かかりました。圧力は 2.91 MPa まで上がりました。';
    expect([lit.lines().slice(2), lit.lines('en').slice(2), alone(lit)[2]]).toEqual([
      [told], ['The fuel had already ignited at 352.4°. It was injected at 300°, 52.4° earlier, and took 68.4 ms to ignite. The pressure rose to 2.91 MPa.'], told,
    ]);

    // 噴射も同じ区間なら、「できごと」の行には残さない。燃える燃料がほとんど無ければ、そう書く
    const all = until(coldDiesel(ratio(22, { rpm: 300, advance: 10 })));
    expect(all.lines().slice(2)).toEqual([expect.stringMatching(/^354\.1° での着火の後です。噴いた 350° から 4\.1° 先で、11\.6 ms かかりました。圧力は 4\.24 MPa まで上がりました。$/)]);
    const faint = until(coldDiesel(ratio(22, { rpm: 300, advance: 10, amount: 0.005 })));
    expect(faint.lines()[2]).toMatch(/ms かかりました。燃える燃料は、ほとんどありません。圧力は/);
    expect(all.lines()[2]).not.toContain('ほとんどありません');

    // 点火の角度が、まだ先にあるとき
    const ahead = until(hot({ from: 'kick', rpm: 380, advance: 0 }));
    expect([ahead.lines()[2], ahead.lines('en')[2]]).toEqual([
      expect.stringContaining('での着火の後です。点火の前に、混合気の全部に、自然に火が付きました。圧力は'),
      expect.stringContaining('Before the spark, all of the mixture ignited by itself. The pressure rose to'),
    ]);
  });
});

describe('始まりと、見出しと、`Run` の間（7.6、GEN-04）', () => {
  it('ノッキングの実験の始まりには、本物のことと、この教材のことを、2 つの文に分けて書く。軽油では、調速機のこと', () => {
    expect(watch(knocking()).lines()).toEqual([
      '始まり（0°）', '回転数は 1,700 rpm、勢い（運動エネルギー）は 3,169.2 J です。',
      '本物では、ノッキングが続くと、エンジンを傷めるおそれがあります。この教材では、圧力の波も、音も、傷みも計算していません。',
      '「Step ▶」を押すと、クランクが 15° 進みます。',
    ]);
    expect(watch(knocking()).lines('en')[2]).toBe('In a real engine, continued knock can cause damage. This teaching tool does not calculate the pressure waves, the sound or the damage.');
    for (const json of [diesel(), coldDiesel()]) {
      expect(watch(json).lines()[2]).toBe('本物のディーゼルは、調速機が噴く量を加減して回転を保ちます。この教材には無いので、負荷をかけると回転が下がります。');
      expect(watch(json).lines('en')[2]).toMatch(/governor/);
    }
    // 計算しない実験では、いままでどおり
    expect(watch(arranged('1')).lines()).toHaveLength(3);
    expect(watch(arranged('4')).lines()[2]).toBe(TEXTS.ja.story.provisional);
  });

  it('操作の文では、軽油の名前を使う', () => {
    const watched = watch(diesel(), 3);
    watched.player.control({ amount: 0.5, advance: 12, injection: false });
    const told = watched.lines()[1]!;
    for (const name of ['噴く量を 30.0% から 50.0% に', '噴射の時期を 10° から 12° に', '噴射を']) expect(told).toContain(name);
    expect(told).not.toMatch(/進角|点火|絞り/);
  });

  it('直近の大きなできごとに、噴射・着火・自然着火・ノッキング・付かなかったことを、実際の名前で書く', () => {
    const latest = (json: Json, count: number, language: Language = 'ja'): string | undefined => tellStory(explainRunOf(watch(json, count))!, TEXTS[language]).topics.at(-1);
    expect([
      latest(knocking(), 24), latest(knocking(), 26), latest(knocking(), 40), latest(diesel(), 24),
      latest(coldDiesel(), 12), latest(coldDiesel(), 21), latest(coldDiesel(), 22), latest(coldDiesel(ratio(18)), 13),
      latest(hot({ spark: false }), 25),
    ]).toEqual([
      '直近の点火は、1 サイクル目の 346° です。', '直近のノッキングは、1 サイクル目の 379.8° です。', '直近のノッキングは、1 サイクル目の 379.8° です。', '直近の着火は、1 サイクル目の 354.8° です。',
      '直近の噴射は、1 サイクル目の 350° です。', '直近の噴射は、1 サイクル目の 350° です。', '1 サイクル目の 350° で噴いた軽油には、火が付きませんでした。', '直近の着火は、1 サイクル目の 362.9° です。',
      '直近の自然着火は、1 サイクル目の 361.3° です。',
    ]);
    for (const [json, count, angle] of [[knocking(), 26, '379.8°'], [diesel(), 24, '354.8°'], [coldDiesel(), 22, '350°']] as const) expect(latest(json, count, 'en')).toContain(angle);
    // 逆転して 180° に戻ったときも、噴いた軽油に付かなかったと書く
    const back = watch(coldDiesel(ratio(10, { rpm: 200, advance: 60 })));
    while (!back.player.record.events.some(({ kind }) => kind === 'injection')) back.player.step();
    while (contentOf(back).autoignition!.injected !== null) back.player.step();
    expect(tellStory(explainRunOf(back)!, TEXTS.ja).topics.at(-1)).toBe('1 サイクル目の 300° で噴いた軽油には、火が付きませんでした。');
  });
});

describe('いまの着火の遅れの意味（PHY-11、2bD-01）', () => {
  it('進みが 0 から 1 になるまでの時間で、いまからの残り時間ではない。補足の文も、そう書く', () => {
    for (const [json, count, language] of [[coldDiesel(ratio(18)), 12, 'ja'], [knocking(), 25, 'en']] as const) {
      const watched = watch(json, count);
      const { engine, record } = watched.player;
      const { progress, delay } = inspect(engine, record.state).autoignition!;
      expect(progress).toBeGreaterThan(0.5);
      // 進みの増える速さは、1 ÷ 遅れ。区間の終わりのごく短い間で比べる
      const points = tracedOf(watched).points.filter(({ state }) => state.chambers[0].autoignition!.progress > 0);
      const [before, last] = points.slice(-2);
      const rate = (last!.state.chambers[0].autoignition!.progress - before!.state.chambers[0].autoignition!.progress) / (last!.elapsed - before!.elapsed);
      expect(Math.abs(rate * delay! - 1)).toBeLessThan(0.05);
      // 残り時間とは、はっきり違う
      expect((1 - progress) * delay!).toBeLessThan(0.5 * delay!);
      const note = TEXTS[language].values.ignition.delayNote;
      for (const word of ['0%', '100%', language === 'ja' ? '着火の進み' : 'ignition progress']) expect(note).toContain(word);
    }
  });
});

describe('付かずに終わったところ（7.3、2bR-03）', () => {
  const sectionOf = ({ player }: Watched) => ({ from: player.recordAt(player.record.position - 1).state, next: player.record.state, events: player.record.events });

  it('排気弁が開いた区間か、逆転して 180° に着いた区間だけ。付いたところや、待っている間は、終わりとしない', () => {
    const found = (json: Json, count: number): readonly unknown[] => {
      const watched = watch(json);
      const list: unknown[] = [];
      for (let i = 0; i < count && watched.player.halt === null; i += 1) {
        watched.player.step();
        const unlit = unlitIn(watched.player.engine, sectionOf(watched), 0);
        if (unlit !== null) list.push([watched.player.record.position, unlit.why, unlit.injected]);
      }
      return list;
    };
    expect(found(coldDiesel(), 120)).toEqual([[22, 'exhausted', 350], [70, 'exhausted', 350], [118, 'exhausted', 350]]);
    expect(found(coldDiesel(ratio(10, { rpm: 200, advance: 60 })), 40)).toEqual([[22, 'turned', 300]]);
    for (const json of [diesel(), knocking(), coldDiesel(ratio(18)), coldDiesel(ratio(18, { rpm: 274, advance: 60 }))]) expect(found(json, 60)).toEqual([]);
  });

  it('その区間で書いた進みは、待っている間のいちばん大きい値。排気弁が開いた後は増えない', () => {
    const watched = watch(coldDiesel(), 22);
    const unlit = unlitIn(watched.player.engine, sectionOf(watched), 0)!;
    const highest = Math.max(...tracedOf(watched).points.map(({ state }) => state.chambers[0].autoignition!.progress));
    expect([unlit.progress, highest]).toEqual([contentOf(watched).autoignition!.progress, unlit.progress]);
    expect(f.progress(unlit.progress)).toBe('20%');
  });
});

describe('直近の結果の選び方（7.5、2bB-05）', () => {
  /** 手で作った、続いた 3 区間。どれも同じ状態で、できごとだけが違う */
  function sectionsWith(json: Json, ...events: readonly (readonly EngineEvent[])[]): { readonly engine: Engine; readonly sections: Parameters<typeof knockingIn>[0] } {
    const engine = engineOf(json);
    const from = withState(initialState(engine), { angle: 345, omega: 100 }, { fired: true });
    const next = withState(from, { angle: 360 }, { autoignition: { progress: 1, reference: null, injected: null } });
    return { engine, sections: events.map((each) => ({ from, next, events: each })) };
  }
  const knock = (angle: number, cylinder = 0): EngineEvent => ({ kind: 'knock', angle, cylinder, left: 0.1 });
  const ignition = (angle: number, waited: { angle: number; age: number } | null, cylinder = 0): EngineEvent => ({ kind: 'ignition', angle, cylinder, waited });

  it('2 つあれば、新しいほう。ほかの気筒のものは数えない', () => {
    const { engine, sections } = sectionsWith(knocking(), [knock(350)], [ignition(352, null)], [knock(355)], [knock(358, 1), ignition(359, null, 1)]);
    expect(knockingIn(sections, true, 0)).toEqual({ kind: 'knock', angle: 355, left: 0.1 });
    expect(knockingIn(sections.slice(0, 2), true, 0)).toEqual({ kind: 'early', angle: 352 });
    expect(knockingIn(sections, true, 1)).toEqual({ kind: 'early', angle: 359 });
    expect(marksIn(sections[3]!.events, 0)).toEqual([]);
    // ガソリンの自然着火には、遅れが無い
    expect(lagIn(engine, sections[0]!.next, sections, true, 0)).toEqual({ kind: 'none' });
  });

  it('着火の遅れも、新しいほう', () => {
    const waited = { angle: 350, age: 0.001 };
    const { engine, sections } = sectionsWith(diesel(), [ignition(352, waited)], [ignition(355, waited)], []);
    const { next } = sections[0]!;
    expect(lagIn(engine, next, sections, true, 0)).toEqual({ kind: 'lit', injected: 350, angle: 355, delay: { angle: 5, age: 0.001 } });
    expect([lagIn(engine, next, sections.slice(2), true, 0), lagIn(engine, next, sections.slice(2), false, 0), lagIn(engine, next, [], false, 0)]).toEqual([{ kind: 'none' }, { kind: 'unknown' }, { kind: 'unknown' }]);
  });
});

/** どの記録でも、できごとは、見出しか話題か、できごとの行に、必ず 1 回だけ出る */
describe('できごとの数え残しが無い（GEN-04）', () => {
  const NAMES = { injection: /噴き、|噴きました|噴射|噴いた \d/, ignition: /火が付きました(?!（ノ)|着火の後|自然着火/, knock: /ノッキング(）|$|、)/ } as const;
  it.each<[string, () => Json, number]>([
    ['knock-1', () => knocking(), 300],
    ['進角 17°', () => knocking(start({ advance: 17 })), 100],
    ['火花なし', () => hot({ spark: false }), 100],
    ['キックで、早すぎる点火', () => knocking(start({ from: 'kick', rpm: 400, advance: 60 })), 60],
    ['アイドルのディーゼル', () => diesel(), 300],
    ['冷えた始動', () => coldDiesel(), 300],
    ['逆向きの着火', () => coldDiesel(ratio(18, { rpm: 274, advance: 60 })), 60],
    ['着火してからの逆転', () => coldDiesel((json) => { json.wallTemperature = 147; ratio(22, { rpm: 340, advance: 60, amount: 1 })(json); }), 60],
    ['着火と逆転が、同じ区間', () => hot({ from: 'kick', rpm: 380, spark: false }), 60],
    ['噴射と着火と逆転が、同じ区間', () => coldDiesel(ratio(22, { rpm: 300, advance: 10 })), 60],
    ['着火と逆転だけが、同じ区間', () => coldDiesel(ratio(18, { rpm: 278, advance: 60 })), 60],
    ['噴射と逆転が、同じ区間', () => coldDiesel(ratio(10, { rpm: 200, advance: 28 })), 60],
  ])('%s', (_, json, count) => {
    const watched = watch(json());
    let seen = 0;
    for (let i = 0; i < count && watched.player.halt === null; i += 1) {
      watched.player.step();
      const { topics, events } = watched.story();
      expect(topics.length).toBeGreaterThan(0);
      expect(topics.length).toBeLessThanOrEqual(3);
      const lines = watched.lines();
      for (const { kind, angle } of watched.player.record.events) {
        if (kind !== 'injection' && kind !== 'ignition' && kind !== 'knock') continue;
        seen += 1;
        // 角度を書いた文は 1 つだけで、そのできごとの名前がある
        const told = lines.slice(1).flatMap((line) => (line.startsWith('できごと') ? line.split('、') : [line])).filter((line) => line.includes(f.degrees(angle)) && NAMES[kind].test(line));
        expect([watched.player.record.position, kind, told.length]).toEqual([watched.player.record.position, kind, 1]);
        expect(events.filter((event) => event.kind === kind).length).toBeLessThanOrEqual(1);
      }
    }
    expect(seen).toBeGreaterThan(0);
  });
});
