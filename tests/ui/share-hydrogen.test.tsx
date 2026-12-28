import { act, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SampleId } from '../../src/samples';
import { type Settings } from '../../src/share/experiment';
import { FIRST_LOOK, type Look } from '../../src/share/look';
import { TEXTS } from '../../src/text';
import { textOf } from '../../src/ui/model/opened';
import { createPlayer } from '../../src/ui/model/player';
import { HYDROGEN, SAMPLE_IDS } from '../helpers';
import { built } from '../shared';
import { choose, figure, history as records, meter, press, region, select, settle, show, slide, slider } from './page';

// 水素の実験の、共有 URL の画面（SHR-01〜04、docs/architecture.md 8.7・8.9）。書き方と検査は share-hydrogen.test.ts。

const { ja } = TEXTS;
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
function step(count: number, name = 'Step ▶'): void {
  for (let i = 0; i < count; i += 1) press(name);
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
const { charge, returned } = ja.values.hydrogen;
const omitted = ja.values.omitted.hydrogen;
const readings = (): readonly string[] =>
  [...region('値の欄').querySelectorAll('dt')].filter(({ textContent }) => ![charge, returned].includes(textContent)).map((each) => `${each.textContent} ${each.nextElementSibling!.textContent}`);
/** 履歴の数のほかの、見えるもの */
const seen = (): readonly unknown[] => [
  sample(), figure().getAttribute('aria-label'), figure().textContent, story(), readings(), region('標準と違う値').textContent,
  ...['角度', '圧力', '温度', '正味トルク'].map(meter), ...within(region('操作')).getAllByRole<HTMLInputElement>('slider').filter((each) => each !== slider('履歴')).map(({ value }) => value),
  within(region('操作')).getByRole<HTMLInputElement>('checkbox', { name: '点火する' }).checked,
];

describe('水素の途中の URL を開く（SHR-04、8.7）', () => {
  it('バックファイアの区間を開くと、断面図・解説・値の欄に、戻ったガスが出る。1 件戻ると消える', () => {
    showAt(textFor('backfire-1', {}, 3));
    expect([sample(), records(), meter('角度'), notice()]).toEqual(['backfire-1', '1 / 1', '45°', null]);
    expect(story()).toContain('31.2° で、熱い所に触れた混合気に火が付きました。');
    expect(story()).toContain('7.8 mg のガスが吸気側へ戻りました（バックファイア）。');
    expect(figure().getAttribute('aria-label')).toBe('断面図: 燃焼中、吸気中の着火、バックファイア 7.8 mg');
    expect(values()).toContain(`${returned}7.8 mg`);
    expect(values().endsWith(omitted)).toBe(true); // 開いた直後も、計算していないことが見える（2cB-06）
    press('◀ Step Back');
    settle();
    expect([records(), meter('角度'), figure().getAttribute('aria-label')]).toEqual(['0 / 1', '30°', '断面図: 吸気']);
    expect(story()).not.toContain('火が付きました');
    press('Step ▶');
    settle();
    expect(story()).toContain('7.8 mg のガスが吸気側へ戻りました（バックファイア）。');
  });

  it('直前の記録が無い URL では、戻った矢印も、炎の印も出さない（8.5）', () => {
    showAt(textFor('backfire-1', {}, 3).replace(/&last=[^&]*/, ''));
    expect([records(), meter('角度'), figure().getAttribute('aria-label'), notice()]).toEqual(['0 / 0', '45°', '断面図: 燃焼中', null]);
    expect(values()).toContain(`${returned}—`);
    expect(values().endsWith(omitted)).toBe(true);
  });

  it('0.1 mg に届かない区間（195°→210°）を開いても、「戻りませんでした」とも「バックファイア」とも書かない（2cR-04）', () => {
    showAt(textFor('backfire-1', {}, 14));
    expect([meter('角度'), notice()]).toEqual(['210°', null]);
    expect(story()).toContain('0.1 mg 未満です');
    expect(story()).not.toMatch(/戻りませんでした|バックファイア/);
    expect(values()).toContain(`${returned}0.1 mg 未満`);
    press('前と後');
    expect(values()).not.toContain('ガスは戻っていない');
  });

  it('直噴した区間を開くと、噴いた量と、波形の印が出る', () => {
    showAt(textFor('hydrogen-idle-1', { supply: 'direct' }, 15, { ...FIRST_LOOK, figure: 'wave', wave: 'pressure' }));
    expect([records(), notice()]).toEqual(['1 / 1', null]);
    expect(story()).toContain('220° で吸気弁が閉じ、水素を 1.5 mg 噴きました。');
    expect(values()).toContain('51.2 mg水素 1.5 mg');
    expect(figure(/^波形/).querySelector('[data-part="injection-angle"]')).not.toBeNull();
  });
});

describe('操作と URL の往復（2cB-07、STP-12、UI-08）', () => {
  it.each(HYDROGEN)('%s: 途中と過去の位置で操作し、コピーした URL を開くと、見えるものがすべて同じ。続けて操作でき、選び直せば初めに戻る', async (id) => {
    show();
    choose(id);
    const first = seen();
    step(20);
    slide('絞り', 0.62);
    slide('進角', 17);
    settle();
    step(4);
    // 過去の位置で操作すると、その先の記録は捨てられる
    step(2, '◀ Step Back');
    slide('負荷', 2.5);
    settle();
    screen.getByRole('checkbox', { name: '点火する' }).click();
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
    expect(await copy()).toBe(text);

    step(1, '◀ Step Back');
    expect(records()).toBe('0 / 1');
    press('戻す: 点火');
    settle();
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: '点火する' }).checked).toBe(true);
    choose(id);
    settle();
    expect([records(), seen()]).toEqual(['0 / 0', first]);
  });

  it('組み替えた値も開ける。値は、組み替えの欄と「標準と違う値」に出る', async () => {
    show();
    choose('backfire-1');
    press('組み替え');
    const supply = (): HTMLSelectElement => within(region('値の欄')).getByRole<HTMLSelectElement>('combobox', { name: /^燃料の入れ方/ });
    const spot = (): HTMLInputElement => within(region('値の欄')).getByRole<HTMLInputElement>('textbox', { name: /^熱い所の温度/ });
    fireEvent.change(supply(), { target: { value: 'direct' } });
    fireEvent.change(spot(), { target: { value: '655.5' } });
    press('この値で、始めからやり直す');
    const text = await copy();
    expect(text).toBe('v=1&e=backfire-1&set=supply:direct,spot:655.5&tab=rebuild');
    goTo('');
    goTo(text);
    expect([sample(), supply().value, spot().value]).toEqual(['backfire-1', 'direct', '655.5']);
    for (const shown of ['燃料の入れ方 直噴（標準 吸気管への噴射）', '熱い所の温度 655.5 ℃（標準 400）']) expect(region('標準と違う値').textContent).toContain(shown);
  });

  it('短い URL は、どの実験でも、その初めを開く。水素に無い値のある URL は、画面をそのままにして知らせる（SHR-02）', () => {
    show();
    for (const id of SAMPLE_IDS) {
      goTo(`v=1&e=${id}`);
      expect([sample(), records(), notice()]).toEqual([id, '0 / 0', null]);
    }
    for (const [id, item] of [['backfire-1', 'octane:95'], ['backfire-1', 'wall:50'], ['idle-1', 'spot:500'], ['knock-1', 'supply:direct']] as const) {
      goTo(`v=1&e=${id}&set=${item}`);
      expect([item, sample(), notice()?.includes(ja.share.problems.unreadable)]).toEqual([item, SAMPLE_IDS.at(-1), true]);
    }
    select(/^実験/, 'hydrogen-idle-1');
    expect(notice()).toBeNull();
  });
});
