import { describe, expect, it } from 'vitest';
import { advance, type Advance, AMBIENT, type Engine, type EventKind, FUELS, initialState, inspect, isDiesel, isHydrogen, RADIANS_PER_SECOND_PER_RPM, shakeOrders, type State, type Sway } from '../src/engine';
import { burnDuration, DIESEL_OIL, type FuelProperties, GASOLINE, HYDROGEN_DIRECT, HYDROGEN_PORT, WORKING_GAS } from '../src/engine/gas';
import { dieselDelay, gasolineDelay, hydrogenDelay } from '../src/engine/ignition';
import { explain } from '../src/explain';
import { type Model, MODELS, type SampleId } from '../src/samples';
import { build, sampleEngine, type Settings, settingsOf, standardFor } from '../src/share/experiment';
import { LAYOUT_IDS, type LayoutId, LAYOUTS, PISTON_LAYOUTS } from '../src/share/layout';
import { type Language, tellStory, TEXTS } from '../src/text';
import * as f from '../src/text/format';
import { HELP_TEXTS } from '../src/text/help';
import type { Fuel, HelpFeature } from '../src/text/help-engines';
import { createComparer, type Outcome } from '../src/ui/model/compare';
import { createPlayer } from '../src/ui/model/player';
import { createRecent } from '../src/ui/model/recent';
import { CYCLE, SAMPLE_IDS } from './helpers';
import { BOTH, expectWords, isEnginesOnly, NUMBERS, numbersLeft, type Pick, stringsOf, withoutTold } from './help-words';

// 使い方の案内の「エンジンと実験」の文（HLP-08〜11、docs/architecture.md 12.4・12.5、付録 J.1・J.2）。
// 実験の概要と見どころ、画面の名前、2 つの言語の対は help.test.ts、タブの動きは tests/ui/help-engines.test.tsx。

const KINDS = Object.keys(MODELS) as Model[];
/** 摂氏 0 度（K） */
const ZERO_CELSIUS = 273.15;

type Moved = Extract<Advance, { readonly type: 'moved' }>;
interface Run {
  readonly engine: Engine;
  readonly first: State;
  readonly sections: readonly (Moved & { readonly from: State })[];
}
/** 実験を、組み立てる値を変えて、`cycles` サイクル進める。進めなくなったら、そこまで */
function play(id: SampleId, changes: Partial<Settings> = {}, cycles = 1): Run {
  const { engine } = build(id, { ...settingsOf(id), ...changes });
  const first = initialState(engine);
  const sections: (Moved & { readonly from: State })[] = [];
  let state = first;
  while (state.cycle < cycles) {
    const moved = advance(engine, state);
    if (moved.type !== 'moved') break;
    sections.push({ ...moved, from: state });
    state = moved.next;
  }
  return { engine, first, sections };
}
/** `cycle` サイクル目（0 から）に、初めて起きたときの角度 */
function eventIn({ sections }: Run, kind: EventKind, cycle = 0): number | undefined {
  return sections.filter(({ from }) => from.cycle === cycle).flatMap(({ events }) => events).find((event) => event.kind === kind)?.angle;
}
/** 角度 `angle` の目盛りに着いたときの状態 */
function stateAt({ sections }: Run, angle: number, cycle = 0): State {
  const found = sections.find(({ next }) => next.cycle === cycle && Math.abs(next.angle - angle) < 1e-6);
  if (found === undefined) throw new Error(`${cycle} サイクル目の ${angle}° に着かない`);
  return found.next;
}
const readingAt = (run: Run, angle: number) => inspect(run.engine, stateAt(run, angle));
/** 気筒の 1 つが、角度 `from`〜`to`（度）の間に、ガスから受け取った仕事（J） */
const workOf = ({ sections }: Run, from: number, to: number, cylinder = 0, cycle = 0): number =>
  sections.filter((each) => each.from.cycle === cycle && each.from.angle >= from - 1e-6 && each.from.angle < to - 1e-6).reduce((sum, { balance }) => sum + balance.chambers[cylinder]!.gasWork, 0);
/** ある 1 サイクルの、すべての気筒の合計（J） */
const sumOf = ({ sections }: Run, cycle: number, key: 'burnHeat' | 'wallHeat'): number =>
  sections.filter(({ from }) => from.cycle === cycle).reduce((sum, { balance }) => sum + balance.chambers.reduce((own, chamber) => own + chamber[key], 0), 0);
/** 画面の「前と後」に出る値 */
const outcomes = new Map<string, Outcome>();
function outcomeOf(id: SampleId, changes: Partial<Settings>, cycles: number): Outcome {
  const key = JSON.stringify([id, changes, cycles]);
  const kept = outcomes.get(key);
  if (kept !== undefined) return kept;
  const settings = { ...settingsOf(id), ...changes };
  const player = createPlayer(build(id, settings).engine);
  player.setAnimated(false);
  const comparer = createComparer(player, settings);
  player.skip(cycles);
  while (player.isBusy) player.advance(1, () => true);
  outcomes.set(key, comparer.outcome);
  return comparer.outcome;
}
/** 壁へ逃げた熱の割合 */
function wallOf({ heat }: Outcome): number {
  if (heat.kind !== 'shares') throw new Error(heat.kind);
  return heat.wall;
}
/** 標準のアイドルを、いくつかの気筒に分けたもの。10 サイクル目 */
const SETTLED = 10;
const dividedTo = (layout: LayoutId, cycles = SETTLED): Outcome => outcomeOf('idle-1', { layout }, cycles);
/** 1 サイクル目の吸気が終わったときの、画面の解説 */
function toldAfterIntake(id: SampleId, language: Language): string {
  const player = createPlayer(sampleEngine(id));
  player.setAnimated(false);
  while (player.record.state.angle < 180) player.step();
  const { engine, record, halt } = player;
  const { near, far } = createRecent(player).at(record.position);
  const before = player.recordAt(record.position - 1).state.controls;
  return tellStory(explain(engine, { record, before, sections: [...far, ...near], halt }, 0), TEXTS[language]).topics.join('\n');
}
const sizeOf = ({ vertical, horizontal }: Sway): number => Math.hypot(vertical, horizontal);
/** 一次と二次の揺れ（N） */
function shakesOf(id: SampleId, changes: Partial<Settings>, rpm: number): readonly [first: number, second: number] {
  const { first, second } = shakeOrders(build(id, { ...settingsOf(id), ...changes }).engine, rpm).balanced;
  return [sizeOf(first), sizeOf(second)];
}
/** だんだん小さくなるか、大きくなるか */
const isFalling = (values: readonly number[]): boolean => values.every((value, i) => i === 0 || value < values[i - 1]!);

const isRising = (values: readonly number[]): boolean => isFalling(values.map((value) => -value));

const why = (id: SampleId): Pick => ({ engines }) => engines.experiments[id].why;
const feature = (kind: Model, key: keyof HelpFeature): Pick => ({ engines }) => engines.features[kind][key]!;
const degrees = f.degrees;
const share = (value: number): string => f.percent(value, 1);

describe('「エンジンと実験」の形（HLP-07・09〜11）', () => {
  it('種類と実験は、どれも 1 つずつある。「本物では」は、出典を読めた 4 つにだけある（付録 J.4）', () => {
    for (const language of BOTH) {
      const { features, experiments } = HELP_TEXTS[language].engines;
      expect(Object.keys(features)).toEqual(KINDS);
      expect(Object.keys(experiments).sort()).toEqual([...SAMPLE_IDS].sort());
      expect(KINDS.filter((kind) => features[kind].real !== undefined)).toEqual(['single', 'diesel', 'hydrogen', 'rotary']);
    }
    // 読めた出典の数。計算とは関わらない
    expectWords(feature('single', 'real'), ['自動車のガソリンエンジンの圧縮比は、9〜13'], ['compression ratios of 9 to 13']);
    expectWords(feature('diesel', 'real'), ['20 ほどがふつう', 'ガソリンエンジンより、燃費がよく'], ['about 20 is common', 'The fuel economy is better than that of gasoline engines']);
    expectWords(feature('hydrogen', 'real'), ['温度が高いと、空気の窒素から窒素酸化物もできます', '約 2 倍の空気'], ['at high temperatures the nitrogen in the air also turns into nitrogen oxides', 'about twice the air']);
    expectWords(feature('rotary', 'real'), ['ピストンのエンジンより効率が低い', '燃焼室の壁が広くて熱が逃げることが、わけの 1 つ'], ['a lower efficiency than piston engines', 'One reason is the heat lost to the large walls']);
  });

  it('特長の 1 つの欄は 1〜2 文、「なぜ」は 2〜3 文', () => {
    const count = (language: Language, text: string): number => text.match(language === 'ja' ? /。/g : /\.(?= |$)/g)?.length ?? 0;
    for (const language of BOTH) {
      const { features, experiments } = HELP_TEXTS[language].engines;
      for (const [path, text] of stringsOf(features)) expect([path, [1, 2].includes(count(language, text))]).toEqual([path, true]);
      for (const [id, { why: reason }] of Object.entries(experiments)) expect([id, [2, 3].includes(count(language, reason))]).toEqual([id, true]);
    }
  });
});

/** 確かめ。鍵は、そのまま試験の名前になる */
const checks: Readonly<Record<string, () => void>> = {
  '数（前文）': () => {
    expectWords(({ engines }) => engines.intro, [`${KINDS.length} つの種類`, `${SAMPLE_IDS.length} の実験`], [`the ${NUMBERS[KINDS.length]} kinds of engine`, `the ${NUMBERS[SAMPLE_IDS.length]} experiments`]);
    // 選ぶ欄は「動かす」にしか無く、狭い窓では、欄の名前が見えない（4B-01）
    expectWords(({ engines }) => engines.intro, ['[動かす] の画面の、題名の横の欄（[実験]）で選びます'], ['open the [Run] screen and use the list next to the title ([Experiment])']);
  },

  '燃料の比べの表（HLP-08）': () => {
    const ids: Readonly<Record<Fuel, SampleId>> = { gasoline: 'idle-1', diesel: 'diesel-idle-1', hydrogen: 'hydrogen-idle-1' };
    const fuels: Readonly<Record<Fuel, FuelProperties>> = { gasoline: GASOLINE, diesel: DIESEL_OIL, hydrogen: HYDROGEN_PORT };
    // 実験が、その燃料の値で動いている
    for (const fuel of FUELS) expect([fuel, sampleEngine(ids[fuel]).fuel]).toEqual([fuel, fuels[fuel]]);
    const RPM = 3000;
    /** 燃える間に、クランクが回る角度 */
    const burnAngle = (fuel: FuelProperties): number => burnDuration(fuel, RPM * RADIANS_PER_SECOND_PER_RPM) * RPM * 6;
    const number = (value: number): string => String(Number(value.toFixed(6)));
    /** 表は、比熱が一定なぶんを抑える前の値。0.8 を掛けた後が、計算で使う熱 */
    const HELD = 0.8;
    const ratioOf = (fuel: Fuel): string => number(settingsOf(ids[fuel]).ratio);
    const heatOf = (fuel: Fuel): string => `${number(fuels[fuel].heat / HELD / 1e6)} MJ`;
    /** 燃やし切る空気。軽油の上限は、いちばん多く噴いたときに残る空気のぶん、薄くしてある */
    const airs: Readonly<Record<Fuel, number>> = { gasoline: 1 / GASOLINE.limit - 1, diesel: 1 / DIESEL_OIL.limit / 1.4, hydrogen: HYDROGEN_PORT.composition!.air };
    const powerOf = (language: Language, fuel: Fuel): string => {
      const { throttle, amount } = settingsOf(ids[fuel]);
      expect([throttle === undefined, amount === undefined]).toEqual([fuel === 'diesel', fuel !== 'diesel']);
      return `[${TEXTS[language].controls[amount === undefined ? 'throttle' : 'amount']}]`;
    };
    expect(FUELS.map((fuel) => [fuels[fuel].share > 0, isDiesel(sampleEngine(ids[fuel])), isHydrogen(sampleEngine(ids[fuel])), sampleEngine(ids[fuel]).ignitionDelay !== null])).toEqual([[true, false, false, false], [false, true, false, true], [true, false, true, true]]);
    expect([HYDROGEN_DIRECT.share, build('hydrogen-idle-1', { ...settingsOf('hydrogen-idle-1'), supply: 'direct' }).engine.fuel]).toEqual([0, HYDROGEN_DIRECT]);
    expect(DIESEL_OIL.burn).toEqual(GASOLINE.burn);
    const airOf = (fuel: Fuel): string => `${number(airs[fuel])} kg`;
    const each = (value: (fuel: Fuel) => string): Readonly<Record<Fuel, string>> => ({ gasoline: value('gasoline'), diesel: value('diesel'), hydrogen: value('hydrogen') });
    const rpm = RPM.toLocaleString('en-US');
    const rows: Readonly<Record<Language, readonly (readonly [string, Readonly<Record<Fuel, string>>])[]>> = {
      ja: [
        ['吸うもの', { gasoline: '空気とガソリンの混合気', diesel: '空気だけ', hydrogen: `空気と水素の混合気。[${TEXTS.ja.settings.supplies.direct}] では空気だけ` }],
        ['火の付き方', { gasoline: '火花で付ける', diesel: '押し縮めて熱くなった空気で、ひとりでに付く', hydrogen: '火花で付ける。熱い所に触れても付く' }],
        ['力の加減', each((fuel) => powerOf('ja', fuel))],
        ['標準の圧縮比', each(ratioOf)],
        ['1 kg を燃やし切る空気', each(airOf)],
        ['1 kg の熱', each(heatOf)],
        [`燃える時間（${rpm} rpm）`, { gasoline: `クランクの ${number(burnAngle(GASOLINE))}° ぶん`, diesel: 'ガソリンと同じとする', hydrogen: `クランクの ${number(burnAngle(HYDROGEN_PORT))}° ぶん` }],
      ],
      en: [
        ['Drawn in', { gasoline: 'A mixture of air and gasoline', diesel: 'Only air', hydrogen: `A mixture of air and hydrogen. Only air with [${TEXTS.en.settings.supplies.direct}]` }],
        ['How it ignites', { gasoline: 'By a spark', diesel: 'By itself, in air heated by compression', hydrogen: 'By a spark. It also ignites at a hot spot' }],
        ['Power set by', { ...each((fuel) => powerOf('en', fuel)), diesel: `${powerOf('en', 'diesel')}, the amount injected` }],
        ['Standard compression ratio', each(ratioOf)],
        ['Air to burn 1 kg', each(airOf)],
        ['Heat of 1 kg', each(heatOf)],
        [`Burning time (${rpm} rpm)`, { gasoline: `${number(burnAngle(GASOLINE))}° of crank angle`, diesel: 'Taken as the same as gasoline', hydrogen: `${number(burnAngle(HYDROGEN_PORT))}° of crank angle` }],
      ],
    };
    for (const language of BOTH) expect(HELP_TEXTS[language].engines.fuels.rows).toEqual(rows[language]);
    for (const [i, [name, values]] of rows.ja.entries()) {
      const [english, translated] = rows.en[i]!;
      expectWords(({ engines }) => engines.fuels.rows[i]![0], [name], [english]);
      for (const fuel of FUELS) expectWords(({ engines }) => engines.fuels.rows[i]![1][fuel], [values[fuel]], [translated[fuel]]);
    }
    expectWords(({ engines }) => engines.fuels.notes[0]!, [`表の ${HELD} 倍`, `この ${HELD} と、燃える時間は、仮の値`], [`${HELD} times the heat in the table`, `This ${HELD} and the burning times are placeholders`]);

    // 同じ体積の混合気で比べる。ガソリンの混合気は、空気と同じ気体定数で計算している（12.4）
    const perVolume = ({ heat, share: part, composition }: FuelProperties): number => (heat * part * AMBIENT.pressure) / ((composition?.intake ?? WORKING_GAS).constant * AMBIENT.temperature);
    const less = f.percent(1 - perVolume(HYDROGEN_PORT) / perVolume(GASOLINE), 0);
    expect(FUELS.every((fuel) => fuel === 'hydrogen' || fuels[fuel].heat < HYDROGEN_PORT.heat)).toBe(true);
    expectWords(({ engines }) => engines.fuels.notes[1]!, ['1 kg の熱がいちばん大きい', `ガソリンより ${less} 少なく`], ['the most heat per kilogram', `${less} less heat than gasoline`]);
  },

  '単気筒と多気筒の特長（HLP-09）': () => {
    const [one, ...others] = PISTON_LAYOUTS.map((layout) => ({ layout, count: LAYOUTS[layout].delays.length, outcome: dividedTo(layout) }));
    expect([one!.layout, others.every(({ count }) => count > 1)]).toEqual(['1', true]);
    expectWords(feature('single', 'what'), ['1 つの気筒'], ['one cylinder']);
    // 分けるほど、壁へ逃げる割合が増える。並びが同じなら、数だけで比べる
    const walls = ['1', '2-360', '4', '6'].map((layout) => wallOf(dividedTo(layout as LayoutId)));
    expect([isRising(walls), others.every(({ outcome }) => wallOf(outcome) > wallOf(one!.outcome))]).toEqual([true, true]);
    expectWords(feature('multi', 'weak'), [`${SETTLED} サイクル目で、[標準のアイドル] は ${share(walls[0]!)}、[直列 6 気筒] は ${share(walls[3]!)}`, `${SETTLED} サイクル目で、`, `[標準のアイドル] は ${share(walls[0]!)}、`, `は ${share(walls[3]!)} です`], [`In cycle ${SETTLED} it is ${share(walls[0]!)} in [Standard idle] and ${share(walls[3]!)}`, `${share(walls[3]!)} in [Inline six]`]);
    // 「直列 6 気筒」の実験は、標準のアイドルを 6 つに分けたもの
    expect(wallOf(outcomeOf('six-1', {}, SETTLED))).toBe(walls[3]);
    // 回転の揺れは、気筒が順番に燃えると減る。始めの回転数を上げると逆になることがあるので、標準のアイドルとの比べに限る（4A-02）
    for (const cycles of [1, SETTLED]) expect(others.every(({ layout }) => dividedTo(layout, cycles).swing! < dividedTo('1', cycles).swing!)).toBe(true);
    const run = play('idle-1', {}, 3);
    expect(run.sections.flatMap(({ events }) => events).filter(({ kind }) => kind === 'spark')).toHaveLength(3);
    const turns = CYCLE / 360;
    expectWords(feature('single', 'weak'), [`${turns} 回転に 1 回`], [`once in ${NUMBERS[turns]} turns`]);
    // ピストンの動きがずれていると、打ち消し合う。直列 4 気筒では、二次が残る（4A-04）
    const alone = shakesOf('idle-1', {}, 1000);
    const [four, six] = [shakesOf('four-1', {}, 1000), shakesOf('six-1', {}, 1000)];
    expect([four[0] < 1e-9, four[1] > 10, six.every((each) => each < 1e-9), alone.every((each) => each > 10)]).toEqual([true, true, true, true]);
    expect(shakesOf('idle-1', { layout: '2-180' }, 1000)[0]).toBeLessThan(shakesOf('idle-1', { layout: '2-360' }, 1000)[0] / 1e6);
    expectWords(feature('single', 'good'), ['[標準のアイドル] は、同じ排気量をいくつもの気筒に分けたものより、壁へ逃げる熱の割合が小さく'], ['In [Standard idle], a smaller share of the heat is lost to the walls than when the same displacement is divided']);
    expectWords(feature('single', 'weak'), ['回転の揺れが大きく', '勢いが足りないと、圧縮を越えられません'], ['The speed fluctuates a lot', 'with too little energy it cannot get over the compression']);
    expectWords(feature('multi', 'good'), ['回転の揺れが、[標準のアイドル] より減ります', 'ピストンの動きがずれているので、台を揺らす力は、[直列 4 気筒] では一次が、[直列 6 気筒] では一次と二次が、気筒どうしで打ち消し合います'], ['the speed fluctuates less than in [Standard idle]', 'The pistons move out of step, so the cylinders of [Inline four] cancel each other’s first-order shaking, and those of [Inline six] both first and second order']);
    // 実験の名前を除いた所だけ。数の言葉の検査は、名前を先に消す
    expectWords(feature('multi', 'good'), ['では一次が、', 'では一次と二次が、'], ['cancel each other’s first-order shaking', 'both first and second order']);
    expectWords(feature('multi', 'weak'), ['[標準のアイドル] を小さい気筒に分けるほど、壁へ逃げる熱の割合が増えます'], ['The smaller the cylinders that [Standard idle] is divided into, the larger the share of the heat lost to the walls']);
  },

  'ディーゼルと水素の特長（HLP-09）': () => {
    const [gasoline, diesel] = (['idle-1', 'diesel-idle-1'] as const).map((id) => -workOf(play(id), 0, 180));
    expect(diesel! < gasoline! / 10).toBe(true);
    const [less, more] = [diesel!, gasoline!].map(f.energy);
    expectWords(feature('diesel', 'good'), ['1 サイクル目の吸気', `ガスを吸い込むのに使う勢いは ${less} で、[標準のアイドル] の ${more} より`], ['the intake stroke of cycle 1', `drawing gas in uses only ${less}, against ${more} in [Standard idle]`]);
    // 摩擦と負荷に使うぶんは入らない。画面の解説が、同じ言葉で、同じ値を出す（4A-01）
    for (const [id, used] of [['diesel-idle-1', less], ['idle-1', more]] as const) expect([toldAfterIntake(id, 'ja').includes(`ガスを吸い込むのに ${used}、摩擦と負荷に`), toldAfterIntake(id, 'en').includes(`drawing gas in used ${used}, and friction and load used`)]).toEqual([true, true]);
    expect(burnDuration(HYDROGEN_PORT, 300)).toBeLessThan(burnDuration(GASOLINE, 300) / 2);
    const airOf = (supply: 'port' | 'direct'): number => readingAt(play('hydrogen-idle-1', { supply }), 225).hydrogen!.air;
    expect(airOf('direct')).toBeGreaterThan(airOf('port') * 1.2);
    expect([settingsOf('diesel-idle-1').throttle, eventIn(play('diesel-cold-1'), 'ignition'), eventIn(play('backfire-1'), 'intake-ignition') !== undefined]).toEqual([undefined, undefined, true]);
    expectWords(feature('diesel', 'good'), ['力は噴く量で決めるので、吸気を絞りません', 'ずっと小さくなります'], ['set by the amount of fuel, so the intake is not throttled']);
    expectWords(feature('diesel', 'weak'), ['十分に熱くならないと、火が付きません'], ['does not ignite unless compression makes the air hot enough']);
    expectWords(feature('hydrogen', 'good'), ['ガソリンより速く燃えます', '[直噴] にすれば、吸う空気も減りません'], ['burns faster than gasoline', 'With [Direct injection], it does not reduce the air drawn in']);
    expectWords(feature('hydrogen', 'weak'), ['吸気管で混ぜると、水素が、空気の入る場所を取ります', '熱い所に触れて、吸気の途中で火が付くこともあります'], ['Mixed in the intake pipe, hydrogen takes up space that air could have used', 'It can also ignite at a hot spot during the intake']);
  },

  'ロータリーの特長（HLP-09）': () => {
    const { rotor, chambers } = sampleEngine('rotary-1');
    expect([rotor !== null, sampleEngine('rotary-1').valveTrain]).toEqual([true, null]);
    const three = NUMBERS[chambers.length]!;
    expectWords(feature('rotary', 'what'), [`まわりの ${chambers.length} つの部屋`], [`a ${three}-sided rotor`, `The ${three} chambers around it`]);
    // 釣り合いおもりだけで、揺れが消える。二次は、もともと無い
    const shakes = [0, 0.5, 1].map((weight) => shakesOf('rotary-1', { weight }, 1000));
    expect([isFalling(shakes.map(([first]) => first)), shakes[0]![0] > 100, shakes[2]![0] < 1e-9, shakes.every(([, second]) => second < 1e-9)]).toEqual([true, true, true, true]);
    expect(wallOf(outcomeOf('rotary-1', {}, SETTLED))).toBeGreaterThan(wallOf(outcomeOf('idle-1', {}, SETTLED)) + 0.1);
    expectWords(feature('rotary', 'good'), ['弁もありません', '釣り合いおもりだけで打ち消せます'], ['no valves', 'The counterweight alone can cancel the force']);
    expectWords(feature('rotary', 'weak'), ['ピストンのエンジンより多く、壁へ逃げます', '部屋の壁が広いため'], ['More of the heat is lost to the walls than in a piston engine', 'because the walls of the chambers are large']);
  },

  'なぜ: 標準のアイドル': () => {
    const run = play('idle-1');
    const quarters = [360, 405, 450, 495].map((angle) => workOf(run, angle, angle + 45));
    expect(quarters[0]! + quarters[1]!).toBeGreaterThan(2 * (Math.abs(quarters[2]!) + Math.abs(quarters[3]!)));
    const strokes = [0, 180, 360, 540].map((angle) => workOf(run, angle, angle + 180));
    expect(strokes.map((each) => each > strokes[2]! / 10)).toEqual([false, false, true, false]);
    // 絞りを開けると、吸気で使う勢いは、半分より少なくなる
    expect(workOf(play('idle-1', { throttle: 1 }), 0, 180)).toBeGreaterThan(strokes[0]! / 2);
    expectWords(why('idle-1'), ['膨張行程の前半だけ'], ['only in the first half of the expansion stroke']);
    expectWords(why('idle-1'), ['吸気では、絞りをほとんど閉じているので、ピストンを引き下げるのに勢いを使います'], ['In the intake stroke, the throttle is almost closed, so pulling the piston down takes energy']);
  },

  'なぜ: 軽いはずみ車': () => {
    const [light, usual] = [play('light-flywheel-1'), play('idle-1')];
    const energyOf = ({ engine }: Run, state: State): number => inspect(engine, state).kineticEnergy;
    const [start, whole] = [energyOf(light, light.first), energyOf(usual, usual.first)];
    expect(whole / start).toBeCloseTo(10, 9);
    const spent = [light, usual].map((run) => energyOf(run, run.first) - energyOf(run, stateAt(run, 180)));
    expect([spent[0]! / start > 0.75, Math.abs(spent[0]! / spent[1]! - 1) < 0.1]).toEqual([true, true]);
    const turned = eventIn(light, 'reversed')!;
    expect([turned > 180, turned < 350, eventIn(light, 'spark')]).toEqual([true, true, undefined]);
    expectWords(why('light-flywheel-1'), [`標準の 10 分の 1 の ${f.energy(start)}`, `吸気だけで ${f.energy(spent[0]!)}`, '残りは圧縮の途中で尽きます'], [`only ${f.energy(start)}, one tenth of the standard`, `The intake stroke alone takes ${f.energy(spent[0]!)}`, 'the rest runs out partway through the compression']);
    expectWords(why('light-flywheel-1'), ['ためられる勢いは、慣性に比例します'], ['is proportional to its inertia']);
  },

  'なぜ: キックで始動': () => {
    const { rpm: fast } = settingsOf('kick-start-1');
    const runs = [fast, 600, 550, 500].map((rpm) => play('kick-start-1', { rpm }));
    const [full, , , low] = runs;
    const energies = [full!, low!].map(({ engine, first }) => inspect(engine, first).kineticEnergy);
    const ratio = energies[1]! / energies[0]!;
    expect(ratio).toBeCloseTo((500 / fast) ** 2, 9);
    expect(runs.map((run) => eventIn(run, 'reversed') !== undefined)).toEqual([false, false, true, true]);
    expect(eventIn(low!, 'spark')).toBeUndefined();
    expectWords(why('kick-start-1'), ['回転数の 2 乗に比例', `500 rpm で始めると、勢いは ${fast} rpm のときの ${f.percent(ratio, 0)}`], ['proportional to the square of the speed', `At 500 rpm it is ${f.percent(ratio, 0)} of the energy at ${fast} rpm`]);
    expectWords(why('kick-start-1'), ['圧縮を越えるのに足りません'], ['which is not enough to get over the compression']);
  },

  'なぜ: 早すぎる点火': () => {
    const run = play('early-spark-1');
    const [spark, end, turned] = (['spark', 'burn-end', 'reversed'] as const).map((kind) => eventIn(run, kind)!);
    expect([spark! < end!, end! < turned!, turned! < 360]).toEqual([true, true, true]);
    // 同じ進角でも、初めの勢いが大きければ、越える
    expect([1000, 1500].map((rpm) => eventIn(play('early-spark-1', { rpm }), 'reversed'))).toEqual([undefined, undefined]);
    const rpm = `${settingsOf('early-spark-1').rpm} rpm`;
    expectWords(why('early-spark-1'), [`上死点に着く前の ${degrees(end!)} で、もう燃え切ります`, `${rpm} で始めた勢いでは、越えられません`], [`finished burning at ${degrees(end!)}, before the piston reaches top dead center`, `a start at ${rpm} is not enough to get past it`]);
    expectWords(why('early-spark-1'), ['クランクが遅いので', '上がってくるピストンを、燃えたガスが押し返し'], ['The crank is slow', 'pushes back against the rising piston']);
  },

  'なぜ: バランサーの有無': () => {
    const { rpm } = settingsOf('balancer-1');
    const [both, weightOnly, none] = [{}, { shaft: 0 }, { shaft: 0, weight: 0 }].map((changes) => shakesOf('balancer-1', changes, rpm));
    expect([both![0] < 1e-6, weightOnly![0] > 100, none![0] > weightOnly![0]]).toEqual([true, true, true]);
    for (const [, second] of [weightOnly!, none!]) expect(second / both![1]).toBeCloseTo(1, 9);
    expectWords(why('balancer-1'), ['一次は、クランク 1 回転に 1 回の揺れ', '二次は、1 回転に 2 回の揺れ', 'この 2 つでは打ち消せません'], ['First-order shaking repeats once per turn', 'Second-order shaking repeats twice per turn', 'these two cannot cancel it']);
    expectWords(why('balancer-1'), ['釣り合いおもりとバランサー軸で打ち消せます'], ['the counterweight and the balancer shaft, which turn at the speed of the crank, can cancel it']);
  },

  'なぜ: ノッキング': () => {
    const run = play('knock-1');
    const readings = [360, 375].map((angle) => readingAt(run, angle));
    const temperatures = [readingAt(run, 345).temperature, ...readings.map(({ autoignition }) => autoignition!.endGas!)];
    expect(isRising(temperatures)).toBe(true);
    // 点火の後、燃え終わる前に起きる
    expect(isRising([eventIn(run, 'spark')!, eventIn(run, 'knock')!, eventIn(run, 'burn-end') ?? Infinity])).toBe(true);
    const ratios = [9, 11, 12, 13].map((ratio) => play('knock-1', { ratio }));
    expect(isRising(ratios.map((each) => readingAt(each, 375).autoignition!.endGas!))).toBe(true);
    expect(ratios.map((each) => eventIn(each, 'knock') !== undefined)).toEqual([false, false, true, true]);
    const { pressure, autoignition } = readings[1]!;
    const [low, high] = [settingsOf('knock-1').octane!, 100].map((octane) => gasolineDelay(octane)(pressure, autoignition!.endGas!));
    expect(high).toBeGreaterThan(low! * 1.2);
    expectWords(why('knock-1'), ['先に燃えたガスに押されて'], ['The gas that burns first squeezes']);
    expectWords(why('knock-1'), ['残りの混合気が熱くなり、炎が届く前に着火の遅れが尽きます', '圧縮比が高いほど、熱くなります', 'オクタン価が高いほど、着火の遅れは長くなります'], ['its ignition delay runs out before the flame arrives', 'The higher the compression ratio, the hotter it gets', 'The higher the octane number, the longer the ignition delay']);
  },

  'なぜ: ベルトのずれ': () => {
    const [bent, right] = [play('belt-1'), play('belt-1', { slip: 0 })];
    const closes = [bent, right].map(({ engine }) => engine.chambers[0].exhaust.close);
    const lifts = [bent, right].map(({ engine }) => engine.valveTrain!.liftAt('exhaust', 700));
    expect(lifts[0]).toBeGreaterThan(4 * lifts[1]!);
    const hit = eventIn(bent, 'collision')!;
    expect([hit > 690, hit < 720]).toEqual([true, true]);
    // 圧縮比が高いほど、上死点のすき間が狭く、少ないずれで当たる
    const gaps = [8, 10, 16].map((ratio) => {
      const { clearanceAt, liftAt } = build('belt-1', { ...settingsOf('belt-1'), ratio, slip: 0 }).engine.valveTrain!;
      const first = [1, 2, 3, 4, 5, 6, 7, 8].find((slip) => build('belt-1', { ...settingsOf('belt-1'), ratio, slip }).engine.valveTrain!.contacts.length > 0) ?? Infinity;
      return [clearanceAt('exhaust', 0) + liftAt('exhaust', 0), first] as const;
    });
    expect([isFalling(gaps.map(([gap]) => gap)), isFalling(gaps.map(([, first]) => first))]).toEqual([true, true]);
    const late = degrees(closes[0]! - closes[1]!);
    expectWords(why('belt-1'), [`排気弁の閉じるのが ${late} 遅れる`], [`The exhaust valve closes ${late} late`]);
    expectWords(why('belt-1'), ['ピストンが上死点に近づいても、まだ大きく開いています', '圧縮比が高いほど、上死点でのすき間が狭いので、少ないずれで当たります'], ['still wide open as the piston nears top dead center', 'The higher the compression ratio, the smaller the gap at top dead center, so fewer teeth are enough']);
  },

  'なぜ: 直列 2 気筒・4 気筒・6 気筒': () => {
    const [one, together, apart] = (['1', '2-360', '2-180'] as const).map((layout) => shakesOf('idle-1', { layout }, 1000)[0]);
    expect([together! > one! / 2, apart! < 1e-9]).toEqual([true, true]);
    const delaysOf = (id: SampleId): readonly number[] => sampleEngine(id).chambers.map(({ delay }) => delay).sort((a, b) => a - b);
    const crank = (delay: number): number => delay % 360;
    expect([delaysOf('twin-1').map(crank), LAYOUTS['2-180'].delays.map(crank)]).toEqual([[0, 0], [0, 180]]);
    const sparks = play('twin-1', {}, 2).sections.filter(({ from }) => from.cycle === 1).flatMap(({ events }) => events).filter(({ kind }) => kind === 'spark');
    expect(sparks).toHaveLength(2);
    expectWords(why('twin-1'), ['180° では、片方が上がるときに', '一次は打ち消し合い', '回転の揺れは、[標準のアイドル] より減ります'], ['At 180°, one piston goes up while the other goes down', 'the first-order forces cancel', 'the speed fluctuates less than in [Standard idle]']);

    const four = play('four-1', {}, 20);
    expect(delaysOf('four-1')).toEqual([0, 180, 360, 540]);
    // 1 番が圧縮する間に、膨張している気筒が、使うより多くを足す
    const works = [0, 1, 2, 3].map((cylinder) => workOf(four, 180, 360, cylinder, 19));
    expect([works[0]! < 0, Math.max(...works) > -works[0]!]).toEqual([true, true]);
    expectWords(why('four-1'), ['4 つの気筒の行程が、180° ずつ', 'どの 180° でも、どれか 1 つが膨張'], ['the four cylinders are 180° apart', 'one of them is expanding in every 180°']);

    expect([delaysOf('six-1').map(crank).sort((a, b) => a - b), delaysOf('six-1')]).toEqual([[0, 0, 120, 120, 240, 240], [0, 120, 240, 360, 480, 600]]);
    const { engine } = play('six-1', {}, 0);
    const single = shakeOrders({ ...engine, chambers: [engine.chambers[0]] }, 1000).balanced;
    expect([sizeOf(single.first) > 1, sizeOf(single.second) > 1, ...shakesOf('six-1', {}, 1000).map((each) => each < 1e-9)]).toEqual([true, true, true, true]);
    // 揺れがいちばん小さい並び。ロータリーも入れて比べる
    for (const cycles of [1, SETTLED]) expect(Math.min(...LAYOUT_IDS.map((layout) => dividedTo(layout, cycles).swing!))).toBe(dividedTo('6', cycles).swing);
    // 3 つの実験は、標準のアイドルの並びだけを替えたもの
    for (const [id, layout] of [['twin-1', '2-360'], ['four-1', '4'], ['six-1', '6']] as const) expect(settingsOf(id)).toEqual({ ...settingsOf('idle-1'), layout });
    expectWords(why('six-1'), ['6 つのピストンは、2 つずつ組になって、120° ずつずれて', '等しくずれた 3 組の揺れは、一次も二次も、足すと 0'], ['The six pistons move in three pairs, 120° apart', 'three evenly spaced pairs adds up to zero, both first and second order']);
    const couplesOf = (layout: LayoutId): number => sizeOf(shakeOrders(build('idle-1', { ...settingsOf('idle-1'), layout }).engine, 1000).balanced.first.couple);
    expect([couplesOf('2-360') < 1e-9, couplesOf('2-180') > 0.1]).toEqual([true, true]);
    expectWords(why('twin-1'), ['ピストンが一緒に動くと、揺らす力は足し合わされます', '台を傾ける偶力が出ます'], ['When the pistons move together, their shaking forces add up', 'a couple that tilts the mount appears']);
    expectWords(why('four-1'), ['回転の揺れが、[標準のアイドル] より減ります'], ['the speed fluctuates less than in [Standard idle]']);
    expectWords(why('six-1'), ['回転の揺れも、[標準のアイドル] で選べる並びの中で、いちばん小さく'], ['the speed fluctuates the least of all the layouts you can choose in [Standard idle]']);
  },

  'なぜ: ディーゼルの 2 つの実験': () => {
    const low = settingsOf('diesel-cold-1').ratio;
    const [hot, cool] = [{}, { ratio: low }].map((changes) => readingAt(play('diesel-idle-1', changes), 345).temperature);
    expect(hot).toBeGreaterThan(cool! + 50);
    expectWords(why('diesel-idle-1'), [`1 サイクル目の 345° では ${f.temperature(hot!)} で、圧縮比を ${low} にすると ${f.temperature(cool!)}`], [`At 345° in cycle 1 it is at ${f.temperature(hot!)}, and with a compression ratio of ${low} it would be at ${f.temperature(cool!)}`]);

    const delays = [318, 400, 500].map((celsius) => dieselDelay(3e6, celsius + ZERO_CELSIUS));
    expect([delays[0]! > 2 * delays[1]!, delays[1]! > 2 * delays[2]!]).toEqual([true, true]);
    const run = play('diesel-cold-1');
    const marks = [375, 405, 435, 465].map((angle) => readingAt(run, angle));
    expect([isFalling(marks.map(({ temperature }) => temperature)), eventIn(run, 'ignition')]).toEqual([true, undefined]);
    // 進みは、冷えてからは増えない
    const shown = marks.map(({ autoignition }) => f.progress(autoignition!.progress!));
    expect([shown[1], new Set(shown.slice(1)).size]).toEqual([shown[3], 1]);
    // ピストンが下がり始める上死点では、まだ半分も進んでいない。下がって冷える間に進んで、止まる（4A-03）
    const [top, ...later] = [360, 375, 390].map((angle) => readingAt(run, angle));
    expect(top!.autoignition!.progress!).toBeLessThan(marks[3]!.autoignition!.progress! / 2);
    expect([isFalling([top!, ...later].map(({ temperature }) => temperature)), isRising([top!, ...later].map(({ autoignition }) => autoignition!.progress!))]).toEqual([true, true]);
    expectWords(why('diesel-cold-1'), [`圧縮比 ${low} では、火が付かないうちに`, `[着火の進み] は ${shown[3]} で止まります`], [`With a compression ratio of ${low}, the piston moves down`, `the [Ignition progress] stops at ${shown[3]}`]);
    const late = play('diesel-idle-1');
    expect(eventIn(late, 'ignition')).toBeGreaterThan(eventIn(late, 'injection')! + 1);
    expectWords(why('diesel-idle-1'), ['圧縮比が高いほど、押し縮めた空気は熱くなります', '着火の遅れが尽きてから、火が付きます'], ['The higher the compression ratio, the hotter the compressed air', 'ignites once its ignition delay has run out']);
    expectWords(why('diesel-cold-1'), ['温度が低いほど、着火の遅れは急に長くなります', '火が付かないうちにピストンが下がってガスが冷え、[着火の進み] は'], ['The lower the temperature, the longer the ignition delay, and it grows steeply', 'the piston moves down and the gas cools before the fuel ignites, and the [Ignition progress] stops']);
  },

  'なぜ: 水素の 2 つの実験': () => {
    // 吸う混合気に占める、水素の体積
    const { share: part, composition } = HYDROGEN_PORT;
    const volume = (part * composition!.fuelConstant) / composition!.intake.constant;
    const direct = play('hydrogen-idle-1', { supply: 'direct' });
    expect(eventIn(direct, 'injection')).toBe(direct.engine.chambers[0].intake.close);
    expectWords(why('hydrogen-idle-1'), [`体積の ${share(volume)} を占め`], [`fills ${share(volume)} of the volume of the mixture`]);

    const { spot } = settingsOf('backfire-1');
    const usual = standardFor(settingsOf('backfire-1')).spot!;
    const [run, good] = [play('backfire-1'), play('backfire-1', { spot: usual })];
    const { open, close } = run.engine.chambers[0].intake;
    const lit = eventIn(run, 'intake-ignition')!;
    expect([lit > open, lit < close, eventIn(good, 'intake-ignition')]).toEqual([true, true, undefined]);
    const delays = [spot!, usual].map((celsius) => hydrogenDelay(celsius + ZERO_CELSIUS)(0, 0));
    expect(delays[1]).toBeGreaterThan(50 * delays[0]!);
    // 圧縮する前に燃えて、膨張の前には残っていない
    const [gone, kept] = [run, good].map((each) => stateAt(each, 345).chambers[0].fuel);
    expect([gone! < kept! / 100, workOf(run, 360, 540) < workOf(good, 360, 540) / 2]).toEqual([true, true]);
    expectWords(why('backfire-1'), [`${spot} ℃ では、吸気弁が開いている間に尽きます`], [`At ${spot} ℃, it runs out while the intake valve is still open`]);
    expectWords(why('hydrogen-idle-1'), ['吸気弁が閉じたときに噴くので、空気は減りません'], ['goes in when the intake valve closes, so the amount of air is not reduced']);
    expectWords(why('backfire-1'), ['熱い所が熱いほど、着火の遅れは短く', '圧縮する前に燃えてしまうので', '強く押すための混合気が残りません'], ['The mixture burns before it is compressed', 'The hotter the hot spot, the shorter the ignition delay', 'none is left to push hard']);
  },

  'なぜ: ロータリーのアイドル': () => {
    const [rotary, piston] = [play('rotary-1', {}, SETTLED), play('idle-1', {}, SETTLED)];
    const { chambers, period } = rotary.engine;
    const apart = period / chambers.length;
    expect(chambers.map(({ delay }) => delay).sort((a, b) => a - b)).toEqual(chambers.map((_, i) => i * apart));
    expect(apart).toBe(360);
    // 上死点で、容積のわりに、壁が広い
    const widthOf = ({ engine }: Run, top: number): number => {
      const { wallArea, volume } = engine.chambers[0].shapeAt(top);
      return wallArea / volume;
    };
    expect(widthOf(rotary, period / 2)).toBeGreaterThan(2 * widthOf(piston, CYCLE / 2));
    const lost = [rotary, piston].map((run) => sumOf(run, SETTLED - 1, 'wallHeat') / sumOf(run, SETTLED - 1, 'burnHeat'));
    expect(lost[0]).toBeGreaterThan(lost[1]! + 0.1);
    expectWords(why('rotary-1'), [`${chambers.length} つの部屋は、同じ動きを、出力軸の ${degrees(apart)} ずつ遅れて`, '出力軸の 1 回転ごとに 1 回燃えます'], [`The ${NUMBERS[chambers.length]} chambers go through the same motion, each ${degrees(apart)} of the output shaft behind the one before`, 'So one of them fires in every turn']);
    expectWords(why('rotary-1'), ['壁へ多く逃げるのは、おもに、部屋の壁が広いため'], ['More of the heat is lost to the walls mainly because the walls of the chambers are large']);
  },
};

describe('数と、比べの向きと、わけ（HLP-08〜10、付録 J.1・J.2）', () => {
  /** 済んだ確かめ。1 つだけ選んで動かしても、最後の確かめが成り立つようにする */
  const done = new Set<string>();
  const run = (name: string): void => {
    if (!done.has(name)) checks[name]!();
    done.add(name);
  };
  it.each(Object.keys(checks))('%s は、エンジンから求めた値と同じ', run);

  it('確かめた言葉は、1 回につき、1 つの文の 1 か所だけを消す。同じ言葉のくり返しは残る（4A-06、4S-01）', () => {
    const rests = (texts: readonly string[], words: readonly (readonly [whole: string, word: string])[]): readonly string[] => withoutTold(texts.map((text, i) => [`${i}`, text]), words).map(([, rest]) => rest);
    const twice = '初めの 20% と、後の 20%';
    expect(rests([twice], [[twice, '20%']])).toEqual(['初めの  と、後の 20%']);
    expect(rests([twice], [[twice, '20%'], [twice, '20%']])).toEqual(['初めの  と、後の ']);
    // 概要と見どころは、つないで確かめる。確かめが 1 回なら、消えるのも片方だけ
    const pair = ['標準の 10 分の 1 にしたもの', '押し返された後も、標準の 10 分の 1'] as const;
    const joined = pair.join();
    expect(rests(pair, [[joined, '10 分の 1']])).toEqual(['標準の 10 分の 1 にしたもの', '押し返された後も、標準の ']);
    expect(rests(pair, [[joined, '10 分の 1'], [joined, '10 分の 1']])).toEqual(['標準の  にしたもの', '押し返された後も、標準の ']);
    // 別の文の確かめは使わない。別の文に含まれる短い文より、確かめた文そのものが先
    expect(rests(pair, [[pair[0], '10 分の 1']])).toEqual(['標準の  にしたもの', pair[1]]);
    expect(rests(['20%', twice], [[twice, '20%'], [twice, '20%']])).toEqual(['20%', '初めの  と、後の ']);
  });

  it('確かめていない数と、数の言葉が、文に残っていない', () => {
    Object.keys(checks).forEach(run);
    /** 計算と関わらない言い回しと、実験の名前 */
    const usual = { ja: /\[直列 \d 気筒\]/g, en: /\[Inline (?:four|six)\]/g };
    for (const language of BOTH) expect(numbersLeft(language, isEnginesOnly, usual[language])).toEqual([]);
  });
});
