import { describe, expect, it } from 'vitest';
import type { EventKind } from '../src/engine';
import type { Extent, Story, StrokeAccount, Topic, Way } from '../src/explain';
import { sampleEngine } from '../src/share/experiment';
import { isLanguage, LANGUAGES, type Language, languageFor, tellStory, TEXTS } from '../src/text';
import { createPlayer } from '../src/ui/model/player';
import { createRecent } from '../src/ui/model/recent';
import { createTeller } from '../src/ui/model/teller';
import { SINGLES } from './helpers';

const BOTH = Object.keys(LANGUAGES) as Language[];
/** 書いてはいけない言葉（UI-07）と、計算の誤りが文に出たもの */
const WRONG = /モデル|\bmodels?\b|NaN|undefined|null|Infinity|∞|\[object/i;
/** 英語では、数でなく言葉で書くところ */
const SPELLED = /速さ 0 から|速さが 0|ほぼ 0 で|1 つ[前目]/g;
/** 文の中の数 */
const numbers = (words: string): readonly string[] => [...(words.replace(SPELLED, '').match(/\d[\d,.]*\d|\d/g) ?? [])].sort();
const linesOf = (story: Story, language: Language): readonly string[] => {
  const { headline, topics, events } = tellStory(story, TEXTS[language]);
  return [headline, ...topics, ...(events === null ? [] : [events])];
};

/** 文の辞書を、中まで全部たどる。関数には、`words` を渡す */
function* walk(value: unknown, path: string, words: (path: string, value: (...args: unknown[]) => unknown) => readonly string[]): Generator<readonly [path: string, text: string]> {
  if (typeof value === 'string') yield [path, value];
  else if (typeof value === 'function') for (const text of words(path, value as (...args: unknown[]) => unknown)) yield [path, text];
  else for (const [key, each] of Object.entries(value as object)) yield* walk(each, `${path}.${key}`, words);
}

describe('2 つの言語（UI-04・UI-07）', () => {
  it('どちらの辞書にも、同じ項目がある。空の文と、使わない言葉が無い', () => {
    const paths = BOTH.map((language) => [...walk(TEXTS[language], '', () => ['f'])].map(([path]) => path).sort());
    expect(paths[1]).toEqual(paths[0]);
    expect(paths[0]!.length).toBeGreaterThan(150);
    for (const language of BOTH) {
      for (const [path, text] of walk(TEXTS[language], '', () => [])) {
        expect(text, path).not.toMatch(WRONG);
        if (path !== '.gap') expect(text.trim(), path).not.toBe('');
      }
    }
  });

  it('英語の文に、日本語の文字が残っていない', () => {
    // 関数の中の文も見るため、書いたままを調べる
    for (const [path, text] of walk(TEXTS.en, '', (_, each) => [each.toString()])) expect(text, path).not.toMatch(/[ぁ-んァ-ヶ一-龠、。（）「」]/);
  });

  it('ブラウザーの言語が日本語なら日本語、ほかは英語で始める', () => {
    expect(['ja', 'ja-JP', 'JA', 'en-US', 'fr', 'jam', ''].map(languageFor)).toEqual(['ja', 'ja', 'ja', 'en', 'en', 'en', 'en']);
    expect(['ja', 'en', 'fr', null, 'toString'].map(isLanguage)).toEqual([true, true, false, false, false]);
  });
});

const account = (changes: Partial<StrokeAccount> = {}): StrokeAccount => ({
  stroke: 'compression', start: 180, end: 327.8, before: 4.28, gas: -0.51, way: 'compress', isNet: true, resistance: 3.77, after: 0, count: 10, ...changes,
});
const WAYS: readonly Way[] = ['compress', 'push-out', 'push-against', 'stretch', 'draw-in', 'pull', 'expand', 'atmosphere'];
const PASSINGS = ['top-dead-center', 'bottom-dead-center', 'intake-open', 'intake-close', 'exhaust-open', 'exhaust-close'] as const;
const EVENTS: readonly EventKind[] = [...PASSINGS, 'spark', 'burn-end', 'reversed', 'stopped'];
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
  { kind: 'partial', isOnly: true },
  { kind: 'partial', isOnly: false },
  { kind: 'ignition', phase: 'off' },
  { kind: 'ignition', phase: 'before' },
  { kind: 'ignition', phase: 'after', angle: 320, highest: 9.35e6 },
  { kind: 'ignition', phase: 'after', angle: null, highest: 9.35e6 },
  { kind: 'worst', account: account(), ago: 1, among: 2 },
  { kind: 'worst', account: account({ start: 327.8, end: 261.8, after: 1 }), ago: 3, among: 4 },
  { kind: 'changed', changes: [{ key: 'throttle', from: 0.124, to: 0.5 }, { key: 'load', from: null, to: 2.5 }, { key: 'advance', from: 10, to: -5 }, { key: 'spark', from: true, to: false }] },
  { kind: 'spark', angle: 350, duration: 0.0065 },
  { kind: 'spark', angle: 350, duration: null },
  { kind: 'burnt', angle: 387.3, duration: 0.0065 },
  ...PASSINGS.map((event): Topic => ({ kind: 'passed', event, angle: 500 })),
  ...WAYS.flatMap((way) => [1.2e6, 1.0e6, 1.1e6].flatMap((to) => (way === 'atmosphere' ? [false] : [true, false]).map((isBurning): Topic => ({ kind: 'pressure', from: 1.1e6, to, way, isBurning })))),
  ...(['far-above', 'above', 'even', 'below', 'against', 'none'] as const).flatMap((relation) => [true, false].map((isBackward): Topic => ({ kind: 'torque', isBackward, gas: 7.8, resistance: 1.4, net: -6.5, relation }))),
  { kind: 'energy', degrees: 15, change: 4.6, after: 251 },
  { kind: 'energy', degrees: 12.8, change: -0.001, after: 0.004 },
  { kind: 'standing', rpm: 1000, energy: 274.2 },
  { kind: 'guide' },
  ...(['spark', 'reversed', 'stopped'] as const).map((event): Topic => ({ kind: 'latest', event, cycle: -1, angle: 327.8 })),
  { kind: 'first-stroke' },
];
const HEADLINES: readonly Story['headline'][] = [
  { kind: 'start', angle: 0 },
  { kind: 'opened', angle: 327.8 },
  { kind: 'oldest', angle: 75 },
  { kind: 'control', cycle: 0, angle: 60 },
  ...[-10, -1, 0, 10].flatMap((cycle) => ([null, 'reversed', 'stopped'] as const).flatMap((ending) => [true, false].flatMap((isBackward) => (ending === null ? [true, false] : [false]).map((isBurning): Story['headline'] => ({
    kind: 'section', cycle, stroke: 'expansion', start: isBackward ? 375 : 360, end: isBackward ? 360 : 375, isBackward, isBurning, ending,
  }))))),
  { kind: 'stroke', cycle: 2, stroke: 'exhaust', isBackward: false },
  { kind: 'stroke', cycle: 2, stroke: 'exhaust', isBackward: true },
];

describe('解説の文（UI-04・UI-07、GEN-04）', () => {
  const events = EVENTS.map((kind) => ({ kind, angle: 20, cylinder: 0 }));
  const stories: readonly Story[] = [...TOPICS.map((topic): Story => ({ headline: HEADLINES[0]!, topics: [topic], events })), ...HEADLINES.map((headline): Story => ({ headline, topics: [], events: [] }))];

  it('すべての話題と見出しが、2 つの言語で文になり、同じ数を書く', () => {
    for (const story of stories) {
      const [ja, en] = BOTH.map((language) => linesOf(story, language)) as [readonly string[], readonly string[]];
      expect(en).toHaveLength(ja.length);
      ja.forEach((line, i) => {
        for (const each of [line, en[i]!]) expect(each).not.toMatch(WRONG);
        expect(numbers(line), line).toEqual(numbers(en[i]!));
      });
    }
  });

  it('話題と見出しごとに、違う文になる', () => {
    for (const language of BOTH) {
      const texts = [
        ...TOPICS.map((topic) => linesOf({ headline: HEADLINES[0]!, topics: [topic], events: [] }, language)[1]!),
        ...HEADLINES.map((headline) => linesOf({ headline, topics: [], events: [] }, language)[0]!),
      ];
      expect(texts.filter((text, i) => texts.indexOf(text) !== i)).toEqual([]);
    }
  });

  it('細かい書き方', () => {
    const tell = (topic: Topic, language: Language = 'ja'): string => linesOf({ headline: HEADLINES[0]!, topics: [topic], events: [] }, language)[1]!;
    // 書ける、いちばん小さいエネルギーより小さい
    expect(tell({ kind: 'energy', degrees: 12.8, change: -0.0049, after: 0.005 })).toBe('この 12.8° で、動く部品の全体の勢いは 0.01 J 未満 減り、0.01 J になりました。');
    expect(tell({ kind: 'energy', degrees: 15, change: 2.996, after: 3 })).toBe('この 15° で、動く部品の全体の勢いは 3.00 J 増え、3.0 J になりました。');
    expect(tell({ kind: 'energy', degrees: 15, change: -3.8, after: 2452.1 }, 'en')).toBe('Over these 15°, the energy of all the moving parts fell by 3.8 J, to 2,452.1 J.');
    // 書いた桁で変わらない圧力
    expect(tell({ kind: 'pressure', from: 34_000, to: 26_000, way: 'draw-in', isBurning: false })).toBe('ガスを吸い込み、圧力はほぼ 0.03 MPa のままでした。');
    expect(tell({ kind: 'pressure', from: 1.23e6, to: 1.3e6, way: 'expand', isBurning: true })).toBe('燃えているガスが膨らんで押し、圧力は 1.23 から 1.30 MPa に上がりました。');
    expect(tell({ kind: 'pressure', from: 1.23e6, to: 1.3e6, way: 'expand', isBurning: true }, 'en')).toBe('The burning gas expanded and pushed the piston, and the pressure rose from 1.23 to 1.30 MPa.');
    expect(tell({ kind: 'changed', changes: [{ key: 'advance', from: 10, to: -5 }, { key: 'spark', from: true, to: false }] })).toBe('進角を 10° から -5° に、点火をオンからオフに変えました。時間は進んでいません。');
    expect(tell({ kind: 'changed', changes: [{ key: 'load', from: null, to: 2.5 }, { key: 'spark', from: false, to: true }] }, 'en')).toBe('Changed load to 2.5 N·m, spark from off to on. No time has passed.');
    const headline = (cycle: number): readonly string[] => BOTH.map((language) => linesOf({ headline: { kind: 'stroke', cycle, stroke: 'intake', isBackward: false }, topics: [], events: [] }, language)[0]!);
    expect([1234, -1, -10].map(headline)).toEqual([
      ['1,235 サイクル目の吸気行程', 'Cycle 1,235, intake'],
      ['始めた所より 1 サイクル前の吸気行程', '1 cycle before the start, intake'],
      ['始めた所より 10 サイクル前の吸気行程', '10 cycles before the start, intake'],
    ]);
    const events = linesOf({ headline: HEADLINES[0]!, topics: [], events: [{ kind: 'spark', angle: 350, cylinder: 0 }, { kind: 'top-dead-center', angle: 360, cylinder: 0 }] }, 'en').at(-1);
    expect(events).toBe('Events: spark at 350°, top dead center at 360°');
  });

  it.each(SINGLES)('%s: 動かした記録のすべてで、2 つの言語の文が、同じ数を書く', (id) => {
    const player = createPlayer(sampleEngine(id));
    const teller = createTeller(player, createRecent(player));
    for (let i = 0; i < 200 && player.halt === null; i += 1) {
      const [ja, en] = BOTH.map((language) => linesOf(teller.story!, language).join('\n')) as [string, string];
      for (const text of [ja, en]) expect(text).not.toMatch(WRONG);
      expect(numbers(ja), ja).toEqual(numbers(en));
      player.step();
    }
  });
});
