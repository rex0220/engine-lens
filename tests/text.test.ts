import { describe, expect, it } from 'vitest';
import type { EventKind } from '../src/engine';
import type { Delay, Extent, Seat, Story, StrokeAccount, Topic, Way } from '../src/explain';
import { sampleEngine } from '../src/share/experiment';
import { isLanguage, LANGUAGES, type Language, languageFor, ROTARY_TEXTS, tellStory, TEXTS } from '../src/text';
import { createPlayer } from '../src/ui/model/player';
import { createRecent } from '../src/ui/model/recent';
import { createTeller } from '../src/ui/model/teller';
import { numbersIn, SAMPLE_IDS } from './helpers';

const BOTH = Object.keys(LANGUAGES) as Language[];
/** 書いてはいけない言葉（UI-07）と、計算の誤りが文に出たもの */
const WRONG = /モデル|\bmodels?\b|NaN|undefined|null|Infinity|∞|\[object/i;
const linesOf = (story: Story, language: Language, texts = TEXTS): readonly string[] => {
  const { headline, topics, events } = tellStory(story, texts[language]);
  return [headline, ...topics, ...(events === null ? [] : [events])];
};

/** 文の辞書を、中まで全部たどる。関数には、`words` を渡す */
function* walk(value: unknown, path: string, words: (path: string, value: (...args: unknown[]) => unknown) => readonly string[]): Generator<readonly [path: string, text: string]> {
  if (typeof value === 'string') yield [path, value];
  else if (typeof value === 'function') for (const text of words(path, value as (...args: unknown[]) => unknown)) yield [path, text];
  else for (const [key, each] of Object.entries(value as object)) yield* walk(each, `${path}.${key}`, words);
}

/** ピストンと、ロータリーの文の組 */
const SETS = [['ピストン', TEXTS], ['ロータリー', ROTARY_TEXTS]] as const;

describe('2 つの言語（UI-04・UI-07）', () => {
  it.each(SETS)('%s: どちらの辞書にも、同じ項目がある。空の文と、使わない言葉が無い', (_, texts) => {
    const paths = BOTH.map((language) => [...walk(texts[language], '', () => ['f'])].map(([path]) => path).sort());
    expect(paths[1]).toEqual(paths[0]);
    expect(paths[0]!.length).toBeGreaterThan(150);
    for (const language of BOTH) {
      for (const [path, text] of walk(texts[language], '', () => [])) {
        expect(text, path).not.toMatch(WRONG);
        if (path !== '.gap') expect(text.trim(), path).not.toBe('');
      }
    }
  });

  it('英語の文に、日本語の文字が残っていない', () => {
    // 関数の中の文も見るため、書いたままを調べる
    for (const [, { en }] of SETS) for (const [path, text] of walk(en, '', (_, each) => [each.toString()])) expect(text, path).not.toMatch(/[ぁ-んァ-ヶ一-龠、。（）「」]/);
  });

  it('ブラウザーの言語が日本語なら日本語、ほかは英語で始める', () => {
    expect(['ja', 'ja-JP', 'JA', 'en-US', 'fr', 'jam', ''].map(languageFor)).toEqual(['ja', 'ja', 'ja', 'en', 'en', 'en', 'en']);
    expect(['ja', 'en', 'fr', null, 'toString'].map(isLanguage)).toEqual([true, true, false, false, false]);
  });
});

const account = (changes: Partial<StrokeAccount> = {}): StrokeAccount => ({
  stroke: 'compression', start: 180, end: 327.8, before: 4.28, gas: -0.51, way: 'compress', isNet: true, others: null, resistance: 3.77, after: 0, count: 10, isFirst: false, ...changes,
});
const WAYS: readonly Way[] = ['compress', 'push-out', 'push-against', 'stretch', 'draw-in', 'pull', 'expand', 'atmosphere'];
const PASSINGS = ['top-dead-center', 'bottom-dead-center', 'intake-open', 'intake-close', 'exhaust-open', 'exhaust-close'] as const;
const EVENTS: readonly EventKind[] = [...PASSINGS, 'spark', 'burn-end', 'injection', 'ignition', 'knock', 'intake-ignition', 'reversed', 'stopped'];
/** 着火の遅れ。先で付いた、逆向きに回って付いた、噴いた所より手前で付いた */
const DELAYS: readonly Delay[] = [{ angle: 5.3, age: 0.00085 }, { angle: null, age: 0.0798 }, { angle: -10.2, age: 0.042 }];
/** すべての種類の話題。書き分けのあるものは、分かれる先を全部 */
const TOPICS: readonly Topic[] = [
  { kind: 'failed', reason: 'step-limit' },
  { kind: 'failed', reason: 'out-of-range' },
  { kind: 'held', gas: 1.08, limit: 1001.2 },
  ...WAYS.flatMap((way) => [true, false].flatMap((isNet) => {
    const isGain = way === 'expand' || way === 'atmosphere';
    const tell = (extent: Extent, isPrevious: boolean, before: number, after: number): Topic => ({ kind: 'account', extent, isPrevious, account: account({ way, gas: isGain ? 2.62 : -2.62, isNet, before, after }) });
    return [
      ...(['whole', 'so-far', 'part'] as const).map((extent) => tell(extent, false, 4.28, 1.5)),
      ...(['whole', 'part'] as const).map((extent) => tell(extent, false, 4.28, 0)),
      ...[0, 1.5].map((after) => tell('whole', true, 4.28, after)),
      // 速さ 0 からは、ガスに勢いをもらわなければ、動き出さない
      ...(isGain ? [0, 1.5].flatMap((after) => [true, false].map((isPrevious) => tell('whole', isPrevious, 0, after))) : []),
    ];
  })),
  { kind: 'account', extent: 'whole', isPrevious: false, account: account({ start: 327.8, end: 180, gas: 0.001, way: 'expand' }) },
  { kind: 'partial', why: 'only' },
  { kind: 'account', extent: 'whole', isPrevious: false, account: account({ gas: 0, way: 'atmosphere', after: 1.5 }) },
  { kind: 'account', extent: 'so-far', isPrevious: false, account: account({ gas: 0.001, way: 'expand', resistance: 0.002, before: 0.003, after: 0.001 }) },
  { kind: 'worst', account: account({ before: 0.004, after: 0.001 }), ago: 1, among: 2 },
  { kind: 'standing', rpm: 0, energy: 0.001 },
  { kind: 'partial', why: 'lost' },
  { kind: 'partial', why: 'first' },
  { kind: 'ignition', phase: 'off' },
  { kind: 'ignition', phase: 'before' },
  { kind: 'ignition', phase: 'after', angle: 320, highest: 9.35e6, lately: null },
  { kind: 'ignition', phase: 'after', angle: null, highest: 9.35e6, lately: null },
  { kind: 'ignition', phase: 'after', angle: 320, highest: 9.35e6, lately: { kind: 'knock', angle: 342.6, left: 0.1021 } },
  { kind: 'worst', account: account(), ago: 1, among: 2 },
  { kind: 'worst', account: account({ start: 327.8, end: 261.8, after: 1 }), ago: 3, among: 4 },
  { kind: 'changed', changes: [{ key: 'throttle', from: 0.124, to: 0.5 }, { key: 'load', from: null, to: 2.5 }, { key: 'advance', from: 10, to: -5 }, { key: 'spark', from: true, to: false }], isDiesel: false },
  { kind: 'changed', changes: [{ key: 'amount', from: 0.3, to: 0.5 }, { key: 'load', from: null, to: 2.5 }, { key: 'advance', from: 10, to: -5 }, { key: 'injection', from: true, to: false }], isDiesel: true },
  ...(['injection-off', 'injection-none', 'injection-before', 'unlit'] as const).map((phase): Topic => ({ kind: 'ignition', phase })),
  ...(['missed', 'injection-missed', 'waiting'] as const).map((phase): Topic => ({ kind: 'ignition', phase, angle: 350 })),
  ...[355.3, null].map((angle): Topic => ({ kind: 'ignition', phase: 'lit', angle, highest: 9.35e6, lately: null })),
  ...[true, false].map((isBeforeSpark): Topic => ({ kind: 'ignition', phase: 'lit', angle: 355.2, highest: 9.35e6, lately: { kind: 'early', isBeforeSpark } })),
  ...DELAYS.slice(0, 2).flatMap((delay) => [true, false].map((hasFuel): Topic => ({ kind: 'ignition', phase: 'lit', angle: 355.2, highest: 9.35e6, lately: { kind: 'lit', injected: 350, delay, hasFuel } }))),
  { kind: 'spark', angle: 350, duration: 0.0065, mayKnock: false, nextRoom: null },
  { kind: 'spark', angle: 350, duration: 0.0065, mayKnock: true, nextRoom: null },
  { kind: 'spark', angle: 350, duration: null, mayKnock: false, nextRoom: null },
  { kind: 'burnt', angle: 387.3, duration: 0.0065, since: 'spark', returned: null },
  { kind: 'burnt', angle: 387.3, duration: 0.0065, since: 'ignition', returned: null },
  { kind: 'burnt', angle: 387.3, duration: null, since: 'spark', returned: null },
  { kind: 'burnt', angle: 47.9, duration: 0.0019, since: 'ignition', returned: 3.6e-6 },
  // 水素（8.6）
  ...(['open', 'closing', 'back'] as const).flatMap((valve) => [1, 3].flatMap((count) => [[7.8e-6, true], [7.8e-6, false], [4e-9, true], [4e-9, false], [0, true], [0, false]].map(([returned, isOver]): Topic => ({
    kind: 'intake-lit', angle: 31.2, count, valve, from: 0.082e6, highest: isOver && returned === 0 ? 0.095e6 : 0.188e6, isLow: isOver === true && returned === 0, isOver: isOver as boolean, isOnly: isOver === true || returned === 0, returned: returned as number,
  })))),
  { kind: 'intake-lit', angle: 31.2, count: 1, valve: 'open', from: 0.082e6, highest: 0.188e6, isLow: false, isOver: true, isOnly: true, returned: 0 },
  { kind: 'returned', mass: 5.5e-6 },
  ...[true, false].flatMap((isPort) => (isPort ? [true, false] : [false]).map((isLit): Topic => ({ kind: 'charged', angle: 220, isPort, charge: { air: 1.69e-4, share: 0.281, isLit, injection: null } }))),
  { kind: 'charged', angle: 220, isPort: false, charge: { air: 2.203e-4, share: 0.284, isLit: false, injection: { mass: 6.4e-6, from: 0.1e6, to: 0.142e6 } } },
  ...[true, false].map((isSpent): Topic => ({ kind: 'spent', angle: 355, isSpent })),
  ...[true, false].flatMap((isOver) => [6.4e6, 6.0e6].map((highest): Topic => ({ kind: 'knock', angle: 378.7, left: 0.1021, from: 6.08e6, highest, isOver }))),
  ...[true, false].map((isBeforeSpark): Topic => ({ kind: 'early', angle: 355.2, isBeforeSpark })),
  { kind: 'injected', angle: 350, mass: 4.5e-6, air: 699, lit: null, hasFuel: true },
  // 同じ区間で付くのは、正転のときだけ
  ...[true, false].map((hasFuel): Topic => ({ kind: 'injected', angle: 350, mass: 3.9e-6, air: 888, lit: { angle: 355.3, delay: DELAYS[0]! }, hasFuel })),
  ...DELAYS.slice(0, 2).flatMap((delay) => [true, false].map((hasFuel): Topic => ({ kind: 'lit', angle: 362.9, injected: 350, delay, isBackward: delay.angle === null, hasFuel }))),
  { kind: 'lit', angle: 339.8, injected: 350, delay: DELAYS[2]!, isBackward: false, hasFuel: true },
  { kind: 'unlit', unlit: { why: 'exhausted', injected: 350, progress: 0.2149 } },
  { kind: 'unlit', unlit: { why: 'turned', injected: 300, progress: 0 } },
  ...PASSINGS.map((event): Topic => ({ kind: 'passed', event, angle: 500 })),
  ...WAYS.flatMap((way) => [1.2e6, 1.0e6, 1.1e6].flatMap((to) => (way === 'atmosphere' ? [false] : [true, false]).map((isBurning): Topic => ({ kind: 'pressure', from: 1.1e6, to, way, isBurning })))),
  ...(['far-above', 'above', 'even', 'below', 'against', 'none'] as const).flatMap((relation) => [true, false].map((isBackward): Topic => ({ kind: 'torque', isBackward, gas: 7.8, resistance: 1.4, net: -6.5, relation }))),
  { kind: 'energy', degrees: 15, change: 4.6, after: 251, works: null },
  { kind: 'energy', degrees: 12.8, change: -0.001, after: 0.004, works: null },
  { kind: 'energy', degrees: 15, change: 0, after: 251, works: null },
  { kind: 'standing', rpm: 1000, energy: 274.2 },
  { kind: 'provisional' },
  { kind: 'knocking' },
  { kind: 'governor' },
  { kind: 'assumed' },
  { kind: 'guide' },
  ...(['spark', 'injection', 'ignition', 'early', 'knock', 'unlit', 'reversed', 'stopped', 'intake-ignition', 'hydrogen-injection'] as const).map((event): Topic => ({ kind: 'latest', event, cycle: -1, angle: 327.8 })),
  { kind: 'first-stroke' },
];
/** 2 気筒以上では、ほかの気筒の仕事も書く。渡した・使った・ちょうど 0 と、この気筒の 3 通りを組み合わせる */
const topicsOf = (seat: Seat | null): readonly Topic[] => {
  if (seat === null) return TOPICS;
  const others = [6.23, -0.72, 0, 0.001];
  return TOPICS.flatMap((topic): readonly Topic[] => {
    if (topic.kind === 'account') return others.map((work) => ({ ...topic, account: { ...topic.account, others: work } }));
    if (topic.kind !== 'energy') return [topic];
    return others.flatMap((work) => [3.14, -3.14, 0].map((own) => ({ ...topic, works: { own, others: work, resistance: 0.52 } })));
  });
};
const HEADLINES: readonly Story['headline'][] = [
  { kind: 'start', angle: 0 },
  { kind: 'opened', angle: 327.8 },
  { kind: 'oldest', angle: 75 },
  { kind: 'control', cycle: 0, angle: 60 },
  ...[-10, -1, 0, 10].flatMap((cycle) => ([null, 'reversed', 'stopped'] as const).flatMap((ending) => [true, false].flatMap((isBackward) => (ending === null ? (['burning', 'waiting', null] as const) : [null]).map((now): Story['headline'] => ({
    kind: 'section', cycle, stroke: 'expansion', start: isBackward ? 375 : 360, end: isBackward ? 360 : 375, isBackward, isBurning: now === 'burning', isWaiting: now === 'waiting', ending,
  }))))),
  { kind: 'stroke', cycle: 2, stroke: 'exhaust', isBackward: false },
  { kind: 'stroke', cycle: 2, stroke: 'exhaust', isBackward: true },
];

describe('解説の文（UI-04・UI-07、GEN-04）', () => {
  const events = [...EVENTS.map((kind) => ({ kind, angle: 20, cylinder: null, nextRoom: null })), { kind: 'spark' as const, angle: 350, cylinder: 4, nextRoom: null }];
  /** 1 気筒と、2 気筒の 2 番と、6 気筒の 3 番と、ロータリーの B 室 */
  const SEATS: readonly (readonly [name: string, seat: Seat | null, texts: typeof TEXTS])[] = [
    ['1 気筒', null, TEXTS], ['2 気筒の 2 番', { number: 2, count: 2 }, TEXTS], ['6 気筒の 3 番', { number: 3, count: 6 }, TEXTS], ['ロータリーの B 室', { number: 2, count: 3 }, ROTARY_TEXTS],
  ];
  /** 点火の予告（10.6）。ロータリーだけ */
  const forecasts = [1, 2, 3].flatMap((nextRoom) => [0.0065, null].map((duration): Topic => ({ kind: 'spark', angle: 530, duration, mayKnock: false, nextRoom })));
  const topicsFor = (seat: Seat | null, texts: typeof TEXTS): readonly Topic[] => [...topicsOf(seat), ...(texts === ROTARY_TEXTS ? forecasts : [])];
  const storiesOf = (seat: Seat | null, texts: typeof TEXTS): readonly Story[] => [
    ...topicsFor(seat, texts).map((topic): Story => ({ seat, headline: HEADLINES[0]!, topics: [topic], events })),
    ...(texts === ROTARY_TEXTS ? [1, 2, 3].map((nextRoom): Story => ({ seat, headline: HEADLINES[0]!, topics: [], events: [{ kind: 'spark', angle: 530, cylinder: 3, nextRoom }] })) : []),
    ...HEADLINES.map((headline): Story => ({ seat, headline, topics: [], events: [] })),
  ];

  it.each(SEATS)('すべての話題と見出しが、2 つの言語で文になり、同じ数を書く（%s）', (_, seat, texts) => {
    for (const story of storiesOf(seat, texts)) {
      const [ja, en] = BOTH.map((language) => linesOf(story, language, texts)) as [readonly string[], readonly string[]];
      expect(en).toHaveLength(ja.length);
      ja.forEach((line, i) => {
        for (const each of [line, en[i]!]) {
          expect(each).not.toMatch(WRONG);
          expect(each).not.toMatch(/ {2}/);
        }
        expect(numbersIn(line), line).toEqual(numbersIn(en[i]!));
      });
    }
  });

  it.each(SEATS)('話題と見出しごとに、違う文になる（%s）', (_, seat, texts) => {
    for (const language of BOTH) {
      const lines = [
        ...topicsFor(seat, texts).map((topic) => linesOf({ seat, headline: HEADLINES[0]!, topics: [topic], events: [] }, language, texts)[1]!),
        ...HEADLINES.map((headline) => linesOf({ seat, headline, topics: [], events: [] }, language, texts)[0]!),
      ];
      expect(lines.filter((text, i) => lines.indexOf(text) !== i)).toEqual([]);
    }
  });

  it('細かい書き方', () => {
    const tell = (topic: Topic, language: Language = 'ja'): string => linesOf({ seat: null, headline: HEADLINES[0]!, topics: [topic], events: [] }, language)[1]!;
    // 書ける、いちばん小さいエネルギーより小さい
    expect(tell({ kind: 'energy', degrees: 12.8, change: -0.0049, after: 0.005, works: null })).toBe('この 12.8° で、動く部品の全体の勢いは 0.01 J 未満だけ減り、0.01 J になりました。');
    expect(tell({ kind: 'energy', degrees: 15, change: 2.996, after: 3, works: null })).toBe('この 15° で、動く部品の全体の勢いは 3.00 J 増え、3.0 J になりました。');
    expect(tell({ kind: 'energy', degrees: 15, change: -3.8, after: 2452.1, works: null }, 'en')).toBe('Over these 15°, the energy of all the moving parts fell by 3.8 J, to 2,452.1 J.');
    // 書いた桁で変わらない圧力
    expect(tell({ kind: 'pressure', from: 34_000, to: 26_000, way: 'draw-in', isBurning: false })).toBe('ガスを吸い込み、圧力はほぼ 0.03 MPa のままでした。');
    expect(tell({ kind: 'pressure', from: 1.23e6, to: 1.3e6, way: 'expand', isBurning: true })).toBe('燃えているガスが膨らんで押し、圧力は 1.23 から 1.30 MPa に上がりました。');
    expect(tell({ kind: 'pressure', from: 1.23e6, to: 1.3e6, way: 'expand', isBurning: true }, 'en')).toBe('The burning gas expanded and pushed the piston, and the pressure rose from 1.23 to 1.30 MPa.');
    expect(tell({ kind: 'changed', changes: [{ key: 'advance', from: 10, to: -5 }, { key: 'spark', from: true, to: false }], isDiesel: false })).toBe('進角を 10° から -5° に、点火をオンからオフに変えました。時間は進んでいません。');
    expect(tell({ kind: 'changed', changes: [{ key: 'load', from: null, to: 2.5 }, { key: 'spark', from: false, to: true }], isDiesel: false }, 'en')).toBe('Changed load to 2.5 N·m, spark from off to on. No time has passed.');
    const headline = (cycle: number): readonly string[] => BOTH.map((language) => linesOf({ seat: null, headline: { kind: 'stroke', cycle, stroke: 'intake', isBackward: false }, topics: [], events: [] }, language)[0]!);
    expect([1234, -1, -10].map(headline)).toEqual([
      ['1,235 サイクル目の吸気行程', 'Cycle 1,235, intake'],
      ['始めた所より 1 サイクル前の吸気行程', '1 cycle before the start, intake'],
      ['始めた所より 10 サイクル前の吸気行程', '10 cycles before the start, intake'],
    ]);
    const events = linesOf({ seat: null, headline: HEADLINES[0]!, topics: [], events: [{ kind: 'spark', angle: 350, cylinder: null, nextRoom: null }, { kind: 'top-dead-center', angle: 360, cylinder: null, nextRoom: null }] }, 'en').at(-1);
    expect(events).toBe('Events: spark at 350°, top dead center at 360°');
  });

  it('2 気筒以上の、勢いの出入り: 渡す・使う・ほぼ 0・ちょうど 0 の書き分け（GEN-04、2aB-01・2aR-06）', () => {
    const tell = (topic: Topic, count: number): readonly string[] =>
      BOTH.map((language) => linesOf({ seat: { number: 2, count }, headline: HEADLINES[0]!, topics: [topic], events: [] }, language)[1]!);
    const works = (own: number, others: number, resistance: number, after: number, count = 4): readonly string[] => tell({ kind: 'energy', degrees: 15, change: own + others - resistance, after, works: { own, others, resistance } }, count);
    // 片方ずつ
    expect(works(-3.125, 6.25, 0.5, 275.75)).toEqual([
      'この 15° で、2 番は 3.1 J 使い、ほかの気筒は 6.3 J 渡し、摩擦と負荷に 0.50 J 使いました。動く部品の全体の勢いは 2.63 J 増え、275.8 J になりました。',
      'Over these 15°, cylinder 2 used 3.1 J, the other cylinders added 6.3 J, and friction and load used 0.50 J. The energy of all the moving parts rose by 2.63 J, to 275.8 J.',
    ]);
    // どちらも渡したのに、摩擦と負荷のほうが大きい
    expect(works(0.03, 0.34, 0.5, 200, 2)).toEqual([
      'この 15° で、2 番は 0.03 J 渡し、ほかの気筒は 0.34 J 渡し、摩擦と負荷に 0.50 J 使いました。動く部品の全体の勢いは 0.13 J 減り、200.0 J になりました。',
      'Over these 15°, cylinder 2 added 0.03 J, the other cylinder added 0.34 J, and friction and load used 0.50 J. The energy of all the moving parts fell by 0.13 J, to 200.0 J.',
    ]);
    // どちらも使う。片方は、ほぼ 0
    expect(works(-0.001, -2, 0.5, 100)[0]).toBe('この 15° で、2 番は 0.01 J 未満を使い、ほかの気筒は 2.00 J 使い、摩擦と負荷に 0.50 J 使いました。動く部品の全体の勢いは 2.50 J 減り、100.0 J になりました。');
    // ちょうど 0
    expect(works(0, 0.5, 0.5, 100)).toEqual([
      'この 15° で、2 番は 0 J で、ほかの気筒は 0.50 J 渡し、摩擦と負荷に 0.50 J 使いました。動く部品の全体の勢いは変わらず、100.0 J のままでした。',
      'Over these 15°, cylinder 2 did 0 J of work, the other cylinders added 0.50 J, and friction and load used 0.50 J. The energy of all the moving parts stayed at 100.0 J.',
    ]);
    // 1 気筒でも、変わらなければそう書く
    expect(BOTH.map((language) => linesOf({ seat: null, headline: HEADLINES[0]!, topics: [{ kind: 'energy', degrees: 15, change: 0, after: 100, works: null }], events: [] }, language)[1])).toEqual([
      'この 15° で、動く部品の全体の勢いは変わらず、100.0 J のままでした。',
      'Over these 15°, the energy of all the moving parts stayed at 100.0 J.',
    ]);
    // 行程の収支も、同じ言い方。逆向きの回転も書ける
    const stroke = (changes: Partial<StrokeAccount>): readonly string[] => tell({ kind: 'account', extent: 'whole', isPrevious: false, account: account({ end: 360, gas: -3.125, isNet: false, resistance: 0.5, before: 273.125, after: 275.75, ...changes }) }, 4);
    expect(stroke({ others: 6.25 })).toEqual([
      '圧縮行程では、2 番はガスを押し縮めるのに 3.1 J 使い、ほかの気筒は 6.3 J 渡し、摩擦と負荷に 0.50 J 使い、勢いは 273.1 J から 275.8 J になりました。',
      'During the compression stroke, cylinder 2 used 3.1 J compressing the gas, the other cylinders added 6.3 J, and friction and load used 0.50 J. The energy went from 273.1 J to 275.8 J.',
    ]);
    expect(stroke({ start: 330, end: 180, before: 0, after: 1.5, gas: 4, way: 'expand', others: 0, resistance: 2.5 })).toEqual([
      '速さ 0 から、2 番はガスが膨らんで押して 4.0 J 渡し、ほかの気筒は 0 J で、摩擦と負荷に 2.50 J 使い、勢いは 1.50 J になりました。',
      'Starting from zero speed, cylinder 2 added 4.0 J as its gas expanded, the other cylinders did 0 J of work, and friction and load used 2.50 J. The energy is now 1.50 J.',
    ]);
    expect(stroke({ start: 330, end: 180, before: 5, after: 0, others: -1.375 })).toEqual([
      expect.stringMatching(/^逆向きの圧縮行程の初めに、勢いは 5\.0 J ありました。2 番は.* 3\.1 J 使い、ほかの気筒は 1\.38 J 使い、摩擦と負荷に 0\.50 J 使って、無くなりました。$/),
      expect.stringMatching(/^The moving parts had 5\.0 J at the start of the backward compression stroke\. Cylinder 2 used 3\.1 J .* used 1\.38 J, and friction and load used 0\.50 J\. Nothing is left\.$/),
    ]);
  });

  it('行程の仕事が、差し引きでちょうど 0 なら、理由も「渡し」「差し引き」も書かない（2aD-02）', () => {
    const tell = (changes: Partial<StrokeAccount>, seat: Seat | null): readonly string[] =>
      BOTH.map((language) => linesOf({ seat, headline: HEADLINES[0]!, topics: [{ kind: 'account', extent: 'whole', isPrevious: false, account: account({ end: 360, gas: 0, way: 'atmosphere', isNet: true, resistance: 1, before: 10, after: 11, ...changes }) }], events: [] }, language)[1]!);
    const four = { number: 2, count: 4 };
    expect(tell({ others: 2 }, four)).toEqual([
      '圧縮行程では、2 番は 0 J で、ほかの気筒は 2.00 J 渡し、摩擦と負荷に 1.00 J 使い、勢いは 10.0 J から 11.0 J になりました。',
      'During the compression stroke, cylinder 2 did 0 J of work, the other cylinders added 2.00 J, and friction and load used 1.00 J. The energy went from 10.0 J to 11.0 J.',
    ]);
    // 引き算の答えが -0 でも同じ
    expect(tell({ others: 2, gas: -0, way: 'compress' }, four)).toEqual(tell({ others: 2 }, four));
    expect(tell({ others: -9, after: 0 }, four)).toEqual([
      '圧縮行程の初めに、勢いは 10.0 J ありました。2 番は 0 J で、ほかの気筒は 9.0 J 使い、摩擦と負荷に 1.00 J 使って、無くなりました。',
      'The moving parts had 10.0 J at the start of the compression stroke. Cylinder 2 did 0 J of work, the other cylinders used 9.0 J, and friction and load used 1.00 J. Nothing is left.',
    ]);
    expect(tell({ after: 9 }, null)).toEqual([
      '圧縮行程では、ガスの仕事が 0 J で、摩擦と負荷に 1.00 J 使い、勢いは 10.0 J から 9.0 J になりました。',
      'During the compression stroke, the gas did 0 J of work, and friction and load used 1.00 J. The energy went from 10.0 J to 9.0 J.',
    ]);
    expect(tell({ before: 1, after: 0 }, null)[0]).toBe('圧縮行程の初めに 1.00 J あった勢いは、ガスの仕事が 0 J で、摩擦と負荷に 1.00 J 使われて、無くなりました。');
  });

  it('日本語では、「未満」の後に空白を置かない（5.9）', () => {
    const lines = SEATS.flatMap(([, seat, texts]) => storiesOf(seat, texts).flatMap((story) => linesOf(story, 'ja', texts)));
    expect(lines.filter((line) => line.includes('未満')).length).toBeGreaterThan(30);
    expect(lines.filter((line) => /未満 |  /.test(line))).toEqual([]);
    const tell = (topic: Topic, seat: Seat | null = null): string => linesOf({ seat, headline: HEADLINES[0]!, topics: [topic], events: [] }, 'ja')[1]!;
    const small = { gas: 0.001, way: 'expand', isNet: true, resistance: 0.002, before: 0.003, after: 0.002, end: 360 } as const;
    expect(tell({ kind: 'account', extent: 'whole', isPrevious: false, account: account(small) })).toBe('圧縮行程では、ガスが膨らんで押したぶんの差し引き 0.01 J 未満を受け取り、摩擦と負荷に 0.01 J 未満を使い、勢いは 0.01 J 未満から 0.01 J 未満になりました。');
    expect(tell({ kind: 'account', extent: 'whole', isPrevious: false, account: account({ ...small, others: 0.001 }) }, { number: 2, count: 4 })).toBe('圧縮行程では、2 番はガスが膨らんで押して差し引き 0.01 J 未満を渡し、ほかの気筒は 0.01 J 未満を渡し、摩擦と負荷に 0.01 J 未満を使い、勢いは 0.01 J 未満から 0.01 J 未満になりました。');
    expect(tell({ kind: 'standing', rpm: 0, energy: 0.001 })).toMatch(/は 0\.01 J 未満です。$/);
  });

  it.each(SAMPLE_IDS)('%s: 動かした記録のすべてで、2 つの言語の文が、同じ数を書く', (id) => {
    const player = createPlayer(sampleEngine(id));
    const teller = createTeller(player, createRecent(player));
    for (let i = 0; i < 200 && player.halt === null; i += 1) {
      teller.see(i % player.engine.chambers.length);
      const [ja, en] = BOTH.map((language) => linesOf(teller.story!, language).join('\n')) as [string, string];
      for (const text of [ja, en]) expect(text).not.toMatch(WRONG);
      expect(numbersIn(ja), ja).toEqual(numbersIn(en));
      player.step();
    }
  });
});
