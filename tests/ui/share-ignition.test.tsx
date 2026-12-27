import { act, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SampleId } from '../../src/samples';
import { type Settings } from '../../src/share/experiment';
import { FIRST_LOOK, type Look } from '../../src/share/look';
import { TEXTS } from '../../src/text';
import { textOf } from '../../src/ui/model/opened';
import { createPlayer } from '../../src/ui/model/player';
import { IGNITED } from '../helpers';
import { built } from '../shared';
import { choose, figure, history as records, meter, press, region, select, settle, show, slide, slider } from './page';

// 自然着火を計算する実験の、共有 URL の画面（SHR-01〜04、2bA-04・2bB-08）。書き方と検査は share-ignition.test.ts。

const COPY = 'URL をコピー';
const copied: string[] = [];
beforeEach(() => {
  copied.length = 0;
  const clipboard = { writeText: (text: string): Promise<void> => (copied.push(text), Promise.resolve()) };
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });
});
const copy = async (): Promise<string> => {
  press(COPY);
  await act(async () => {});
  return copied.at(-1)!.split('#')[1]!;
};
function goTo(text: string): void {
  history.replaceState(null, '', text === '' ? '/' : `/#${text}`);
  fireEvent(window, new Event('hashchange'));
}
function showAt(text: string): void {
  history.replaceState(null, '', `/#${text}`);
  show();
}
function step(count: number): void {
  for (let i = 0; i < count; i += 1) press('Step ▶');
  settle();
}
/** 動かした記録の、`#` の後ろの文字 */
function textFor(sample: SampleId, changes: Partial<Settings>, count: number, look: Look = FIRST_LOOK): string {
  const { settings, engine } = built(sample, changes);
  const player = createPlayer(engine);
  for (let i = 0; i < count; i += 1) player.step();
  return textOf({ sample, settings, player, look })!;
}
const notice = (): string | null => screen.queryByRole('alert')?.textContent ?? null;
const sample = (): string => screen.getByRole<HTMLSelectElement>('combobox', { name: /^実験/ }).value;
const story = (): string => region('解説').textContent;
const values = (): string => region('値の欄').textContent;
/** 値の欄の値。URL には直前の 1 区間しか無いので、もっと前の記録から求めるものは除く */
const readings = (): readonly string[] =>
  [...region('値の欄').querySelectorAll('dt')].filter(({ textContent }) => !['ノッキングの強さ', '噴いた軽油'].includes(textContent)).map((each) => `${each.textContent} ${each.nextElementSibling!.textContent}`);
/** 履歴の数のほかの、見えるもの */
const seen = (): readonly unknown[] => [
  sample(), figure().getAttribute('aria-label'), figure().textContent, story(), readings(), region('標準と違う値').textContent,
  ...['角度', '圧力', '温度', '正味トルク'].map(meter), ...within(region('操作')).getAllByRole<HTMLInputElement>('slider').filter((each) => each !== slider('履歴')).map(({ value }) => value),
  within(region('操作')).getByRole<HTMLInputElement>('checkbox', { name: /^(?:点火|噴射)する$/ }).checked,
];

describe('自然着火の途中の URL を開く（SHR-04、2bA-04）', () => {
  it('始動・圧縮比 18 の 375° を開くと、解説・断面図・「前と後」に、噴いてから付くまでの角度と時間が出る。1 件戻れる', () => {
    showAt(textFor('diesel-cold-1', { ratio: 18 }, 13));
    expect([sample(), records(), meter('角度'), notice()]).toEqual(['diesel-cold-1', '1 / 1', '375°', null]);
    expect(story()).toContain('362.9° で、火が付きました。噴いた 350° から 12.9° 先で、3.42 ms かかりました。');
    expect(figure().textContent).toContain('12.9°・3.42 ms');
    press('◀ Step Back');
    settle();
    expect([records(), meter('角度')]).toEqual(['0 / 1', '360°']);
    expect(story()).not.toContain('火が付きました');
    press('値');
    expect(values()).toContain('着火の進み');
    press('Step ▶');
    settle();
    expect(story()).toContain('362.9° で、火が付きました。');
    // 開いたばかりでは、比べる相手が無い。組み替えると、開いた記録から分かったことが「前」になる
    press('組み替え');
    fireEvent.change(within(region('値の欄')).getByRole('textbox', { name: '圧縮比' }), { target: { value: '10' } });
    press('この値で、始めからやり直す');
    step(3);
    press('前と後');
    expect(values()).toContain('着火の遅れ350° → 362.9°（12.9°・3.42 ms）まだ求められない');
  });

  it('ノッキングした記録を開くと、印と、解説と、強さが出る', () => {
    showAt(textFor('knock-1', {}, 26, { ...FIRST_LOOK, figure: 'wave', wave: 'pressure' }));
    expect([records(), notice()]).toEqual(['1 / 1', null]);
    expect(story()).toContain('379.8°');
    expect(values()).toMatch(/ノッキングの強さ8\.\d%/);
    expect(figure(/^波形/).querySelector('[data-part="knock-angle"]')).not.toBeNull();
  });
});

describe('燃料ごとの、操作と URL の往復（2bB-08、STP-12、UI-08）', () => {
  it.each([
    { id: 'knock-1', amount: '絞り', value: 0.62, advance: '進角', toggle: '点火する', off: '点火' },
    { id: 'diesel-idle-1', amount: '噴く量', value: 0.62, advance: '噴射の時期', toggle: '噴射する', off: '噴射' },
    { id: 'diesel-cold-1', amount: '噴く量', value: 0.62, advance: '噴射の時期', toggle: '噴射する', off: '噴射' },
  ] as const)('$id: 途中と過去の位置で操作し、コピーした URL を開くと、見えるものがすべて同じ。続けて操作でき、選び直せば初めに戻る', async ({ id, amount, value, advance, toggle, off }) => {
    show();
    choose(id);
    const first = seen();
    step(20);
    slide(amount, value);
    slide(advance, 17);
    settle();
    step(4);
    // 過去の位置で操作すると、その先の記録は捨てられる
    press('◀ Step Back');
    press('◀ Step Back');
    settle();
    slide('負荷', 2.5);
    settle();
    screen.getByRole('checkbox', { name: toggle }).click();
    settle();
    step(1);
    const before = seen();
    const text = await copy();
    expect(text).toMatch(new RegExp(`^v=1&e=${id}&now=[^&]+&last=[^&]+$`));

    goTo('');
    expect(sample()).toBe('idle-1');
    goTo(text);
    expect([records(), notice()]).toEqual(['1 / 1', null]);
    expect(seen()).toEqual(before);
    expect([slider(amount).value, slider(advance).value, slider('負荷').value, screen.getByRole<HTMLInputElement>('checkbox', { name: toggle }).checked]).toEqual([String(value), '17', '2.5', false]);
    expect(await copy()).toBe(text);

    // 開いた後も、戻れて、操作でき、標準に戻せる
    press('◀ Step Back');
    settle();
    expect(records()).toBe('0 / 1');
    press(`戻す: ${off}`);
    press(`戻す: ${advance}`);
    settle();
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: toggle }).checked).toBe(true);
    expect(region('標準と違う値').textContent).not.toContain(`${advance} 17°`);
    choose(id);
    settle();
    expect([records(), seen()]).toEqual(['0 / 0', first]);
  });

  it('組み替えた値も開ける。値は、組み替えの欄と「標準と違う値」に出る', async () => {
    show();
    for (const [id, field, value, shown, set] of [
      ['knock-1', /^オクタン価/, '96.5', 'オクタン価 96.5（標準 100）', 'octane:96.5'],
      ['diesel-idle-1', /^壁の温度/, '60', '壁の温度 60 ℃（標準 147）', 'wall:60'],
    ] as const) {
      choose(id);
      press('組み替え');
      const box = (): HTMLInputElement => within(region('値の欄')).getByRole<HTMLInputElement>('textbox', { name: field });
      fireEvent.change(box(), { target: { value } });
      press('この値で、始めからやり直す');
      const text = await copy();
      expect(text).toBe(`v=1&e=${id}&set=${set}&tab=rebuild`);
      goTo('');
      goTo(text);
      expect([sample(), box().value, region('標準と違う値').textContent.includes(shown)]).toEqual([id, value, true]);
    }
  });

  it('短い URL は、その実験の初めを開く。ほかの燃料の値がある URL は、画面をそのままにして知らせる（SHR-02）', () => {
    show();
    for (const id of IGNITED) {
      goTo(`v=1&e=${id}`);
      expect([sample(), records(), notice()]).toEqual([id, '0 / 0', null]);
    }
    for (const item of ['octane:95', 'throttle:0.5', 'spark:0']) {
      goTo(`v=1&e=diesel-idle-1&set=${item}`);
      expect([item, sample(), notice()?.includes(TEXTS.ja.share.problems.unreadable)]).toEqual([item, 'diesel-cold-1', true]);
    }
    select(/^実験/, 'knock-1');
    expect(notice()).toBeNull();
  });
});
