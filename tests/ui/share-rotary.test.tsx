import { act, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { FIRST_LOOK, type Look } from '../../src/share/look';
import { ROTARY_TEXTS } from '../../src/text';
import { textOf } from '../../src/ui/model/opened';
import { createPlayer } from '../../src/ui/model/player';
import { ROTARY, SAMPLE_IDS } from '../helpers';
import { built } from '../shared';
import { button, choose, figure, history as records, meter, press, region, select, settle, show, slide, slider } from './page';

// ロータリーの、共有 URL の画面（SHR-01〜05、UI-11・20、docs/architecture.md 10.7・10.9）。書き方と検査は share-rotary.test.ts。

const { ja } = ROTARY_TEXTS;
const APPLY = 'この値で、始めからやり直す';
const copied: string[] = [];
beforeEach(() => {
  copied.length = 0;
  const clipboard = { writeText: (text: string): Promise<void> => (copied.push(text), Promise.resolve()) };
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });
});
const copy = async (): Promise<string> => {
  press('URL をコピー');
  await act(async () => {});
  return copied.at(-1)!.split('#')[1]!;
};
function goTo(text: string): void {
  history.replaceState(null, '', text === '' ? '/' : `/#${text}`);
  fireEvent(window, new Event('hashchange'));
}
function step(count: number, name = 'Step ▶'): void {
  for (let i = 0; i < count; i += 1) press(name);
  settle();
}
/** `count` 区間進めた記録の、`#` の後ろの文字 */
function textAt(count: number, look: Look = FIRST_LOOK): string {
  const { settings, engine } = built(ROTARY);
  const player = createPlayer(engine);
  for (let i = 0; i < count; i += 1) player.step();
  return textOf({ sample: ROTARY, settings, player, look })!;
}
const sample = (): string => screen.getByRole<HTMLSelectElement>('combobox', { name: /^実験/ }).value;
const notice = (): string | null => screen.queryByRole('alert')?.textContent ?? null;
const chosen = (): string | undefined => screen.queryAllByRole('button', { name: /^[A-C] 室$/ }).find((each) => each.getAttribute('aria-pressed') === 'true')?.textContent;
/** 値の欄の値。「行程ごとの勢い」の表は、URL には直前の 1 区間しか無いので、行程の途中では違う。ここには入れない */
const readings = (): readonly string[] => [...region('値の欄').querySelectorAll('dt')].map((each) => `${each.textContent} ${each.nextElementSibling!.textContent}`);
/** 履歴の数のほかの、見えるもの */
const seen = (): readonly unknown[] => [
  sample(), chosen(), figure().getAttribute('aria-label'), figure().textContent, region('解説').textContent, readings(), region('標準と違う値').textContent, region('計測').textContent,
  ...within(region('操作')).getAllByRole<HTMLInputElement>('slider').filter((each) => each !== slider('履歴')).map((each) => each.value),
  within(region('操作')).getByRole<HTMLInputElement>('checkbox', { name: '点火する' }).checked,
];

describe('ロータリーの URL を開く（SHR-03・04、UI-11・20）', () => {
  it('選んだ部屋・図・欄で開き、直前の記録の解説が、部屋の言葉で出る。1 つだけ戻れる', () => {
    history.replaceState(null, '', `/#${textAt(37, { figure: 'row', wave: 'pressure', tab: 'values', cylinder: 2 })}`);
    show();
    expect([sample(), records(), chosen(), meter('C 室の角度'), notice()]).toEqual([ROTARY, '1 / 1', 'C', '915°', null]);
    expect(button('行程の一覧').getAttribute('aria-pressed')).toBe('true');
    expect(figure().getAttribute('aria-label')).toBe('断面図: A 室は膨張、燃焼中。B 室は吸気。C 室は排気。');
    expect(region('解説').textContent).toContain('C 室');
    expect(region('値の欄').textContent).toContain(ja.values.rotary.title);
    press('A 室');
    expect(meter('A 室の角度')).toBe('555°');
    step(1, '◀ Step Back');
    expect([records(), meter('A 室の角度'), button('◀ Step Back').disabled]).toEqual(['0 / 1', '540°', true]);
    step(1);
    expect(figure().getAttribute('aria-label')).toBe('断面図: A 室は膨張、燃焼中。B 室は吸気。C 室は排気。');
  });

  it('短い URL は、どの実験でも、その初めを開く。開けないロータリーの URL は、画面をそのままにして、わけを知らせる（SHR-02・05）', () => {
    show();
    for (const id of SAMPLE_IDS) {
      goTo(`v=1&e=${id}`);
      expect([sample(), records(), notice()]).toEqual([id, '0 / 0', null]);
    }
    const last = SAMPLE_IDS.at(-1)!;
    const { unreadable, impossible, 'out-of-range': outside, 'unknown-sample': unknown } = ja.share.problems;
    for (const [text, told] of [
      ['e=rotary-1&set=ratio:15', outside], ['e=rotary-1&set=shaft:0.5', outside], ['e=rotary-1&set=from:kick', outside], ['e=idle-1&set=layout:rotary,ratio:18', outside],
      ['e=knock-1&set=layout:rotary', unreadable], ['e=rotary-1&cyl=4', unreadable], ['e=rotary-2', unknown],
      [textAt(3).replace('v=1&', '').replace(/(now=0),45,/, '$1,1080,'), impossible],
    ] as const) {
      goTo(`v=1&${text}`);
      expect([text, sample(), notice()?.includes(told), notice()?.includes(ja.share.instead.same)]).toEqual([text, last, true, true]);
    }
  });

  it('並びだけを替えた URL は、もとの実験の質量とおもりで開き、「標準と違う値」に出る（10.7）', () => {
    show();
    goTo('v=1&e=idle-1&set=layout:rotary');
    expect([sample(), chosen(), notice()]).toEqual(['idle-1', 'A', null]);
    const changes = region('標準と違う値').textContent;
    for (const word of ['気筒の並び ロータリー', 'ローターの質量 0.25 kg（標準 0.84）', '釣り合いおもり 50%（標準 100%）']) expect(changes).toContain(word);
  });
});

describe('操作と URL の往復（SHR-01・03、UI-22）', () => {
  it('途中と過去の位置で操作し、部屋と図を選んでコピーした URL を開くと、見えるものがすべて同じ。続けて動かしても同じ', async () => {
    show();
    choose(ROTARY);
    step(9);
    slide('絞り', 0.62);
    slide('進角', 17);
    settle();
    step(4);
    press('B 室');
    press('行程の一覧');
    step(2, '◀ Step Back');
    slide('負荷', 2.5);
    settle();
    step(1);
    const before = seen();
    const text = await copy();
    expect(text).toMatch(/^v=1&e=rotary-1&now=[^&]+&last=[^&]+&fig=row&cyl=2$/);
    step(5);
    const after = [figure().getAttribute('aria-label'), region('計測').textContent];

    goTo('');
    expect([sample(), chosen()]).toEqual(['idle-1', undefined]);
    goTo(text);
    expect([records(), notice(), seen()]).toEqual(['1 / 1', null, before]);
    expect(await copy()).toBe(text);
    step(5);
    expect([figure().getAttribute('aria-label'), region('計測').textContent]).toEqual(after);
  });

  it('組み替えで行き来しても、コピーした URL は、置き換えた質量とおもりごと、同じエンジンを開く（AD-57）', async () => {
    show();
    choose('twin-1');
    press('組み替え');
    for (const [layout, expected, shown] of [
      ['rotary', 'v=1&e=twin-1&set=layout:rotary,mass:0.84,weight:1&tab=rebuild', 'A'],
      ['4', 'v=1&e=twin-1&set=layout:4&tab=rebuild', undefined],
      ['rotary', 'v=1&e=twin-1&set=layout:rotary,mass:0.84,weight:1&tab=rebuild', 'A'],
    ] as const) {
      select('気筒の並び', layout);
      press(APPLY);
      const text = await copy();
      expect([text, chosen()]).toEqual([expected, shown]);
      const before = seen();
      goTo('');
      goTo(text);
      expect([notice(), seen()]).toEqual([null, before]);
    }
    choose(ROTARY);
    select('気筒の並び', '1');
    press(APPLY);
    expect(await copy()).toBe('v=1&e=rotary-1&set=layout:1,mass:0.25,weight:0.5&tab=rebuild');
  });
});
