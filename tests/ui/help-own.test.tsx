import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BUILD_TEXTS, LANGUAGES, type Language, TEXTS, textFor } from '../../src/text';
import { HELP_TEXTS, helpParts } from '../../src/text/help';
import { full } from '../definitions';
import { engineOf } from '../helpers';
import { chord, enterBuild, field, jsonText, KEY, openPart, share, t, type, write } from './build-page';
import { button, dialog, dialogOrNull, openHelp, press, pressEscape, region, settle, show } from './page';

// 案内の「自分のエンジンを作る」手順（24・25）を、書いたとおりに、画面で行う（HLP-06・BLD-10、docs/architecture.md 11.8・11.9）。数の求め方は tests/help.test.ts。

const BOTH = Object.keys(LANGUAGES) as Language[];
/** 記号を省かない、案内での書き方 */
const bare = (text: string): string => text.replace(/^[▶⏸■◀] | ▶$|\u200b/g, '');
const namesIn = (text: string): readonly string[] => helpParts(text).filter(({ kind }) => kind === 'name').map((part) => part.text);

/** 画面を動かし、使った名前を、使った順に覚える */
function guide(language: Language) {
  const used: string[] = [];
  const text = TEXTS[language];
  const own = BUILD_TEXTS[language];
  /** 見える文字で、ボタンを押す */
  const push = (name: string): void => {
    const found = [...document.querySelectorAll('button')].filter((each) => bare(each.textContent) === name);
    expect(found.map(({ disabled }) => disabled), name).toEqual([false]);
    fireEvent.click(found[0]!);
    settle();
    used.push(name);
  };
  /** 見える名前の選ぶ欄から、見える文字で選ぶ */
  const pick = (name: string, choice: string): void => {
    const select = screen.getByRole<HTMLSelectElement>('combobox', { name: (each) => each.startsWith(name) });
    const option = [...select.options].find(({ textContent }) => textContent === choice);
    expect(option, `${name}: ${choice}`).toBeDefined();
    fireEvent.change(select, { target: { value: option!.value } });
    settle();
    used.push(name, choice);
  };
  const fill = (name: string, value: string): void => {
    fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
    used.push(name);
  };
  /** 「前と後」の行 */
  const rows = (): ReadonlyMap<string, readonly string[]> => {
    push(text.tabs.names.compare);
    return new Map(within(screen.getByRole('table')).getAllByRole('row').map((row) => [...row.children].map((each) => bare(each.textContent))).map(([name, ...rest]) => [name!, rest]));
  };
  return { used, text, own, push, pick, fill, rows };
}
type Guide = ReturnType<typeof guide>;
const ten = ({ push, text }: Guide): void => push(bare(text.controls.skip(10)));
/** 標準のアイドルを 10 サイクル進め、写すところまで。2 つの手順で同じ */
function copyIdle(now: Guide): void {
  const { push, pick, text, own } = now;
  const idle = text.samples['idle-1'];
  pick(text.sample, idle);
  ten(now);
  push(own.modes.build);
  // 選ぶ欄の名前は、画面に見えないので、「写す」の左にある欄、と書く（3bD-06）
  const list = button(own.bench.copy).previousElementSibling;
  expect(list).toBe(screen.getByRole('combobox', { name: own.bench.source }));
  now.used.push(own.bench.copy);
  pick(own.bench.source, own.bench.running(idle));
  now.used.splice(now.used.lastIndexOf(own.bench.source), 1);
  push(own.bench.copy);
}
function longer(now: Guide): void {
  const { push, fill, own } = now;
  copyIdle(now);
  push(own.contents.parts);
  push(own.parts.cylinder);
  fill(own.fields['cylinders.stroke'], '80');
  push(own.bench.run);
  ten(now);
}
function larger(now: Guide): void {
  const { push, pick, text, own } = now;
  copyIdle(now);
  push(own.contents.parts);
  push(own.parts.whole);
  pick(own.entry.sizing.title, own.entry.sizing.each);
  pick(own.fields.layout, text.settings.layouts['4']);
  push(own.bench.run);
  ten(now);
}
/** 手順に書いた名前。残したい人だけがすること（かっこの中）は除く */
const written = (language: Language, index: number): readonly string[] => namesIn(HELP_TEXTS[language].start.steps[index]![0].replace(/（残した[^）]*）|\(To keep[^)]*\)/, ''));
/** 結末に書いた、「前」から「後」への 2 つの数 */
const told = (language: Language, index: number, [before, after]: readonly string[]): void => {
  const result = HELP_TEXTS[language].start.steps[index]![1];
  expect(result).toMatch(new RegExp(language === 'ja' ? `${before} (?:から|が) ${after}` : `from ${before} to ${after}`));
};

describe('案内の手順 24・25（HLP-06、3bB-04、3bR-06）', () => {
  it.each(BOTH)('%s: 書いた名前だけを、書いた順に使って、書いた数になる。続けて行っても、作りかけが残っていても', (language) => {
    show();
    if (language === 'en') press('English');
    const now = guide(language);
    const { text, own } = now;
    const check = (index: number, act: (now: Guide) => void, sizes: readonly string[], speeds: readonly string[]): void => {
      now.used.length = 0;
      act(now);
      // 英語では「A の下の B を選ぶ」と書くので、順は日本語で比べる
      const [names, used] = [[...written(language, index)], [...now.used]];
      if (language === 'en') for (const each of [names, used]) each.sort();
      expect(used).toEqual(names);
      const rows = now.rows();
      expect([rows.get(own.ownCompare.displacements.all), rows.get(text.compare.speed)]).toEqual([sizes, speeds]);
      for (const pair of [sizes, speeds]) told(language, index, pair);
    };
    const [stroke, four] = [[23, longer, ['250.1 cc', '307.9 cc'], ['955 rpm', '903 rpm']], [24, larger, ['250.1 cc', '1,000.6 cc'], ['955 rpm', '1,377 rpm']]] as const;
    check(...stroke);
    check(...four);
    // もう一度 24 をしてから 25。逆の順でも
    check(...stroke);

    // 前の人の作りかけが残っている、開き直した画面で、25 だけ
    cleanup();
    localStorage.setItem(KEY, localStorage.getItem(KEY)!.replace(/\\"stroke\\": 80/, '\\"stroke\\": 40'));
    show();
    check(...four);
  });
});

describe('案内の「写した元と違う値」（HLP-06、UI-08、3bD-02）', () => {
  it.each(BOTH)('%s: 数は「戻す」、並びと燃料は選び直し、作りかけが違うときは写してから、で戻る', (language) => {
    show();
    if (language === 'en') press('English');
    const now = guide(language);
    const { text, own, push, pick, fill, used } = now;
    const title = textFor(language, engineOf(full('idle-1')), true).changes.title;
    const changed = (): readonly (readonly [string | undefined, string | undefined])[] => [...region(title).querySelectorAll<HTMLElement>('[data-change]')].map((each) => [each.dataset.change, each.querySelector('button')?.textContent]);
    const isWritten = (row: number, ...others: readonly string[]): void => {
      const names = namesIn(HELP_TEXTS[language].moving[6]!.rows[row]!.join());
      expect([...new Set(used)].filter((name) => !names.includes(name) && !others.includes(name))).toEqual([]);
      used.length = 0;
    };
    const [stroke, layout, fuel] = [own.fields['cylinders.stroke'], own.fields.layout, own.fields.fuel];
    const { source, copy, run } = own.bench;
    const [cylinder, whole, parts] = [own.parts.cylinder, own.parts.whole, own.contents.parts];

    // 作りかけと同じとき。数は、移った先の「戻す」で
    push(own.modes.build);
    pick(source, own.bench.running(text.samples['idle-1']));
    push(copy);
    push(parts);
    push(cylinder);
    fill(stroke, '80');
    push(run);
    expect(changed()).toEqual([['cylinders.stroke', own.ownChanges.restore]]);
    used.length = 0;
    push(own.ownChanges.restore);
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: stroke }));
    push(own.entry.restore);
    push(run);
    expect(changed()).toEqual([]);
    isWritten(1, run);

    // 並びと燃料は、移った先に「戻す」が無いので、選び直す
    for (const [name, place, other, usual] of [
      [layout, 'layout', text.settings.layouts['4'], text.settings.layouts['1']],
      [fuel, 'fuel', own.fuels.hydrogen, own.fuels.gasoline],
    ] as const) {
      push(own.modes.build);
      push(whole);
      pick(name, other);
      push(run);
      expect(changed()).toContainEqual([place, own.ownChanges.restore]);
      used.length = 0;
      fireEvent.click(region(title).querySelector(`[data-change="${place}"] button`)!);
      settle();
      const select = screen.getByRole<HTMLSelectElement>('combobox', { name });
      expect([document.activeElement, select.parentElement!.querySelector('button')]).toEqual([select, null]);
      pick(name, usual);
      push(run);
      expect(changed()).toEqual([]);
      isWritten(1, run, usual);
    }

    // 燃料を替えて増えた値は、変えても、どちらの画面にも「戻す」が無い。燃料を選び直すと、無くなる（3bS-03）
    push(own.modes.build);
    push(whole);
    pick(fuel, own.fuels.hydrogen);
    push(own.parts.extra);
    fill(own.fields.hotSpot, '450');
    expect(screen.getByRole('textbox', { name: own.fields.hotSpot }).parentElement!.querySelector('button')).toBeNull();
    push(run);
    expect(changed()).toContainEqual(['hotSpot', undefined]);
    used.length = 0;
    push(own.modes.build);
    push(whole);
    pick(fuel, own.fuels.gasoline);
    push(run);
    expect(changed()).toEqual([]);
    isWritten(2, whole, run, own.fuels.gasoline);

    // 作りかけを直した後と、共有されたエンジンでは、出ない。写すと、戻せる
    for (const kind of ['直した後', '共有'] as const) {
      push(own.modes.build);
      push(cylinder);
      fill(stroke, '80');
      push(run);
      push(own.modes.build);
      fill(stroke, '90');
      push(own.modes.run);
      if (kind === '共有') {
        share((json) => (json.cylinders[0].stroke = 70));
        settle();
      }
      expect([kind, changed()]).toEqual([kind, [['cylinders.stroke', undefined]]]);
      used.length = 0;
      push(text.tabs.names.rebuild);
      push(own.ownRebuild.copy);
      push(cylinder);
      push(own.entry.restore);
      push(run);
      expect([kind, changed()]).toEqual([kind, []]);
      isWritten(3, cylinder, run, own.entry.restore);
    }
  });
});

describe('「作る」で、案内を開いて閉じる（BLD-10、HLP-03・04）', () => {
  it('作りかけも、書きかけの JSON も、元に戻す記録も変わらない。閉じると `?` に戻る', () => {
    show();
    enterBuild();
    openPart(t.parts.cylinder);
    type(t.fields['cylinders.stroke'], '80');
    openHelp();
    expect(document.activeElement!.closest('dialog')).toBe(dialog());
    // 案内を開いている間の ⌘Z は、後ろの作りかけを戻さない
    chord('z');
    pressEscape();
    expect([dialogOrNull(), document.activeElement]).toEqual([null, button(HELP_TEXTS.ja.open)]);
    expect((field(t.fields['cylinders.stroke']) as HTMLInputElement).value).toBe('80');
    write('{ とちゅう');
    openHelp();
    pressEscape();
    expect(jsonText()).toBe('{ とちゅう');
    press(t.bench.undo);
    press(t.bench.undo);
    expect(JSON.parse(jsonText()).cylinders).toEqual(full('idle-1').cylinders);
  });
});
