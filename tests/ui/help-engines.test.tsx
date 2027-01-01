import { fireEvent, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FUELS } from '../../src/engine';
import { type Model, MODELS } from '../../src/samples';
import { LANGUAGES, type Language, TEXTS } from '../../src/text';
import { HELP_TEXTS } from '../../src/text/help';
import { dialog, openHelp, press, pressEscape, show } from './page';

// 使い方の案内の「エンジンと実験」のタブ（HLP-04・07〜11、docs/architecture.md 12.3）。文の中身は tests/help-engines.test.ts。

const BOTH = Object.keys(LANGUAGES) as Language[];
const KINDS = Object.keys(MODELS) as Model[];
const plain = (text: string): string => text.replace(/[[\]]/g, '');
const content = (): HTMLElement => within(dialog()).getByRole('tabpanel');
/** 目次の名前。燃料の比べと、選ぶ欄の順の、5 つの種類 */
const placesIn = (language: Language): readonly string[] => [HELP_TEXTS[language].engines.fuels.heading, ...KINDS.map((kind) => TEXTS[language].models[kind])];
const contents = (language: Language = 'ja'): HTMLElement => within(content()).getByRole('navigation', { name: HELP_TEXTS[language].engines.contents });
const heading = (name: string): HTMLElement => within(content()).getByRole('heading', { level: 3, name });
function openEngines(language: Language = 'ja'): void {
  openHelp(HELP_TEXTS[language].open);
  fireEvent.click(within(dialog()).getByRole('tab', { name: HELP_TEXTS[language].tabs.engines }));
}
function showIn(language: Language): void {
  show();
  if (language === 'en') press('English');
  openEngines(language);
}

/** そこまで送った要素。並びは分からないので、どれを、どう送ったかを見る */
const sent: (readonly [element: Element, where: unknown])[] = [];
beforeEach(() => {
  sent.length = 0;
  vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element, where) {
    sent.push([this, where]);
  });
});

describe('「エンジンと実験」の中身（HLP-07〜10）', () => {
  it.each(BOTH)('%s: 2 つ目のタブにあり、辞書の文が、漏れなく順に出る。実験は、選ぶ欄と同じ分け方と順', (language) => {
    showIn(language);
    expect(within(dialog()).getAllByRole('tab').map(({ textContent }) => textContent).indexOf(HELP_TEXTS[language].tabs.engines)).toBe(1);
    const { intro, back, labels, fuels, features, experiments, note } = HELP_TEXTS[language].engines;
    const { models, samples } = TEXTS[language];
    const headed = (name: string): readonly string[] => [name, back, ` ${name}`];
    const names = FUELS.map((fuel) => fuels.names[fuel]);
    const written = [
      ...placesIn(language),
      intro,
      ...headed(fuels.heading),
      fuels.item,
      ...names,
      ...fuels.rows.flatMap(([name, values]) => [name, ...FUELS.flatMap((fuel) => [fuels.names[fuel], values[fuel]])]),
      ...fuels.notes,
      ...KINDS.flatMap((kind) => {
        const { what, good, weak, real } = features[kind];
        const told = MODELS[kind].flatMap((id) => [samples[id], experiments[id].text, labels.look, experiments[id].look, labels.why, experiments[id].why]);
        return [...headed(models[kind]), what, labels.good, good, labels.weak, weak, ...(real === undefined ? [] : [labels.real, real]), ...told];
      }),
      note,
    ];
    expect(content().textContent).toBe(written.map(plain).join(''));
    expect(content().textContent).not.toMatch(/[[\]]/);
    // 選ぶ欄の、組の名前と、その中の実験
    const picker = [...document.querySelectorAll('header optgroup')].map((group) => [group.getAttribute('label'), [...group.querySelectorAll('option')].map(({ textContent }) => textContent)]);
    const shown = within(content()).getAllByRole('region').slice(1).map((section) => [within(section).getByRole('heading').textContent, [...section.querySelectorAll('dt')].map(({ textContent }) => textContent)]);
    expect(shown).toEqual(picker);
    expect(shown.flatMap(([, ids]) => ids)).toHaveLength(15);
    // 「はじめに」には、実験の節が無く、どこにあるかの知らせがある
    fireEvent.click(within(dialog()).getByRole('tab', { name: HELP_TEXTS[language].tabs.start }));
    expect([content().querySelector('dl'), content().querySelector('h3')]).toEqual([null, null]);
    expect([...content().querySelector('p')!.querySelectorAll('strong')].map(({ textContent }) => textContent)).toContain(HELP_TEXTS[language].tabs.engines);
  });

  it.each(BOTH)('%s: 燃料の比べは、狭い窓で並べ方を替えても、表として読まれる（HLP-08）', (language) => {
    showIn(language);
    const { item, names, rows } = HELP_TEXTS[language].engines.fuels;
    const table = within(content()).getByRole('table');
    // 見た目の並べ方を替えると、役割を失うブラウザーがあるので、どれにも書いてある
    const roles = { table: 'table', thead: 'rowgroup', tbody: 'rowgroup', tr: 'row', td: 'cell' };
    for (const [name, role] of Object.entries(roles)) for (const each of [table, ...table.querySelectorAll('*')].filter(({ localName }) => localName === name)) expect([name, each.getAttribute('role')]).toEqual([name, role]);
    expect([...table.querySelectorAll('thead th')].map((each) => [each.getAttribute('role'), each.getAttribute('scope'), each.textContent])).toEqual([item, ...FUELS.map((fuel) => names[fuel])].map((name) => ['columnheader', 'col', name]));
    expect([...table.querySelectorAll('tbody th')].map((each) => [each.getAttribute('role'), each.getAttribute('scope'), each.textContent])).toEqual(rows.map(([name]) => ['rowheader', 'row', name]));
    // 狭い窓だけに出す燃料の名前は、列の見出しと重なるので、読ませない
    for (const cell of table.querySelectorAll('td')) expect([cell.children.length, cell.firstElementChild!.getAttribute('aria-hidden'), cell.lastElementChild!.getAttribute('aria-hidden')]).toEqual([2, 'true', null]);
    expect(table.querySelectorAll('td')).toHaveLength(rows.length * FUELS.length);
  });
});

describe('目次（HLP-07・11、AD-68）', () => {
  it.each(BOTH)('%s: どのボタンでも、その見出しまで送り、フォーカスも移る。「目次へ」で戻る。アドレスは変わらない', (language) => {
    showIn(language);
    const before = [location.href, history.length];
    const places = placesIn(language);
    expect(within(contents(language)).getAllByRole('button').map(({ textContent }) => textContent)).toEqual(places);
    expect(within(content()).queryAllByRole('link')).toEqual([]);
    for (const name of places) {
      sent.length = 0;
      const entry = within(contents(language)).getByRole('button', { name });
      fireEvent.click(entry);
      expect(sent).toEqual([[heading(name), { block: 'start' }]]);
      expect(document.activeElement).toBe(heading(name));
      // 見出しは、Tab では止まらない
      expect(heading(name).tabIndex).toBe(-1);
      // 読み上げの名前に、見出しの名前が入る（4B-02）
      const back = within(heading(name).parentElement!).getByRole('button', { name: `${HELP_TEXTS[language].engines.back} ${name}` });
      // どちらのボタンも、Tab で止まる（4B-03）
      expect([entry.tabIndex, back.tabIndex]).toEqual([0, 0]);
      fireEvent.click(back);
      expect(sent.at(-1)).toEqual([contents(language), { block: 'start' }]);
      expect(document.activeElement).toBe(contents(language));
    }
    expect([location.href, history.length]).toEqual(before);
  });

  it('見出しの ID は、案内の中で重ならず、欄の名前になる', () => {
    showIn('ja');
    const ids = [...dialog().querySelectorAll('[id]')].map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(within(content()).getAllByRole('region').map((section) => document.getElementById(section.getAttribute('aria-labelledby')!)!.textContent)).toEqual(placesIn('ja'));
  });

  it('閉じて開くと、このタブの続きから出る。フォーカスはタブに戻る（HLP-04）', () => {
    showIn('ja');
    fireEvent.click(within(contents()).getByRole('button', { name: TEXTS.ja.models.rotary }));
    content().scrollTop = 2400;
    fireEvent.scroll(content());
    pressEscape();
    openHelp();
    const chosen = within(dialog()).getByRole('tab', { selected: true });
    expect([chosen.textContent, content().scrollTop, document.activeElement]).toEqual([HELP_TEXTS.ja.tabs.engines, 2400, chosen]);
  });
});
