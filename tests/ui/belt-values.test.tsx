import { fireEvent, render, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { initialState, inspect } from '../../src/engine';
import { build, type Settings, settingsOf } from '../../src/share/experiment';
import { BUILD_TEXTS, type Language, TEXTS } from '../../src/text';
import { fineDegrees, millimeters } from '../../src/text/format';
import type { ExperimentHandle } from '../../src/ui/hooks/use-experiment';
import type { PlayerHandle } from '../../src/ui/hooks/use-player';
import { createComparer } from '../../src/ui/model/compare';
import { createPlayer } from '../../src/ui/model/player';
import { createRecent } from '../../src/ui/model/recent';
import { ComparePanel } from '../../src/ui/panels/ComparePanel';
import { ValuesPanel } from '../../src/ui/panels/ValuesPanel';
import { barely, BELT, belted, engineOf, HYDROGEN, IGNITED, overlapped, ROTARY, SAMPLE_IDS } from '../helpers';
import { button, choose, figure, history, meter, pass, press, reason, region, settle, show, slide } from './page';

// ベルトのずれの実験の、値の欄・解説・前と後・「直前へ」と、ほかの実験の「計算していません」（docs/architecture.md 9.5・9.6、UI-19・STP-15・SHR-05・GEN-05）。

const { ja, en } = TEXTS;
const JAPANESE = /[\u3040-\u30ff\u4e00-\u9fff]/;
const values = (language: Language = 'ja'): HTMLElement => region(TEXTS[language].tabs.title);
const groupOrNull = (language: Language = 'ja'): HTMLElement | null => within(values(language)).queryByRole('region', { name: TEXTS[language].valves.title });
/** 組の行。名前から、値の部品 */
const rows = (language: Language = 'ja'): Record<string, readonly string[]> =>
  Object.fromEntries([...groupOrNull(language)!.querySelectorAll('dt')].map((each) => {
    const value = each.nextElementSibling!;
    return [each.textContent, value.children.length > 0 ? [...value.children].map(({ textContent }) => textContent) : [value.textContent]];
  }));
const written = (): readonly string[] => [...figure().querySelectorAll('[data-part="closeup-text"]')].map(({ textContent }) => textContent);
const label = (): string => figure().getAttribute('aria-label')!;
const story = (language: Language = 'ja'): string => region(TEXTS[language].story.title).textContent;
function step(count: number): void {
  for (let i = 0; i < count; i += 1) press('Step ▶');
  settle();
}
const APPLY = 'この値で、始めからやり直す';
/** 組み替えの欄で、値を替えて、始めからやり直す。値の欄に戻す */
function rebuild({ slip, ratio, rpm }: { readonly slip?: number; readonly ratio?: number; readonly rpm?: number }): void {
  press('組み替え');
  if (slip !== undefined) fireEvent.change(within(values()).getByRole('combobox', { name: /^ベルトのずれ/ }), { target: { value: String(slip) } });
  for (const [name, value] of [[/^圧縮比/, ratio], [/^初めの回転数/, rpm]] as const) {
    if (value !== undefined) fireEvent.change(within(values()).getByRole('textbox', { name }), { target: { value: String(value) } });
  }
  press(APPLY);
  press('値');
}
/** 前と後の表の、行の値 */
function compared(name: string): readonly string[] {
  const row = within(values()).getAllByRole('row').find((each) => each.firstElementChild!.textContent === name);
  if (row === undefined) throw new Error(`「${name}」の行がありません`);
  return [...row.children].slice(1).map(({ textContent }) => textContent);
}
const LIFTS = [ja.valves.lifts.intake, ja.valves.lifts.exhaust] as const;
const NARROWEST = ja.values.valves.narrowest;

describe('計算していないことの 1 行（9.5 の表、SHR-05・GEN-05）', () => {
  const omissionFor = (id: (typeof SAMPLE_IDS)[number]): keyof typeof ja.values.omitted => (id === ROTARY ? 'rotary' : id === BELT ? 'belt' : HYDROGEN.includes(id) ? 'hydrogen' : IGNITED.includes(id) ? 'ignition' : 'gasoline');

  it('すべての実験で、2 つの言語とも、値の欄の終わりに 1 行だけある。その実験で計算しているものは書かない', () => {
    show();
    for (const id of SAMPLE_IDS) {
      choose(id);
      for (const language of ['ja', 'en'] as const) {
        press(TEXTS[language === 'ja' ? 'ja' : 'en'].language === TEXTS.ja.language ? '日本語' : 'English');
        const lines = Object.values(TEXTS[language].values.omitted).map((line) => within(values(language)).queryAllByText(line).length);
        expect([id, language, lines]).toEqual([id, language, Object.keys(TEXTS[language].values.omitted).map((key) => Number(key === omissionFor(id)))]);
        expect(values(language).textContent.endsWith(TEXTS[language].values.omitted[omissionFor(id)])).toBe(true);
      }
      press('日本語');
    }
  });

  it('文の中身は、表のとおり', () => {
    expect(ja.values.omitted).toEqual({
      gasoline: 'この実験では、ノッキングと、弁とピストンのすき間を、計算していません。',
      ignition: 'この実験では、弁とピストンのすき間を計算していません。',
      hydrogen: 'この実験では、水素のノッキング、吸気弁が閉じた後の早すぎる着火、弁とピストンのすき間を、計算していません。',
      belt: 'この実験では、ノッキングを計算していません。',
      rotary: 'この実験では、頂点と横のシールからの漏れ、横に長い部屋で炎の届くのが遅れること、2 本目のプラグ、ガスの流れで熱の伝わりやすさが変わること、ローターのくぼみ、ノッキングを、計算していません。',
    });
    const has = (language: Language, key: keyof typeof ja.values.omitted) => (word: RegExp): boolean => word.test(TEXTS[language].values.omitted[key]);
    for (const [language, clearance, knock, early] of [['ja', /弁とピストンのすき間/, /ノッキング/, /早すぎる着火/], ['en', /clearance between the valves and the piston/, /knock/, /too early/]] as const) {
      expect((['gasoline', 'ignition', 'hydrogen', 'belt'] as const).map((key) => [clearance, knock, early].map(has(language, key)))).toEqual([[true, true, false], [true, false, false], [true, true, true], [false, true, false]]);
    }
  });
});

describe('値の欄の「弁とピストン」の組（UI-19、9.5）', () => {
  it('ベルトのずれの実験だけに出す（SHR-05）', () => {
    show();
    for (const id of SAMPLE_IDS) {
      choose(id);
      expect([id, groupOrNull() !== null]).toEqual([id, id === BELT]);
    }
  });

  it('揚程とすき間は、図と同じ瞬間の値で、図と同じ文字。すき間は、狭いほうの弁', () => {
    show();
    choose(BELT);
    const player = createPlayer(build(BELT).engine);
    for (let i = 0; i <= 11; i += 1) {
      if (i > 0) {
        step(1);
        player.step();
      }
      const { intake, exhaust, collision } = inspect(player.engine, player.record.state).valves!;
      const isIntake = collision === null && intake.clearance < exhaust.clearance;
      const seen = rows();
      expect([i, seen[LIFTS[0]], seen[LIFTS[1]]]).toEqual([i, [millimeters(intake.lift)], [millimeters(exhaust.lift)]]);
      expect([i, seen[ja.valves.clearance]]).toEqual([i, [...(collision === null ? [millimeters(Math.min(intake.clearance, exhaust.clearance))] : ['0.00 mm', '（衝突）']), isIntake ? '吸気弁' : '排気弁']]);
      // 図の拡大図と読み上げ
      const both = seen[ja.valves.clearance]!;
      const [value, valve] = [both[0]!, both.at(-1)!];
      expect(written()).toEqual([`${valve}の揚程 ${seen[LIFTS[isIntake ? 0 : 1]]![0]}`, `${collision === null ? 'すき間' : '衝突'} ${value}`]);
      expect(label()).toContain(collision === null ? `${valve}のすき間 ${value}` : `${valve}がピストンに衝突`);
    }
  });

  it('この区間でいちばん狭いすき間は、見せ終えた、いちばん新しい区間のもの。見せている途中の区間のことは、まだ書かない', () => {
    show();
    choose(BELT);
    rebuild({ slip: 4 });
    expect(rows()[NARROWEST]).toEqual(['—']);
    step(1);
    expect(rows()[NARROWEST]![2]).toMatch(/^5\d\d(\.\d)?°$/);
    step(10);
    const before = rows()[NARROWEST];
    expect(before).toEqual(['1.05 mm', '排気弁', '705°']);
    press('Step ▶');
    pass(8);
    expect(Number(meter('角度').replace('°', ''))).toBeGreaterThan(705);
    expect(rows()[NARROWEST]).toEqual(before);
    settle();
    expect(rows()[NARROWEST]).toEqual(['0.73 mm', '排気弁', '711.7°']);
    // 解説も、同じ角度と、同じ文字
    expect(story()).toContain('この区間の 711.7° で、排気弁とピストンのすき間が 0.73 mm まで狭くなりました。');
  });

  it('両方の弁が当たっていれば、両方の名前を書く。画面からは作れないので、欄だけを描く（2dR-02）', () => {
    const player = createPlayer(engineOf(overlapped(-1, 6.725317815201886)));
    while (player.halt === null) player.step();
    const handle = { player, recent: createRecent(player) } as unknown as PlayerHandle;
    const { unmount } = render(<ValuesPanel handle={handle} experiment={{} as ExperimentHandle} tab="values" cylinder={0} onTab={() => {}} isDraft={false} onBuild={() => {}} build={BUILD_TEXTS.ja} text={ja} />);
    const { collision } = inspect(player.engine, player.record.state).valves!;
    expect([rows()[ja.valves.clearance], rows()[NARROWEST]]).toEqual([['0.00 mm', '（衝突）', '排気弁と吸気弁'], ['0.00 mm', '（衝突）', '排気弁と吸気弁', fineDegrees(collision!.angle)]]);
    unmount();
  });

  it('すき間の 2 行だけを、欄の幅いっぱいに置く。水素の組の、分けた値は、いままでの列のまま（9.5、SHR-05）', () => {
    const wide = (group: HTMLElement): readonly (string | null)[] => [...group.querySelectorAll('.col-span-full dt')].map(({ textContent }) => textContent);
    show();
    choose(BELT);
    expect(wide(groupOrNull()!)).toEqual([ja.valves.clearance, NARROWEST]);
    step(1);
    expect(wide(groupOrNull()!)).toEqual([ja.valves.clearance, NARROWEST]);
    choose('hydrogen-idle-1');
    step(60);
    expect(within(values()).getByText(ja.values.hydrogen.charge).nextElementSibling!.children.length).toBeGreaterThan(0);
    expect(wide(values())).toEqual([]);
  });

  it('当たった区間では、0.00 mm（衝突）と、当たった角度。5 コマ早いほうでも同じ（2dB-02）', () => {
    show();
    choose(BELT);
    step(11);
    expect([rows()[ja.valves.clearance], rows()[NARROWEST]]).toEqual([['0.00 mm', '（衝突）', '排気弁'], ['0.00 mm', '（衝突）', '排気弁', '704.98°']]);
    rebuild({ slip: -5 });
    step(12);
    expect([rows()[ja.valves.clearance], rows()[NARROWEST]]).toEqual([['0.00 mm', '（衝突）', '吸気弁'], ['0.00 mm', '（衝突）', '吸気弁', '716.90°']]);
    expect(rows()[LIFTS[0]]).toEqual(['7.28 mm']);
    expect(story()).toContain('弁は 7.28 mm 下がっていて');
  });

  it('当たらずに 0.01 mm より近づいたら、「0.01 mm 未満」。0.00 mm とは書かない', () => {
    show();
    choose(BELT);
    rebuild({ slip: 2, ratio: 22.96 });
    step(12);
    expect(rows()[NARROWEST]).toEqual(['0.01 mm 未満', '排気弁', expect.stringMatching(/^7\d\d\.\d°$/)]);
    expect([values().textContent, story()].join('')).not.toContain('0.00 mm（');
    expect(story()).toContain('すき間が 0.01 mm 未満まで狭くなりました。');
  });

  it('英語に、日本語が残らない', () => {
    show();
    choose(BELT);
    step(11);
    press('English');
    expect(rows('en')).toEqual({ 'Intake lift': ['0.00 mm'], 'Exhaust lift': ['8.63 mm'], Clearance: ['0.00 mm', '(collision)', 'exhaust valve'], 'Narrowest in this section': ['0.00 mm', '(collision)', 'exhaust valve', '704.98°'] });
    step(1);
    expect([values('en').textContent, story('en')]).toEqual([expect.not.stringMatching(JAPANESE), expect.not.stringMatching(JAPANESE)]);
    expect(story('en')).toContain('A valve is touching the piston, so the crank cannot move.');
    press('日本語');
  });
});

describe('衝突した後の画面（9.5 の表、UI-05・STP-08・STP-15）', () => {
  const REASON = ja.story.belt.blocked(true);

  it('着いたときは、わけを知らせない。もう一度押すと、いちばん上に書いて、読み上げで知らせる。記録は増えない', () => {
    show();
    choose(BELT);
    press('次の行程');
    settle();
    expect([history(), reason()]).toEqual(['11 / 11', '']);
    expect(story()).toContain('704.98° で、排気弁がピストンに当たりました。');
    expect(story()).toContain('排気行程の初めからここまでに、');
    for (const name of ['Step ▶', '次の行程', '▶ Run', '10 サイクル', '100 サイクル']) {
      press('◀ Step Back');
      settle();
      expect(reason()).toBe('');
      press('Step ▶');
      settle();
      expect(reason()).toBe('');
      press(name);
      settle();
      expect([name, history(), reason()]).toEqual([name, '11 / 11', REASON]);
      expect(story()).toContain('704.98° で、排気弁がピストンに当たりました。');
    }
  });

  it('操作を変えると、わけも書く。戻ると、操作の取り消し、衝突の前の順。`Reset` で消える', () => {
    show();
    choose(BELT);
    step(11);
    slide('負荷', 0);
    settle();
    expect([history(), reason()]).toEqual(['12 / 12', REASON]);
    expect(story()).toContain('負荷を 15 N·m から 0 N·m に変えました。');
    press('◀ Step Back');
    settle();
    expect([history(), reason(), written()[1]]).toEqual(['11 / 12', '', '衝突 0.00 mm']);
    press('◀ Step Back');
    settle();
    expect([history(), meter('角度'), story().includes('当たり')]).toEqual(['10 / 12', '690°', false]);
    press('Reset');
    expect(story()).toContain('ベルトが 5 コマ遅れています。');
    expect(story()).not.toContain('進めません');
  });

  it('「直前へ」の「衝突」は、当たるまで押せない。押すと、当たる区間の直前へ移る', () => {
    show();
    choose('idle-1');
    expect(within(region('操作')).queryByRole('button', { name: '衝突' })).toBeNull();
    choose(BELT);
    expect(button('衝突').disabled).toBe(true);
    step(11);
    press('衝突');
    settle();
    expect([history(), meter('角度'), button('衝突').disabled]).toEqual(['10 / 11', '690°', true]);
    step(1);
    expect(written()[1]).toBe('衝突 0.00 mm');
  });
});

describe('「前と後」の「弁とピストン」の行（9.5、UI-08・STP-15）', () => {
  const NAME = ja.valves.title;

  it('「速さが 0 になったか」のすぐ下に、当たったところと、当たらなければ、いちばん狭いすき間を書く。足りなければ、まだ求められない', () => {
    show();
    choose(BELT);
    step(11);
    rebuild({ slip: 4 });
    press('前と後');
    const HIT = '1 サイクル目の排気行程の 704.98° で、排気弁が当たった';
    expect(compared(NAME)).toEqual([HIT, 'まだ求められない']);
    const names = within(values()).getAllByRole('row').map(({ firstElementChild }) => firstElementChild!.textContent);
    expect(names[names.indexOf(ja.compare.zero.name) + 1]).toBe(NAME);
    step(48);
    expect(compared(NAME)).toEqual([HIT, '当たっていない。直近の 720° で、いちばん狭くて 0.73 mm（排気弁）']);
    expect(compared(ja.compare.zero.name)).toEqual(['なっていない', 'なっていない']);
    press('English');
    expect(values('en').textContent).toContain('Cycle 1, exhaust valve hit the piston at 704.98° in the exhaust stroke');
    expect(values('en').textContent).toContain('No collision. Narrowest in the last 720°: 0.73 mm (exhaust valve)');
    expect(values('en').textContent).not.toMatch(JAPANESE);
    press('日本語');
    // 組み替えて、当たるほうを「後」にする
    rebuild({ slip: -5 });
    step(12);
    slide('負荷', 0);
    settle();
    press('前と後');
    expect(compared(NAME)[1]).toBe('1 サイクル目の排気行程の 716.90° で、吸気弁が当たった');
  });

  it('0° で当たったときは、断面図・解説・値の欄・前と後・読み上げが、どれも 1 サイクル目の排気行程の 720°', () => {
    show();
    choose(BELT);
    rebuild({ slip: -5, ratio: 9.58483698 });
    step(12);
    expect(meter('角度')).toBe('0°');
    expect(label()).toBe('断面図: 排気、吸気弁がピストンに衝突');
    expect(story()).toContain('1 サイクル目の排気行程で衝突（705° → 720°）');
    expect(story()).toContain('720° で、吸気弁がピストンに当たりました。');
    expect(rows()[NARROWEST]).toEqual(['0.00 mm', '（衝突）', '吸気弁', '720°']);
    press('前と後');
    expect(compared(NAME)[1]).toBe('1 サイクル目の排気行程の 720° で、吸気弁が当たった');
  });
});

describe('ほかの実験の「前と後」と、「直前へ」のボタン（SHR-05、9.5）', () => {
  it('ほかの実験の「前と後」には、「弁とピストン」の行を出さない', () => {
    show();
    choose('idle-1');
    step(3);
    rebuild({ ratio: 9 });
    press('前と後');
    expect(compared(ja.compare.zero.name)).toEqual([ja.compare.zero.none, ja.compare.zero.none]);
    expect(within(values()).queryByText(ja.valves.title)).toBeNull();
  });

  it('長い名前のある実験だけ、ボタンの余白を詰める。操作の欄の段を増やさないため', () => {
    show();
    const narrow = (id: (typeof SAMPLE_IDS)[number]): boolean => {
      choose(id);
      return [...within(region(ja.controls.title)).getByRole('group', { name: ja.controls.before }).children].every(({ className }) => className.includes('px-[0.21875rem]'));
    };
    expect(SAMPLE_IDS.filter(narrow)).toEqual([...HYDROGEN, BELT]);
  });
});

describe('「前と後」の文', () => {
  it('当たるのと同時に速さが 0 になったら、「速さが 0 になったか」の行に、そう書く。画面からは作れないので、欄だけを描く（2dR-05）', () => {
    const { engine } = barely((rpm) => belted(5, (json) => (json.start.rpm = rpm)));
    const player = createPlayer(engine);
    while (player.halt === null) player.step();
    const comparer = createComparer(player, settingsOf(BELT));
    const { container, unmount } = render(<ComparePanel before={comparer.outcome} comparer={comparer} text={ja} />);
    const row = [...container.querySelectorAll('tr')].find((each) => each.firstElementChild!.textContent === ja.compare.zero.name)!;
    const written = '1 サイクル目の排気行程の 704.98° で、弁が当たるのと同時に 0 になった';
    expect([...row.children].slice(1).map(({ textContent }) => textContent)).toEqual([written, written]);
    unmount();
  });

  it('逆転で当たったら「逆向きに回って」。当たるのと同時に速さが 0 になったら、「逆転」「停止」と書かない', () => {
    const { compare: { valves: t, zero } } = ja;
    expect(t.hit('1 サイクル目', { stroke: 'intake', isBackward: true }, '3.10°', ['exhaust'])).toBe('1 サイクル目の吸気行程の 3.10° で、逆向きに回って、排気弁が当たった');
    expect(en.compare.valves.hit('Cycle 1', { stroke: 'intake', isBackward: true }, '3.10°', ['exhaust', 'intake'])).toBe('Cycle 1, exhaust and intake valves hit the piston at 3.10° in the backward intake stroke');
    expect(zero.collided('1 サイクル目', { stroke: 'exhaust', isBackward: false }, '704.98°')).toBe('1 サイクル目の排気行程の 704.98° で、弁が当たるのと同時に 0 になった');
    expect(en.compare.zero.collided('Cycle 1', { stroke: 'exhaust', isBackward: false }, '704.98°')).toBe('Cycle 1, reached zero at 704.98° in the exhaust stroke, just as a valve hit the piston');
  });

  it('始まりの状態でも、値の欄の組が書ける（弁が開いていないとき）', () => {
    const settings: Settings = settingsOf(BELT);
    const { engine } = build(BELT, { ...settings, slip: 8, ratio: 4 });
    expect(inspect(engine, initialState(engine)).valves!.exhaust.lift).toBe(0);
  });
});
