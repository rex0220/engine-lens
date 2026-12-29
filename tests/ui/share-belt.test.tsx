import { act, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Settings } from '../../src/share/experiment';
import { FIRST_LOOK } from '../../src/share/look';
import { TEXTS } from '../../src/text';
import { textOf } from '../../src/ui/model/opened';
import { createPlayer } from '../../src/ui/model/player';
import { BELT, SHARED_IDS } from '../helpers';
import { built } from '../shared';
import { button, choose, figure, history as records, meter, part, press, reason, region, select, settle, show, slide, slider } from './page';

// ベルトのずれの実験の、共有 URL の画面（SHR-01〜04、STP-15、docs/architecture.md 9.7・9.9）。書き方と検査は share-belt.test.ts。

const { ja } = TEXTS;
const COPY = 'URL をコピー';
const APPLY = 'この値で、始めからやり直す';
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
/** 当たったところまで動かした記録の、`#` の後ろの文字 */
function crash(changes: Partial<Settings> = {}): string {
  const { settings, engine } = built(BELT, changes);
  const player = createPlayer(engine);
  while (player.halt === null) {
    const { latest } = player;
    player.step();
    if (player.latest === latest) break;
  }
  expect(player.record.events.at(-1)?.kind).toBe('collision');
  return textOf({ sample: BELT, settings, player, look: FIRST_LOOK })!;
}
const withoutLast = (text: string): string => text.replace(/&last=[^&]*/, '');
const notice = (): string | null => screen.queryByRole('alert')?.textContent ?? null;
const sample = (): string => screen.getByRole<HTMLSelectElement>('combobox', { name: /^実験/ }).value;
const story = (): string => region('解説').textContent;
const label = (): string => figure().getAttribute('aria-label')!;
/** 拡大図の下の、揚程とすき間 */
const written = (): readonly string[] => [...figure().querySelectorAll('[data-part="closeup-text"]')].map(({ textContent }) => textContent);
const NARROWEST = ja.values.valves.narrowest;
/** 値の欄の値。名前から引く */
const value = (name: string): string => [...region('値の欄').querySelectorAll('dt')].find(({ textContent }) => textContent === name)!.nextElementSibling!.textContent;
const slip = (): HTMLSelectElement => within(region('値の欄')).getByRole<HTMLSelectElement>('combobox', { name: /^ベルトのずれ/ });
/** 値の欄の値。「行程ごとの勢い」の表は、URL には直前の 1 区間しか無いので、行程の途中では違う。ここには入れない */
const readings = (): readonly string[] => [...region('値の欄').querySelectorAll('dt')].map((each) => `${each.textContent} ${each.nextElementSibling!.textContent}`);
/** 履歴の数のほかの、見えるもの */
const seen = (): readonly unknown[] => [
  sample(), label(), figure().textContent, story(), readings(), region('標準と違う値').textContent,
  ...['角度', '圧力', '温度', '正味トルク'].map(meter), ...within(region('操作')).getAllByRole<HTMLInputElement>('slider').filter((each) => each !== slider('履歴')).map((each) => each.value),
  within(region('操作')).getByRole<HTMLInputElement>('checkbox', { name: '点火する' }).checked,
];

describe('当たったところの URL を開く（STP-15、SHR-04、9.7）', () => {
  it('直前の記録があれば、断面図・解説・値の欄に、当たったことが出る。戻って進めても同じ。「直前へ」の「衝突」も押せる', () => {
    showAt(crash());
    expect([sample(), records(), meter('角度'), notice()]).toEqual([BELT, '1 / 1', '705.0°', null]);
    expect([label(), written()[1], part('turning')?.textContent]).toEqual(['断面図: 排気、排気弁がピストンに衝突', '衝突 0.00 mm', '衝突']);
    expect(story()).toContain('704.98° で、排気弁がピストンに当たりました。');
    expect(reason()).toContain('「◀ Step Back」で戻るか、「組み替え」でずれを変えて');
    expect(value(NARROWEST)).toBe('0.00 mm（衝突）排気弁704.98°');
    const hit = seen();
    press('◀ Step Back');
    settle();
    expect([records(), meter('角度'), written()[1], part('collision'), reason()]).toEqual(['0 / 1', '690°', 'すき間 3.68 mm', null, '']);
    expect(story()).not.toContain('当たりました');
    step(1);
    expect([records(), label(), written()[1]]).toEqual(['1 / 1', hit[1], '衝突 0.00 mm']);
    expect(button('衝突').disabled).toBe(false);
    press('衝突');
    settle();
    expect([records(), meter('角度')]).toEqual(['0 / 1', '690°']);
  });

  it('直前の記録が無くても、図の衝突と、進めないわけが出る。戻る案内は書かず、区間で求めるものは「—」', () => {
    showAt(withoutLast(crash()));
    expect([records(), meter('角度'), notice()]).toEqual(['0 / 0', '705.0°', null]);
    expect([label(), written()[1], part('turning')?.textContent]).toEqual(['断面図: 排気、排気弁がピストンに衝突', '衝突 0.00 mm', '衝突']);
    expect(reason()).toContain('弁がピストンに当たっているので、進めません。操作を変えても同じです。「組み替え」でずれを変えて');
    expect(reason()).not.toContain('Step Back');
    expect([value(ja.valves.clearance), value(NARROWEST)]).toEqual(['0.00 mm（衝突）排気弁', '—']);
    expect([button('◀ Step Back').disabled, button('衝突').disabled]).toEqual([true, true]);
  });

  it('どの進むボタンを押しても、つまみを動かしても、当たったまま。「組み替え」でずれを戻すと、当たらずに回る', () => {
    for (const text of [crash(), withoutLast(crash())]) {
      if (screen.queryByRole('region', { name: '操作' }) === null) showAt(text);
      else goTo(text);
      const before = records();
      for (const name of ['Step ▶', '次の行程', '10 サイクル', '▶ Run']) {
        press(name);
        settle();
        expect([name, records(), label()]).toEqual([name, before, '断面図: 排気、排気弁がピストンに衝突']);
      }
      slide('負荷', 0);
      settle();
      step(1);
      expect([meter('角度'), label()]).toEqual(['705.0°', '断面図: 排気、排気弁がピストンに衝突']);
      expect(reason()).toContain('操作を変えても同じです');
      press('組み替え');
      fireEvent.change(slip(), { target: { value: '0' } });
      press(APPLY);
      step(13);
      expect([records(), meter('角度'), part('collision'), reason()]).toEqual(['13 / 13', '15°', null, '']);
      press('値');
    }
  });

  it('ちょうど 0° で当たった URL は、直前の記録があってもなくても、1 サイクル目の排気行程の 720° と書く（2dR-06）', () => {
    const text = crash({ slip: -5, ratio: 9.58483698 });
    showAt(text);
    // 計測の角度は、いつもどおり 0°（5.8）
    expect([meter('角度'), label(), notice()]).toEqual(['0°', '断面図: 排気、吸気弁がピストンに衝突', null]);
    expect(story()).toContain('1 サイクル目の排気行程で衝突（705° → 720°）');
    expect(value(NARROWEST)).toBe('0.00 mm（衝突）吸気弁720°');
    goTo(withoutLast(text));
    expect([records(), meter('角度'), label(), notice()]).toEqual(['0 / 0', '0°', '断面図: 排気、吸気弁がピストンに衝突', null]);
    expect(story()).toContain('共有 URL で開いた状態（0°）');
    press('波形');
    expect(screen.getByRole('img', { name: /^波形/ }).getAttribute('aria-label')).toBe('波形: 正味トルク、720° で衝突');
  });

  it('当たる範囲の中の URL は開かず、画面をそのままにして知らせる（SHR-02）', () => {
    show();
    choose(BELT);
    step(3);
    goTo(withoutLast(crash()).replace(/(now=\d+),704\.980649,/, '$1,710,'));
    expect([records(), meter('角度'), notice()?.includes(ja.share.problems.impossible)]).toEqual(['3 / 3', '585°', true]);
  });
});

describe('操作と URL の往復（STP-12、UI-08）', () => {
  it('途中と過去の位置で操作し、コピーした URL を開くと、見えるものがすべて同じ。続けて当たるまで動かしても同じ', async () => {
    show();
    choose(BELT);
    const first = seen();
    step(5);
    slide('絞り', 0.62);
    slide('進角', 17);
    settle();
    step(4);
    step(2, '◀ Step Back');
    slide('負荷', 2.5);
    settle();
    step(1);
    const before = seen();
    const text = await copy();
    expect(text).toMatch(/^v=1&e=belt-1&now=[^&]+&last=[^&]+$/);
    step(3);
    const hit = [meter('角度'), label(), written()];
    expect(label()).toContain('衝突');

    goTo('');
    expect(sample()).toBe('idle-1');
    goTo(text);
    expect([records(), notice()]).toEqual(['1 / 1', null]);
    expect(seen()).toEqual(before);
    expect(await copy()).toBe(text);
    step(3);
    expect([meter('角度'), label(), written()]).toEqual(hit);

    choose('idle-1');
    choose(BELT);
    settle();
    expect([records(), seen()]).toEqual(['0 / 0', first]);
  });

  it('当たったところと、その後に操作したところをコピーして開くと、同じ図・解説・わけになる', async () => {
    show();
    choose(BELT);
    step(12); // 当たった後にもう 1 回押す。わけは、押したときに出る
    for (const operate of [(): void => {}, (): void => slide('負荷', 3), (): void => screen.getByRole('checkbox', { name: '点火する' }).click()]) {
      operate();
      settle();
      step(1);
      const [text, drawn, why] = [await copy(), [meter('角度'), label(), figure().textContent], reason()];
      expect(why).toContain('進めません');
      goTo('');
      goTo(text);
      expect([notice(), [meter('角度'), label(), figure().textContent], reason()]).toEqual([null, drawn, why]);
      expect(await copy()).toBe(text);
    }
  });

  it('組み替えたずれも開ける。ずれ無しも、短い URL になる。値は、選ぶ欄と「標準と違う値」に出る', async () => {
    show();
    choose(BELT);
    press('組み替え');
    for (const [teeth, shown] of [[-3, '3 コマ早い'], [0, null], [8, '8 コマ遅れ']] as const) {
      fireEvent.change(slip(), { target: { value: String(teeth) } });
      press(APPLY);
      const text = await copy();
      expect(text).toBe(`v=1&e=belt-1&set=slip:${teeth}&tab=rebuild`);
      goTo('');
      goTo(text);
      expect([sample(), slip().value, notice()]).toEqual([BELT, String(teeth), null]);
      if (shown === null) expect(region('標準と違う値').textContent).not.toContain('コマ');
      else expect(region('標準と違う値').textContent).toContain(shown);
    }
  });

  it('短い URL は、どの実験でも、その初めを開く。`slip` のある、ほかの実験の URL は、画面をそのままにして知らせる（SHR-02・05）', () => {
    show();
    for (const id of SHARED_IDS) {
      goTo(`v=1&e=${id}`);
      expect([sample(), records(), notice()]).toEqual([id, '0 / 0', null]);
    }
    for (const [id, item] of [['idle-1', 'slip:3'], ['knock-1', 'slip:0'], ['hydrogen-idle-1', 'slip:5'], [BELT, 'octane:95'], [BELT, 'slip:5'], [BELT, 'slip:0.5']] as const) {
      goTo(`v=1&e=${id}&set=${item}`);
      expect([id, item, sample(), notice() !== null]).toEqual([id, item, SHARED_IDS.at(-1), true]);
    }
    select(/^実験/, BELT);
    expect(notice()).toBeNull();
  });
});
