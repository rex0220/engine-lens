import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { advance, CYCLE, cylinderAngle, DEFAULT_HISTORY_LIMIT, inspect, shakeOrders, trace } from '../src/engine';
import { NOTCH } from '../src/engine/section';
import { MODELS, SAMPLE_IDS, type SampleId } from '../src/samples';
import { buildEngine, canDivide, sampleEngine, type Settings, settingsOf, SINGLE_ONLY, STANDARD } from '../src/share/experiment';
import { LAYOUT_IDS, type LayoutId, LAYOUTS } from '../src/share/layout';
import { FIGURES, FIRST_LOOK } from '../src/share/look';
import { LANGUAGES, type Language, TEXTS } from '../src/text';
import { HELP_TABS, HELP_TEXTS, helpParts, type HelpSection, README_URLS } from '../src/text/help';
import { createComparer, type Outcome } from '../src/ui/model/compare';
import { type Opened, openText, textOf } from '../src/ui/model/opened';
import { createPlayer, type Player, SKIPS, SLOWNESSES } from '../src/ui/model/player';
import { SHARED_IDS, SHARED_SINGLES } from './helpers';

// 使い方の案内の文と決まり（HLP-02・05）と、README・LICENSE（REL-02）。docs/architecture.md 5.13。ダイアログは tests/ui/help.test.tsx。

const BOTH = Object.keys(LANGUAGES) as Language[];

/** 文字だけを、鍵の道と組にして並べる。まとめて進めるサイクルの数は、画面に出るものを渡す */
function stringsOf(value: unknown, path = ''): (readonly [path: string, text: string])[] {
  if (typeof value === 'string') return [[path, value]];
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
const screen = (row: number): Pick => (texts) => texts.screen[0]!.rows[row]!.join();
const part = (section: number, row: number): Pick => (texts) => texts.parts[section]!.rows[row]!.join();
const word = (section: number, row: number): Pick => (texts) => texts.words[section]!.rows[row]!.join();
/** 英語の、数の言葉 */
const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
const TIMES = ['never', 'once', 'twice'];
const ORDINALS = ['zeroth', 'first', 'second', 'third'];
/** まとめて進めた後の、「前と後」に出る値 */
const results = new Map<string, Outcome>();
function resultOf(layout: LayoutId, cycles: number, changes: Partial<Settings> = {}): Outcome {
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
const rpmAfter = (layout: LayoutId, cycles: number, changes: Partial<Settings> = {}): number => resultOf(layout, cycles, changes).average.rpm!;
/** 膨張行程が回ってくる順の、気筒の番号 */
const firingOrder = (layout: LayoutId): readonly number[] => LAYOUTS[layout].delays.map((delay, i) => [delay, i + 1] as const).sort(([a], [b]) => a - b).map(([, number]) => number);
/** 膨張行程が始まる間隔。どれも同じでなければ、落とす */
function intervalOf(layout: LayoutId): number {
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

describe('案内の中身（HLP-02）', () => {
  it('タブは 5 つ。すべての実験の見どころが、選ぶ欄と同じ順にある', () => {
    expect(HELP_TABS).toHaveLength(5);
    for (const language of BOTH) {
      const { rows } = HELP_TEXTS[language].start.experiments;
      expect(rows.map(([name]) => name)).toEqual([...SHARED_SINGLES, ...MODELS.multi].map((id) => `[${TEXTS[language].samples[id]}]`));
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
      const controls = [t.cylinder.title, c.run, c.pause, c.step, c.stepBack, c.nextStroke, ...SKIPS.map(c.skip), c.reset, c.speed, c.before, c.history, c.throttle, c.load, c.advance, c.spark, t.changes.restore, t.changes.restart, t.share.copy];
      expect(controls.map((name) => name.replace(/^[▶⏸■◀] | ▶$/g, '')).filter((name) => !told(HELP_TEXTS[language].moving).has(name))).toEqual([]);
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
      const settings = Object.fromEntries(SHARED_SINGLES.map((id) => [id, settingsOf(id)])) as Record<SampleId, Settings>;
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
      expectWords(word(3, 0), ['一次の揺れ', '1 回転に 1 回起きる', `どちらも ${percent} にすると消えます`], ['First order', 'once per turn', `are both at ${percent}`]);
      expectWords(word(3, 1), ['二次の揺れ', '1 回転に 2 回起きる'], ['Second order', 'twice per turn']);
    },

    '多気筒の 3 つの実験の見どころ（DEF-09・10、PHY-10）': () => {
      const row = (index: number): Pick => (texts) => texts.start.experiments.rows[index]!.join();
      expectWords((texts) => texts.start.experiments.heading, [`${SHARED_IDS.length} つの実験`], [`${NUMBERS[SHARED_IDS.length]} experiments`]);
      expect(playerOf('idle-1').engine.chambers).toHaveLength(1);
      expectWords(row(0), ['1 気筒のエンジン'], ['A single-cylinder engine']);
      expect(MODELS.multi.map((id) => settingsOf(id))).toEqual((['2-360', '4', '6'] as const).map((layout) => ({ ...STANDARD, layout })));
      const [twin, four, six] = MODELS.multi.map((id) => playerOf(id)) as [Player, Player, Player];
      const counts = [twin, four, six].map(({ engine }) => engine.chambers.length);
      expect(counts).toEqual([2, 4, 6]);
      // 排気量は、どれも同じ
      const displacement = ({ engine }: Player): number => engine.chambers.reduce((sum, { shapeAt }) => sum + shapeAt(180).volume - shapeAt(0).volume, 0);
      for (const player of [twin, four, six]) expect(displacement(player) / displacement(playerOf('idle-1'))).toBeCloseTo(1, 12);

      // 2 気筒: ピストンが一緒に動く。一次の揺れが残り、180° にすると、消えて偶力が出る
      const [one, two] = twin.engine.chambers;
      for (let angle = 0; angle < CYCLE; angle += NOTCH) expect(two!.shapeAt(cylinderAngle(angle, two!.delay)).volume).toBeCloseTo(one.shapeAt(angle).volume, 15);
      const ordersOf = ({ engine }: Player, rpm = STANDARD.rpm) => {
        const { first, second } = shakeOrders(engine, rpm).balanced;
        return { first: Math.hypot(first.vertical, first.horizontal), second: Math.hypot(second.vertical, second.horizontal), couple: Math.hypot(first.couple.vertical, first.couple.horizontal) };
      };
      const half = playerOf('twin-1', { layout: '2-180' });
      expect(ordersOf(twin).first).toBeGreaterThan(10);
      expect([ordersOf(twin).couple, ordersOf(half).first].map((value) => value < 1e-9)).toEqual([true, true]);
      expect(ordersOf(half).couple).toBeGreaterThan(1);
      expectWords(row(5), [`${counts[0]} つの小さい気筒`, `${counts[0]} つのピストンは一緒に上下し、${intervalOf('2-360')}° ずつ、交互に燃えます`, '一次の揺れが残ります', '[直列 2 気筒（180°）] にすると、一次の揺れは消えて、代わりに [一次の偶力] が出ます'], [`${NUMBERS[counts[0]!]} small cylinders`, `The ${NUMBERS[counts[0]!]} pistons move up and down together`, `fire in turn, ${intervalOf('2-360')}° apart`, 'some first-order shaking remains', '[Inline twin (180°)], and the first-order shaking is gone, but a [First-order couple] appears instead']);

      // 4 気筒: 選んだ気筒の圧縮行程の間、ほかの気筒は、合わせて勢いを足す
      for (let count = 0; count < 5 * (CYCLE / NOTCH); count += 1) four.step();
      four.engine.chambers.forEach(({ delay }, cylinder) => {
        let others = 0;
        let own = 0;
        for (let count = 0; count < CYCLE / NOTCH; count += 1) {
          const { state } = four.record;
          const result = advance(four.engine, state);
          if (result.type !== 'moved') throw new Error('進めない');
          const at = cylinderAngle(state.angle, delay);
          if (at >= 180 && at < 360) {
            const mine = result.balance.chambers[cylinder]!.gasWork;
            own += mine;
            others += result.balance.gasWork - mine;
          }
          four.step();
        }
        expect([cylinder, own < 0, others > 0]).toEqual([cylinder, true, true]);
      });
      expectWords(row(6), [`${counts[1]} つの気筒`, `${intervalOf('4')}° ごとに、どれかの気筒が膨張行程に入ります`, '選んだ気筒が圧縮している間に、ほかの気筒が膨張して、勢いを足します'], [`${NUMBERS[counts[1]!]} cylinders`, `Every ${intervalOf('4')}°, one of them starts its expansion stroke`, 'while the selected cylinder compresses its gas, another cylinder is expanding and adds energy']);

      // 6 気筒: 膨張行程が重なる。一次も二次も、残らない
      expect(intervalOf('6')).toBeLessThan(180);
      const gone = ordersOf(six, 3000);
      expect([gone.first, gone.second, gone.couple].map((value) => value < 1e-6)).toEqual([true, true, true]);
      expect(ordersOf(four, 3000).second).toBeGreaterThan(100);
      expectWords(row(7), [`${counts[2]} つの気筒`, `${intervalOf('6')}° ごとなので、前の気筒の膨張が終わる前に`, '一次の揺れも、二次の揺れも、気筒どうしで打ち消し合っている'], [`${NUMBERS[counts[2]!]} cylinders`, `every ${intervalOf('6')}°, so the next cylinder starts to expand before the one before it has finished`, 'both first and second order']);
      expectWords(word(3, 0), ['直列 4 気筒と直列 6 気筒では、気筒どうしで打ち消し合います'], ['In the inline four and the inline six, the cylinders cancel each other’s']);
      expect(ordersOf(four, 3000).first).toBeLessThan(1e-6);

      // ことば
      const numbered = (layout: LayoutId, separator: string): string => firingOrder(layout).join(separator);
      expectWords(word(0, 2), [`直列 4 気筒の 3 番なら、${LAYOUTS['4'].delays[2]}° の遅れ`, '吸気の初めを 0°', '1 番はクランクの角度と同じ'], [`cylinder 3 of the inline four is ${LAYOUTS['4'].delays[2]}° behind`, 'from 0° at the start of intake of that cylinder', 'For cylinder 1, it is the same as the crank angle']);
      expectWords(word(0, 3), [`直列 4 気筒では ${numbered('4', '・')} 番の順に ${intervalOf('4')}° ごと`, `直列 6 気筒では ${numbered('6', '・')} 番の順に ${intervalOf('6')}° ごと`], [`In the inline four, it is ${numbered('4', ', ')}, every ${intervalOf('4')}°`, `In the inline six, it is ${numbered('6', ', ')}, every ${intervalOf('6')}°`]);
      // 偶力は、力が打ち消し合っても残る並び（2 気筒の 180°）と、残らない並び（4・6 気筒）がある（2aD-01）
      const halfTurn = ordersOf(playerOf('idle-1', { layout: '2-180' }), 3000);
      expect([halfTurn.first < 1e-6, halfTurn.couple > 1]).toEqual([true, true]);
      expect([ordersOf(four, 3000).couple, gone.couple].map((value) => value < 1e-6)).toEqual([true, true]);
      expectWords(word(3, 2), ['力を足すと 0 になっても、残ることがあります', '[直列 2 気筒（180°）] の [一次の偶力]'], ['Even when the forces add up to zero, it can remain, like the [First-order couple] of the [Inline twin (180°)]', 'as if one end of the cylinder row were pushed up']);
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
      expectWords(word(3, 3), ['1 サイクルの間の、いちばん速いときと遅いときの差を、平均で割ったもの'], ['the difference between the fastest and the slowest moment of a cycle, divided by the average speed']);
      expectWords(step(8), [`[${cycles} サイクル] を押す`, `1 気筒のまま、${cycles} サイクル先まで進みます`], [`press [${cycles} cycles]`, `goes ${cycles} cycles ahead, still with one cylinder`]);
      expectWords(step(9), ['[直列 4 気筒]', `もう一度 [${cycles} サイクル] を押す`, `${count} つの気筒に分けた`, `1 気筒の ${times} 分の 1 ほど`], [`press [${cycles} cycles] again`, `among ${NUMBERS[count]} cylinders`, 'is about one third of that with one cylinder', 'While one cylinder compresses its gas, another is expanding and adds energy']);

      // 動きは tests/ui/experiment.test.tsx の「動かさずに続けて組み替えたときは」で確かめる（2aD-04）
      expectWords((texts) => texts.screen.flatMap(({ rows }) => rows).find(([name]) => name === '[前と後]' || name === '[Before/after]')!.join(), ['動かさずに続けて組み替えたときは、最後に動かした結果が [前] に残ります'], ['If you rebuild again without moving the engine, the [Before] column keeps the results from the last time you moved it']);

      // 並びを替えられるのは、標準のアイドルと、多気筒の 3 つ。バランサー軸とキックは、1 気筒だけ
      expect(SAMPLE_IDS.filter(canDivide)).toEqual(['idle-1', ...MODELS.multi]);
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
      expectWords(word(2, 4), ['1 サイクル続けて', '右回りに囲めば、ガスがピストンにした仕事', '左回りに囲めば、ピストンがガスにした仕事で、そのぶんを差し引きます'], ['goes round clockwise, it is work the gas does on the piston', 'goes round counterclockwise, it is work the piston does on the gas, and it is subtracted']);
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
      expectWords(word(2, 1), ['回転を妨げる摩擦と負荷のトルクを足したもの'], ['plus the torques of friction and load, which work against the rotation']);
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
    const PLAIN = {
      ja: /速さが 0 になったところ|1 つずつ|2 つの弁の間|1 つ選びます|2 気筒以上|\[直列 \d 気筒\]|1 気筒のときと同じ大きさ|URL が長くなりすぎるときも、1 つ前の記録/g,
      en: /where the speed reached zero|between the two valves|Choose one figure|one by one|on a narrow one|One keeps the engine|all at once|One trip of the piston|One round of|the one just before|two or more cylinders|the selected one|\[Inline (?:twin|four|six)\]/g,
    };
    const NUMBER = {
      ja: /[0-9]|[一二]次/,
      en: /[0-9]|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth|tenth|half|once|twice)\b/i,
    };
    for (const language of BOTH) {
      const left = stringsOf(HELP_TEXTS[language]).flatMap(([path, text]) => {
        const rest = told[language].reduce((now, [whole, each]) => (whole.includes(text) ? now.replaceAll(each, '') : now), text.replace(PLAIN[language], ''));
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

  it('リポジトリの中へのリンクと、その言語の写真 3 枚が、実際にある', () => {
    for (const language of BOTH) {
      const inside = links(read(language)).filter((link) => !link.startsWith('https:'));
      expect(inside.filter((link) => !existsSync(place(link)))).toEqual([]);
      expect(inside.filter((link) => link.startsWith('docs/images/'))).toEqual(['idle', 'reversed', 'four'].map((name) => `docs/images/${name}-${language}.png`));
    }
  });

  it('実験と、画面の名前は、画面の文字と同じ。使わない言葉が無い', () => {
    for (const language of BOTH) {
      const text = read(language).replaceAll('src/samples/', '');
      const rows = text.split('\n').filter((line) => /^\| (?!実験 |Experiment )/.test(line));
      expect(rows.map((line) => line.split(' | ')[0]!.slice(2))).toEqual(SHARED_IDS.map((id) => TEXTS[language].samples[id]));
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
    const count = NUMBERS[SHARED_IDS.length]!;
    // 多気筒の 3 つは、案内と同じことを書く。中身は、上の「多気筒の 3 つの実験の見どころ」で確かめた
    const [together, overlap] = [intervalOf('2-360'), intervalOf('6')];
    const words: Readonly<Record<Language, readonly string[]>> = {
      ja: [`## ${SHARED_IDS.length} つの実験`, `膨張行程だけ。残りの ${others} つの行程`, '慣性が 10 分の 1 だと、点火の前に、圧縮の途中で押し返される', `${nth} 回目の圧縮を越えられるか`, '一次の揺れが消え、二次の揺れが残る', `2 つのピストンが一緒に上下し、${together}° ずつ、交互に燃える。一次の揺れが残る`, '選んだ気筒が圧縮している間に、ほかの気筒が膨張して、勢いを足す', `膨張行程が ${overlap}° ごとに始まり、重なる。一次の揺れも、二次の揺れも、気筒どうしで打ち消し合う`],
      en: [`## ${count[0]!.toUpperCase()}${count.slice(1)} experiments`, `only in the expansion stroke. The other ${NUMBERS[others]} run`, 'one tenth of the flywheel inertia, the crank is pushed back during compression, before the spark', `get over the ${ORDINALS[nth]} compression?`, 'cancels the first-order shaking. The second order remains', `The two pistons move up and down together and fire in turn, ${together}° apart. Some first-order shaking remains`, 'While the selected cylinder compresses its gas, another cylinder is expanding and adds energy', `An expansion stroke starts every ${overlap}°, so they overlap. The cylinders cancel each other’s shaking, both first and second order`],
    };
    for (const language of BOTH) for (const [index, word] of words[language].entries()) expect(tableOf(language).filter((line) => line.includes(word)), `${language} ${index}`).toHaveLength(1);
  });

  it('書いた数は、決まりと同じ', () => {
    const limit = DEFAULT_HISTORY_LIMIT.toLocaleString('en-US');
    for (const word of ['次の 15° の目盛り', '行程の初めと終わりを比べると', 'コピーしたときに 1 つ前の記録があれば、それも入るので、`Step Back` で 1 つ戻れます', `${FIGURES.length} つの図`, `${limit} 件`, `${SLOWNESSES[0]} 分の 1 から ${SLOWNESSES.at(-1)} 分の 1`]) expect(read('ja')).toContain(word);
    for (const word of ['the next 15° mark', 'From the start to the end of a stroke', 'If there is an earlier record when you copy it, the link includes the one just before, so you can press `Step Back` once', `${NUMBERS[FIGURES.length]} figures`, `last ${limit} records`, `1/${SLOWNESSES[0]} to 1/${SLOWNESSES.at(-1)}`]) expect(read('en')).toContain(word);
    // 選べる気筒の数。URL が長くなりすぎるときのことは、share-multi.test.ts で確かめる
    const counts = [...new Set(LAYOUT_IDS.map((layout) => LAYOUTS[layout].delays.length))];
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
