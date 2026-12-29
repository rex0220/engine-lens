import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { advance, cylinderAngle, DEFAULT_HISTORY_LIMIT, type EventKind, inspect, MOST_SLIP, shakeOrders, TOOTH, trace } from '../src/engine';
import { AMBIENT, DIESEL_OIL, GASOLINE, HYDROGEN_DIRECT, HYDROGEN_PORT, volumeShareOf, WORKING_GAS } from '../src/engine/gas';
import { dieselDelay, gasolineDelay, hydrogenDelay, LEANEST, RAPID_BURN } from '../src/engine/ignition';
import { collisionOf, isNarrow, LEAST_BACKFIRE } from '../src/explain';
import { NOTCH } from '../src/engine/section';
import { MODELS, type SampleId } from '../src/samples';
import { BUILD_RANGES, buildEngine, canDivide, sampleEngine, type Settings, settingsOf, SINGLE_ONLY, SLIPS, STANDARD, standardFor } from '../src/share/experiment';
import { LAYOUTS, PISTON_LAYOUTS, type PistonLayout } from '../src/share/layout';
import { FIGURES, FIRST_LOOK } from '../src/share/look';
import { clearanceText, LANGUAGES, type Language, TEXTS } from '../src/text';
import * as f from '../src/text/format';
import { HELP_TABS, HELP_TEXTS, helpParts, type HelpSection, README_URLS } from '../src/text/help';
import { createComparer, type Outcome } from '../src/ui/model/compare';
import { type Opened, openText, textOf } from '../src/ui/model/opened';
import { createPlayer, type Player, SKIPS, SLOWNESSES } from '../src/ui/model/player';
import { BELT, CYCLE, HYDROGEN, IGNITED, PLAIN, SHARED_IDS, SINGLES } from './helpers';

// 使い方の案内の文と決まり（HLP-02・05）と、README・LICENSE（REL-02）。docs/architecture.md 5.13。ダイアログは tests/ui/help.test.tsx。

const BOTH = Object.keys(LANGUAGES) as Language[];

/** 文字だけを、鍵の道と組にして並べる。まとめて進めるサイクルの数と、ベルトのずれは、画面に出るものを渡す */
function stringsOf(value: unknown, path = ''): (readonly [path: string, text: string])[] {
  if (typeof value === 'string') return [[path, value]];
  if (path === '.settings.slip') return SLIPS.map((slip) => [`${path}.${slip}`, (value as (slip: number) => string)(slip)]);
  if (path === '.controls.skip') return SKIPS.map((cycles) => [`${path}.${cycles}`, (value as (cycles: number) => string)(cycles)]);
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, inner]) => stringsOf(inner, `${path}.${key}`));
}
const namesIn = (text: string): readonly string[] => helpParts(text).filter(({ kind }) => kind === 'name').map((part) => part.text);

/** 画面の文字と、その鍵。同じ文字の鍵は、いくつもある。`▶` などの記号と、折り返してよいところの印は省く */
function screenNames(language: Language): ReadonlyMap<string, ReadonlySet<string>> {
  const names = new Map<string, Set<string>>();
  for (const [path, text] of stringsOf(TEXTS[language])) {
    const name = text.replace(/^[▶⏸■◀] | ▶$|\u200b/g, '');
    names.set(name, (names.get(name) ?? new Set()).add(path));
  }
  return names;
}
const NAMES: Readonly<Record<Language, ReadonlyMap<string, ReadonlySet<string>>>> = { ja: screenNames('ja'), en: screenNames('en') };

describe('案内の文（HLP-05、UI-07）', () => {
  it('日本語と英語で、鍵と、行と手順の数がそろう。空の文と、使わない言葉が無い', () => {
    const [ja, en] = BOTH.map((language) => stringsOf(HELP_TEXTS[language]));
    expect(en!.map(([path]) => path)).toEqual(ja!.map(([path]) => path));
    expect(ja!.length).toBeGreaterThan(130);
    for (const [path, text] of [...ja!, ...en!]) {
      expect(text.trim(), path).not.toBe('');
      expect(text, path).not.toMatch(/モデル|見本|\bmodels?\b|\bsamples?\b/i);
    }
    for (const [path, text] of en!) expect(text, path).not.toMatch(/[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/);
  });

  it.each(BOTH)('%s: [名前] は、どれも画面の文字と一字ずつ同じ', (language) => {
    const names = stringsOf(HELP_TEXTS[language]).flatMap(([path, text]) => namesIn(text).map((name) => ({ path, name })));
    expect(names.length).toBeGreaterThan(100);
    expect(names.filter(({ name }) => !NAMES[language].has(name))).toEqual([]);
  });

  it('対になる文は、画面の同じ項目を、漏れなく指す', () => {
    const [ja, en] = BOTH.map((language) => stringsOf(HELP_TEXTS[language]).map(([path, text]) => ({ path, marks: namesIn(text).map((name) => ({ name, keys: NAMES[language].get(name)! })) })));
    type Mark = (typeof ja & object)[number]['marks'][number];
    const alone = (from: readonly Mark[], others: readonly Mark[]): readonly string[] => from.filter(({ keys }) => !others.some((other) => [...keys].some((key) => other.keys.has(key)))).map(({ name }) => name);
    expect(ja!.flatMap(({ path, marks }, i) => [...alone(marks, en![i]!.marks), ...alone(en![i]!.marks, marks)].map((name) => `${path}: ${name}`))).toEqual([]);
  });

  it('印は閉じていて、見出しと題には無い', () => {
    for (const language of BOTH) {
      const all = stringsOf(HELP_TEXTS[language]);
      expect(all.filter(([, text]) => helpParts(text).some(({ kind, text: part }) => kind === 'text' && /[[\]]/.test(part)))).toEqual([]);
      const plain = all.filter(([path]) => /^\.(?:open|title|close|tabList|tabs|readme|newTab)\b|\.heading$/.test(path));
      expect(plain.length).toBeGreaterThan(20);
      expect(plain.filter(([, text]) => helpParts(text).some(({ kind }) => kind !== 'text'))).toEqual([]);
    }
  });

  it('並べて描くときに見分ける文が、重ならない', () => {
    for (const language of BOTH) {
      const { start, screen, moving, parts, words } = HELP_TEXTS[language];
      const lists: readonly (readonly string[])[] = [
        start.steps.map(([action]) => action),
        start.notes,
        ...[[start.experiments], screen, moving, parts, words].flatMap((sections) => [sections.map(({ heading }) => heading), ...sections.map(({ rows }) => rows.map(([name]) => name))]),
      ];
      for (const list of lists) expect(new Set(list).size).toBe(list.length);
    }
  });

  it('文を、印で部品に分ける。閉じていない印と、HTML の形は、ただの文字', () => {
    expect(helpParts('まず [Step]、次に [Run]。')).toEqual([
      { kind: 'text', text: 'まず ' },
      { kind: 'name', text: 'Step' },
      { kind: 'text', text: '、次に ' },
      { kind: 'name', text: 'Run' },
      { kind: 'text', text: '。' },
    ]);
    expect(['[名前', '<b>&amp;</b>', ''].map(helpParts)).toEqual([[{ kind: 'text', text: '[名前' }], [{ kind: 'text', text: '<b>&amp;</b>' }], []]);
  });

  it('くわしい説明は、画面の言語の README', () => {
    expect(BOTH.map((language) => README_URLS[language].replace('https://github.com/rex0220/engine-lens/blob/main/', ''))).toEqual(['README.ja.md', 'README.md']);
  });
});

/** 記録を、条件を満たすまで進める。進めなくなったら終わる */
function moveOn(player: Player, until: (player: Player) => boolean = () => false): Player {
  for (let count = 0; count < 20_000 && !until(player); count += 1) {
    const before = player.record;
    player.step();
    if (player.record === before) break;
  }
  return player;
}
const playerOf = (sample: SampleId, changes: Partial<Settings> = {}): Player => {
  const result = buildEngine(sample, { ...settingsOf(sample), ...changes });
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  const player = createPlayer(result.engine);
  player.setAnimated(false);
  return player;
};
const eventOf = ({ record }: Player, kind: string): number | undefined => record.events.find((event) => event.kind === kind)?.angle;
/** 初めて速さが 0 になるまで進める。そこまでに点火したか、も返す */
function untilTurned(player: Player): { readonly angle: number | undefined; readonly fired: boolean } {
  let fired = false;
  moveOn(player, (now) => {
    fired ||= eventOf(now, 'spark') !== undefined;
    return eventOf(now, 'reversed') !== undefined || now.record.state.cycle > 20;
  });
  return { angle: eventOf(player, 'reversed'), fired };
}
/** 確かめた言葉。文と組にする */
const told: Record<Language, (readonly [text: string, word: string])[]> = { ja: [], en: [] };
/** 速さが 0 になった、初めの状態 */
const untilTurnedState = (player: Player): Player['record']['state'] => {
  untilTurned(player);
  return player.record.state;
};
/** 初めから、次の行程を 1 回押した角度 */
function playerAfterStroke(): number {
  const player = playerOf('idle-1');
  player.nextStroke();
  return player.record.state.angle;
}
/** 2 つの言語の文に、その言葉がある */
const expectWords = (pick: (texts: (typeof HELP_TEXTS)[Language]) => string, ja: readonly string[], en: readonly string[]): void => {
  for (const [language, words] of [['ja', ja], ['en', en]] as const) {
    const text = pick(HELP_TEXTS[language]);
    for (const word of words) {
      expect(text).toContain(word);
      told[language].push([text, word]);
    }
  }
};
type Pick = (texts: (typeof HELP_TEXTS)[Language]) => string;
const step = (index: number): Pick => (texts) => texts.start.steps[index]!.join();
const moving = (section: number, row: number): Pick => (texts) => texts.moving[section]!.rows[row]!.join();
const screenOf = (section: number, row: number): Pick => (texts) => texts.screen[section]!.rows[row]!.join();
const screen = (row: number): Pick => screenOf(0, row);
const part = (section: number, row: number): Pick => (texts) => texts.parts[section]!.rows[row]!.join();
const word = (section: number, row: number): Pick => (texts) => texts.words[section]!.rows[row]!.join();
/** 選ぶ欄と同じ順の、すべての実験（UI-14）。案内も README も、この順に並べる */
/** ロータリーは、案内と README には、まだ入れない（設計書 10.10 の 4 で足す） */
const ALL = [...MODELS.single, ...MODELS.multi, ...MODELS.diesel, ...MODELS.hydrogen];
/** 1 気筒のガソリンで、自然着火も、弁とピストンのすき間も計算しない実験 */
const USUAL_SINGLES = SINGLES.filter((id) => PLAIN.includes(id));
/** 英語の、数の言葉 */
const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen'];
const TIMES = ['never', 'once', 'twice'];
const ORDINALS = ['zeroth', 'first', 'second', 'third'];
/** ガソリンの着火の遅れの式に掛けた、仮の値。原典の式は `17.68 × (オクタン価 / 100)^3.402 × p^-1.7 × exp(3800 / T)` ミリ秒 */
const SCALE = Number((gasolineDelay(100)(AMBIENT.pressure, 800) / (0.01768 * Math.exp(3800 / 800))).toFixed(9));
/** `cycles` サイクルのうちに、そのできごとが何回起きるか。途中で止まれば、そこまで */
function countOf(sample: SampleId, changes: Partial<Settings>, cycles: number, kind: EventKind): number {
  let count = 0;
  moveOn(playerOf(sample, changes), ({ record }) => {
    count += record.events.filter((event) => event.kind === kind).length;
    return record.state.cycle >= cycles;
  });
  return count;
}
/** 初めて起きたときの、サイクルの番号（1 から数える）、できごと、その瞬間の温度、その区間の圧力の跳ね上がり */
function firstOf(sample: SampleId, kind: 'spark' | 'injection' | 'ignition' | 'knock', changes: Partial<Settings> = {}) {
  const player = playerOf(sample, changes);
  for (let count = 0; count < 100; count += 1) {
    const { state } = player.record;
    player.step();
    const event = player.record.events.find((each) => each.kind === kind);
    if (event === undefined) continue;
    const { points, surges } = trace(player.engine, state)!;
    const at = points.find((point) => point.state.angle === event.angle)!;
    return {
      cycle: state.cycle + 1, angle: event.angle, temperature: inspect(player.engine, at.state).temperature, surge: surges[0],
      waited: event.kind === 'ignition' ? event.waited : null, left: event.kind === 'knock' ? event.left : null,
    };
  }
  throw new Error(`${sample} で、${kind} が起きない`);
}
/** 初めて吸気弁が閉じたときの、サイクルの番号（1 から数える）と、空気の質量 */
function firstCharge(sample: SampleId, changes: Partial<Settings>): { readonly cycle: number; readonly air: number } {
  const player = playerOf(sample, changes);
  for (;;) {
    const { state } = player.record;
    player.step();
    const event = player.record.events.find(({ kind }) => kind === 'intake-close');
    if (event === undefined) continue;
    const at = trace(player.engine, state)!.points.find((point) => point.state.angle === event.angle)!;
    return { cycle: state.cycle + 1, air: inspect(player.engine, at.state).hydrogen!.air };
  }
}
/** 初めて吸気中に火が付いた区間の、サイクルの番号、角度、終わりの角度、戻ったガスの質量。`isOpen` は、そのとき吸気弁が開いているか */
function firstLit(sample: SampleId) {
  const player = playerOf(sample);
  for (;;) {
    const { state } = player.record;
    player.step();
    const event = player.record.events.find(({ kind }) => kind === 'intake-ignition');
    if (event === undefined) continue;
    const { close } = player.engine.chambers[0].intake;
    return { cycle: state.cycle + 1, angle: event.angle, end: player.record.state.angle, isOpen: event.angle < close, returned: trace(player.engine, state)!.returned[0]! };
  }
}
/** まとめて進めた後の、「前と後」に出る値 */
const results = new Map<string, Outcome>();
function resultOf(layout: PistonLayout, cycles: number, changes: Partial<Settings> = {}): Outcome {
  const key = JSON.stringify([layout, cycles, changes]);
  const kept = results.get(key);
  if (kept !== undefined) return kept;
  const settings = { ...STANDARD, ...changes, layout };
  const player = playerOf('idle-1', settings);
  const comparer = createComparer(player, settings);
  player.skip(cycles);
  while (player.isBusy) player.advance(1, () => true);
  results.set(key, comparer.outcome);
  return comparer.outcome;
}
const rpmAfter = (layout: PistonLayout, cycles: number, changes: Partial<Settings> = {}): number => resultOf(layout, cycles, changes).average.rpm!;
/** 膨張行程が回ってくる順の、気筒の番号 */
const firingOrder = (layout: PistonLayout): readonly number[] => LAYOUTS[layout].delays.map((delay, i) => [delay, i + 1] as const).sort(([a], [b]) => a - b).map(([, number]) => number);
/** 膨張行程が始まる間隔。どれも同じでなければ、落とす */
function intervalOf(layout: PistonLayout): number {
  const sorted: readonly number[] = [...LAYOUTS[layout].delays, CYCLE].sort((a, b) => a - b);
  const [interval, ...others] = new Set(sorted.slice(1).map((delay, i) => delay - sorted[i]!));
  expect([layout, others]).toEqual([layout, []]);
  return interval!;
}
/** 速さが 0 になったのが、何回目の圧縮か。圧縮の途中でなければ、落とす */
function compressionOf(player: Player): number {
  const { cycle, angle, omega } = untilTurnedState(player);
  expect([omega, angle > 180, angle < 360]).toEqual([0, true, true]);
  return cycle + 1;
}

/** ベルトのずれの実験を、`cycles` サイクル進めた後の結果 */
function beltAfter(changes: Partial<Settings>, cycles: number): Outcome {
  const key = JSON.stringify([BELT, cycles, changes]);
  const kept = results.get(key);
  if (kept !== undefined) return kept;
  const player = playerOf(BELT, changes);
  player.skip(cycles);
  while (player.isBusy) player.advance(1, () => true);
  const { outcome } = createComparer(player, { ...settingsOf(BELT), ...changes });
  results.set(key, outcome);
  return outcome;
}
/** 初めて当たるまで、`Step` を押す */
function untilHit(changes: Partial<Settings> = {}) {
  const player = moveOn(playerOf(BELT, changes), ({ record }) => record.events.some(({ kind }) => kind === 'collision'));
  const collision = collisionOf(player.engine, player.record.state);
  if (collision === null) throw new Error('当たらない');
  return { player, collision };
}
/** 遅れる向きと、早まる向きに、何コマずらすと当たるか。当たらなければ null */
const teethToHit = (ratio: number): readonly (number | null)[] => {
  const teeth = Array.from({ length: MOST_SLIP }, (_, i) => i + 1);
  return [1, -1].map((side) => teeth.find((each) => playerOf(BELT, { ratio, slip: side * each }).engine.valveTrain!.contacts.length > 0) ?? null);
};

describe('案内の中身（HLP-02）', () => {
  it('タブは 5 つ。すべての実験の見どころが、選ぶ欄と同じ順にある', () => {
    expect(HELP_TABS).toHaveLength(5);
    for (const language of BOTH) {
      const { rows } = HELP_TEXTS[language].start.experiments;
      expect(rows.map(([name]) => name)).toEqual(ALL.map((id) => `[${TEXTS[language].samples[id]}]`));
      expect(rows.filter(([, , look]) => look === undefined)).toEqual([]);
    }
  });

  it('画面の欄と操作を、すべて説明している', () => {
    for (const language of BOTH) {
      const t = TEXTS[language];
      const told = (sections: readonly HelpSection[]): ReadonlySet<string> => new Set(sections.flatMap(({ rows }) => rows.flatMap(([name]) => namesIn(name))));
      const shown = [t.story.title, ...Object.values(t.figures.names), t.changes.title, t.meters.title, ...Object.values(t.tabs.names)];
      expect(shown.filter((name) => !told(HELP_TEXTS[language].screen).has(name))).toEqual([]);
      const c = t.controls;
      const controls = [t.cylinder.title, c.run, c.pause, c.step, c.stepBack, c.nextStroke, ...SKIPS.map(c.skip), c.reset, c.speed, c.before, c.history, c.throttle, c.load, c.advance, c.spark, c.amount, c.timing, c.injection, t.changes.restore, t.changes.restart, t.share.copy];
      expect(controls.map((name) => name.replace(/^[▶⏸■◀] | ▶$/g, '')).filter((name) => !told(HELP_TEXTS[language].moving).has(name))).toEqual([]);
      const jumps = HELP_TEXTS[language].moving.flatMap(({ rows }) => rows).find(([name]) => namesIn(name).includes(c.before))!;
      expect(Object.values(c.landmarks).filter((name) => !namesIn(jumps[1]).includes(name))).toEqual([]);
    }
  });

  it('「読み直すと消えるもの」に、URL にも残らないもの（古い履歴と「前」）が書いてある（1B-12）', () => {
    const lost = (language: Language): readonly (readonly string[])[] => HELP_TEXTS[language].moving.at(-1)!.rows.map(([name, text]) => [name, text]);
    expect(lost('ja')).toContainEqual(['URL にも残らないもの', 'それより前の履歴と、[前と後] の [前] の結果。']);
    expect(lost('en')).toContainEqual(['Not kept even in the URL', 'The history before that, and the [Before] results in [Before/after].']);
    // 言語が残るのは、ブラウザーが保存を許すときだけ（1F-11）
    expect(lost('ja')).toContainEqual(['URL にしなくても残るもの', '日本語か英語か。ブラウザーが保存を許していれば、覚えておきます。']);
    expect(lost('en')).toContainEqual(['Kept without a URL', 'Your choice of Japanese or English, if the browser allows the page to store it.']);
  });

  it('案内と README に、URL が長くなりすぎるときの断りがある（SHR-04、2aR-05）', () => {
    const kept = (language: Language): string => HELP_TEXTS[language].moving.at(-1)!.rows[1]!.join();
    const readme = (name: string): string => readFileSync(fileURLToPath(new URL(`../${name}`, import.meta.url)), 'utf8');
    expect(kept('ja')).toContain('URL が長くなりすぎるときも、1 つ前の記録は入りません。');
    expect(kept('en')).toContain('The record just before is also left out when the URL would be too long.');
    expect(readme('README.ja.md')).toContain('URL が長くなりすぎるときは、いまの状態だけが入ります。');
    expect(readme('README.md')).toContain('When the link would be too long, it holds only the current state.');
  });

  /** 文に書いた数の確かめ。最後に、確かめていない数が残らないことを見る（1F-09） */
  const checks: Readonly<Record<string, () => void>> = {
    '「はじめに」の手順': () => {
      const player = playerOf('idle-1');
      const now = (): readonly number[] => [player.record.state.cycle, player.record.state.angle];
      // 1: Step
      player.step();
      const { angle } = player.record.state;
      expect(angle).toBe(NOTCH);
      expectWords((texts) => texts.start.intro, [`クランクの角度で ${angle}° ずつ`], [`${angle}° of crank angle at a time`]);
      expectWords(step(0), [`クランクが ${angle}° 回り`], [`The crank turns by ${angle}°`]);
      // 2: 次のサイクルに入るまで、次の行程を押す
      let presses = 0;
      for (; player.record.state.cycle === 0; presses += 1) player.nextStroke();
      expect(now()).toEqual([1, 0]);
      const turns = CYCLE / 360;
      expectWords(step(1), [`を ${presses} 回押す`, `の ${presses} つの行程`, `クランクが ${turns} 回転して、これで 1 サイクル`], [`Press [Next stroke] ${NUMBERS[presses]} times`, `turned ${TIMES[turns]}, which makes one cycle`]);
      // 3: 点火の直前、Step を 2 回
      player.goBefore('spark');
      const [cycle, before] = now();
      player.step();
      const spark = eventOf(player, 'spark');
      expect([cycle, spark! > before!, spark! < player.record.state.angle, inspect(player.engine, player.record.state).burning]).toEqual([0, true, true, true]);
      expectWords(step(2), [`直前（${before}°）まで戻り`, `${spark}° で火花`], [`before the spark, at ${before}°, and see it fire at ${spark}°`]);
      const { volume } = inspect(player.engine, player.record.state);
      player.step();
      const { torque, volume: after } = inspect(player.engine, player.record.state);
      expect([torque.gas > 0, after > volume]).toEqual([true, true]); // 燃えるガスが、押し下げる
      // 4: Step Back
      const { position } = player.record;
      player.stepBack();
      expect([position - player.record.position, now()]).toEqual([1, [0, 360]]);
      expectWords(step(3), ['1 つ前の記録に戻ります'], ['the record before this one']);

      // 7: 軽いはずみ車の Run。速さで、止まるまでの時間が変わる（1F-02）
      const secondsAt = (slowness: (typeof SLOWNESSES)[number]): number => {
        const light = createPlayer(sampleEngine('light-flywheel-1'));
        light.setSlowness(slowness);
        let seconds = 0;
        for (light.run(); light.motion === 'run' && seconds < 60; seconds += 1 / 60) light.advance(1 / 60, () => true);
        expect(light.record.state.omega).toBe(0);
        return seconds;
      };
      const { slowness } = createPlayer(sampleEngine('light-flywheel-1'));
      const near = SLOWNESSES.filter((each) => Math.abs(secondsAt(each) - 15) < 2.5);
      expect(near).toEqual([slowness]);
      const nth = compressionOf(playerOf('light-flywheel-1'));
      expectWords(step(6), [`${nth} 回目の圧縮の途中`, `[速さ] が 1/${slowness} なら、15 秒ほど`], [`partway through the ${ORDINALS[nth]} compression`, `about 15 seconds if the [Speed] is 1/${slowness}`]);

      // 8: はずみ車を標準に戻すと、回り続ける
      expect(untilTurned(playerOf('light-flywheel-1', { inertia: STANDARD.inertia })).angle).toBeUndefined();
    },

    '「動かし方」の、進む・戻る（1F-06・07）': () => {
      expectWords(moving(0, 0), [`次の ${NOTCH}° の目盛りまで、記録を 1 つ`, '速さが 0 になったら、そこで区切ります', '逆に回っている間は、角度が減っていきます'], [`one record forward, to the next ${NOTCH}° mark`, 'If the speed reaches zero on the way, it ends there', 'While the crank turns backward, the angle goes down']);
      expectWords(moving(0, 1), ['速さが 0 になったら、そこで区切ります'], ['If the speed reaches zero on the way, it ends there']);
      const player = playerOf('light-flywheel-1');
      player.nextStroke();
      player.nextStroke();
      const { angle, omega } = player.record.state;
      expect([angle > 180, angle < 360, angle % NOTCH === 0, omega]).toEqual([true, true, false, 0]);
      const { position } = player.record;
      player.step();
      expect([player.record.position - position, player.record.state.angle % NOTCH, player.record.state.angle < angle]).toEqual([1, 0, true]);

      // 操作の記録をたどる
      expectWords(moving(1, 3), ['操作を変えた記録では、角度は変わらず、操作だけが変わります'], ['the angle stays the same and only the control changes']);
      const idle = playerOf('idle-1');
      idle.step();
      idle.control({ load: 5 });
      idle.stepBack();
      idle.step();
      expect([idle.record.position, idle.record.state.angle, idle.record.state.controls.load]).toEqual([2, NOTCH, 5]);

      // 共有 URL。戻れるのは、コピーしたときに 1 つ前の記録があったときだけ。初めの状態にも、開いて 1 つ戻ったところにも無い（1T-04）
      const reopen = (from: Player): Player => (openText(textOf({ sample: 'idle-1', settings: STANDARD, player: from, look: FIRST_LOOK })!) as Opened).player;
      const kept = ({ record, oldest }: Player): number => record.position - oldest;
      const shared = reopen(idle);
      const once = kept(shared);
      expectWords(moving(5, 1), ['コピーしたときに 1 つ前の記録があれば、それも入り', `${once} つだけ戻れます`, '初めの状態のように、前の記録が無ければ戻れません'], ['If there is an earlier record when you copy the URL, the one just before is kept too', `go back only ${TIMES[once]}`, 'If there is none, as at the initial state, you cannot go back']);
      shared.stepBack();
      expect([kept(shared), kept(reopen(shared)), kept(reopen(playerOf('idle-1')))]).toEqual([0, 0, 0]);
    },

    '標準のアイドルで、勢いが増えるのは膨張行程だけ（行程の合計。1F-03）。強く押すのは、その前半だけ': () => {
      const player = playerOf('idle-1');
      const { engine } = player;
      let others = 0;
      for (let cycle = 0; cycle < 12; cycle += 1) {
        const gains: number[] = [];
        /** 膨張行程の前半と、ほかの間の、正味トルクの最大 */
        const strongest = { early: 0, others: 0 };
        for (let stroke = 0; stroke < 4; stroke += 1) {
          const before = inspect(engine, player.record.state).kineticEnergy;
          for (let count = 0; count < 12; count += 1) {
            for (const { state } of trace(engine, player.record.state)!.points) {
              const { net } = inspect(engine, state).torque;
              const part = state.angle >= 360 && state.angle <= 450 ? 'early' : 'others';
              strongest[part] = Math.max(strongest[part], net);
            }
            player.step();
          }
          gains.push(inspect(engine, player.record.state).kineticEnergy - before);
        }
        expect(gains.map((gain) => gain > 0)).toEqual([false, false, true, false]);
        others = gains.filter((gain) => gain < 0).length;
        expect(strongest.early).toBeGreaterThan(50);
        expect(strongest.others).toBeLessThan(6);
      }
      // 15° ずつ見ると、圧縮でも増える
      const again = playerOf('idle-1');
      const rises: number[] = [];
      while (again.record.state.angle < 360 && again.record.state.cycle === 0) {
        const { angle } = again.record.state;
        const before = inspect(engine, again.record.state).kineticEnergy;
        again.step();
        if (angle >= 180 && inspect(engine, again.record.state).kineticEnergy > before) rises.push(angle);
      }
      expect(rises.length).toBeGreaterThan(5);
      expectWords((texts) => texts.start.experiments.rows[0]!.join(), ['行程の初めと終わりを比べると、勢いが増えるのは膨張行程だけ', `残りの ${others} つでは減ります`], ['from the start to the end of a stroke, the energy rises only in the expansion stroke', `falls in the other ${NUMBERS[others]}`]);
      expectWords(step(5), ['膨張行程の前半だけ'], ['the first half of the expansion stroke']);
      expectWords(part(1, 3), [`残りの ${others} つの行程`], [`the other ${NUMBERS[others]}`]);
    },

    '1 気筒の 5 つの実験の見どころの数と結末': () => {
      const settings = Object.fromEntries(USUAL_SINGLES.map((id) => [id, settingsOf(id)])) as Record<SampleId, Settings>;
      const row = (index: number) => (texts: (typeof HELP_TEXTS)[Language]) => texts.start.experiments.rows[index]!.join();
      expect(settings['idle-1']).toEqual(STANDARD);

      expect(settings['light-flywheel-1']).toEqual({ ...STANDARD, inertia: STANDARD.inertia / 10 });
      const light = untilTurned(playerOf('light-flywheel-1'));
      expect(light.fired).toBe(false);
      const pushedBack = compressionOf(playerOf('light-flywheel-1'));
      expectWords(row(1), ['10 分の 1', `${pushedBack} 回目の圧縮で、点火の前`, `${light.angle!.toFixed(1)}°`], ['one tenth', `in the ${ORDINALS[pushedBack]} compression`, 'the spark has not fired yet', `${light.angle!.toFixed(1)}°`]);

      const kick = settings['kick-start-1'];
      expect(kick).toEqual({ ...STANDARD, from: 'kick', rpm: 700, throttle: 1 });
      expect(untilTurned(playerOf('kick-start-1')).angle).toBeUndefined();
      const [slow, notOver] = [500, compressionOf(playerOf('kick-start-1', { rpm: 500 }))];
      expectWords(row(2), [`${kick.rpm} rpm`, '全開', `${notOver} 回目の圧縮を越えられるか`, `${slow} にすると、越えられずに逆転します`], [`${kick.rpm} rpm`, 'fully open', `gets over the ${ORDINALS[notOver]} compression`, `to ${slow} in [Rebuild], and it does not: it reverses`]);

      const early = settings['early-spark-1'];
      expect(early).toEqual({ ...kick, advance: 40 });
      const turned = untilTurned(playerOf('early-spark-1'));
      expect([turned.fired, turned.angle! < 360]).toEqual([true, true]);
      expectWords(row(3), [`${kick.advance}° から ${early.advance}°`], [`${early.advance}° instead of ${kick.advance}°`]);

      const balanced = settings['balancer-1'];
      const sizes = (player: Player): readonly number[] => {
        const { first, second } = shakeOrders(player.engine, balanced.rpm).balanced;
        return [first.vertical, first.horizontal, second.vertical].map(Math.round);
      };
      const [vertical, horizontal, second] = sizes(playerOf('balancer-1'));
      expect([vertical, horizontal, second! > 100]).toEqual([0, 0, true]);
      const rpm = `${balanced.rpm.toLocaleString('en-US')} rpm`;
      expectWords(row(4), [rpm, '一次の揺れが消えて、二次が残っている'], [rpm, 'the first-order shaking is gone while the second order remains']);
      // 部品の役割: 釣り合いおもりだけなら、上下が減って、横が出る。軸を足すと、どちらも減る
      const alone = sizes(playerOf('balancer-1', { shaft: 0 }));
      const bare = sizes(playerOf('balancer-1', { shaft: 0, weight: 0 }));
      expect([alone[0]! < bare[0]!, bare[1], alone[1]! > 100]).toEqual([true, 0, true]);
      // 二次は、おもりでは消えず、一次より小さい
      expect([alone[2], second! < bare[0]!]).toEqual([bare[2], true]);
      expectWords(part(2, 0), ['これだけでは、代わりに横の揺れが出ます'], ['on its own it causes some horizontal shaking']);
      // 割合をそろえると、横が消える。どちらも 50% のときだけ、上下も消える（1F-04）
      const shares = [0.2, 0.5, 0.8];
      const both = shares.map((share) => sizes(playerOf('balancer-1', { weight: share, shaft: share })));
      expect(both.map(([, sideways]) => sideways)).toEqual([0, 0, 0]);
      const [gone] = shares.filter((_, index) => both[index]![0] === 0);
      expect(sizes(playerOf('balancer-1', { weight: 0, shaft: 0.5 }))[1]).toBeGreaterThan(100);
      const percent = `${gone! * 100}%`;
      expectWords(part(2, 1), ['もう 1 本の軸', '同じ割合にすると、横の揺れを打ち消し合います', `どちらも ${percent} なら、上下の一次の揺れも消えます`, '割合が違うと、横の揺れが残ります'], ['A second shaft', 'the same percentage as the [Counterweight], their horizontal shaking cancels out', `With both at ${percent}, the vertical first-order shaking is gone too`, 'With different percentages, some horizontal shaking remains']);
      expectWords(word(6, 0), ['一次の揺れ', '1 回転に 1 回起きる', `どちらも ${percent} にすると消えます`], ['First order', 'once per turn', `are both at ${percent}`]);
      expectWords(word(6, 1), ['二次の揺れ', '1 回転に 2 回起きる'], ['Second order', 'twice per turn']);
    },

    '多気筒の 3 つの実験の見どころ（DEF-09・10、PHY-10）': () => {
      const row = (id: SampleId): Pick => (texts) => texts.start.experiments.rows[ALL.indexOf(id)]!.join();
      expect([ALL.length, new Set(ALL)]).toEqual([SHARED_IDS.length, new Set(SHARED_IDS)]);
      expectWords((texts) => texts.start.experiments.heading, [`${ALL.length} の実験`], [`${NUMBERS[ALL.length]} experiments`]);
      expect(playerOf('idle-1').engine.chambers).toHaveLength(1);
      expectWords(row('idle-1'), ['1 気筒のエンジン'], ['A single-cylinder engine']);
      expect(MODELS.multi.map((id) => settingsOf(id))).toEqual((['2-360', '4', '6'] as const).map((layout) => ({ ...STANDARD, layout })));
      const [twin, four, six] = MODELS.multi.map((id) => playerOf(id)) as [Player, Player, Player];
      const counts = [twin, four, six].map(({ engine }) => engine.chambers.length);
      expect(counts).toEqual([2, 4, 6]);
      // 排気量は、どれも同じ
      const displacement = ({ engine }: Player): number => engine.chambers.reduce((sum, { shapeAt }) => sum + shapeAt(180).volume - shapeAt(0).volume, 0);
      for (const player of [twin, four, six]) expect(displacement(player) / displacement(playerOf('idle-1'))).toBeCloseTo(1, 12);

      // 2 気筒: ピストンが一緒に動く。一次の揺れが残り、180° にすると、消えて偶力が出る
      const [one, two] = twin.engine.chambers;
      for (let angle = 0; angle < CYCLE; angle += NOTCH) expect(two!.shapeAt(cylinderAngle(angle, two!.delay, CYCLE)).volume).toBeCloseTo(one.shapeAt(angle).volume, 15);
      const ordersOf = ({ engine }: Player, rpm = STANDARD.rpm) => {
        const { first, second } = shakeOrders(engine, rpm).balanced;
        return { first: Math.hypot(first.vertical, first.horizontal), second: Math.hypot(second.vertical, second.horizontal), couple: Math.hypot(first.couple.vertical, first.couple.horizontal) };
      };
      const half = playerOf('twin-1', { layout: '2-180' });
      expect(ordersOf(twin).first).toBeGreaterThan(10);
      expect([ordersOf(twin).couple, ordersOf(half).first].map((value) => value < 1e-9)).toEqual([true, true]);
      expect(ordersOf(half).couple).toBeGreaterThan(1);
      expectWords(row('twin-1'), [`${counts[0]} つの小さい気筒`, `${counts[0]} つのピストンは一緒に上下し、${intervalOf('2-360')}° ずつ、交互に燃えます`, '一次の揺れが残ります', '[直列 2 気筒（180°）] にすると、一次の揺れは消えて、代わりに [一次の偶力] が出ます'], [`${NUMBERS[counts[0]!]} small cylinders`, `The ${NUMBERS[counts[0]!]} pistons move up and down together`, `fire in turn, ${intervalOf('2-360')}° apart`, 'some first-order shaking remains', '[Inline twin (180°)], and the first-order shaking is gone, but a [First-order couple] appears instead']);

      // 4 気筒: 選んだ気筒の圧縮行程の間、ほかの気筒は、合わせて勢いを足す
      for (let count = 0; count < 5 * (CYCLE / NOTCH); count += 1) four.step();
      four.engine.chambers.forEach(({ delay }, cylinder) => {
        let others = 0;
        let own = 0;
        for (let count = 0; count < CYCLE / NOTCH; count += 1) {
          const { state } = four.record;
          const result = advance(four.engine, state);
          if (result.type !== 'moved') throw new Error('進めない');
          const at = cylinderAngle(state.angle, delay, CYCLE);
          if (at >= 180 && at < 360) {
            const mine = result.balance.chambers[cylinder]!.gasWork;
            own += mine;
            others += result.balance.gasWork - mine;
          }
          four.step();
        }
        expect([cylinder, own < 0, others > 0]).toEqual([cylinder, true, true]);
      });
      expectWords(row('four-1'), [`${counts[1]} つの気筒`, `${intervalOf('4')}° ごとに、どれかの気筒が膨張行程に入ります`, '選んだ気筒が圧縮している間に、ほかの気筒が膨張して、勢いを足します'], [`${NUMBERS[counts[1]!]} cylinders`, `Every ${intervalOf('4')}°, one of them starts its expansion stroke`, 'while the selected cylinder compresses its gas, another cylinder is expanding and adds energy']);

      // 6 気筒: 膨張行程が重なる。一次も二次も、残らない
      expect(intervalOf('6')).toBeLessThan(180);
      const gone = ordersOf(six, 3000);
      expect([gone.first, gone.second, gone.couple].map((value) => value < 1e-6)).toEqual([true, true, true]);
      expect(ordersOf(four, 3000).second).toBeGreaterThan(100);
      expectWords(row('six-1'), [`${counts[2]} つの気筒`, `${intervalOf('6')}° ごとなので、前の気筒の膨張が終わる前に`, '一次の揺れも、二次の揺れも、気筒どうしで打ち消し合っている'], [`${NUMBERS[counts[2]!]} cylinders`, `every ${intervalOf('6')}°, so the next cylinder starts to expand before the one before it has finished`, 'both first and second order']);
      expectWords(word(6, 0), ['直列 4 気筒と直列 6 気筒では、気筒どうしで打ち消し合います'], ['In the inline four and the inline six, the cylinders cancel each other’s']);
      expect(ordersOf(four, 3000).first).toBeLessThan(1e-6);

      // ことば
      const numbered = (layout: PistonLayout, separator: string): string => firingOrder(layout).join(separator);
      expectWords(word(0, 2), [`直列 4 気筒の 3 番なら、${LAYOUTS['4'].delays[2]}° の遅れ`, '吸気の初めを 0°', '1 番はクランクの角度と同じ'], [`cylinder 3 of the inline four is ${LAYOUTS['4'].delays[2]}° behind`, 'from 0° at the start of intake of that cylinder', 'For cylinder 1, it is the same as the crank angle']);
      expectWords(word(0, 3), [`直列 4 気筒では ${numbered('4', '・')} 番の順に ${intervalOf('4')}° ごと`, `直列 6 気筒では ${numbered('6', '・')} 番の順に ${intervalOf('6')}° ごと`], [`In the inline four, it is ${numbered('4', ', ')}, every ${intervalOf('4')}°`, `In the inline six, it is ${numbered('6', ', ')}, every ${intervalOf('6')}°`]);
      // 偶力は、力が打ち消し合っても残る並び（2 気筒の 180°）と、残らない並び（4・6 気筒）がある（2aD-01）
      const halfTurn = ordersOf(playerOf('idle-1', { layout: '2-180' }), 3000);
      expect([halfTurn.first < 1e-6, halfTurn.couple > 1]).toEqual([true, true]);
      expect([ordersOf(four, 3000).couple, gone.couple].map((value) => value < 1e-6)).toEqual([true, true]);
      expectWords(word(6, 2), ['力を足すと 0 になっても、残ることがあります', '[直列 2 気筒（180°）] の [一次の偶力]'], ['Even when the forces add up to zero, it can remain, like the [First-order couple] of the [Inline twin (180°)]', 'as if one end of the cylinder row were pushed up']);
    },

    '自然着火の 3 つの実験の見どころ（DEF-12・13、PHY-12・13、TST-07）': () => {
      const row = (id: SampleId): Pick => (texts) => texts.start.experiments.rows[ALL.indexOf(id)]!.join();
      const settings = Object.fromEntries(IGNITED.map((id) => [id, settingsOf(id)])) as Record<SampleId, Settings>;

      // ノッキング: 1 サイクル目に起きる。オクタン価 100 では、落ち着いた後も起きない
      const knock = settings['knock-1'];
      expect([knock.throttle, knock.load > 0, knock.ratio > STANDARD.ratio]).toEqual([1, true, true]);
      const first = firstOf('knock-1', 'knock');
      const { from, highest } = first.surge!;
      expect([first.cycle, highest > from]).toEqual([1, true]);
      const best = BUILD_RANGES.octane.max;
      expect(countOf('knock-1', { octane: best }, 100, 'knock')).toBe(0);
      const [angle, left] = [f.degrees(first.angle), f.percent(first.left!, 1)];
      const jump = [from, highest].map(f.pressure);
      expectWords(row('knock-1'), [`圧縮比を ${knock.ratio} に上げ`, `オクタン価は ${knock.octane} です`, `${first.cycle} サイクル目の ${angle} で、炎がまだ届いていない ${left}`, `${jump[0]} から ${jump[1]} に跳ね上がります`, `[オクタン価] を ${best} にすると、起きません`], [`compression ratio raised to ${knock.ratio}`, `octane number of the gasoline is ${knock.octane}`, `at ${angle} in cycle ${first.cycle}, the ${left} of the mixture`, `jumps from ${jump[0]} to ${jump[1]}`, `[Octane number] to ${best} in [Rebuild], and this does not happen`]);

      // ディーゼルのアイドル: 噴いた区間の中で付く
      const idle = settings['diesel-idle-1'];
      const [injected, lit] = [firstOf('diesel-idle-1', 'injection'), firstOf('diesel-idle-1', 'ignition')];
      expect([injected.cycle, lit.cycle, lit.waited!.angle]).toEqual([1, 1, injected.angle]);
      const [start, end, apart, time] = [f.degrees(injected.angle), f.degrees(lit.angle), f.degrees(lit.angle - injected.angle), f.ignitionDelay(lit.waited!.age)];
      expectWords(row('diesel-idle-1'), [`圧縮比は ${idle.ratio}`, `1 サイクル目は、${start} で噴いた軽油に、${apart} 先の ${end} で火が付きます。${time} かかります`], [`The compression ratio is ${idle.ratio}`, `in cycle 1, the fuel injected at ${start} ignites ${apart} later, at ${end}. It takes ${time}`]);

      // 始動: 1 回も付かずに止まる。圧縮比を戻すと、初めの噴射から付いて、回り続ける
      const cold = settings['diesel-cold-1'];
      expect([cold.from, cold.ratio < idle.ratio, cold.wall! < idle.wall!]).toEqual(['kick', true, true]);
      const air = f.temperature(firstOf('diesel-cold-1', 'injection').temperature);
      const player = moveOn(playerOf('diesel-cold-1'));
      expect([player.halt, player.record.position < 1000, countOf('diesel-cold-1', {}, 100, 'injection') > 5, countOf('diesel-cold-1', {}, 100, 'ignition')]).toEqual(['stopped', true, true, 0]);
      const cured = { ratio: idle.ratio };
      expect([firstOf('diesel-cold-1', 'injection', cured).cycle, firstOf('diesel-cold-1', 'ignition', cured).cycle, countOf('diesel-cold-1', cured, 40, 'ignition'), countOf('diesel-cold-1', cured, 40, 'reversed')]).toEqual([1, 1, 40, 0]);
      expectWords(row('diesel-cold-1'), [`圧縮比が ${cold.ratio} しかありません`, `1 サイクル目に噴くとき、空気は ${air} です`, `[圧縮比] を ${idle.ratio} にすると、1 回目から火が付きます`], [`compression ratio is only ${cold.ratio}`, `at the injection in cycle 1, the air is at ${air}`, `[Compression ratio] to ${idle.ratio} in [Rebuild], and the fuel ignites from the very first time`]);
    },

    '自然着火の手順（HLP-06、UI-08・17）': () => {
      const [cycles] = SKIPS;
      const after = (sample: SampleId, changes: Partial<Settings> = {}): Outcome => {
        const player = playerOf(sample, changes);
        const comparer = createComparer(player, { ...settingsOf(sample), ...changes });
        player.skip(cycles);
        while (player.isBusy) player.advance(1, () => true);
        expect(player.halt).toBeNull();
        return comparer.outcome;
      };
      // 「戻して始めから」で戻る値は、比べる標準の値
      const standard = (sample: SampleId): Settings => standardFor(settingsOf(sample));
      const [octane, ratio] = [standard('knock-1').octane!, standard('diesel-cold-1').ratio];
      expect([after('knock-1').knock!.kind, after('knock-1', { octane }).knock!.kind]).toEqual(['knock', 'none']);
      expect(countOf('knock-1', {}, cycles, 'knock')).toBe(cycles); // 燃えるたびに起きる
      expect([after('diesel-cold-1').delay!.kind, after('diesel-cold-1', { ratio }).delay!.kind]).toEqual(['exhausted', 'lit']);
      expect([countOf('diesel-cold-1', {}, cycles, 'ignition'), countOf('diesel-cold-1', { ratio }, cycles, 'ignition')]).toEqual([0, cycles]);
      for (const index of [10, 12]) expectWords(step(index), [`[${cycles} サイクル] を押す`], [`press [${cycles} cycles]`]);
      for (const index of [11, 13]) expectWords(step(index), [`もう一度 [${cycles} サイクル] を押す`], [`press [${cycles} cycles] again`]);
      expectWords(step(10), ['燃えるたびに、炎がまだ届いていない混合気に、自然に火が付きます'], ['Every time the gas burns, the mixture that the flame has not reached ignites by itself']);
      expectWords(step(11), ['[標準と違う値] の [オクタン価] にある [戻して始めから]', '[後] は [起きていない] です'], ['[Restore and restart] for the [Octane number] in [Changed from the standard]', 'In the [After] column, it is [None]']);
      expectWords(step(12), ['噴いた軽油に、一度も火が付きません', '[直前へ] の [自然着火] は、押せないままです'], ['the injected fuel never ignites', '[Ignition] under [Just before] stays grayed out']);
      const canReturn = (changes: Partial<Settings> = {}): boolean => {
        const player = playerOf('diesel-cold-1', changes);
        player.skip(cycles);
        while (player.isBusy) player.advance(1, () => true);
        return player.hasBefore('ignition');
      };
      expect([canReturn(), canReturn({ ratio })]).toEqual([false, true]);
      const low = settingsOf('diesel-cold-1').ratio;
      expectWords(step(13), [`圧縮比が ${low} から ${ratio} に上がります`, '1 回目に噴いた軽油に、上死点を少し過ぎたところで火が付き、回り続けます', '[着火の遅れ] の行に、噴いた角度と、火が付いた角度が出ます'], [`goes up from ${low} to ${ratio}`, 'The first injection ignites just after top dead center, and the engine keeps running', 'The [Ignition delay] row in [Before/after] shows the angles of the injection and the ignition']);
      // 1 回目の噴射は上死点の前で、付くのは、少し過ぎた膨張行程（2bD-03）
      const [fuel, flame] = (['injection', 'ignition'] as const).map((kind) => firstOf('diesel-cold-1', kind, { ratio }));
      expect([fuel!.cycle, flame!.cycle, fuel!.angle < 360, flame!.angle > 360, flame!.angle < 365]).toEqual([1, 1, true, true, true]);
      // 新しい節の題
      expectWords((texts) => texts.screen[2]!.heading, [`${IGNITED.length} つの実験`], [`the ${NUMBERS[IGNITED.length]} auto-ignition experiments`]);
      // 自然着火を計算しないガソリンの実験が、ほかにある
      expect(PLAIN.every((id) => sampleEngine(id).ignitionDelay === null)).toBe(true);
      expectWords((texts) => texts.screen[2]!.note!, ['どこから火が付くかは計算していません', 'ほかのガソリンの実験では、ノッキングを計算していません'], ['Where ignition starts is not calculated', 'The other gasoline experiments do not calculate knock']);
    },

    '自然着火のことばと、仮の値（7.8、GEN-04・05、2bB-06・09）': () => {
      const { min, max } = BUILD_RANGES.octane;
      expect([gasolineDelay(max)(2e6, 800) > gasolineDelay(min)(2e6, 800), dieselDelay(3e6, 800) < dieselDelay(2e6, 800), dieselDelay(3e6, 800) < dieselDelay(3e6, 700)]).toEqual([true, true, true]);
      expectWords(word(2, 1), ['熱いほど、圧力が高いほど、短くなります', '[着火の進み] が 100% に届くと火が付きます'], ['The hotter the gas and the higher the pressure, the shorter it is', 'when the [Ignition progress] reaches 100%']);
      expectWords(word(2, 2), ['本物では、続くとエンジンを傷めるおそれがあります', '圧力の波も、音も、傷みも計算していません'], ['In a real engine, continued knock can cause damage', 'does not calculate the pressure waves, the sound or the damage']);
      expectWords(word(2, 3), ['大きいほど、ノッキングしにくくなります', `${min} から ${max} まで変えられます`], ['The higher it is, the less easily the engine knocks', `from ${min} to ${max}`]);
      const usual = settingsOf('diesel-idle-1').advance;
      expect(settingsOf('diesel-cold-1').advance).toBe(usual);
      expectWords(word(2, 4), ['圧縮して熱くなった空気に、軽油を噴く', `標準では、上死点の ${usual}° 前`], ['into air that compression has made hot', `The standard timing is ${usual}° before top dead center`]);
      expectWords(word(2, 4), ['噴射ノズルが軽油を細かい霧にして', '噴く時間も、霧の細かさも、混ざり方も計算していません'], ['the injection nozzle turns the fuel into a fine mist', 'does not calculate how long the injection takes, how fine the mist is or how it mixes']);
      expectWords(word(2, 5), ['噴く量を加減して、回転を保つ仕組み', 'この教材には無い'], ['adjusts the amount of fuel to hold the speed', 'This teaching tool has none']);
      expectWords((texts) => texts.words[2]!.note!, [`仮の値の ${SCALE} を掛けています`], [`multiplied by ${SCALE}, a placeholder`]);
      expectWords((texts) => texts.start.experiments.note!, ['ノッキングの起きやすさも、仮の値で合わせています'], ['How easily the engine knocks is set with a placeholder too']);
      // 「直前へ」の「ノッキング」は、火花より前の自然着火にも止まる
      const early = { ratio: BUILD_RANGES.ratio.max, octane: min, advance: -20 };
      const player = moveOn(playerOf('knock-1', early), (now) => now.record.state.cycle > 1);
      expect([countOf('knock-1', early, 2, 'knock'), countOf('knock-1', early, 2, 'ignition') > 0, eventOf(player, 'ignition')]).toEqual([0, true, undefined]);
      player.goBefore('knock');
      player.step();
      expect(eventOf(player, 'ignition')).toBeLessThan(380);
      expectWords(moving(1, 2), ['火花より前の自然着火も探します', 'ディーゼルには、[点火] の代わりに [自然着火] があります'], ['which finds auto-ignition before the spark too', 'Diesel engines have [Ignition] in place of [Spark]']);
      expectWords(moving(2, 1), ['[噴射の時期] は、上死点の何度前に噴くか', '負の値なら、上死点を過ぎてから噴きます'], ['The [Injection timing] is how many degrees before top dead center', 'With a negative value, it is injected after top dead center']);
      expectWords(word(1, 0), ['負の値なら、上死点を過ぎてから点火します'], ['With a negative value, it fires after top dead center']);
      // 負の値を選べて、その角度で噴き、点火する（2bD-07）
      const late = -20;
      expect([late, late - 1].map((advance) => buildEngine('idle-1', { ...STANDARD, advance }).ok)).toEqual([true, false]);
      expect(firstOf('diesel-idle-1', 'injection', { advance: late }).angle).toBe(360 - late);
      expect(firstOf('idle-1', 'spark', { advance: late }).angle).toBe(360 - late);
      expectWords(screenOf(1, 0), ['ディーゼルでは、[ディーゼルのアイドル] と比べます'], ['A diesel engine is compared with [Diesel idle]']);
      expect(standardFor(settingsOf('diesel-cold-1'))).toEqual(settingsOf('diesel-idle-1'));
      expectWords(part(0, 1), ['ディーゼルでは、空気だけを入れます'], ['In a diesel engine, it lets in only air']);
      expect(DIESEL_OIL.share).toBe(0);
    },

    '水素の 2 つの実験の見どころ（DEF-14、PHY-14・15、TST-07）': () => {
      const row = (id: SampleId): Pick => (texts) => texts.start.experiments.rows[ALL.indexOf(id)]!.join();
      expect(HYDROGEN).toEqual(['hydrogen-idle-1', 'backfire-1']);
      const [idle, hot] = [settingsOf('hydrogen-idle-1'), settingsOf('backfire-1')];

      // アイドル: 1 サイクル目に吸気弁が閉じたときの空気が、直噴に替えると増える
      expect([idle.supply, idle.from, idle.load, idle.spark]).toEqual(['port', 'running', 0, true]);
      const [mixed, straight] = (['port', 'direct'] as const).map((supply) => firstCharge('hydrogen-idle-1', { supply }));
      expect([mixed!.cycle, straight!.cycle, straight!.air > mixed!.air]).toEqual([1, 1, true]);
      const [less, more] = [f.mass(mixed!.air), f.mass(straight!.air)];
      expectWords(row('hydrogen-idle-1'), ['水素は、吸気管で空気と混ぜてから吸います', `上死点の ${idle.advance}° 前`, `[吸気弁が閉じたときの空気] は、${mixed!.cycle} サイクル目が ${less} です`, `[直噴] にすると、${more} に増えます`], ['The hydrogen mixes with the air in the intake pipe before it is drawn in', `fires ${idle.advance}° before top dead center`, `in cycle ${mixed!.cycle}, the [Air at intake closing] in [Values] is ${less}`, `it goes up to ${more}`]);

      // バックファイア: 1 サイクル目に火が付いて、同じ区間でガスが戻る。力が出ずに、止まる
      expect([hot.supply, hot.throttle, hot.load > 0, hot.spot! > idle.spot!]).toEqual(['port', 1, true, true]);
      const lit = firstLit('backfire-1');
      expect([lit.cycle, lit.isOpen, lit.returned > LEAST_BACKFIRE]).toEqual([1, true, true]);
      const player = moveOn(playerOf('backfire-1'));
      const last = player.record.state.cycle + 1;
      expect([player.halt, countOf('backfire-1', {}, 100, 'intake-ignition') > 20]).toEqual(['stopped', true]);
      const [angle, end, mass] = [f.degrees(lit.angle), f.degrees(lit.end), f.mass(lit.returned)];
      const spots = [hot.spot!, idle.spot!].map((spot) => `${spot} ℃`);
      expect([countOf('backfire-1', { supply: 'direct' }, 100, 'intake-ignition'), countOf('backfire-1', { supply: 'direct', spark: false }, 20, 'intake-ignition') > 0]).toEqual([0, true]);
      expectWords(row('backfire-1'), ['全開にして、負荷をかけた', `熱い所は ${spots[0]} で、[水素のアイドル] の ${spots[1]} より熱く`, `${lit.cycle} サイクル目の ${angle} で、吸気弁が開いているのに火が付き、${end} までに ${mass} のガスが吸気側へ戻ります`, `${last} サイクル目に止まります`, '点火を入れたままなら、[燃料の入れ方] を [直噴] にすると起きません'], ['the throttle fully open and a load on the crank', `The hot spot is at ${spots[0]}, hotter than the ${spots[1]} of [Hydrogen idle]`, `at ${angle} in cycle ${lit.cycle}, the mixture ignites although the intake valve is open, and ${mass} of gas goes back into the intake by ${end}`, `it stops in cycle ${last}`, 'to [Direct injection], and it does not happen as long as the spark is on']);
    },

    '水素の手順（HLP-06、UI-08・18）': () => {
      const [cycles] = SKIPS;
      const skipped = (changes: Partial<Settings>): Player => {
        const player = playerOf('backfire-1', changes);
        player.skip(cycles);
        while (player.isBusy) player.advance(1, () => true);
        expect(player.halt).toBeNull();
        return player;
      };
      const outcomeOf = (player: Player, changes: Partial<Settings> = {}): Outcome => createComparer(player, { ...settingsOf('backfire-1'), ...changes }).outcome;
      const airOf = ({ closing }: Outcome): readonly number[] => (closing?.kind === 'closed' ? [closing.charge.air, closing.rate!] : []);
      const { supply, spot } = standardFor(settingsOf('backfire-1'));
      expect([supply, settingsOf('backfire-1').supply]).toEqual(['port', 'port']);

      const base = skipped({});
      expect(outcomeOf(base).backfire!.kind).toBe('returned');
      // 「直前へ」の後の Step で、吸気弁が開いている間に火が付く。そこで組み替えても、「前」は「バックファイア」のまま
      // いちばん新しい着火と、その前の着火では、ガスが戻らない。その区間で戻るのは、書いた回数だけさかのぼったところ
      const returnedAt = (): number => trace(base.engine, base.record.state)!.returned[0]!;
      let presses = 0;
      let returned = 0;
      while (returned < LEAST_BACKFIRE) {
        base.goBefore('backfire');
        presses += 1;
        returned = returnedAt();
      }
      base.step();
      const lit = eventOf(base, 'intake-ignition')!;
      expect(lit).toBeLessThan(base.engine.chambers[0].intake.close);
      expect(outcomeOf(base).backfire!.kind).toBe('returned');
      const [direct, cooled] = [outcomeOf(skipped({ supply: 'direct' }), { supply: 'direct' }), outcomeOf(skipped({ supply, spot }), { supply, spot })];
      expect([direct.backfire!.kind, cooled.backfire!.kind]).toEqual(['none', 'none']);
      // どちらも、点火の火花では、毎回燃えている（2cD-04）
      for (const changes of [{ supply: 'direct' }, { supply, spot }] as const) expect(countOf('backfire-1', changes, cycles, 'spark')).toBe(cycles);
      // 空気は、1 回あたりも、1 秒あたりも、直噴より少ない
      expect(airOf(cooled).map((air, i) => air < airOf(direct)[i]! * 0.9)).toEqual([true, true]);
      expect(countOf('backfire-1', { supply: 'direct' }, cycles, 'injection')).toBe(cycles); // 毎回、閉じてから噴く

      expectWords(step(14), [`[${cycles} サイクル] を押す`, '吸気弁がまだ開いているうちに、熱い所に触れた混合気に火が付き', `[直前へ] の [バックファイア] を ${presses} 回続けて押してから [Step] を押すと、その 1 つを見られます。${f.degrees(lit)} で火が付き、${f.mass(returned)} のガスが戻ります`], [`press [${cycles} cycles]`, 'While the intake valve is still open, the mixture touching the hot spot ignites', `Press [Backfire] next to [Just before] ${NUMBERS[presses]} times, then [Step], to see this happen. The mixture ignites at ${f.degrees(lit)}, and ${f.mass(returned)} of gas goes back`]);
      expectWords(step(15), [`もう一度 [${cycles} サイクル] を押す`, '空気だけを吸い、吸気弁が閉じてから、シリンダーの中へ水素を噴きます', '点火を入れたままなら、吸気の間に火は付きません', '[後] は [起きていない] です'], [`press [${cycles} cycles] again`, 'draws in only air, and the hydrogen is injected into the cylinder after the intake valve has closed', 'nothing ignites during the intake as long as the spark is on', 'In the [After] column, it is [None]']);
      expectWords(step(16), [`もう一度 [${cycles} サイクル] を押す`, `熱い所が ${settingsOf('backfire-1').spot} ℃ から ${spot} ℃ に下がるので、吸気の間に火は付きません`, '[閉じたときの空気] は、[直噴] のときより少なくなります'], [`press [${cycles} cycles] again`, `goes down from ${settingsOf('backfire-1').spot} ℃ to ${spot} ℃, so the mixture no longer ignites during the intake`, 'the [Air at intake closing] is less than with [Direct injection]']);
    },

    '水素のことばと、画面の見かた、仮の値（8.8、GEN-04・05、2cB-10）': () => {
      const { composition, limit } = HYDROGEN_PORT;
      const air = composition!.air;
      expect([limit, HYDROGEN_PORT.share, HYDROGEN_DIRECT.share]).toEqual([1 / (1 + air), limit, 0]);
      const share = volumeShareOf(WORKING_GAS, HYDROGEN_PORT, { mass: 1, energy: 1, fuel: limit, hydrogen: { burned: 0 } });
      expect(HYDROGEN_PORT.burn.angle).toBeLessThan(GASOLINE.burn.angle); // ガソリンより速く燃える
      expectWords(word(3, 0), ['ガソリンより速く燃え', `体積で ${LEANEST * 100}% あれば、薄くても火が付きます`], ['burns faster than gasoline', `as little as ${LEANEST * 100}% hydrogen in the air by volume`]);
      expectWords(word(3, 1), [`重さで ${air} 倍の空気が要り、体積では ${f.percent(share, 1)} が水素になります`, 'いつもこの濃さです。本物は、もっと薄くして使うことが多くあります'], [`${air} times its mass in air, and it then takes up ${f.percent(share, 1)} of the volume`, 'always mixed at this strength. Real engines often use a leaner mixture']);
      expectWords(word(3, 2), ['水素が場所を取るので、そのぶん、入る空気が減ります'], ['It takes up space, so less air gets in']);
      expectWords(word(3, 3), ['吸気弁が閉じた瞬間に、一度に噴きます', '噴いた水素が点火で毎回燃えていれば、吸気の間に火も付きません', '点火を切ったときや、点火する前に逆転したときのように、燃えずに残ると、吸気弁が開いている間に火が付くことがあります'], ['all at once, at the moment the intake valve closes', 'nothing ignites during the intake as long as the spark burns the hydrogen every time', 'left unburned, for example because the spark is off or the crank reverses before the spark, it may ignite while the intake valve is open']);
      // 毎回燃えていれば、いちばん熱くしても付かない。点火を切ったときと、噴いた後の圧縮の途中で逆転したときは付く（2cA-04）
      expect(HYDROGEN.map((id) => countOf(id, { supply: 'direct', spot: BUILD_RANGES.spot.max }, 100, 'intake-ignition'))).toEqual([0, 0]);
      expect(countOf('backfire-1', { supply: 'direct', spark: false }, 20, 'intake-ignition')).toBeGreaterThan(0);
      const back = playerOf('hydrogen-idle-1', { supply: 'direct', spot: 900, from: 'kick', rpm: 100, throttle: 1 });
      const order: string[] = [];
      moveOn(back, ({ record }) => (order.push(...record.events.map(({ kind }) => kind)), order.includes('intake-ignition')));
      expect(order.filter((kind) => ['injection', 'spark', 'reversed', 'intake-ignition'].includes(kind))).toEqual(['injection', 'reversed', 'intake-ignition']);
      expect(back.record.state.controls).toMatchObject({ spark: true });
      // 点火を入れたまま、同じ向きに回り続けても、進角を変えて点火の角度を飛び越えると、噴いた水素が残って、次の吸気で付く（2cD-02）
      const skipped = playerOf('backfire-1', { supply: 'direct' });
      while (skipped.record.state.angle !== 330) skipped.step();
      skipped.control({ advance: 40 });
      const missed: string[] = [];
      moveOn(skipped, ({ record }) => (missed.push(...record.events.map(({ kind }) => kind)), missed.includes('intake-ignition')));
      expect(missed.filter((kind) => ['injection', 'spark', 'reversed', 'intake-ignition'].includes(kind))).toEqual(['intake-ignition']);
      // 1 サイクル目の、行程ごとのガスの仕事。圧縮する前に燃えても、少しは押す。膨張行程の力は、大きく減る（2cD-01）
      const worksOf = (changes: Partial<Settings>): readonly number[] => {
        const player = playerOf('backfire-1', changes);
        const works = [0, 0, 0, 0];
        for (let count = 0; count < CYCLE / NOTCH; count += 1) {
          const { state } = player.record;
          const result = advance(player.engine, state);
          if (result.type !== 'moved') throw new Error('進めない');
          works[Math.floor(state.angle / 180)]! += result.balance.gasWork;
          player.step();
        }
        return works;
      };
      const [burnt, usual] = [worksOf({}), worksOf({ spot: 400 })];
      expect([burnt[0]! > 0, usual[0]! < 0, burnt[0]! - usual[0]! < usual[2]! / 30, burnt[2]! < usual[2]! / 5]).toEqual([true, true, true, true]);
      expectWords(word(3, 4), ['吸気弁が開いている間に、吸った混合気に火が付き、ガスが吸気側へ戻ること', '圧縮する前に燃えると、クランクを押す力はわずかです。膨張行程で強く押すための混合気も、そのぶん減ります'], ['The mixture ignites while the intake valve is open, and gas goes back into the intake', 'Burning before compression pushes the crank only slightly. It also leaves less mixture for the strong push of the expansion stroke']);
      const { min, max } = BUILD_RANGES.spot;
      expectWords(word(3, 5), ['排気弁の 1 か所とし、動かしても温度は変わりません', `${min} ℃ から ${max} ℃ まで変えられます`, '100% に届くと火が付きます'], ['it is only on the exhaust valve, and running the engine does not change its temperature', `from ${min} ℃ to ${max} ℃`, 'at 100% the mixture ignites']);
      // 遅れは、圧力によらない。ばらつきの 2.4 倍は、付録 F.1
      expect([hydrogenDelay(873.15)(1e5, 300), hydrogenDelay(873.15)(1e5, 300) > hydrogenDelay(973.15)(1e5, 300)]).toEqual([hydrogenDelay(873.15)(3e5, 600), true]);
      expectWords((texts) => texts.words[3]!.note!, ['温度だけで決まる式', '2.4 倍ほどばらつきます'], ['It depends only on the temperature', 'by a factor of about 2.4']);
      expectWords((texts) => texts.start.experiments.note!, ['水素の燃える速さと、熱い所の温度も、仮の値です'], ['So are the burning speed of hydrogen and the temperature of the hot spot']);

      // 画面の見かた。計算していないことも書く（P24）
      expectWords((texts) => texts.screen[3]!.heading, [`水素の ${HYDROGEN.length} つの実験`], [`the ${NUMBERS[HYDROGEN.length]} hydrogen experiments`]);
      expectWords((texts) => texts.screen[3]!.note!, [`1 つの区間で ${f.mass(LEAST_BACKFIRE)} 以上のガスが戻ったときだけ`, '吸気管の中で燃え広がること、吸気弁が閉じた後の早すぎる着火、水素のノッキングは、計算していません', '本物では、[直噴] でも起きることがあります'], [`only when ${f.mass(LEAST_BACKFIRE)} of gas or more goes back in a single section`, 'Flames spreading through the intake pipe, ignition that comes too early after the intake valve closes, and hydrogen knock are not calculated', 'In a real engine, ignition that comes too early can happen with [Direct injection] too']);
      // 動かし方と、部品の役割
      expectWords(moving(1, 2), ['水素の実験には [バックファイア] もあり、ガスが戻らなかった、吸気中の着火も探します'], ['The hydrogen experiments also have [Backfire], which finds ignition during the intake even when no gas went back']);
      const quiet = moveOn(playerOf('hydrogen-idle-1', { spot: 600 }), ({ record }) => record.events.some(({ kind }) => kind === 'intake-ignition'));
      expect([quiet.hasBefore('backfire'), createComparer(quiet, { ...settingsOf('hydrogen-idle-1'), spot: 600 }).outcome.backfire!.kind]).toEqual([true, 'lit']);
      expectWords(part(0, 1), ['水素を直噴するときも、空気だけです'], ['The same goes for direct injection of hydrogen']);
      expectWords(part(0, 3), ['吸気管にあれば、水素は空気と一緒に入ります。シリンダーにあれば、吸気弁が閉じてから入ります'], ['In the intake pipe, it lets the hydrogen in together with the air. In the cylinder, it adds the hydrogen after the intake valve has closed']);
      expectWords(screenOf(1, 0), ['水素では、[水素のアイドル] と比べます'], ['and a hydrogen engine with [Hydrogen idle]']);
      expect(standardFor(settingsOf('backfire-1'))).toEqual(settingsOf('hydrogen-idle-1'));
    },

    'ベルトのずれの見どころ（DEF-15、PHY-17、STP-15、UI-19）': () => {
      const row: Pick = (texts) => texts.start.experiments.rows[ALL.indexOf(BELT)]!.join();
      const settings = settingsOf(BELT);
      expect([settings.slip, settings.from, settings.throttle, settings.load > 0]).toEqual([5, 'running', 1, true]);
      expect(playerOf(BELT).record.state.angle).toBe(540); // 排気行程の初め
      const { player, collision } = untilHit();
      expect([collision.valves, collision.isBackward, collision.stroke, collision.cycle, player.record.position < 15]).toEqual([['exhaust'], false, 'exhaust', 0, true]);
      const angle = f.fineDegrees(collision.angle);
      const [high, low] = [16, 8];
      const [few] = teethToHit(high);
      expect([teethToHit(high), teethToHit(low)]).toEqual([[few, few], [null, null]]);
      const rpm = `${settings.rpm.toLocaleString('en-US')} rpm`;
      expectWords(row, [`${settings.slip} コマ遅れてずれた`, `排気行程の初めを ${rpm} で通る`, `${collision.cycle + 1} サイクル目の ${angle} で、排気弁がピストンに当たります`, `[圧縮比] を ${high} にすると、${few} コマで当たります`, `${low} にすると、いちばん大きい ${MOST_SLIP} コマのずれでも当たりません`], [`slipped by ${settings.slip} teeth, so the valves run late`, `passes the start of the exhaust stroke at ${rpm}`, `at ${angle} in cycle ${collision.cycle + 1}, the exhaust valve hits the piston`, `[Compression ratio] to ${high} in [Rebuild], and ${few} teeth are enough`, `Set it to ${low}, and not even the largest slip of ${MOST_SLIP} teeth makes them hit`]);
    },

    'ベルトのずれの手順（HLP-06、UI-08・19）': () => {
      const [, cycles] = SKIPS;
      const { slip } = settingsOf(BELT);
      // 「次の行程」を 1 回押すと、当たる
      const player = playerOf(BELT);
      player.nextStroke();
      const hit = collisionOf(player.engine, player.record.state)!;
      const { exhaust, shapeAt } = player.engine.chambers[0];
      expect([hit.stroke, hit.valves, exhaust.close > hit.angle, shapeAt(hit.angle).volume < shapeAt(hit.angle - 1).volume]).toEqual(['exhaust', ['exhaust'], true, true]); // 上がってきたピストンに、まだ閉じていない弁が当たる
      const angle = f.fineDegrees(hit.angle);
      expectWords(step(17), ['[次の行程] を押す', `${slip} コマ遅れてずれています`, `排気行程の ${angle} で、まだ閉じていない排気弁に、上がってきたピストンが当たり`], ['press [Next stroke]', `they run ${slip} teeth late`, `At ${angle} in the exhaust stroke, the rising piston hits the exhaust valve, which has not closed yet`]);

      // ずれを戻すと、標準のずれ無しになり、当たらずに回り続ける
      expect(standardFor(settingsOf(BELT)).slip).toBe(0);
      const outcomes = [0, 1, 2, 3, 4].map((teeth) => beltAfter({ slip: teeth }, cycles));
      const clearances = outcomes.map(({ contact }) => (contact?.kind === 'apart' ? contact.clearance : NaN));
      expect(clearances.every((clearance, i) => clearance > 0 && !(clearance >= clearances[i - 1]!))).toBe(true); // ずれるほど狭い
      const written = clearances.map((clearance) => BOTH.map((language) => clearanceText({ clearance, isHit: false }, TEXTS[language])));
      expect(written.every(([ja, en]) => ja === en)).toBe(true);
      expect(outcomes.slice(0, 3).map(({ zero }) => zero)).toEqual([null, null, null]);
      expectWords(step(18), [`[${cycles} サイクル] を押す`, '[ずれなし] に戻り、弁は当たらずに、回り続けます', `いちばん狭いすき間の ${written[0]![0]}`], [`press [${cycles} cycles]`, 'back to [No slip]', `the smallest clearance, ${written[0]![0]}`]);

      // 1 コマずつ増やす。3 コマは、圧縮の途中で逆転する
      const [none, one, two] = outcomes.map(({ average }) => f.speed(average.rpm!));
      const { zero } = outcomes[3]!;
      expect(zero).toMatchObject({ kind: 'reversed', stroke: 'compression', isBackward: false });
      expect([outcomes[4]!.zero?.kind, playerOf(BELT, { slip: 4 }).engine.valveTrain!.contacts, playerOf(BELT, { slip: 5 }).engine.valveTrain!.contacts.length]).toEqual(['reversed', [], 1]);
      const cycle = zero!.cycle + 1;
      expectWords(step(19), [`もう一度 [${cycles} サイクル] を押す`, '[1 コマ遅れ]', '[2 コマ遅れ]、[3 コマ遅れ] と増やす', `1 コマでは ${none} が ${one} になるだけですが、2 コマでは ${two} に下がります`, `3 コマでは、${cycle} サイクル目の圧縮で押し返されて、逆転します`, `4 コマで ${written[4]![0]} まで狭くなり、${slip} コマで当たります`], [`press [${cycles} cycles] again`, '[1 tooth late]', '[2 teeth late] and [3 teeth late]', `1 tooth only takes the [Average speed] from ${none} to ${one}, but 2 teeth bring it down to ${two}`, `With 3 teeth, the crank is pushed back in the compression of cycle ${cycle} and reverses`, `${written[4]![0]} is left at 4 teeth, and at ${slip} teeth the valve hits`]);
    },

    'ベルトのずれのことばと、画面の見かた、仮の値（9.8、GEN-04・05）': () => {
      const { engine } = playerOf(BELT, { slip: 0 });
      const valveTrain = engine.valveTrain!;
      const lifts = Array.from({ length: CYCLE }, (_, angle) => 1000 * Math.max(valveTrain.liftAt('exhaust', angle), valveTrain.liftAt('intake', angle)));
      const most = Number(Math.max(...lifts).toFixed(6));
      expect([TOOTH, SLIPS.at(0), SLIPS.at(-1)]).toEqual([15, -MOST_SLIP, MOST_SLIP]);
      // 弁の 4 つの角度が、どれも同じだけ動く。点火の角度は動かない
      const [plain, late] = [playerOf(BELT, { slip: 0 }), playerOf(BELT, { slip: 3 })].map(({ engine: { chambers: [{ intake, exhaust }] } }) => [intake.open, intake.close, exhaust.open, exhaust.close]);
      expect(late!.map((angle, i) => angle - plain![i]!)).toEqual([3 * TOOTH, 3 * TOOTH, 3 * TOOTH, 3 * TOOTH]);
      expect([0, 3].map((slip) => firstOf(BELT, 'spark', { slip }).angle)).toEqual([350, 350]);
      expectWords(word(4, 0), ['弁の開く角度と閉じる角度が、どれも同じだけ遅れるか、早まります', '点火の角度は変わりません'], ['All the angles where the valves open and close become later, or earlier, by the same amount', 'the angle of the spark does not change']);
      expectWords(word(4, 1), ['歯 1 つぶんのずれ', `クランクの ${TOOTH}° とします`, `${MOST_SLIP} コマ早いほうから、${MOST_SLIP} コマ遅れるほうまで`], [`1 tooth is ${TOOTH}° of crank angle`, `from ${MOST_SLIP} teeth early to ${MOST_SLIP} teeth late`]);
      expectWords(word(4, 2), [`いちばん大きく開いたときに ${most} mm です`], [`it is ${most} mm when the valve is open the widest`]);
      const narrowestAt = (ratio: number): number => Math.min(...['exhaust', 'intake'].flatMap((valve) => playerOf(BELT, { slip: 0, ratio }).engine.valveTrain!.valleys[valve as 'exhaust' | 'intake'].map(({ clearance }) => clearance)));
      expect(narrowestAt(14)).toBeLessThan(narrowestAt(10));
      expectWords(word(4, 3), ['圧縮比が高いほど、上死点でピストンが天井に近づくので、狭くなります'], ['The higher the compression ratio, the closer the piston comes to the roof at top dead center, and the smaller the clearance']);
      expectWords(word(4, 4), ['本物では、弁が曲がることが多くあります', '当たらないようにしたエンジンもあります'], ['In a real engine, this often bends the valve', 'so that they cannot hit']);

      // 低い回転の全開では、2 コマ、3 コマと大きくなるほど落ちる。両方の向きとも
      expect(settingsOf(BELT).throttle).toBe(1);
      const rpmOf = (slip: number, changes: Partial<Settings> = {}, cycles = 100): number => {
        const { zero, average } = beltAfter({ slip, ...changes }, cycles);
        return zero === null ? average.rpm! : 0;
      };
      for (const side of [1, -1]) {
        const speeds = [1, 2, 3].map((teeth) => rpmOf(side * teeth));
        expect([side, speeds[0]! < rpmOf(0), speeds[1]! < speeds[0]! * 0.9, speeds[2]! < speeds[1]! * 0.9]).toEqual([side, true, true, true]);
      }
      // この実験の絞りと負荷だけを標準に戻すと、4 コマまで、弁が遅れるほど必ず上がる（同じ値が並んでも通さない）。「標準に戻す」のは、この 2 つ
      const { throttle, load } = STANDARD;
      expect([throttle, load]).toEqual([0.124, 0]);
      const isRising = (speeds: readonly number[]): boolean => speeds.every((speed, i) => speed > (speeds[i - 1] ?? 0));
      for (const cycles of [10, 100]) {
        const idling = [0, 1, 2, 3, 4].map((slip) => rpmOf(slip, { throttle, load }, cycles));
        expect([cycles, isRising(idling), idling]).toEqual([cycles, true, idling]);
      }
      // 一般の決まりとは書かない（2dD-03、2dS-02）: 負荷を残したまま、絞りだけを狭めると、止まる。圧縮比・進角・絞りも替えると、途中から下がる
      expect([0, 4].map((slip) => rpmOf(slip, { throttle }, 40))).toEqual([0, 0]);
      const others: readonly Partial<Settings>[] = [{ advance: 45, throttle: 0.3 }, { ratio: 4, throttle: 0.3 }];
      for (const changes of others) expect([changes, isRising([3, 4].map((slip) => rpmOf(slip, { throttle, load, rpm: STANDARD.rpm, ...changes }, 40)))]).toEqual([changes, false]);
      // 遅れると、圧縮の初めに、開いている吸気弁からガスが減る。早まると、排気弁の開くときの圧力が、大気圧より高い
      const pushed = moveOn(playerOf(BELT, { slip: 3 }), ({ record: { state: { cycle, angle } } }) => cycle === 1 && angle === 225);
      const { mass } = pushed.record.state.chambers[0];
      const { exhaust, intake } = pushed.engine.chambers[0];
      pushed.step();
      expect([pushed.record.state.angle < intake.close, exhaust.close - CYCLE < 225, pushed.record.state.chambers[0].mass < mass]).toEqual([true, true, true]);
      const opening = moveOn(playerOf(BELT, { slip: -3 }), ({ record: { state: { cycle, angle } } }) => cycle === 1 && angle === 450);
      expect([opening.engine.chambers[0].exhaust.open < 540, inspect(opening.engine, opening.record.state).pressure > 3 * AMBIENT.pressure]).toEqual([true, true]);
      expectWords(word(4, 5), ['低い回転で絞りを全開にしているときは、ずれが 2 コマ、3 コマと大きくなるほど、力が落ちます', '吸ったガスの一部が、圧縮の初めに、吸気側へ押し戻されます', 'ガスがまだピストンを押せるうちに、排気弁が開きます', '[ベルトのずれ] の実験で、[絞り] と [負荷] だけを標準に戻すと、4 コマ遅れまでは、弁が遅れるほど、かえって回転が上がります'], ['At a low speed with the throttle wide open, the engine loses more and more power as the slip grows to 2 or 3 teeth', 'some of the gas that was drawn in is pushed back into the intake at the start of compression', 'the exhaust valve opens while the gas could still push the piston', 'In the [Belt slip] experiment with only the [Throttle] and the [Load] set back to the standard, the opposite happens: up to 4 teeth, the later the valves, the higher the speed']);
      expectWords((texts) => texts.words[4]!.note!, ['1 コマの角度、弁の揚程、弁とピストンの形（閉じた弁は天井とそろい、ピストンは平ら）は、仮のものです', '本物のエンジンの点検や整備には使えません', `排気側から戻るガスは、燃料の無い、${f.temperature(AMBIENT.temperature)} のガスとします`, '弁がカムの動きから遅れること、弁の傾き、吸気管にたまる空気とその圧力、燃えたガスが多く残ったときの燃えにくさは、計算していません'], ['The angle of 1 tooth, the valve lift and the shapes (closed valves flush with the roof and a flat piston) are assumed', 'Do not use it to inspect or repair a real engine', `Gas that comes back from the exhaust side is assumed to hold no fuel and to be at ${f.temperature(AMBIENT.temperature)}`, 'Valves that lag behind the cam, the tilt of the valves, the air that collects in the intake pipe and its pressure, and how a lot of burnt gas slows the burning are not calculated']);
      expectWords((texts) => texts.start.experiments.note!, ['ベルトの 1 コマの角度、弁の揚程、弁とピストンの形も、仮のものです'], ['The angle of a belt tooth, the valve lift and the shapes of the valves and the piston are assumed as well']);

      // 画面の見かた。倍率は tests/ui/help.test.tsx で、画面と比べる
      expect([isNarrow(0.00299), isNarrow(0.003)]).toEqual([true, false]);
      expectWords(screenOf(4, 0), ['3 倍に拡大した図', '3 mm より狭くなると、幅の広い帯になります'], ['enlarged 3 times', 'a wide band when it is under 3 mm']);
      // 小さい波形と、大きくても低い波形に、上の端の印が無いことは tests/ui/belt.test.tsx で確かめた（2dD-05、2dS-03）
      expectWords(screenOf(4, 1), ['大きく見ると、当たった角度に、[衝突] の印が付きます'], ['When the waveform is large, a [Collision] mark appears at the angle where a valve hit']);
      expectWords((texts) => texts.screen[0]!.note!, ['波形が小さいときや、高さが足りないときは、上の端の印を省きます'], ['When the waveform is small or not tall enough, the marks along the top are left out']);
      expectWords(screenOf(4, 3), [`直近の ${CYCLE}° でいちばん狭かったすき間`], [`the smallest clearance in the last ${CYCLE}°`]);
      expectWords((texts) => texts.screen[4]!.note!, ['弁の動きと、すき間は、計算のとおりです', '弁がピストンにぶつかる力、弁の曲がり、その後の動きと、動いている途中でベルトがずれることは、計算していません'], ['The motion of the valves and the clearance follow the calculation', 'The force of the hit, the bending of the valve, what happens afterward, and a belt that slips while the engine is running are not calculated']);
      expectWords((texts) => texts.screen[0]!.note!, ['弁の動く大きさも、[ベルトのずれ] のほかの実験では、模式です'], ['so is how far the valves move, except in [Belt slip]']);

      // 動かし方。当たったら、どの操作をしても進めない
      const { player: stuck } = untilHit();
      const { latest } = stuck;
      stuck.control({ load: 0 });
      stuck.step();
      expect([stuck.latest, stuck.halt]).toEqual([latest + 1, 'collided']);
      expectWords((texts) => texts.moving[0]!.note!, ['弁がピストンに当たったところでも終わります', '操作を変えても、その先へは進めません'], ['it also ends where a valve hits the piston', 'cannot go past that point, even if you change a control']);
      expectWords(moving(1, 2), ['ベルトのずれの実験には [衝突] もあります'], ['The belt slip experiment also has [Collision]']);
      expect(ALL.filter((id) => playerOf(id).engine.valveTrain !== null)).toEqual([BELT]);
      // 部品の役割。カムは、弁を 1 サイクルに 1 回ずつ開く
      const turns = CYCLE / 360;
      expectWords(part(0, 5), [`クランクが ${turns} 回転する間に、1 回転します`], [`A cam turns once while the crank turns ${TIMES[turns]}`]);
      expectWords(part(0, 6), ['クランクの回転をカムに伝える'], ['passes the rotation of the crank on to the cams']);
    },

    '並びを比べる手順と、並びの違い（UI-08・15、DEF-10・11、2aR-07）': () => {
      const [cycles, many] = SKIPS;
      const [alone, four] = [resultOf('1', cycles), resultOf('4', cycles)];
      const times = Math.round(alone.swing! / four.swing!);
      expect([times, Math.abs(alone.swing! / four.swing! - times) < 0.3]).toEqual([3, true]);
      const count = LAYOUTS['4'].delays.length;
      // 揺れは、1 サイクルの間の、速さの差を、平均で割ったもの。目盛りの所の速さだけで求めても、ほぼ同じになる
      const player = playerOf('idle-1');
      player.skip(cycles);
      while (player.isBusy) player.advance(1, () => true);
      const speeds = Array.from({ length: CYCLE / NOTCH }, (_, back) => player.recordAt(player.record.position - back).state.omega);
      const range = Math.max(...speeds) - Math.min(...speeds);
      expect(Math.abs(range / ((alone.average.rpm! * Math.PI) / 30) / alone.swing! - 1)).toBeLessThan(0.05);
      expectWords(word(6, 3), ['1 サイクルの間の、いちばん速いときと遅いときの差を、平均で割ったもの'], ['the difference between the fastest and the slowest moment of a cycle, divided by the average speed']);
      expectWords(step(8), [`[${cycles} サイクル] を押す`, `1 気筒のまま、${cycles} サイクル先まで進みます`], [`press [${cycles} cycles]`, `goes ${cycles} cycles ahead, still with one cylinder`]);
      expectWords(step(9), ['[直列 4 気筒]', `もう一度 [${cycles} サイクル] を押す`, `${count} つの気筒に分けた`, `1 気筒の ${times} 分の 1 ほど`], [`press [${cycles} cycles] again`, `among ${NUMBERS[count]} cylinders`, 'is about one third of that with one cylinder', 'While one cylinder compresses its gas, another is expanding and adds energy']);

      // 動きは tests/ui/experiment.test.tsx の「動かさずに続けて組み替えたときは」で確かめる（2aD-04）
      expectWords((texts) => texts.screen.flatMap(({ rows }) => rows).find(([name]) => name === '[前と後]' || name === '[Before/after]')!.join(), ['動かさずに続けて組み替えたときは、最後に動かした結果が [前] に残ります'], ['If you rebuild again without moving the engine, the [Before] column keeps the results from the last time you moved it']);

      // 並びを替えられるのは、標準のアイドルと、多気筒の 3 つ。バランサー軸とキックは、1 気筒だけ
      expect(SHARED_IDS.filter(canDivide)).toEqual(['idle-1', ...MODELS.multi]);
      const several = 3; // 「2 気筒以上のとき」の節
      expectWords(moving(several, 3), [`多気筒の ${MODELS.multi.length} つの実験`, '2 番から後の気筒は、仮の状態から始める', '落ち着くまで何十サイクルも', `[${many} サイクル]`], [`the ${NUMBERS[MODELS.multi.length]} experiments with multiple cylinders`, 'The cylinders after the first start from assumed states', 'take dozens of cycles to settle', `press [${many} cycles]`]);
      // 10 サイクルでは、まだ落ち着いていない
      expect(rpmAfter('4', cycles) / rpmAfter('4', 2 * cycles)).toBeGreaterThan(1.05);
      expect(Object.entries(SINGLE_ONLY)).toEqual([['shaft', 0], ['from', 'running']]);
      for (const changes of [{ shaft: 0.5 }, { from: 'kick' }] as const) expect([buildEngine('idle-1', { ...STANDARD, ...changes }).ok, buildEngine('idle-1', { ...STANDARD, layout: '4', ...changes }).ok]).toEqual([true, false]);
      expectWords((texts) => texts.moving[several]!.note!, ['[バランサー軸] と、キックからの始め方は、1 気筒のときだけ'], ['The [Balancer shaft] and starting with a kick are for a single cylinder only']);
      expectWords(moving(several, 2), ['1 番の気筒の角度は、クランクの角度と同じ'], ['The angle of cylinder 1 is the same as the crank angle']);

      // 標準のアイドルでは、分けるほど下がる。全開では、そうならない（2aR-02）
      const layouts = ['1', '2-360', '4', '6'] as const;
      const idle = layouts.map((layout) => rpmAfter(layout, cycles));
      expect(idle).toEqual([...idle].sort((a, b) => b - a));
      expect(idle[0]! / idle[3]!).toBeGreaterThan(1.1);
      const open = layouts.map((layout) => rpmAfter(layout, cycles, { throttle: 1 }));
      expect(Math.min(...open) / open[0]!).toBeGreaterThan(0.98);
      const sums = layouts.map((layout) => playerOf('idle-1', { layout }).engine.chambers.reduce(([wall, valve], { shapeAt, intake }) => [wall! + shapeAt(180).wallArea, valve! + intake.area], [0, 0]));
      for (const part of [0, 1]) expect(sums.map((each) => each[part]!)).toEqual(sums.map((each) => each[part]!).sort((a, b) => a - b));
      expectWords(moving(several, 4), ['標準のアイドルでは、小さい気筒に分けるほど、回転数が下がります', '絞りを全開にすると、同じようには下がりません'], ['At the standard idle, the speed drops as the engine is divided into smaller cylinders', 'With the throttle fully open, the speed does not drop in the same way']);
    },

    'PV 線図の囲む広さと向き（1F-05）': () => {
      /** 180° ごとの、ガスの仕事と、右回りに囲む広さ（容積を右、圧力を上に描く） */
      const loop = (player: Player): { readonly works: readonly number[]; readonly clockwise: number } => {
        const works = [0, 0, 0, 0];
        let clockwise = 0;
        for (let count = 0; count < CYCLE / NOTCH; count += 1) {
          const { state } = player.record;
          const [from, result] = [inspect(player.engine, state), advance(player.engine, state)];
          if (result.type !== 'moved') throw new Error('進めない');
          player.step();
          const to = inspect(player.engine, player.record.state);
          works[Math.floor(state.angle / 180)]! += result.balance.gasWork;
          clockwise += ((from.pressure + to.pressure) / 2) * (to.volume - from.volume);
        }
        return { works, clockwise };
      };
      const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
      const cycleOf = (sample: SampleId, spark: boolean) => {
        const player = playerOf(sample, { spark });
        for (let count = 0; count < 4; count += 1) loop(player); // 落ち着かせる
        const { works: [intake, compression, expansion, exhaust], clockwise } = loop(player);
        return { power: compression! + expansion!, exchange: exhaust! + intake!, clockwise, whole: sum([intake!, compression!, expansion!, exhaust!]) };
      };
      const [lit, unlit] = [cycleOf('balancer-1', true), cycleOf('balancer-1', false)];
      // 囲む広さは、15° ごとの点から求めた近い値
      for (const { clockwise, whole } of [lit, unlit]) expect(Math.abs(clockwise / whole - 1)).toBeLessThan(0.1);
      expect([lit.whole > 0, unlit.whole < 0]).toEqual([true, true]);
      expect([lit.power > 0, lit.exchange < 0, unlit.exchange < 0]).toEqual([true, true, true]);
      expectWords(screen(4), ['1 サイクルでひと回り', '排気と吸気の線が囲むところは、逆に、ガスの入れ替えに使った仕事'], ['once per cycle', 'The area between the exhaust and intake lines is the opposite']);
      expectWords(word(5, 4), ['1 サイクル続けて', '右回りに囲めば、ガスがピストンにした仕事', '左回りに囲めば、ピストンがガスにした仕事で、そのぶんを差し引きます'], ['goes round clockwise, it is work the gas does on the piston', 'goes round counterclockwise, it is work the piston does on the gas, and it is subtracted']);
    },

    '摩擦と負荷は、ガスのトルクでなく、回転を妨げる（1F-08）': () => {
      const player = playerOf('light-flywheel-1');
      const kinds = new Set<string>();
      moveOn(player, ({ engine, record: { state } }) => {
        const { gas, resistance, net } = inspect(engine, state).torque;
        expect(net).toBeCloseTo(gas + resistance, 9);
        if (state.omega !== 0) {
          expect(Math.sign(resistance)).toBe(-Math.sign(state.omega));
          kinds.add(Math.sign(gas) === Math.sign(resistance) ? 'ガスと同じ向き' : 'ガスと逆の向き');
        }
        return false;
      });
      expect(kinds.size).toBe(2);
      expectWords(word(5, 1), ['回転を妨げる摩擦と負荷のトルクを足したもの'], ['plus the torques of friction and load, which work against the rotation']);
    },

    '速さ、まとめて進める数、履歴の件数、ことばの数': () => {
      expectWords(moving(0, 3), [SLOWNESSES.map((slowness) => `${slowness} 分の 1`).join('、')], ['1/10, 1/50 or 1/200']);
      expect(SLOWNESSES).toEqual([10, 50, 200]);
      const limit = DEFAULT_HISTORY_LIMIT.toLocaleString('en-US');
      expect(Math.abs(DEFAULT_HISTORY_LIMIT / (CYCLE / 15) / 2000 - 1)).toBeLessThan(0.05);
      expectWords((texts) => texts.moving[1]!.note!, [`${limit} 件`, '約 2,000 サイクル'], [`${limit} records`, 'about 2,000 cycles']);

      const { advance: early, ratio } = STANDARD;
      expectWords(word(1, 0), [`${early}° なら、${360 - early}°`], [`At ${early}°, it fires at ${360 - early}°`]);
      const { engine } = playerOf('idle-1');
      const [bottom, top] = [180, 360].map((angle) => inspect(engine, { ...playerOf('idle-1').record.state, angle }).volume);
      expect(bottom! / top!).toBeCloseTo(ratio, 9);
      expectWords(word(1, 3), [`${ratio} なら、ガスを ${ratio} 分の 1`], [`At ${ratio}, the gas is squeezed into one tenth`]);

      const [stroke, turns] = [180, CYCLE / 360];
      expect(playerAfterStroke()).toBe(stroke);
      expectWords(word(0, 0), [`半回転、${stroke}°`], [`half a turn, ${stroke}°`]);
      expectWords(word(0, 1), [`${CYCLE / stroke} つの行程`, `クランクの ${turns} 回転、${CYCLE}°`, '吸気の初めを 0°'], [`The crank turns ${TIMES[turns]}, ${CYCLE}°`, `the ${NUMBERS[CYCLE / stroke]} strokes`, 'from 0° at the start of intake']);
      expectWords(part(1, 2), ['ピストンが 1 往復すると、1 回転'], ['turns once for each trip of the piston down and up']);
      expectWords(screen(3), ['1 サイクルの一覧'], ['lists one cycle for each cylinder']);
      expectWords(screen(2), [`左の端の 0° から右の端の ${CYCLE}° までが 1 サイクル`, `直近の ${CYCLE}°、薄い線がその前の ${CYCLE}°`], [`one cycle, from 0° at the left end to ${CYCLE}° at the right end`, `the last ${CYCLE}°, and the faint line the ${CYCLE}° before that`]);
      expectWords(moving(0, 4), [...SKIPS.map((cycles) => `[${cycles} サイクル]`), '速さが 0 になったら'], [...SKIPS.map((cycles) => `[${cycles} cycles]`), 'If the speed reaches zero']);
    },
  };

  /** 済んだ確かめ。1 つだけ選んで動かしても、最後の確かめが成り立つようにする */
  const done = new Set<string>();
  const run = (name: string): void => {
    if (!done.has(name)) checks[name]!();
    done.add(name);
  };
  it.each(Object.keys(checks))('%s は、エンジンと決まりから求めた値と同じ', run);

  it('確かめていない数と、数の言葉が、文に残っていない（1F-09・1T-05）', () => {
    Object.keys(checks).forEach(run);
    /** 数えるだけのもの、数の言葉を使った言い回し、画面の名前。計算や決まりと関わらない。長すぎる URL のことは、share-multi.test.ts で確かめる */
    const USUAL = {
      ja: /速さが 0 になったところ|1 つずつ|2 つの弁の間|1 つ選びます|2 気筒以上|\[直列 \d 気筒\]|1 気筒のときと同じ大きさ|URL が長くなりすぎるときも、1 つ前の記録/g,
      en: /where the speed reached zero|between the two valves|Choose one figure|one by one|on a narrow one|One keeps the engine|all at once|One trip of the piston|One round of|the one just before|two or more cylinders|the selected one|The one for gasoline|\[Inline (?:twin|four|six)\]/g,
    };
    const NUMBER = {
      ja: /[0-9]|[一二]次/,
      en: /[0-9]|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|first|second|third|fourth|fifth|tenth|half|once|twice)\b/i,
    };
    for (const language of BOTH) {
      const left = stringsOf(HELP_TEXTS[language]).flatMap(([path, text]) => {
        const rest = told[language].reduce((now, [whole, each]) => (whole.includes(text) ? now.replaceAll(each, '') : now), text.replace(USUAL[language], ''));
        return NUMBER[language].test(rest) ? [`${path}: ${rest}`] : [];
      });
      expect(left).toEqual([]);
    }
  });
});

describe('README と LICENSE（REL-02、UI-07）', () => {
  const place = (name: string): string => fileURLToPath(new URL(`../${name}`, import.meta.url));
  const README: Readonly<Record<Language, string>> = { ja: 'README.ja.md', en: 'README.md' };
  const read = (language: Language): string => readFileSync(place(README[language]), 'utf8');
  const links = (text: string): readonly string[] => [...text.matchAll(/\]\(([^)]+)\)|<(https:[^>]+)>/g)].map(([, inline, bare]) => (inline ?? bare)!);
  /** 文の組み立て。見出しの深さ、箇条書き、表の行、写真が、同じ順に並ぶ */
  const shapeOf = (text: string): readonly string[] => text.split('\n').flatMap((line) => /^(?:#+|-|\||!)(?= |\[|-)/.exec(line)?.[0] ?? []);

  it('2 つの言語で、組み立てと、リンクの先がそろう', () => {
    expect(shapeOf(read('ja'))).toEqual(shapeOf(read('en')));
    expect(shapeOf(read('en')).length).toBeGreaterThan(25);
    const shared = (language: Language): readonly string[] => links(read(language)).filter((link) => !/^README|^docs\/images\//.test(link));
    expect(shared('ja')).toEqual(shared('en'));
    expect(shared('en')).toContain('https://rex0220.github.io/engine-lens/');
    expect(BOTH.map((language) => links(read(language)).filter((link) => link.startsWith('README')))).toEqual([['README.md'], ['README.ja.md']]);
  });

  it('リポジトリの中へのリンクと、その言語の写真 7 枚が、実際にある', () => {
    for (const language of BOTH) {
      const inside = links(read(language)).filter((link) => !link.startsWith('https:'));
      expect(inside.filter((link) => !existsSync(place(link)))).toEqual([]);
      expect(inside.filter((link) => link.startsWith('docs/images/'))).toEqual(['idle', 'reversed', 'four', 'knock', 'diesel', 'backfire', 'collision'].map((name) => `docs/images/${name}-${language}.png`));
    }
  });

  it('実験と、画面の名前は、画面の文字と同じ。使わない言葉が無い', () => {
    for (const language of BOTH) {
      const text = read(language).replaceAll('src/samples/', '');
      const rows = text.split('\n').filter((line) => /^\| (?!実験 |Experiment )/.test(line));
      expect(rows.map((line) => line.split(' | ')[0]!.slice(2))).toEqual(ALL.map((id) => TEXTS[language].samples[id]));
      const names = [...text.matchAll(language === 'ja' ? /「([^」]+)」|`([A-Z][^`]*)`/g : /`([A-Z][^`]*)`/g)].map(([, first, second]) => (first ?? second)!);
      expect(names.length).toBeGreaterThan(6);
      expect(names.filter((name) => !NAMES[language].has(name))).toEqual([]);
      expect(text).not.toMatch(/モデル|見本|\bmodels?\b|\bsamples?\b/i);
    }
  });

  it('実験の表の数と結末は、エンジンから求めた値と同じ（1T-05）', () => {
    const tableOf = (language: Language): readonly string[] => read(language).split('\n').filter((line) => /^## .*(?:実験|experiments)|^\| (?!---)/.test(line));
    const nth = compressionOf(playerOf('light-flywheel-1'));
    expect([nth, compressionOf(playerOf('kick-start-1', { rpm: 500 }))]).toEqual([1, 1]);
    expect(settingsOf('light-flywheel-1').inertia * 10).toBeCloseTo(STANDARD.inertia, 9);
    expect(untilTurned(playerOf('light-flywheel-1')).fired).toBe(false);
    const { first, second } = shakeOrders(playerOf('balancer-1').engine, settingsOf('balancer-1').rpm).balanced;
    expect([Math.round(first.vertical), Math.round(first.horizontal), second.vertical > 100]).toEqual([0, 0, true]);
    const others = CYCLE / 180 - 1;
    const count = NUMBERS[ALL.length]!;
    // 自然着火の 3 つ。止まることと、起きないことは、上の「自然着火の 3 つの実験の見どころ」で確かめた
    const [knock, injected, lit] = [firstOf('knock-1', 'knock'), firstOf('diesel-idle-1', 'injection'), firstOf('diesel-idle-1', 'ignition')];
    const [at, left, best] = [f.degrees(knock.angle), f.percent(knock.left!, 1), BUILD_RANGES.octane.max];
    const [start, apart] = [f.degrees(injected.angle), f.degrees(lit.angle - injected.angle)];
    const [high, low, usual] = [settingsOf('knock-1').ratio, settingsOf('diesel-cold-1').ratio, settingsOf('diesel-idle-1').ratio];
    // 水素の 2 つ。直噴に替えると起きないことは、上の「水素の 2 つの実験の見どころ」で確かめた
    const [less, more] = (['port', 'direct'] as const).map((supply) => f.mass(firstCharge('hydrogen-idle-1', { supply }).air));
    const [flame, hot] = [f.degrees(firstLit('backfire-1').angle), settingsOf('backfire-1').spot];
    // ベルトのずれ。ずれ無しで回り続けることは、上の「ベルトのずれの手順」で確かめた
    const { slip } = settingsOf(BELT);
    const [hit, lowest] = [f.fineDegrees(untilHit().collision.angle), 8];
    expect(teethToHit(lowest)).toEqual([null, null]);
    // 多気筒の 3 つは、案内と同じことを書く。中身は、上の「多気筒の 3 つの実験の見どころ」で確かめた
    const [together, overlap] = [intervalOf('2-360'), intervalOf('6')];
    const words: Readonly<Record<Language, readonly string[]>> = {
      ja: [`## ${ALL.length} の実験`, `膨張行程だけ。残りの ${others} つの行程`, '慣性が 10 分の 1 だと、点火の前に、圧縮の途中で押し返される', `${nth} 回目の圧縮を越えられるか`, '一次の揺れが消え、二次の揺れが残る', `2 つのピストンが一緒に上下し、${together}° ずつ、交互に燃える。一次の揺れが残る`, '選んだ気筒が圧縮している間に、ほかの気筒が膨張して、勢いを足す', `膨張行程が ${overlap}° ごとに始まり、重なる。一次の揺れも、二次の揺れも、気筒どうしで打ち消し合う`,
        `圧縮比 ${high} で全開にすると、${at} で、炎がまだ届いていない ${left} に自然に火が付き、圧力が跳ね上がる。オクタン価 ${best} では起きない`, `${start} で軽油を噴く。火花が無くても、${apart} 先で火が付く`, `圧縮比 ${low} では、空気が十分に熱くならず、軽油に火が付かないまま止まる。${usual} にすると付く`,
        `1 サイクル目の空気は ${less} で、直噴に替えると ${more} に増える`, `吸気弁が開いている ${flame} で、${hot} ℃ の熱い所に触れた混合気に火が付き、ガスが吸気側へ戻る。点火を入れたままなら、直噴に替えると起きない`,
        `弁を動かすベルトが ${slip} コマ遅れると、始めてすぐの ${hit} で、まだ開いている排気弁に、ピストンが当たる。ずれ無しにすると、当たらずに回り続ける。圧縮比 ${lowest} なら、${MOST_SLIP} コマずれても当たらない`],
      en: [`## ${count[0]!.toUpperCase()}${count.slice(1)} experiments`, `only in the expansion stroke. The other ${NUMBERS[others]} run`, 'one tenth of the flywheel inertia, the crank is pushed back during compression, before the spark', `get over the ${ORDINALS[nth]} compression?`, 'cancels the first-order shaking. The second order remains', `The two pistons move up and down together and fire in turn, ${together}° apart. Some first-order shaking remains`, 'While the selected cylinder compresses its gas, another cylinder is expanding and adds energy', `An expansion stroke starts every ${overlap}°, so they overlap. The cylinders cancel each other’s shaking, both first and second order`,
        `At a compression ratio of ${high} with the throttle fully open, the ${left} that the flame has not reached ignites by itself at ${at}, and the pressure jumps. With an octane number of ${best}, it does not happen`, `Fuel is injected at ${start} into air made hot by compression. It ignites ${apart} later without a spark`, `compression ratio of ${low}, the air does not get hot enough, and the engine stops without the fuel ever igniting. At ${usual}, it ignites`,
        `In cycle 1, ${less} of air gets in. With direct injection, it goes up to ${more}`, `At ${flame}, with the intake valve open, the mixture touching the ${hot} ℃ hot spot ignites, and gas goes back into the intake. With direct injection, it does not happen as long as the spark is on`,
        `With the belt that drives the valves ${slip} teeth late, the piston hits the exhaust valve, which is still open, at ${hit}, right after the start. With no slip, they do not hit, and the engine keeps running. At a compression ratio of ${lowest}, not even ${MOST_SLIP} teeth make them hit`],
    };
    for (const language of BOTH) for (const [index, word] of words[language].entries()) expect(tableOf(language).filter((line) => line.includes(word)), `${language} ${index}`).toHaveLength(1);
  });

  it('「本物と違うところ」に、自然着火の仮の値と、省いたことがある（HLP-06、GEN-04・05、2bB-06）', () => {
    const { heat, limit } = DIESEL_OIL;
    const [air, spare, share, energy] = [14.5, 1.4, 0.8, 42.5];
    expect(1 / limit).toBeCloseTo(air * spare, 12);
    expect(heat / 1e6).toBeCloseTo(energy * share, 12);
    const [warm, cold] = [settingsOf('diesel-idle-1').wall!, settingsOf('diesel-cold-1').wall!];
    const section = (language: Language, title: string): string => read(language).split(`## ${title}\n`)[1]!.split('\n## ')[0]!;
    const words: Readonly<Record<Language, readonly string[]>> = {
      ja: [
        'ガソリンは Douaud と Eyzat、軽油は Wolfer の式', `ガソリンの式には ${SCALE} を掛けていて、これは、ノッキングの起きやすさを合わせるための**仮の値**`,
        `ノッキングした分は、${RAPID_BURN * 1000} ミリ秒で燃え切る`, '圧力の波、音、傷みは計算しません。本物では、ノッキングが続くと、エンジンを傷めるおそれがあります',
        '軽油は、一瞬で噴き終わり、どこにも同じように混ざる', '噴く時間、霧の細かさ、混ざり方は計算しません', '噴いた軽油の重さはガスの重さに足さず、気化で奪う熱も計算しません',
        `重さで ${air} 倍の空気が要る`, `噴く量を 100% にしても、空気はその ${spare} 倍`, `1 kg あたり ${energy} MJ で、ガスに渡るのは、その ${share} とします。どれも**仮の値**です`,
        `温まったエンジンで ${warm} ℃、冷えた始動で ${cold} ℃ と決めていて、動かしても変わりません。これも**仮の値**です`, '回転を保つ調速機はありません', 'どこから火が付くかは計算していません', 'どこでも同じ圧力と温度とみなします',
        'ディーゼルと水素とノッキングとベルトのずれは、1 気筒だけです。「ノッキング」のほかのガソリンの実験では、ノッキングを計算していません',
      ],
      en: [
        'by Douaud and Eyzat for gasoline and by Wolfer for diesel fuel', `The gasoline formula is multiplied by ${SCALE}. That is a **placeholder** that sets how easily the engine knocks`,
        `assumed to burn up in ${RAPID_BURN * 1000} milliseconds`, 'The pressure waves, the sound and the damage are not calculated. In a real engine, continued knock can cause damage',
        'injected in an instant and to mix evenly with the air', 'How long the injection takes, how fine the mist is and how it mixes are not calculated', 'The mass of the injected fuel is not added to the gas, and the heat the fuel takes to evaporate is not calculated',
        `to take ${air} times its mass in air`, `Even at a fuel amount of 100%, there is ${spare} times that much air`, `${energy} MJ of heat per kilogram, and ${share} of it is assumed to reach the gas. All of these are **placeholders**`,
        `at ${warm} ℃ when the engine is warm and at ${cold} ℃ in the cold start, and running the engine does not change them. These are **placeholders** too`, 'There is no governor', 'where ignition starts is not calculated', 'the same pressure and temperature everywhere',
        'The diesel engines, the hydrogen engines and the knocking and belt slip experiments have a single cylinder only. Of the gasoline experiments, only `Knocking` calculates knock',
      ],
    };
    for (const [language, title] of [['ja', '本物と違うところ'], ['en', 'What is real and what is not']] as const) for (const word of words[language]) expect(section(language, title)).toContain(word);
  });

  it('「本物と違うところ」に、水素の仮の値と、省いたこと、濃さを決めた理由がある（HLP-06、GEN-04・05、2cB-10）', () => {
    const { heat, burn, composition } = HYDROGEN_PORT;
    const [energy, share] = [120, 0.8];
    expect(heat / 1e6).toBeCloseTo(energy * share, 12);
    expect([burn.rpm, burn.power, burn.minRpm]).toEqual([GASOLINE.burn.rpm, GASOLINE.burn.power, GASOLINE.burn.minRpm]);
    const words: Readonly<Record<Language, readonly string[]>> = {
      ja: [
        `体積の ${LEANEST * 100}% 以上あるときに、熱い所に触れ続けると火が付く`, 'Schultz と Shepherd の報告にある衝撃波管の実験の 105 点に当てはめた式', '2.4 倍ほどばらつきます', '熱い所は排気弁の 1 か所で、その温度は**仮の値**です。動かしても変わりません',
        `${burn.rpm.toLocaleString('en-US')} rpm でクランクの ${burn.angle}° ぶん（ガソリンは ${GASOLINE.burn.angle}°）`, `1 kg あたり ${energy} MJ で、ガスに渡るのは、その ${share} とします。燃える時間と ${share} は、**仮の値**です`,
        `理論混合気に決めていて、空気は重さで ${composition!.air} 倍です。本物は、もっと薄くして使うことが多くあります。薄くすると燃える速さも変わり、仮の値が増えるので、変えられないようにしました`, '吸気弁が閉じた瞬間に、水素を一度に噴く',
        '吸気管の中で燃え広がること、吸気弁が閉じた後の早すぎる着火、水素のノッキング、燃えるたびに熱い所がさらに熱くなること、絞ったときに吸気管の圧力が下がることを、計算していません。早すぎる着火は、本物では、直噴でも起きることがあります',
      ],
      en: [
        `when it makes up ${LEANEST * 100}% or more of the volume and stays in contact with the hot spot`, 'a formula fitted to 105 shock tube measurements in a report by Schultz and Shepherd', 'by a factor of about 2.4', 'The hot spot is only on the exhaust valve. Its temperature is a **placeholder**, and running the engine does not change it',
        `within ${burn.angle}° of crank angle at ${burn.rpm.toLocaleString('en-US')} rpm (${GASOLINE.burn.angle}° for gasoline)`, `${energy} MJ of heat per kilogram, and ${share} of it is assumed to reach the gas. The burning time and the ${share} are **placeholders**`,
        `just enough air to burn it, ${composition!.air} times its mass, with none to spare. Real engines often use a leaner mixture. A leaner mixture also burns at a different speed, which would need more placeholders, so you cannot change it here`, 'injected at once, at the moment the intake valve closes',
        'do not calculate flames spreading through the intake pipe, ignition that comes too early after the intake valve closes, hydrogen knock, the hot spot getting hotter each time the mixture burns, or the low pressure in the intake pipe when the throttle is partly closed. In a real engine, ignition that comes too early can happen with direct injection too',
      ],
    };
    for (const [language, title] of [['ja', '本物と違うところ'], ['en', 'What is real and what is not']] as const) {
      const section = read(language).split(`## ${title}\n`)[1]!.split('\n## ')[0]!;
      for (const word of words[language]) expect(section).toContain(word);
    }
  });

  it('「本物と違うところ」に、弁とピストンの仮の値と、省いたこと、点検や整備に使えないことがある（HLP-06、GEN-04・05、9.8）', () => {
    const { engine } = playerOf(BELT);
    const { liftAt } = engine.valveTrain!;
    const lift = Number((1000 * Math.max(...Array.from({ length: CYCLE }, (_, angle) => liftAt('exhaust', angle)))).toFixed(6));
    const kelvin = AMBIENT.temperature; // 弁の外のガスの温度。流れの計算がこの値を使うことは、physics.test.ts で確かめた（2dD-01）
    const idle = settingsOf('idle-1'); // 絞りと負荷の標準。回転が必ず上がることは、上の「ベルトのずれのことば」で確かめた（2dS-02）
    // 負荷をかけず、絞りを少しだけ開いたときは、4 コマ遅れまで回転が上がることは、上の「ベルトのずれのことば」で確かめた
    const words: Readonly<Record<Language, readonly string[]>> = {
      ja: [
        `ベルトの 1 コマをクランクの ${TOOTH}° とし、弁は、いちばん大きく開いたときに ${lift} mm 下がるものとします。閉じた弁は燃焼室の天井とそろい、ピストンの上の面は平らとします。どれも**仮の値**と仮の形です`,
        '当たらないようにしたエンジンもあります。この教材では、当たるかどうかは、ずれと圧縮比だけで決まります', 'この仮の形での答えなので、本物のエンジンの点検や整備には使えません',
        '弁がピストンにぶつかる力、弁の曲がり、その後の動き、動いている途中でベルトがずれること、回転が速いときに弁がカムの動きから遅れること、弁の傾きを、計算していません',
        `排気側から戻るガスは、燃料の無い、${f.temperature(kelvin)}（${kelvin} K）のガスとします。燃えたガスが多く残っても、同じ速さで燃えるものとし、吸気管にたまる空気とその圧力も計算しません`, `「ベルトのずれ」の実験で、絞りを ${f.percent(idle.throttle!, 1)}、負荷を ${idle.load} にすると、4 コマ遅れまでは、弁が遅れるほど、かえって回転が上がります。このように決めているので、本物より、よく回っているおそれがあります`,
        '弁の動く大きさも、「ベルトのずれ」のほかの実験では、模式です', '「ベルトのずれ」のほかの実験では、弁とピストンのすき間を計算していません',
      ],
      en: [
        `1 tooth of the belt is assumed to be ${TOOTH}° of crank angle, and a valve moves down by ${lift} mm when it is open the widest. Closed valves are flush with the roof of the combustion chamber, and the top of the piston is flat. These values and shapes are all **placeholders**`,
        'so that the valves cannot hit. Here, only the slip and the compression ratio decide whether they do', 'the answer for these assumed shapes only, so do not use it to inspect or repair a real engine',
        'The force of the hit, the bending of the valve, what happens afterward, a belt that slips while the engine is running, valves that lag behind the cam at high speed, and the tilt of the valves are not calculated',
        `assumed to hold no fuel and to be at ${f.temperature(kelvin)} (${kelvin} K). The mixture is assumed to burn at the same speed even when a lot of burnt gas remains, and the air that collects in the intake pipe and its pressure are not calculated`, `In the \`Belt slip\` experiment with the throttle at ${f.percent(idle.throttle!, 1)} and the load at ${idle.load}, the later the valves, the higher the speed, up to 4 teeth. Because of these assumptions, the engine may run better there than a real one would`,
        'so is how far the valves move, except in the belt slip experiment', 'Only `Belt slip` calculates the clearance between the valves and the piston',
      ],
    };
    for (const [language, title] of [['ja', '本物と違うところ'], ['en', 'What is real and what is not']] as const) {
      const section = read(language).split(`## ${title}\n`)[1]!.split('\n## ')[0]!;
      for (const word of words[language]) expect(section).toContain(word);
    }
  });

  it('書いた数は、決まりと同じ', () => {
    const limit = DEFAULT_HISTORY_LIMIT.toLocaleString('en-US');
    for (const word of ['次の 15° の目盛り', '行程の初めと終わりを比べると', 'コピーしたときに 1 つ前の記録があれば、それも入るので、`Step Back` で 1 つ戻れます', `${FIGURES.length} つの図`, `${limit} 件`, `${SLOWNESSES[0]} 分の 1 から ${SLOWNESSES.at(-1)} 分の 1`]) expect(read('ja')).toContain(word);
    for (const word of ['the next 15° mark', 'From the start to the end of a stroke', 'If there is an earlier record when you copy it, the link includes the one just before, so you can press `Step Back` once', `${NUMBERS[FIGURES.length]} figures`, `last ${limit} records`, `1/${SLOWNESSES[0]} to 1/${SLOWNESSES.at(-1)}`]) expect(read('en')).toContain(word);
    // 選べる気筒の数。URL が長くなりすぎるときのことは、share-multi.test.ts で確かめる
    const counts = [...new Set(PISTON_LAYOUTS.map((layout) => LAYOUTS[layout].delays.length))];
    expect(read('ja')).toContain(`${counts.join('・')} 気筒（直列）に分けたエンジン`);
    expect(read('ja')).toContain(`1 気筒と、直列の ${counts.slice(1).join('・')} 気筒から選びます`);
    expect(counts.slice(1).map((count) => NUMBERS[count])).toEqual(['two', 'four', 'six']);
    for (const word of ['as one cylinder or as an inline two, four or six', 'with one cylinder or an inline two, four or six']) expect(read('en')).toContain(word);
    const { engines, license } = JSON.parse(readFileSync(place('package.json'), 'utf8')) as { engines: { node: string }; license: string };
    expect([engines.node, license]).toEqual(['^22.12.0 || ^24.0.0 || >=26.0.0', 'MIT']);
    expect(read('ja')).toContain('Node.js 22.12 以上（23 と 25 を除く）');
    expect(read('en')).toContain('Node.js 22.12 or later (except 23 and 25)');
    expect(readFileSync(place('LICENSE'), 'utf8')).toMatch(/^MIT License\n\nCopyright \(c\) 2026 rex0220\n/);
  });
});
