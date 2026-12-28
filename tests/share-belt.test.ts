import { describe, expect, it } from 'vitest';
import { type ControlChanges, CYCLE, initialState, inspect } from '../src/engine';
import { decodeShare, encodeShare, MAX_LENGTH } from '../src/share';
import { type Settings, settingsOf, SLIPS } from '../src/share/experiment';
import { FIRST_LOOK, TABS, WAVES } from '../src/share/look';
import { TEXTS, tellStory } from '../src/text';
import { createComparer } from '../src/ui/model/compare';
import { openText, textOf } from '../src/ui/model/opened';
import { createPlayer, type Player } from '../src/ui/model/player';
import { createRecent } from '../src/ui/model/recent';
import { createTeller } from '../src/ui/model/teller';
import { BELT, picker, randomNumbers, SAMPLE_IDS, withState } from './helpers';
import { bits, built, checkRecord, opened, problem, rangesFor, read, start, swapped, valueOf, written } from './shared';

// ベルトのずれの実験の共有 URL（SHR-01〜06、docs/architecture.md 9.7・9.9）。ほかの実験と同じ決まりは share.test.ts、定義から作った状態の検査は restore-belt.test.ts で確かめる。

/** 値の場所 */
const [CYCLE_AT, ANGLE, OMEGA] = [0, 1, 2];
/** 1 つの状態の値の数。標準のアイドルと同じ */
const COUNT = 15;

/** 組み替えで作れる、当たるもの。弁・向き・深さが違う（TST-04 の一覧と同じ） */
interface Crash {
  readonly name: string;
  readonly changes: Partial<Settings>;
  readonly valve: 'exhaust' | 'intake';
  readonly isBackward?: boolean;
}
const CRASHES: readonly Crash[] = [
  { name: '5 コマ遅れ（見本のまま）', changes: {}, valve: 'exhaust' },
  { name: '5 コマ早い', changes: { slip: -5 }, valve: 'intake' },
  { name: '逆転で当たる', changes: { slip: 4, ratio: 14, inertia: 0.02, from: 'kick', rpm: 400, advance: 45, load: 0 }, valve: 'exhaust', isBackward: true },
  { name: 'ちょうど 0° で当たる', changes: { slip: -5, ratio: 9.58483698 }, valve: 'intake' },
  ...([[2, 23], [2, 22.968597737], [5, 9.2899299603], [7, 8.2222222215]] as const).flatMap(([slip, ratio]): readonly Crash[] => [
    { name: `圧縮比 ${ratio} の ${slip} コマ遅れ`, changes: { slip, ratio }, valve: 'exhaust' },
    { name: `圧縮比 ${ratio} の ${slip} コマ早い`, changes: { slip: -slip, ratio }, valve: 'intake' },
  ]),
];

const playerOf = (changes: Partial<Settings> = {}): Player => createPlayer(built(BELT, changes).engine);
/** 当たるまで動かす。最後の記録が、当たった区間 */
function crashed(changes: Partial<Settings> = {}): Player {
  const player = playerOf(changes);
  for (let i = 0; i < 2000 && player.record.events.at(-1)?.kind !== 'collision'; i += 1) player.step();
  expect(player.record.events.at(-1)?.kind).toBe('collision');
  return player;
}
const textFor = (changes: Partial<Settings>, player: Player): string => textOf({ sample: BELT, settings: built(BELT, changes).settings, player, look: FIRST_LOOK })!;
const withoutLast = (text: string): string => text.replace(/&last=[^&]*/, '');
/** `now` の、いくつかの場所を書き換える。直前の記録は外す */
const edited = (text: string, changes: Readonly<Record<number, string>>): string =>
  withoutLast(text).replace(valueOf(text, 'now'), Object.entries(changes).reduce((list, [index, value]) => swapped(list, Number(index), value), valueOf(text, 'now')));
/** いまの記録の、日本語の解説の全文 */
const storyOf = (player: Player): string => Object.values(tellStory(createTeller(player, createRecent(player)).story!, TEXTS.ja)).flat().join(' ');
const contactOf = (player: Player, changes: Partial<Settings> = {}) => createComparer(player, built(BELT, changes).settings).outcome.contact;

describe('ベルトのずれの記録の、共有 URL の往復（SHR-01・04・06、9.7）', () => {
  it('実験の名前だけの URL は、始めると当たるところを開く。`slip:0` なら、ずれ無しになる', () => {
    const { sample, player, notice } = opened('v=1&e=belt-1');
    expect([sample, notice, player.latest, player.record.state]).toEqual([BELT, null, 0, initialState(built(BELT).engine)]);
    player.nextStroke();
    expect(player.record.events.at(-1)?.kind).toBe('collision');
    expect(textFor({}, playerOf())).toBe('v=1&e=belt-1');

    const straight = 'v=1&e=belt-1&set=slip:0';
    const { player: other, settings } = opened(straight);
    expect([settings, other.engine.definition]).toMatchObject([{ slip: 0 }, { belt: { slip: 0, lift: 9 } }]);
    expect(textOf(opened(straight))).toBe(straight);
    other.nextStroke();
    expect([other.record.state.angle, other.halt]).toEqual([0, null]);
  });

  it('状態は、標準のアイドルと同じ 15 個。当たったことは書かず、角度から決まる（AD-49）', () => {
    const player = crashed();
    const { state } = player.record;
    const { cycle, angle, omega, time, cycleEnergy, chambers: [{ mass, energy, fuel, fired }], controls } = state;
    const text = textFor({}, player);
    expect(valueOf(text, 'now')).toBe([cycle, angle, omega, time, cycleEnergy, mass, energy, fuel, Number(fired), '', '', ...('throttle' in controls ? [controls.throttle, controls.load, controls.advance, Number(controls.spark)] : [])].join());
    expect(text.match(/collision|slip|hit/)).toBeNull();
    for (const key of ['now', 'last']) expect(valueOf(text, key).split(',')).toHaveLength(COUNT);
  });

  it('ずれは、熱い所の温度の後、往復する部品の質量の前に書く。整数だけで、揚程は書かない', () => {
    for (const set of ['inertia:0.1,ratio:12,slip:-3,mass:0.5,weight:0.25,shaft:0.75,from:kick,rpm:900,throttle:0.5,load:2,advance:12,spark:0', 'slip:8', 'ratio:8']) {
      const text = `${start(BELT)}&set=${set}`;
      const shared = read(text);
      expect(encodeShare(shared)).toBe(text);
      const given = Object.fromEntries(set.split(',').map((item) => item.split(':')).map(([key, value]) => [key, key === 'from' ? value : key === 'spark' ? value === '1' : Number(value)]));
      expect(shared.settings).toEqual({ ...settingsOf(BELT), ...given });
      expect(shared.engine.definition).toMatchObject({ belt: { slip: shared.settings.slip, lift: 9 } });
    }
  });

  it.each(CRASHES)('$name: 始めから当たるまでと、当たった後に操作した記録が、直前の記録とできごとも含めて、ビットまで同じに戻る', ({ changes, valve, isBackward = false }) => {
    const { settings } = built(BELT, changes);
    const player = playerOf(changes);
    checkRecord(player, BELT, settings);
    for (let i = 0; i < 2000 && player.record.events.at(-1)?.kind !== 'collision'; i += 1) {
      player.step();
      checkRecord(player, BELT, settings);
    }
    const hit = player.record;
    expect(hit.events.at(-1)?.kind).toBe('collision');
    expect(contactOf(player, changes)).toMatchObject({ kind: 'hit', valves: [valve], isBackward });
    if (isBackward) expect(player.hasBefore('reversed')).toBe(true);
    for (const control of [{ load: 3 }, { spark: false }, { throttle: 0.2 }]) {
      player.control(control);
      checkRecord(player, BELT, settings);
    }
    expect(player.record.position).toBe(hit.position + 3);
    player.stepBack();
    checkRecord(player, BELT, settings);
  });

  it.each(CRASHES)('$name: 当たったところの URL は、直前の記録があっても無くても、同じ衝突を書く。戻って進めると、ビットまで同じ（STP-15）', ({ changes }) => {
    const player = crashed(changes);
    const contact = contactOf(player, changes);
    const text = textFor(changes, player);
    const { player: whole } = opened(text);
    const { player: alone, notice } = opened(withoutLast(text));
    expect([whole.halt, alone.halt, notice, whole.latest, alone.latest]).toEqual(['collided', 'collided', null, 1, 0]);
    for (const each of [whole, alone]) expect(contactOf(each, changes)).toEqual(contact);
    expect(storyOf(whole)).toContain('ピストンに当たりました');
    // 「直前へ」は、直前の記録があるときだけ
    expect([whole.hasBefore('collision'), alone.hasBefore('collision')]).toEqual([true, false]);
    // もう一度進めようとしても、何も増えない
    for (const each of [whole, alone]) {
      const { latest } = each;
      each.step();
      expect([each.latest, each.halt]).toEqual([latest, 'collided']);
    }
    whole.stepBack();
    expect([whole.record.position, bits(whole.record.state)]).toEqual([0, bits(player.recordAt(player.record.position - 1).state)]);
    whole.step();
    expect([bits(whole.record.state), whole.record.events, whole.halt]).toEqual([bits(player.record.state), player.record.events, null]);
  });

  it('当たるのと同時に速さが 0 になった状態も、往復する。「逆転」とも「停止」とも書かない（9.3）', () => {
    const { engine } = built(BELT);
    const { state } = crashed().record;
    const still = withState(state, { omega: 0 });
    const text = written({ sample: BELT, settings: settingsOf(BELT), engine, opening: { state: still } });
    const { player } = opened(text);
    expect([bits(player.record.state), player.halt, contactOf(player)?.kind]).toEqual([bits(still), 'collided', 'hit']);
    expect(inspect(player.engine, player.record.state).stopped).toBe(false);
    expect(textFor({}, player)).toBe(text);
  });

  it.each([1, 2, 3, 4])('種 %d: でたらめに組み替え、途中で操作しても、往復して同じ。長さは 2,000 文字に届かず、直前の記録が必ず入る（SHR-06）', (seed) => {
    const random = randomNumbers(1100 + seed);
    const pick = picker(random);
    const kinds = new Set<string>();
    let [longest, hits] = [0, 0];
    for (let i = 0; i < 24; i += 1) {
      const changes = Object.fromEntries(rangesFor(BELT).filter(() => random() < 0.3).map(([key, { min, max }]) => [key, pick(min, max)]));
      const more = { slip: SLIPS[Math.floor(random() * SLIPS.length)]!, from: random() < 0.5 ? 'kick' : 'running', throttle: random(), advance: pick(-20, 60), spark: random() < 0.8 } as const;
      const { settings, engine } = built(BELT, i === 0 ? {} : { ...changes, ...more });
      const player = createPlayer(engine);
      for (let n = 0; n < 60; n += 1) {
        if (random() < 0.1) player.control([{ throttle: random() }, { load: pick(0, 20) }, { advance: pick(-20, 60) }, { spark: random() < 0.6 }][Math.floor(random() * 4)] as ControlChanges);
        else player.step();
        for (const { kind } of player.record.events) kinds.add(kind);
        const text = checkRecord(player, BELT, settings, { figure: 'section', wave: 'temperature', tab: 'vibration', cylinder: 0 });
        expect(text.includes('&last=')).toBe(player.record.position > 0);
        longest = Math.max(longest, text.length);
        if (player.halt !== null) break;
      }
      hits += Number(player.halt === 'collided');
    }
    for (const kind of ['collision', 'spark']) expect(kinds).toContain(kind);
    expect(hits).toBeGreaterThan(2);
    expect(hits).toBeLessThan(22);
    expect(longest).toBeGreaterThan(380);
    expect(longest).toBeLessThan(800);
  });

  it('どの数も、いちばん長い書き方だったとしても、2,000 文字に収まる（SHR-06）', () => {
    const LONGEST = '-1.2345678901234567e-100'; // `String()` の書く、いちばん長い形。指数は 3 桁まで
    const values = Array.from({ length: COUNT }, () => LONGEST).join();
    const set = Object.keys(settingsOf(BELT)).map((key) => `${key}:${LONGEST}`).join();
    expect(`${start(BELT)}&set=${set}&now=${values}&last=${values}&fig=section&wave=temperature&tab=vibration&cyl=1`.length).toBeLessThan(MAX_LENGTH);
  });

  it('見え方のすべての組が、往復して同じ（SHR-03）', () => {
    const { settings, engine, opening } = read(textFor({}, crashed()));
    for (const figure of ['section', 'wave', 'pv'] as const) for (const wave of WAVES) for (const tab of TABS) {
      const look = { figure, wave, tab, cylinder: 0 };
      expect(read(written({ sample: BELT, settings, engine, opening, look })).look).toEqual(look);
    }
  });
});

describe('ベルトのずれの、他人の作った URL の検査（SHR-02、9.9）', () => {
  it('ずれは、この実験にだけ書ける。−8〜8 の整数で、見本と同じ値と、違う書き方は断る（9.4）', () => {
    for (const sample of SAMPLE_IDS) for (const item of ['slip:0', 'slip:-5']) expect([sample, item, problem(`${start(sample)}&set=${item}`)]).toEqual([sample, item, sample === BELT ? 'ok' : 'unreadable']);
    for (const item of ['octane:95', 'wall:50', 'spot:650', 'supply:direct', 'amount:0.5', 'injection:0', 'layout:4', 'lift:9', 'belt:3']) expect([item, problem(`${start(BELT)}&set=${item}`)]).toEqual([item, 'unreadable']);
    for (const [item, expected] of [
      ...SLIPS.map((slip) => [`slip:${slip}`, slip === 5 ? 'unreadable' : 'ok'] as const), // 5 は、見本と同じ値
      ['slip:9', 'out-of-range'],
      ['slip:-9', 'out-of-range'],
      ['slip:0.5', 'out-of-range'],
      ['slip:4.999', 'out-of-range'],
      ['slip:', 'unreadable'],
      ['slip:+3', 'unreadable'],
      ['slip:-0', 'unreadable'],
      ['slip:3.0', 'unreadable'],
      ['slip:03', 'unreadable'],
      ['slip:3e0', 'unreadable'],
      ['slip:late', 'unreadable'],
      ['slip:3,slip:3', 'unreadable'],
      ['slip:3,ratio:12', 'ok'], // 順は問わない。書き直すと、決まった順になる
    ] as const) expect([item, problem(`${start(BELT)}&set=${item}`)]).toEqual([item, expected]);
    expect(encodeShare(read(`${start(BELT)}&set=slip:3,ratio:12`))).toBe(`${start(BELT)}&set=ratio:12,slip:3`);
  });

  it('値の数は標準のアイドルと同じなので、状態だけなら開ける。当たる範囲の中なら断る', () => {
    const player = createPlayer(built('idle-1').engine);
    const at = (angle: number): string => {
      while (player.record.state.angle !== angle) player.step();
      return valueOf(textOf({ sample: 'idle-1', settings: settingsOf('idle-1'), player, look: FIRST_LOOK })!, 'now');
    };
    // 5 コマ遅れの、当たる範囲は 704.981°〜3.097°
    expect([90, 690, 705].map((angle) => problem(`${start(BELT)}&now=${at(angle)}`))).toEqual(['ok', 'ok', 'impossible']);
    expect(problem(`${start(BELT)}&set=slip:4&now=${at(705)}`)).toBe('ok');
    const parts = valueOf(textFor({}, crashed()), 'now').split(',');
    for (const list of [parts.slice(0, -1), [...parts, '1'], [...parts.slice(0, 11), '0', ...parts.slice(11)]]) expect(problem(`${start(BELT)}&now=${list.join()}`)).toBe('unreadable');
  });

  it.each(CRASHES)('$name: 当たった状態は開き、1 か所だけ変えると、ありえない状態として断る（9.3 の表）', ({ changes }) => {
    const player = crashed(changes);
    const text = textFor(changes, player);
    const { engine, record: { state } } = player;
    const { from, to } = engine.valveTrain!.contacts[0]!;
    const isFrom = state.angle === from.angle;
    const inward = Math.sign(state.omega);
    const turned = (angle: number): string => String(Number((((angle % CYCLE) + CYCLE) % CYCLE).toFixed(6)));
    const inside = turned(from.angle + (((to.angle - from.angle + CYCLE) % CYCLE) / 2));
    const other = String(isFrom ? to.angle : from.angle);
    expect(problem(withoutLast(text))).toBe('ok');
    for (const [name, change, expected] of [
      ['範囲の中の角度', { [ANGLE]: inside }, 'impossible'],
      ['範囲の中の角度で、止まっている', { [ANGLE]: inside, [OMEGA]: '0' }, 'impossible'],
      ['端で、逆の向きの速さ', { [OMEGA]: String(-state.omega) }, 'impossible'],
      ['反対の端で、同じ向きの速さ', { [ANGLE]: other }, 'impossible'],
      ['反対の端で、逆の向きの速さ', { [ANGLE]: other, [OMEGA]: String(-state.omega) }, 'ok'],
      ['端から、中へ 10^-6°', { [ANGLE]: turned(state.angle + inward * 1e-6) }, 'impossible'],
      ['端から、外へ 10^-6°', { [ANGLE]: turned(state.angle - inward * 1e-6) }, 'impossible'],
      ['端から、中へ 10^-6° で、止まっている', { [ANGLE]: turned(state.angle + inward * 1e-6), [OMEGA]: '0' }, 'impossible'],
      ['端で、速さが 0', { [OMEGA]: '0' }, 'ok'],
      ['端で、ほかの速さ', { [OMEGA]: String(state.omega / 3) }, 'ok'],
    ] as const) {
      expect([name, problem(edited(text, change))]).toEqual([name, expected]);
      // 直前の記録に書いてあっても、同じ
      if (expected === 'impossible') expect([name, problem(`${withoutLast(text)}&last=${valueOf(edited(text, change), 'now')}`)]).toEqual([name, expected]);
    }
  });

  it('当たった状態に、つながらない直前の記録が付いていれば、いまの状態だけを開いて知らせる（AD-22）', () => {
    const text = textFor({}, crashed());
    const last = valueOf(text, 'last');
    for (const [name, list] of Object.entries({ サイクル: swapped(last, CYCLE_AT, '3'), 角度: swapped(last, ANGLE, '660'), 速さ: swapped(last, OMEGA, '100') })) {
      const { player, notice } = opened(text.replace(`last=${last}`, `last=${list}`));
      expect([name, notice, player.latest, player.halt]).toEqual([name, { kind: 'dropped' }, 0, 'collided']);
    }
  });

  it.each([1, 2, 3])('種 %d: でたらめに書き換えても、例外が出ない。読めたものは、書き直すと同じになり、動かしても解説が壊れない', (seed) => {
    const random = randomNumbers(1200 + seed);
    const seen = new Map<string, number>();
    const moving = playerOf({ slip: -3 });
    for (let i = 0; i < 20; i += 1) moving.step();
    const texts = [textFor({}, crashed()), withoutLast(textFor({ slip: -5 }, crashed({ slip: -5 }))), textFor({ slip: -3 }, moving)];
    for (let i = 0; i < 1200; i += 1) {
      const full = texts[i % texts.length]!;
      const letters = `${full}0123456789.,:=&-+e%`;
      const at = Math.floor(random() * full.length);
      const text = full.slice(0, at) + (random() < 0.7 ? letters[Math.floor(random() * letters.length)]! : '') + full.slice(at + (random() < 0.7 ? 1 : 0));
      const result = decodeShare(text);
      const answer = result.ok ? 'ok' : result.problem;
      seen.set(answer, (seen.get(answer) ?? 0) + 1);
      if (!result.ok) continue;
      if (encodeShare(result.shared)?.split('&').sort().join() !== text.split('&').sort().join()) throw new Error(text);
      if (i % 5 !== 0) continue;
      const { player, settings } = openText(text) as Exclude<ReturnType<typeof openText>, string>;
      const recent = createRecent(player);
      const [teller, comparer] = [createTeller(player, recent), createComparer(player, settings)];
      for (let n = 0; n < 4; n += 1) {
        const said = `${Object.values(TEXTS).flatMap((words) => Object.values(tellStory(teller.story!, words)).flat()).join(' ')} ${JSON.stringify(comparer.outcome)}`;
        if (/NaN|undefined|Infinity/.test(said)) throw new Error(`${text}\n${said}`);
        player.step();
      }
    }
    for (const kind of ['ok', 'unreadable', 'impossible']) expect(seen.get(kind) ?? 0, kind).toBeGreaterThan(20);
  });
});
