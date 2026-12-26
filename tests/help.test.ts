import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CYCLE, DEFAULT_HISTORY_LIMIT, inspect, shakeOrders, trace } from '../src/engine';
import { SAMPLE_IDS, type SampleId, sampleEngine } from '../src/samples';
import { buildEngine, type Settings, settingsOf, STANDARD } from '../src/share/experiment';
import { LANGUAGES, type Language, TEXTS } from '../src/text';
import { HELP_TABS, HELP_TEXTS, helpParts, type HelpSection, README_URLS } from '../src/text/help';
import { createPlayer, type Player, SKIPS, SLOWNESSES } from '../src/ui/model/player';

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

/** 画面の文字と、その鍵。同じ文字の鍵は、いくつもある。`▶` などの記号は省く */
function screenNames(language: Language): ReadonlyMap<string, ReadonlySet<string>> {
  const names = new Map<string, Set<string>>();
  for (const [path, text] of stringsOf(TEXTS[language])) {
    const name = text.replace(/^[▶⏸■◀] | ▶$/g, '');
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
  const result = buildEngine(sample, { ...settingsOf(sampleEngine(sample).definition), ...changes });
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
/** 2 つの言語の文に、その言葉がある */
const expectWords = (pick: (texts: (typeof HELP_TEXTS)[Language]) => string, ja: readonly string[], en: readonly string[]): void => {
  for (const [language, words] of [['ja', ja], ['en', en]] as const) for (const word of words) expect(pick(HELP_TEXTS[language])).toContain(word);
};

describe('案内の中身（HLP-02）', () => {
  it('タブは 5 つ。5 つの実験の見どころが、選ぶ欄と同じ順にある', () => {
    expect(HELP_TABS).toHaveLength(5);
    for (const language of BOTH) {
      const { rows } = HELP_TEXTS[language].start.experiments;
      expect(rows.map(([name]) => name)).toEqual(SAMPLE_IDS.map((id) => `[${TEXTS[language].samples[id]}]`));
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
      const controls = [c.run, c.pause, c.step, c.stepBack, c.nextStroke, ...SKIPS.map(c.skip), c.reset, c.speed, c.before, c.history, c.throttle, c.load, c.advance, c.spark, t.changes.restore, t.changes.restart, t.share.copy];
      expect(controls.map((name) => name.replace(/^[▶⏸■◀] | ▶$/g, '')).filter((name) => !told(HELP_TEXTS[language].moving).has(name))).toEqual([]);
    }
  });

  it('「読み直すと消えるもの」に、URL にも残らないもの（古い履歴と「前」）が書いてある（1B-12）', () => {
    const lost = (language: Language): readonly (readonly string[])[] => HELP_TEXTS[language].moving.at(-1)!.rows.map(([name, text]) => [name, text]);
    expect(lost('ja')).toContainEqual(['URL にも残らないもの', 'それより前の履歴と、[前と後] の [前] の結果。']);
    expect(lost('en')).toContainEqual(['Not kept even in the URL', 'The history before that, and the [Before] results in [Before/after].']);
  });

  it('「はじめに」の手順の数は、エンジンから求めた値と同じ', () => {
    // 1〜3: Step、次の行程 4 回、点火の直前、Step 2 回
    const player = playerOf('idle-1');
    player.step();
    expect(player.record.state.angle).toBe(15);
    for (let count = 0; count < 4; count += 1) player.nextStroke();
    expect([player.record.state.cycle, player.record.state.angle]).toEqual([1, 0]);
    expect(2 * 360).toBe(CYCLE);
    player.goBefore('spark');
    expect([player.record.state.cycle, player.record.state.angle]).toEqual([0, 345]);
    player.step();
    expect([eventOf(player, 'spark'), player.record.state.angle]).toEqual([350, 360]);
    expect(inspect(player.engine, player.record.state).burning).toBe(true);
    expectWords((texts) => texts.start.steps[2]!.join(), ['345°', '350°'], ['345°', '350°']);

    // 7: 軽いはずみ車の Run。初めの速さで、止まるまで
    const light = createPlayer(sampleEngine('light-flywheel-1'));
    let seconds = 0;
    for (light.run(); light.motion === 'run' && seconds < 60; seconds += 1 / 60) light.advance(1 / 60, () => true);
    expect(light.record.state.omega).toBe(0);
    expect(seconds).toBeGreaterThan(12.5);
    expect(seconds).toBeLessThan(17.5);
    expectWords((texts) => texts.start.steps[6]!.join(), ['15 秒ほど'], ['about 15 seconds']);

    // 8: はずみ車を標準に戻すと、回り続ける
    expect(untilTurned(playerOf('light-flywheel-1', { inertia: STANDARD.inertia })).angle).toBeUndefined();
  });

  it('標準のアイドルで、勢いが増えるのは膨張行程だけ。強く押すのは、その前半だけ', () => {
    const player = playerOf('idle-1');
    const { engine } = player;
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
      expect(strongest.early).toBeGreaterThan(50);
      expect(strongest.others).toBeLessThan(6);
    }
  });

  it('5 つの実験の見どころの数と結末は、エンジンから求めた値と同じ', () => {
    const settings = Object.fromEntries(SAMPLE_IDS.map((id) => [id, settingsOf(sampleEngine(id).definition)])) as Record<SampleId, Settings>;
    const row = (index: number) => (texts: (typeof HELP_TEXTS)[Language]) => texts.start.experiments.rows[index]!.join();
    expect(settings['idle-1']).toEqual(STANDARD);

    expect(settings['light-flywheel-1']).toEqual({ ...STANDARD, inertia: STANDARD.inertia / 10 });
    const light = untilTurned(playerOf('light-flywheel-1'));
    expect(light.fired).toBe(false);
    expectWords(row(1), ['10 分の 1', '点火の前', `${light.angle!.toFixed(1)}°`], ['one tenth', 'the spark has not fired yet', `${light.angle!.toFixed(1)}°`]);

    const kick = settings['kick-start-1'];
    expect(kick).toEqual({ ...STANDARD, from: 'kick', rpm: 700, throttle: 1 });
    expect([untilTurned(playerOf('kick-start-1')).angle, untilTurned(playerOf('kick-start-1', { rpm: 500 })).angle! < 360]).toEqual([undefined, true]);
    expectWords(row(2), [`${kick.rpm} rpm`, '全開', '500'], [`${kick.rpm} rpm`, 'fully open', '500']);

    const early = settings['early-spark-1'];
    expect(early).toEqual({ ...kick, advance: 40 });
    const turned = untilTurned(playerOf('early-spark-1'));
    expect([turned.fired, turned.angle! < 360]).toEqual([true, true]);
    expectWords(row(3), [`${kick.advance}° から ${early.advance}°`], [`${early.advance}° instead of ${kick.advance}°`]);

    const balanced = settings['balancer-1'];
    expectWords(row(4), [`${balanced.rpm.toLocaleString('en-US')} rpm`], [`${balanced.rpm.toLocaleString('en-US')} rpm`]);
    const sizes = (player: Player): readonly number[] => {
      const { first, second } = shakeOrders(player.engine, balanced.rpm).balanced;
      return [first.vertical, first.horizontal, second.vertical].map(Math.round);
    };
    const [vertical, horizontal, second] = sizes(playerOf('balancer-1'));
    expect([vertical, horizontal, second! > 100]).toEqual([0, 0, true]);
    // 部品の役割: 釣り合いおもりだけなら、上下が減って、横が出る。軸を足すと、どちらも減る
    const alone = sizes(playerOf('balancer-1', { shaft: 0 }));
    const bare = sizes(playerOf('balancer-1', { shaft: 0, weight: 0 }));
    expect([alone[0]! < bare[0]!, bare[1], alone[1]! > 100]).toEqual([true, 0, true]);
    // 二次は、おもりでは消えず、一次より小さい
    expect([alone[2], second! < bare[0]!]).toEqual([bare[2], true]);
  });

  it('速さ、まとめて進める数、履歴の件数、ことばの数も、決まりと同じ', () => {
    const moving = (section: number, row: number) => (texts: (typeof HELP_TEXTS)[Language]) => texts.moving[section]!.rows[row]!.join();
    expectWords(moving(0, 3), [SLOWNESSES.map((slowness) => `${slowness} 分の 1`).join('、')], ['1/10, 1/50 or 1/200']);
    expect(SLOWNESSES).toEqual([10, 50, 200]);
    const limit = DEFAULT_HISTORY_LIMIT.toLocaleString('en-US');
    expect(Math.abs(DEFAULT_HISTORY_LIMIT / (CYCLE / 15) / 2000 - 1)).toBeLessThan(0.05);
    expectWords((texts) => texts.moving[1]!.note!, [`${limit} 件`, '約 2,000 サイクル'], [`${limit} records`, 'about 2,000 cycles']);

    const { advance, ratio } = STANDARD;
    expectWords((texts) => texts.words[1]!.rows[0]!.join(), [`${advance}° なら、${360 - advance}°`], [`At ${advance}°, it fires at ${360 - advance}°`]);
    const { engine } = playerOf('idle-1');
    const [bottom, top] = [180, 360].map((angle) => inspect(engine, { ...playerOf('idle-1').record.state, angle }).volume);
    expect(bottom! / top!).toBeCloseTo(ratio, 9);
    expectWords((texts) => texts.words[1]!.rows[3]!.join(), [`${ratio} なら、ガスを ${ratio} 分の 1`], [`At ${ratio}, the gas is squeezed into one tenth`]);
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

  it('リポジトリの中へのリンクと、その言語の写真 2 枚が、実際にある', () => {
    for (const language of BOTH) {
      const inside = links(read(language)).filter((link) => !link.startsWith('https:'));
      expect(inside.filter((link) => !existsSync(place(link)))).toEqual([]);
      expect(inside.filter((link) => link.startsWith('docs/images/'))).toEqual([`docs/images/idle-${language}.png`, `docs/images/reversed-${language}.png`]);
    }
  });

  it('実験と、画面の名前は、画面の文字と同じ。使わない言葉が無い', () => {
    for (const language of BOTH) {
      const text = read(language).replaceAll('src/samples/', '');
      const rows = text.split('\n').filter((line) => /^\| (?!実験 |Experiment )/.test(line));
      expect(rows.map((line) => line.split(' | ')[0]!.slice(2))).toEqual(SAMPLE_IDS.map((id) => TEXTS[language].samples[id]));
      const names = [...text.matchAll(language === 'ja' ? /「([^」]+)」|`([A-Z][^`]*)`/g : /`([A-Z][^`]*)`/g)].map(([, first, second]) => (first ?? second)!);
      expect(names.length).toBeGreaterThan(6);
      expect(names.filter((name) => !NAMES[language].has(name))).toEqual([]);
      expect(text).not.toMatch(/モデル|見本|\bmodels?\b|\bsamples?\b/i);
    }
  });

  it('書いた数は、決まりと同じ', () => {
    const limit = DEFAULT_HISTORY_LIMIT.toLocaleString('en-US');
    for (const word of ['15°', `${limit} 件`, `${SLOWNESSES[0]} 分の 1 から ${SLOWNESSES.at(-1)} 分の 1`]) expect(read('ja')).toContain(word);
    for (const word of ['15°', `last ${limit} records`, `1/${SLOWNESSES[0]} to 1/${SLOWNESSES.at(-1)}`]) expect(read('en')).toContain(word);
    const { engines, license } = JSON.parse(readFileSync(place('package.json'), 'utf8')) as { engines: { node: string }; license: string };
    expect([engines.node, license]).toEqual(['^22.12.0 || ^24.0.0 || >=26.0.0', 'MIT']);
    expect(read('ja')).toContain('Node.js 22.12 以上（23 と 25 を除く）');
    expect(read('en')).toContain('Node.js 22.12 or later (except 23 and 25)');
    expect(readFileSync(place('LICENSE'), 'utf8')).toMatch(/^MIT License\n\nCopyright \(c\) 2026 rex0220\n/);
  });
});
