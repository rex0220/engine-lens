import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SampleId } from '../../src/samples';
import { settingsOf } from '../../src/share/experiment';
import { FIRST_LOOK } from '../../src/share/look';
import { BUILD_TEXTS, LANGUAGES, type Language, ROTARY_TEXTS, TEXTS } from '../../src/text';
import * as help from '../../src/text/help';
import { HELP_TABS, HELP_TEXTS, helpParts, type HelpSection, type HelpTab, README_URLS } from '../../src/text/help';
import { writtenOf } from '../../src/ui/model/opened';
import { createPlayer } from '../../src/ui/model/player';
import { HelpDialog } from '../../src/ui/panels/HelpDialog';
import { full } from '../definitions';
import { engineOf } from '../helpers';
import { background, button, choose, dialog, dialogOrNull, figure, history as records, meter, openHelp, pass, press, pressEscape, region, select, settle, show, slide, slider } from './page';
import { deliverClose, frame, isBooked, setCost } from './setup';

// 使い方の案内のボタンとダイアログ（HLP-01〜05、docs/architecture.md 5.13）。文は tests/help.test.ts。

// 描き直した回数を数えるために、印を読む関数に見張りを付ける
vi.mock('../../src/text/help', async (original) => {
  const actual = await original<typeof help>();
  return { ...actual, helpParts: vi.fn(actual.helpParts) };
});

const BOTH = Object.keys(LANGUAGES) as Language[];
/** 案内の文の、印の付いた名前 */
const NAME = /\[[^[\]"]+\]/g;
const plain = (text: string): string => text.replace(/[[\]]/g, '');
const content = (): HTMLElement => within(dialog()).getByRole('tabpanel');
const tab = (id: HelpTab, language: Language = 'ja'): HTMLElement => within(dialog()).getByRole('tab', { name: HELP_TEXTS[language].tabs[id] });
const chosen = (): string => within(dialog()).getByRole('tab', { selected: true }).textContent;
function scrollTo(top: number): void {
  content().scrollTop = top;
  fireEvent.scroll(content());
}
/** 選んだタブと、送った量 */
const reading = (): readonly [string, number] => [chosen(), content().scrollTop];
/** 案内の「閉じる」のボタン。× と、下の「閉じる」 */
const closers = (): readonly HTMLElement[] => within(dialog()).getAllByRole('button', { name: '閉じる' });
const J = HELP_TEXTS.ja.tabs;

const RECT = new DOMRect(100, 50, 400, 300);
beforeEach(() => {
  vi.spyOn(HTMLDialogElement.prototype, 'getBoundingClientRect').mockReturnValue(RECT);
  vi.spyOn(HTMLDialogElement.prototype, 'showModal');
});

describe('`?` のボタンと中身（HLP-01・02・05）', () => {
  it.each(BOTH)('%s: 題名の行の最後にあり、初めは閉じている。押すと、辞書の文が、漏れなく順に出る', (language) => {
    show();
    if (language === 'en') press('English');
    const texts = HELP_TEXTS[language];
    const mark = button(texts.open);
    expect([mark.textContent, mark.title, mark.getAttribute('aria-haspopup'), mark.closest('header') !== null, mark.nextElementSibling, mark.parentElement?.nextElementSibling]).toEqual(['?', texts.open, 'dialog', true, null, null]);
    expect(dialogOrNull()).toBeNull();

    openHelp(texts.open);
    // 後ろを操作できない開き方で、1 回だけ（StrictMode が、処理を 2 回行っても）
    expect(vi.mocked(HTMLDialogElement.prototype.showModal).mock.contexts).toEqual([dialog()]);
    expect(within(dialog()).getByRole('heading', { level: 2 }).id).toBe(dialog().getAttribute('aria-labelledby'));
    expect(within(dialog()).getAllByRole('tab').map(({ textContent }) => textContent)).toEqual(HELP_TABS.map((id) => texts.tabs[id]));
    expect(document.activeElement).toBe(tab('start', language));
    expect(within(dialog()).getByRole('tablist').getAttribute('aria-label')).toBe(texts.tabList);
    // 手順は、印を消しても並びとして読まれるように役割を書き、番号は二重に読ませない
    const steps = content().querySelector('ol')!;
    expect([steps.getAttribute('role'), [...steps.querySelectorAll('li > span')].map((mark) => mark.getAttribute('aria-hidden'))]).toEqual(['list', texts.start.steps.map(() => 'true')]);

    const told = (sections: readonly HelpSection[]): readonly string[] => sections.flatMap(({ heading, rows, note = '' }) => [heading, ...rows.flat(), note]);
    const { start } = texts;
    // 「エンジンと実験」は help-engines.test.tsx
    for (const id of HELP_TABS) {
      if (id === 'engines') continue;
      fireEvent.click(tab(id, language));
      const written = id === 'start' ? [start.intro, start.before, ...start.steps.flatMap(([action, result], i) => [`${i + 1}`, action, result]), ...start.notes] : told(texts[id]);
      expect(content().textContent).toBe(written.map(plain).join(''));
      expect(content().textContent).not.toMatch(/[[\]]/);
    }
    // 印の付いた名前だけが、目立つ
    expect([...content().querySelectorAll('strong')].map(({ textContent }) => textContent)).toContain(TEXTS[language].controls.throttle);
    const link = within(dialog()).getByRole('link');
    expect(link).toMatchObject({ href: README_URLS[language], target: '_blank', rel: 'noopener noreferrer', textContent: `${texts.readme} ${texts.newTab}` });
  });

  it.each(BOTH)('%s: 案内に書いた名前が、どれも、本当に画面に出る', (language) => {
    const t = TEXTS[language];
    const seen = new Set<string>();
    const look = (): void => {
      for (const each of document.querySelectorAll('body *')) {
        for (const text of [each.textContent, each.getAttribute('aria-label') ?? '', each.getAttribute('label') ?? '', ...[...each.childNodes].map(({ textContent }) => textContent ?? '')]) for (const mark of [/:$|\u200b/g, /^[▶⏸■◀] | ▶$|:$|\u200b/g]) seen.add(text.trim().replace(mark, ''));
      }
    };
    show();
    if (language === 'en') press('English');
    look();
    for (const name of Object.values(t.tabs.names)) {
      press(name);
      look();
    }
    // 燃えているところ、動いているところ、まとめて進めているところ
    press(t.tabs.names.values);
    press(t.figures.names.wave);
    for (let count = 0; count < 24; count += 1) press(t.controls.step);
    settle();
    look();
    press(t.figures.names.section);
    look();
    press(t.controls.run);
    look();
    press(t.controls.pause);
    settle();
    setCost(1);
    press(t.controls.skip(10));
    look();
    setCost(0);
    settle();
    // 標準と違う値と、前と後の表
    choose('light-flywheel-1', language);
    look();
    press(t.changes.action(t.changes.restart, t.settings.names.inertia));
    press(t.tabs.names.compare);
    fireEvent.click(document.querySelector('input[type="checkbox"]')!);
    look();
    // 2 気筒以上の画面。並びの図と、どの値の欄も
    choose('twin-1', language);
    press(t.tabs.names.rebuild);
    select(t.settings.names.layout, '2-180');
    press(t.rebuild.apply);
    press(t.figures.names.row);
    press(t.controls.step);
    settle();
    for (const name of Object.values(t.tabs.names)) {
      press(name);
      look();
    }
    // 自然着火を見る実験。軽油は、火を待っているところと、付いたところ
    const visit = (steps: number): void => {
      for (let count = 0; count < steps; count += 1) press(t.controls.step);
      settle();
      for (const name of [t.figures.names.section, t.figures.names.wave, ...Object.values(t.tabs.names)]) {
        press(name);
        look();
      }
    };
    choose('knock-1', language);
    press(t.changes.action(t.changes.restart, t.settings.names.octane));
    visit(50);
    choose('knock-1', language);
    press(t.figures.names.wave);
    select(t.wave.quantity, 'pressure');
    visit(26);
    press(t.changes.action(t.changes.restart, t.settings.names.octane));
    visit(50);
    choose('diesel-cold-1', language);
    press(t.changes.action(t.changes.restart, t.settings.names.ratio));
    visit(12);
    visit(1);
    // 水素の実験。火が付いて戻ったところと、直噴したところ
    choose('backfire-1', language);
    visit(3);
    press(t.tabs.names.rebuild);
    select(new RegExp(`^${t.settings.names.supply}`), 'direct');
    press(t.rebuild.apply);
    visit(15);
    // ベルトのずれの実験。当たったところ。大きい断面図の拡大の倍率も、案内と同じ
    choose('belt-1', language);
    for (let count = 0; count < 11; count += 1) press(t.controls.step);
    settle();
    press(t.figures.names.section);
    const [, zoom] = /×(\d+)/.exec(figure(new RegExp(`^${t.figures.names.section}`)).textContent)!;
    expect(HELP_TEXTS[language].screen[4]!.rows[0]!.join()).toContain(language === 'ja' ? `${zoom} 倍に拡大した図` : `enlarged ${zoom} times`);
    visit(0);
    // ロータリーの実験。並びをピストンに替えたときだけ出る行も
    choose('rotary-1', language);
    visit(3);
    press(ROTARY_TEXTS[language].figures.names.row);
    look();
    press(t.tabs.names.rebuild);
    select(t.settings.names.layout, '2-360');
    press(t.rebuild.apply);
    visit(1);
    // 「作る」と、自分のエンジン。誤りと未対応の両方がある作りかけも
    const b = BUILD_TEXTS[language];
    choose('idle-1', language);
    press(t.controls.step);
    press(b.modes.names.build);
    look();
    press(b.parts.extra);
    look();
    press(b.parts.cylinder);
    const field = (name: string): HTMLInputElement => screen.getByRole('textbox', { name });
    fireEvent.change(field(b.fields['cylinders.stroke']), { target: { value: '80' } });
    look();
    press(b.bench.run);
    press(t.controls.step);
    for (const name of Object.values(t.tabs.names)) {
      press(name);
      look();
    }
    press(b.modes.names.build);
    press(b.contents.json);
    const definition = JSON.parse(field(b.json.label).value);
    Object.assign(definition, { octane: 90, belt: { slip: 0, lift: 9 } });
    fireEvent.change(field(b.json.label), { target: { value: JSON.stringify(definition) } });
    look();
    fireEvent.change(field(b.json.label), { target: { value: '{' } });
    look();
    // ほかの人から届いた、自分のエンジンの URL
    const origin = { sample: 'idle-1' as const, settings: settingsOf('idle-1') };
    const written = writtenOf({ ...origin, origin, player: createPlayer(engineOf(full('idle-1'))), look: FIRST_LOOK });
    if (!written.ok) throw new Error(written.why);
    history.replaceState(null, '', `/#${written.text}`);
    fireEvent(window, new Event('hashchange'));
    look();
    press(t.tabs.names.rebuild); // 作りかけと違うエンジンなので、写すボタンになる（3bD-02）
    look();
    // 案内のタブ。中身は案内の文なので、タブの名前だけを見る
    openHelp(HELP_TEXTS[language].open);
    for (const { textContent } of within(dialog()).getAllByRole('tab')) seen.add(textContent);
    const names = new Set(JSON.stringify(HELP_TEXTS[language]).match(NAME)!.map((name) => name.slice(1, -1)));
    expect(names.size).toBeGreaterThan(50);
    expect([...names].filter((name) => !seen.has(name))).toEqual([]);
  });
});

describe('閉じる（HLP-04）', () => {
  type Point = readonly [x: number, y: number];
  const OUTSIDE: Point = [RECT.left - 10, 200];
  const INSIDE: Point = [300, 200];
  const at = ([x]: Point): Element => (x < RECT.left ? dialog() : content());
  /** 押して、離す。クリックは、押した所と離した所の、両方を含む要素に届く。captured は、指とペン: 離した出来事が、押した所の要素に届く */
  const drag = (from: Point, to: Point, captured = false, isPrimary = true): void => {
    const [down, up] = [at(from), at(to)];
    fireEvent.pointerDown(down, { isPrimary, clientX: from[0], clientY: from[1] });
    fireEvent.pointerUp(captured ? down : up, { isPrimary, clientX: to[0], clientY: to[1] });
    fireEvent.click(down === up ? down : dialog(), { clientX: to[0], clientY: to[1] });
  };
  const ways: readonly (readonly [string, () => void])[] = [
    ['×', () => fireEvent.click(closers()[0]!)],
    ['「閉じる」', () => fireEvent.click(closers()[1]!)],
    ['案内の外を押すこと', () => drag(OUTSIDE, OUTSIDE)],
    ['Esc', pressEscape],
    [
      'cancel の無い閉じ方',
      () => {
        dialog().close();
        deliverClose();
      },
    ],
  ];

  it.each(ways)('%s で閉じ、`?` にフォーカスが戻る。もう一度開ける', (_, close) => {
    show();
    openHelp();
    expect(closers().map(({ textContent }) => textContent)).toEqual(['×', '閉じる']);
    // 開いている間、後ろにはフォーカスを移せない。閉じてから、画面を送らずに戻す
    const mark = button('使い方');
    const seen: boolean[] = [];
    mark.addEventListener('focus', () => seen.push(dialogOrNull()?.open === true));
    const focus = vi.spyOn(mark, 'focus');
    for (let count = 0; count < 2; count += 1) {
      close();
      expect(dialogOrNull()).toBeNull();
      expect(document.activeElement).toBe(button('使い方'));
      expect(openHelp().open).toBe(true);
      deliverClose(); // 前のダイアログの close が後から届いても、いまの案内は開いたまま
      expect(dialogOrNull()).not.toBeNull();
    }
    expect([seen, focus.mock.calls]).toEqual([[false, false], [[{ preventScroll: true }], [{ preventScroll: true }]]]);
  });

  it('中で押して外で離しても、外で押して中で離しても、中のクリックでも、閉じない（指でも）', () => {
    show();
    const element = openHelp();
    for (const captured of [false, true]) {
      for (const [from, to] of [[INSIDE, OUTSIDE], [OUTSIDE, INSIDE], [INSIDE, INSIDE]] as const) drag(from, to, captured);
      expect([captured, element.open, dialogOrNull()]).toEqual([captured, true, element]);
    }
    // 中を押している間に、2 本目の指が外に触れても、初めの指だけで決める
    fireEvent.pointerDown(content(), { isPrimary: true, clientX: INSIDE[0], clientY: INSIDE[1] });
    drag(OUTSIDE, OUTSIDE, false, false);
    expect(dialogOrNull()).toBe(element);
    // クリックにならない押し方（右のボタンなど）を外でした後に、キーでタブを選んでも、閉じない
    fireEvent.pointerDown(element, { isPrimary: true, button: 2, clientX: OUTSIDE[0], clientY: OUTSIDE[1] });
    fireEvent.pointerUp(element, { isPrimary: true, button: 2, clientX: OUTSIDE[0], clientY: OUTSIDE[1] });
    fireEvent.click(tab('parts'), { detail: 0 });
    expect([dialogOrNull(), chosen()]).toEqual([element, J.parts]);
    // 外を押している間に、2 本目の指が中に触れても、初めの指だけで決める
    fireEvent.pointerDown(element, { isPrimary: true, clientX: OUTSIDE[0], clientY: OUTSIDE[1] });
    fireEvent.pointerDown(content(), { isPrimary: false, clientX: INSIDE[0], clientY: INSIDE[1] });
    fireEvent.pointerUp(content(), { isPrimary: false, clientX: INSIDE[0], clientY: INSIDE[1] });
    fireEvent.pointerUp(element, { isPrimary: true, clientX: OUTSIDE[0], clientY: OUTSIDE[1] });
    fireEvent.click(element);
    expect(dialogOrNull()).toBeNull();
    openHelp();
    drag(OUTSIDE, OUTSIDE, true);
    expect(dialogOrNull()).toBeNull();
  });

  it('上・下・左・右のどの外側でも閉じる。四角の端の中では閉じない', () => {
    show();
    openHelp();
    const click = (x: number, y: number): void => {
      fireEvent.pointerDown(dialog(), { isPrimary: true, clientX: x, clientY: y });
      fireEvent.pointerUp(dialog(), { isPrimary: true, clientX: x, clientY: y });
      fireEvent.click(dialog());
    };
    for (const [x, y] of [[100, 50], [499, 349]] as const) click(x, y);
    expect(dialogOrNull()).not.toBeNull();
    for (const [x, y] of [[99, 200], [500, 200], [300, 49], [300, 350]] as const) {
      click(x, y);
      expect([x, y, dialogOrNull()]).toEqual([x, y, null]);
      openHelp();
    }
  });

  it('閉じた知らせは 1 回だけ。送った直後で、scroll がまだ届いていなくても、いまの位置を渡す', () => {
    const onClose = vi.fn();
    render(<StrictMode><HelpDialog language="ja" start={{ tab: 'parts', top: 30 }} onClose={onClose} /></StrictMode>);
    expect(reading()).toEqual([J.parts, 30]);
    content().scrollTop = 194;
    pressEscape();
    deliverClose();
    expect(onClose.mock.calls).toEqual([[{ tab: 'parts', top: 194 }]]);
  });
});

describe('タブと、読んでいた位置（HLP-04）', () => {
  it('← → Home End で替わり、フォーカスも移る。ほかのキーと一緒なら、何もしない', () => {
    show();
    openHelp();
    const names = HELP_TABS.map((id) => J[id]);
    for (const [key, index] of [['ArrowLeft', 5], ['ArrowRight', 0], ['ArrowRight', 1], ['End', 5], ['ArrowLeft', 4], ['Home', 0]] as const) {
      expect([key, fireEvent.keyDown(document.activeElement!, { key })]).toEqual([key, false]);
      expect([key, chosen(), document.activeElement?.textContent]).toEqual([key, names[index], names[index]]);
      expect(within(dialog()).getAllByRole('tab').map(({ tabIndex }) => tabIndex)).toEqual(names.map((_, i) => (i === index ? 0 : -1)));
      const current = tab(HELP_TABS[index]!);
      expect([content().getAttribute('aria-labelledby'), current.getAttribute('aria-controls'), content().tabIndex]).toEqual([current.id, content().id, 0]);
    }
    for (const more of [{ ctrlKey: true }, { altKey: true }, { shiftKey: true }, { metaKey: true }, { key: 'ArrowDown' }]) expect(fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight', ...more })).toBe(true);
    expect(chosen()).toBe(names[0]);
    // クリックではフォーカスが移らないブラウザーでも、続けてキーで替えられる
    fireEvent.click(tab('moving'));
    expect(document.activeElement).toBe(tab('moving'));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(chosen()).toBe(J.parts);
  });

  it('閉じて開くと、同じタブの同じ位置。タブか言語を替えると頭から', () => {
    show();
    openHelp();
    fireEvent.click(tab('words'));
    scrollTo(120);
    for (let count = 0; count < 2; count += 1) {
      pressEscape();
      openHelp();
      expect(reading()).toEqual([J.words, 120]);
      expect(document.activeElement).toBe(tab('words'));
    }
    fireEvent.click(tab('words')); // 同じタブを押しても、動かない
    expect(reading()).toEqual([J.words, 120]);
    fireEvent.click(tab('parts'));
    expect(reading()).toEqual([J.parts, 0]);
    // 替えたすぐ後に、cancel の無い閉じ方をしても、前のタブの位置を覚えない
    dialog().close();
    deliverClose();
    openHelp();
    expect(reading()).toEqual([J.parts, 0]);
    scrollTo(90);
    pressEscape();
    press('English');
    openHelp('Help');
    expect(reading()).toEqual([HELP_TEXTS.en.tabs.parts, 0]);
    pressEscape();
    press('日本語');
    openHelp();
    expect(reading()).toEqual([J.parts, 0]);
  });

  it('cancel の無い閉じ方でも、送っていた位置を覚える', () => {
    show();
    openHelp();
    scrollTo(90);
    fireEvent.click(tab('start')); // 同じタブを押しても、忘れない
    const panel = content();
    dialog().close();
    panel.scrollTop = 0; // 閉じた後は 0 と読める。送ったことの知らせが、その後に届いても、忘れない
    fireEvent.scroll(panel);
    deliverClose();
    openHelp();
    expect(reading()).toEqual([J.start, 90]);
  });
});

describe('エンジンの状態・動き・履歴を変えない（HLP-03、1R-06）', () => {
  /** 案内を開き、読み、閉じ、また開いて閉じる。何回目の描画の前にするか */
  const using: Readonly<Record<number, () => void>> = {
    3: () => void openHelp(),
    5: () => fireEvent.click(tab('moving')),
    7: () => scrollTo(70),
    9: () => void fireEvent.keyDown(document.activeElement!, { key: 'End' }),
    14: pressEscape,
    15: deliverClose,
    18: () => void openHelp(),
    24: () => fireEvent.click(closers()[1]!),
  };
  interface Scene {
    /** 案内を使う前の操作 */
    readonly before: () => void;
    /** 使った後の操作。1 つごとに、画面を比べる */
    readonly after: readonly (() => void)[];
    /** 案内を使い終わっても、まだ動いているか */
    readonly moving?: boolean;
    readonly cost?: number;
  }
  const pushed = (name: string) => (): void => {
    press(name);
    settle();
  };
  const scenes: Readonly<Record<string, Scene>> = {
    '止まって、過去の位置にいる': {
      before: () => {
        for (let count = 0; count < 4; count += 1) press('Step ▶');
        settle();
        slide('負荷', 3);
        settle();
        press('Step ▶');
        slide('履歴', 2);
      },
      after: ['◀ Step Back', 'Step ▶', 'Step ▶', '次の行程'].map(pushed),
    },
    Run: { moving: true, before: () => press('▶ Run'), after: [pushed('⏸ Pause'), pushed('◀ Step Back')] },
    '`Step` の図が追いつく途中': { before: () => press('Step ▶'), after: [pushed('◀ Step Back')] },
    まとめて進めている途中: { moving: true, cost: 1, before: () => press('100 サイクル'), after: [pushed('■ 止める'), pushed('◀ Step Back')] },
    // キーで動かしてから 0.3 秒以内に開く。フォーカスが離れても、記録にする時は変わらない
    'Run の間に、つまみをキーで動かしたすぐ後': {
      moving: true,
      before: () => {
        press('▶ Run');
        pass(20);
        slider('負荷').focus();
        slide('負荷', 4);
      },
      after: [pushed('⏸ Pause'), pushed('◀ Step Back')],
    },
    '止まったまま、つまみをキーで動かしたすぐ後': {
      before: () => {
        press('Step ▶');
        settle();
        slider('負荷').focus();
        slide('負荷', 4);
      },
      after: [pushed('◀ Step Back')],
    },
  };
  const play = ({ before, after, moving = false, cost = 0 }: Scene, helped: boolean): readonly string[] => {
    show();
    setCost(cost);
    before();
    const seen: string[] = [background()];
    for (let count = 0; count < 30; count += 1) {
      if (helped) using[count]?.();
      frame();
      seen.push(background());
    }
    expect([dialogOrNull(), isBooked()]).toEqual([null, moving]);
    for (const operate of after) {
      operate();
      seen.push(background(), records(), meter('角度'));
    }
    cleanup();
    return seen;
  };

  it.each(Object.entries(scenes))('%s: 案内を使っても、使わないときと、どの描画でも同じ画面になる', (_, scene) => {
    const [without, withHelp] = [play(scene, false), play(scene, true)];
    expect(new Set(without).size).toBeGreaterThan(3);
    expect(withHelp).toEqual(without);
  });

  it('`Run` の間、後ろは描き直され、案内は描き直されない', () => {
    show();
    press('▶ Run');
    openHelp();
    frame();
    const drawn = vi.mocked(helpParts);
    drawn.mockClear();
    const before = background();
    pass(30);
    expect(background()).not.toBe(before);
    expect(drawn).not.toHaveBeenCalled();
    fireEvent.click(tab('parts'));
    expect(drawn).toHaveBeenCalled();
  });

  it('開いたまま、アドレスの `#` の後ろが替わると、後ろの画面だけが替わる', () => {
    show();
    openHelp();
    fireEvent.click(tab('screen'));
    scrollTo(80);
    history.replaceState(null, '', '/#v=1&e=kick-start-1');
    fireEvent(window, new Event('hashchange'));
    expect(meter('角度')).toBe('180°');
    expect([dialog().open, ...reading()]).toEqual([true, J.screen, 80]);
  });
});

describe('「始める前に」（HLP-02・06）', () => {
  const modes = BUILD_TEXTS.ja.modes.names;
  /** 案内に書いたとおり: 「作る」を開いているなら「動かす」に戻り、ほかの実験を一度選んでから、標準のアイドルを選び直す */
  const prepare = (): void => {
    expect(helpParts(HELP_TEXTS.ja.start.before).filter(({ kind }) => kind === 'name').map(({ text }) => text)).toEqual(['作る', '動かす', '実験', '標準のアイドル', '速さ']);
    if (screen.queryByRole('region', { name: '操作' }) === null) press(modes.run);
    choose('balancer-1');
    choose('idle-1');
  };
  const rebuildTo = (value: string): void => {
    press('組み替え');
    fireEvent.change(within(region('値の欄')).getByRole('textbox', { name: '圧縮比' }), { target: { value } });
    press(TEXTS.ja.rebuild.apply);
  };
  const states: Readonly<Record<string, () => void>> = {
    組み替えて動かした後: () => {
      rebuildTo('8');
      press('100 サイクル');
      settle();
    },
    '操作を変えて、過去の位置にいる': () => {
      press('Step ▶');
      slide('負荷', 5);
      settle();
      press('Step ▶');
      slide('履歴', 1);
    },
    '`Run` の途中で、つまみの値がまだ記録になっていない': () => {
      press('▶ Run');
      pass(40);
      slide('進角', 40);
    },
    まとめて進めている途中: () => {
      setCost(1);
      press('100 サイクル');
      pass(3);
      setCost(0);
    },
    '共有 URL から開いた': () => {
      history.replaceState(null, '', '/#v=1&e=idle-1&set=inertia:0.02,load:2');
      fireEvent(window, new Event('hashchange'));
    },
    速さを変えて動かした後: () => {
      press('1/10');
      press('Step ▶');
      settle();
    },
    '動かした後に、「作る」の画面を開いている': () => {
      press('Step ▶');
      settle();
      press(modes.build);
    },
  };

  it.each(Object.entries(states))('%s: 書いたとおりにすれば、開いたばかりと同じに始められる', (_, reach) => {
    const now = (): readonly unknown[] => {
      if (screen.queryByRole('region', { name: '操作' }) === null) return ['「作る」の画面'];
      return [
        ...['操作', '標準と違う値', '解説', '計測'].map((name) => region(name).textContent),
        ...[...region('操作').querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input')].map((each) => [each.value, each.disabled, 'checked' in each && each.checked]),
        records(),
        location.hash,
      ];
    };
    show();
    const fresh = now();
    reach();
    expect(now()).not.toEqual(fresh);
    prepare();
    expect(now()).toEqual(fresh);
  });
});

describe('手順（HLP-06 のうち、画面の文字で分かるところ）', () => {
  const go = (name: string): void => {
    press(name);
    settle();
  };
  /** 「前と後」の行の、前と後 */
  const comparedIn = (language: Language) => (name: string): readonly string[] => {
    const t = TEXTS[language];
    press(t.tabs.names.compare);
    const row = [...region(t.tabs.title).querySelectorAll('tr')].find(({ children }) => children[0]?.textContent === name);
    return row === undefined ? [] : [...row.children].slice(1).map(({ textContent }) => textContent);
  };

  it.each(BOTH)('%s: ベルトのずれの 3 つの手順を、書いたとおりに押すと、書いたとおりになる', (language) => {
    const t = TEXTS[language];
    const steps = HELP_TEXTS[language].start.steps.slice(17, 20).map((texts) => texts.join());
    expect(steps).toHaveLength(3);
    const compared = comparedIn(language);
    const cutaway = (): SVGSVGElement => figure(new RegExp(`^${t.figures.names.section}`));
    show();
    if (language === 'en') press('English');

    choose('belt-1', language);
    go(t.controls.nextStroke);
    const [, angle] = (language === 'ja' ? /排気行程の ([\d.]+°) で/ : /At ([\d.]+°) in the exhaust stroke/).exec(steps[0]!)!;
    expect(region(t.story.title).textContent).toContain(language === 'ja' ? `${angle} で、排気弁がピストンに当たりました。` : `At ${angle}, the exhaust valve hit the piston.`);
    expect(cutaway().querySelectorAll('[data-part="collision"]')).toHaveLength(1);

    go(t.changes.action(t.changes.restart, t.settings.names.slip));
    go(t.controls.skip(100));
    const [hit, apart] = compared(t.valves.title);
    expect([hit!.includes(angle!), /[\d.]+ mm/.exec(apart!)![0]]).toEqual([true, /7\.\d+ mm/.exec(steps[1]!)![0]]);
    expect(compared(t.settings.names.slip)).toEqual([t.settings.slip(5), t.settings.slip(0)]);
    expect(steps[1]).toContain(`[${t.settings.slip(0)}]`);

    // 1 コマずつ増やす。「前」には、1 つ前のずれの結果が残る
    const rpms = [...steps[2]!.matchAll(/[\d,]+ rpm/g)].map(([rpm]) => rpm);
    expect(rpms).toHaveLength(3);
    for (const teeth of [1, 2, 3]) {
      press(t.tabs.names.rebuild);
      select(new RegExp(`^${t.settings.names.slip}`), String(teeth));
      press(t.rebuild.apply);
      go(t.controls.skip(100));
      expect(compared(t.settings.names.slip)).toEqual([t.settings.slip(teeth - 1), t.settings.slip(teeth)]);
      expect(steps[2]).toContain(`[${t.settings.slip(teeth)}]`);
      if (teeth < 3) expect(compared(t.compare.speed)).toEqual([rpms[teeth - 1], rpms[teeth]]);
    }
    const [none, reversed] = compared(t.compare.zero.name);
    const [, cycle] = (language === 'ja' ? /([\d]+) サイクル目の圧縮/ : /compression of cycle (\d+)/).exec(steps[2]!)!;
    expect([none, reversed!.includes(t.story.cycle.nth(cycle!)), reversed!.toLowerCase()]).toEqual([t.compare.zero.none, true, expect.stringContaining(language === 'ja' ? '逆転' : 'revers')]);
  });

  it.each(BOTH)('%s: 水素の 3 つの手順を、書いたとおりに押すと、書いたとおりになる', (language) => {
    const t = TEXTS[language];
    const steps = HELP_TEXTS[language].start.steps.slice(14, 17).map((texts) => texts.join());
    const compared = comparedIn(language);
    const story = (): string => region(t.story.title).textContent;
    const milligrams = (text: string): number => Number(/([\d.]+) mg/.exec(text)![1]);
    show();
    if (language === 'en') press('English');

    choose('backfire-1', language);
    go(t.controls.skip(10));
    expect(steps[0]).toContain(`[${t.controls.landmarks.backfire}]`);
    expect(steps[0]).toContain(language === 'ja' ? '3 回続けて押して' : 'three times');
    for (let i = 0; i < 3; i += 1) go(t.controls.landmarks.backfire);
    go(t.controls.step);
    const [, angle, returned] = (language === 'ja' ? /([\d.]+°) で火が付き、([\d.]+ mg)/ : /ignites at ([\d.]+°), and ([\d.]+ mg)/).exec(steps[0]!)!;
    expect(story()).toContain(language === 'ja' ? `${angle} で、熱い所に触れた混合気に火が付きました` : `At ${angle}, the mixture touching the hot spot ignited`);
    expect(story()).toContain(language === 'ja' ? `${returned} のガスが吸気側へ戻りました` : `${returned} of gas went back into the intake`);

    press(t.tabs.names.rebuild);
    select(new RegExp(`^${t.settings.names.supply}`), 'direct');
    press(t.rebuild.apply);
    go(t.controls.skip(10));
    const [before, after] = compared(t.compare.backfire.name);
    expect([before!.includes(t.compare.backfire.none), milligrams(before!) > 0, after]).toEqual([false, true, t.compare.backfire.none]);
    expect(steps[1]).toContain(`[${after}]`);

    go(t.changes.action(t.changes.restart, t.settings.names.supply));
    go(t.changes.action(t.changes.restart, t.settings.names.spot));
    go(t.controls.skip(10));
    expect(compared(t.compare.backfire.name)).toEqual([t.compare.backfire.none, t.compare.backfire.none]);
    expect(compared(t.settings.names.supply)).toEqual([t.settings.supplies.direct, t.settings.supplies.port]);
    const [straight, mixed] = compared(t.compare.charge.name);
    expect(milligrams(mixed!)).toBeLessThan(milligrams(straight!));
  });

  /** ロータリーと、直列 2 気筒（360°）の、「前と後」の割合 */
  const share = (text: string): string => /[\d.]+%/.exec(text)![0];
  /** 「組み替え」の値を選んで、始めからやり直す */
  const rebuild = (language: Language, layout: string, changes: Readonly<Record<string, number>> = {}): void => {
    const t = TEXTS[language];
    press(t.tabs.names.rebuild);
    select(t.settings.names.layout, layout);
    const form = within(region(t.tabs.title));
    for (const [name, value] of Object.entries(changes)) fireEvent.change(form.getByRole('textbox', { name: new RegExp(`^${name}`) }), { target: { value: String(value) } });
    press(t.rebuild.apply);
  };

  it.each(BOTH)('%s: ロータリーの 3 つの手順を、書いたとおりに押すと、書いたとおりになる（UI-20・22、PHY-19）', (language) => {
    const [t, r] = [TEXTS[language], ROTARY_TEXTS[language]];
    const steps = HELP_TEXTS[language].start.steps.slice(20, 23).map((texts) => texts.join());
    expect(steps).toHaveLength(3);
    const compared = comparedIn(language);
    const cutaway = (): SVGSVGElement => figure(new RegExp(`^${t.figures.names.section}`));
    show();
    if (language === 'en') press('English');

    choose('rotary-1', language);
    press(t.figures.names.section);
    // A 室が 4 つの行程を順に進み、ほかの 2 つの部屋は、いつも別の行程にある
    const strokes: string[] = [];
    for (let count = 0; count < 4; count += 1) {
      go(t.controls.step);
      const now = [1, 2, 3].map((n) => new RegExp(`${r.cylinder.name(n)}(?:: |は)(${Object.values(t.strokes).join('|')})`).exec(cutaway().getAttribute('aria-label')!)![1]!);
      expect(new Set(now).size).toBe(3);
      strokes.push(now[0]!);
      go(t.controls.nextStroke);
    }
    expect(strokes).toEqual(Object.values(t.strokes));
    for (const stroke of strokes) expect(steps[0]).toContain(`[${stroke}]`);

    go(t.controls.skip(10));
    rebuild(language, '2-360');
    go(t.controls.skip(10));
    const [rotary, twin] = compared(t.compare.heat.wall);
    expect([rotary, twin].map((text) => steps[1]!.includes(share(text!)))).toEqual([true, true]);
    const [mine, other] = compared(t.compare.swing);
    expect(parseFloat(mine!)).toBeGreaterThan(parseFloat(other!));

    rebuild(language, 'rotary', { [t.settings.names.weight]: 0 });
    go(t.controls.skip(10));
    press(t.tabs.names.vibration);
    const table = within(region(t.tabs.title)).getByRole('table');
    const rows = [...table.querySelectorAll('tbody tr')].map((row) => [...row.children].map(({ textContent }) => textContent));
    expect(rows).toHaveLength(4);
    // 一次は、上下も横も、おもり無しと同じだけ残る。二次は、もともと 0
    for (const [index, [, bare, now]] of rows.entries()) expect([now, parseFloat(bare!) > 0]).toEqual([bare, index < 2]);
    choose('rotary-1', language);
    go(t.controls.skip(10));
    for (const row of table.isConnected ? table.querySelectorAll('tbody tr') : region(t.tabs.title).querySelectorAll('tbody tr')) expect(parseFloat(row.children[2]!.textContent)).toBe(0);
  });

  it.each(BOTH)('%s: 圧縮比と、壁へ逃げる熱の手順を、書いたとおりに押すと、書いた割合が出る（3aB-05、UI-22）', (language) => {
    const t = TEXTS[language];
    const [, text] = HELP_TEXTS[language].words[5]!.rows[7]!;
    const [low, high] = [...text.matchAll(/[\d.]+%/g)].map(([each]) => each);
    const compared = comparedIn(language);
    show();
    if (language === 'en') press('English');
    choose('rotary-1', language);
    for (const [ratio, told] of [[4, low], [14, high]] as const) {
      rebuild(language, 'rotary', { [t.settings.names.ratio]: ratio });
      for (let count = 0; count < 3; count += 1) go(t.controls.skip(10));
      rebuild(language, '2-360');
      go(t.controls.skip(10));
      expect(share(compared(t.compare.heat.wall)[0]!)).toBe(told);
      expect(compared(t.settings.names.layout)).toEqual([t.settings.layouts.rotary, t.settings.layouts['2-360']]);
    }
  });

  /** 選び直しても残る、速さと、図と、波形の縦軸（1F-02） */
  const kept = (): readonly unknown[] => ['1/10', '断面図'].map((name) => button(name).getAttribute('aria-pressed'));
  const starts: Readonly<Record<string, () => void>> = {
    開いたばかり: () => {},
    '速さ・図・縦軸を変えて動かし、実験を選び直した後': () => {
      press('1/10');
      press('波形');
      select('波形の縦軸', 'pressure');
      press('Step ▶');
      settle();
      choose('balancer-1');
      choose('idle-1');
      expect(kept()).toEqual(['true', 'false']);
    },
    '共有 URL から開いて、実験を選び直した後': () => {
      history.replaceState(null, '', '/#v=1&e=kick-start-1&fig=pv&wave=speed');
      fireEvent(window, new Event('hashchange'));
      expect(meter('角度')).toBe('180°');
      choose('balancer-1');
      choose('idle-1');
    },
  };
  it.each(Object.entries(starts))('%s: 書いたとおりに押すと、書いたとおりになる', (_, reach) => {
    const T = TEXTS.ja;
    const steps = HELP_TEXTS.ja.start.steps.map((texts) => texts.join());
    const angle = (): string => meter('角度');
    const heading = (): string => within(region('解説')).getByRole('heading').textContent;
    const step = (name: string, count = 1): void => {
      for (let i = 0; i < count; i += 1) {
        press(name);
        settle();
      }
    };
    show();
    reach();
    step('Step ▶');
    expect(angle()).toBe('15°');
    const strokes: string[] = [];
    for (let i = 0; i < Number(/(\d+) 回押す/.exec(steps[1]!)![1]); i += 1) {
      step('次の行程');
      strokes.push(heading());
    }
    expect(strokes.map((each) => /の(..)行程/.exec(each)?.[1])).toEqual(['吸気', '圧縮', '膨張', '排気']);
    step('点火');
    expect(angle()).toBe('345°');
    step('Step ▶');
    expect(region('解説').textContent).toContain('350° で点火しました');
    step('Step ▶'); // 続けて押す
    expect(angle()).toBe('375°');
    step('◀ Step Back');
    expect(angle()).toBe('360°');
    press('▶ Run');
    pass(200);
    step('⏸ Pause');
    step('波形');
    const axis = screen.getByRole<HTMLSelectElement>('combobox', { name: '波形の縦軸' });
    const isOther = axis.value !== 'torque';
    expect(isOther).toBe(reach !== starts['開いたばかり']);
    if (isOther) select('波形の縦軸', 'torque'); // 「ほかの線が出たら、[正味トルク] を選びます」
    expect(steps[5]).toContain('ほかの線が出たら、[正味トルク] を選びます');
    expect(document.querySelector('.figure')!.textContent).toContain(T.wave.torqueNote);

    choose('light-flywheel-1' satisfies SampleId);
    press('▶ Run');
    settle(); // 15 秒ほどで、ひとりでに止まる
    expect([heading().includes('で停止'), button('▶ Run').disabled]).toEqual([true, false]);
    step(T.changes.action(T.changes.restart, T.settings.names.inertia));
    press('▶ Run');
    pass(1500);
    expect(button('⏸ Pause')).toBeDefined();
    press('前と後');
    const rows = [...region('値の欄').querySelectorAll('tr')].map(({ textContent }) => textContent);
    expect(rows.find((row) => row.startsWith(T.compare.zero.name))).toMatch(/で逆転（点火の前）なっていない$/);

    // 1 気筒の結果を残して、4 気筒と比べる
    const compared = (name: string): readonly string[] => {
      press('前と後');
      const row = [...region('値の欄').querySelectorAll('tr')].find(({ children }) => children[0]?.textContent === name);
      return row === undefined ? [] : [...row.children].slice(1).map(({ textContent }) => textContent);
    };
    choose('idle-1' satisfies SampleId);
    step('10 サイクル');
    expect([meter('角度'), heading().startsWith('10 サイクル目')]).toEqual(['0°', true]);
    expect(compared(T.compare.swing)).toEqual([]); // まだ、組み替えていない
    press('組み替え');
    select(T.settings.names.layout, '4');
    press(T.rebuild.apply);
    expect(screen.getAllByRole('button', { name: /^\d 番$/ })).toHaveLength(4);
    step('10 サイクル');
    const [one, four] = compared(T.compare.swing).map((text) => Number(/^([\d.]+)%$/.exec(text)![1]));
    expect(Math.round(one! / four!)).toBe(3);
    expect(steps[9]).toContain('1 気筒の 3 分の 1 ほど');
    // 並びを替え続けても、前の結果は残る。実験を選び直すと、消える（動かし方の「並びを比べる」）
    press('組み替え');
    select(T.settings.names.layout, '6');
    press(T.rebuild.apply);
    expect(compared(T.settings.names.layout)).toEqual([T.settings.layouts['4'], T.settings.layouts['6']]);
    choose('six-1' satisfies SampleId);
    expect(compared(T.settings.names.layout)).toEqual([]);
    expect(region('値の欄').textContent).toContain(T.compare.none);
  });
});

