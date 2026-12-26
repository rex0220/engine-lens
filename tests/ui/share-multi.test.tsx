import { act, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { SampleId } from '../../src/samples';
import { decodeShare } from '../../src/share';
import { build, type Settings, settingsOf } from '../../src/share/experiment';
import { FIRST_LOOK, type Look } from '../../src/share/look';
import { TEXTS } from '../../src/text';
import { textOf } from '../../src/ui/model/opened';
import { createPlayer } from '../../src/ui/model/player';
import { button, choose, history as records, meter, press, region, select, settle, show } from './page';
import { setCost } from './setup';

// 2 気筒以上の共有 URL の、画面での動き（SHR-01〜06、UI-11、docs/architecture.md 6.7・6.9）。書き方は tests/share-multi.test.ts。

const COPY = 'URL をコピー';
const APPLY = 'この値で、始めからやり直す';
const T = TEXTS.ja.share;
const copied: string[] = [];
beforeEach(() => {
  copied.length = 0;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (text: string) => Promise.resolve(void copied.push(text)) } });
});
const copy = async (): Promise<string> => {
  press(COPY);
  await act(async () => {});
  return copied.at(-1)!.split('#')[1]!;
};
function showAt(text: string): void {
  history.replaceState(null, '', `/#${text}`);
  show();
}
function goTo(text: string): void {
  history.replaceState(null, '', text === '' ? '/' : `/#${text}`);
  fireEvent(window, new Event('hashchange'));
}
/** 画面を使わずに、同じ実験を進めた URL */
function textFor(sample: SampleId, steps: number, look: Look, changes: Partial<Settings> = {}): string {
  const { settings, engine } = build(sample, { ...settingsOf(sample), ...changes });
  const player = createPlayer(engine);
  for (let i = 0; i < steps; i += 1) player.step();
  return textOf({ sample, settings, player, look })!;
}
const steps = (count: number): void => {
  for (let i = 0; i < count; i += 1) press('Step ▶');
  settle();
};
const heading = (): string => within(region('解説')).getByRole('heading').textContent;
const notice = (): string | null => screen.queryByRole('alert')?.textContent ?? null;
const chosen = (): string | undefined => screen.queryAllByRole('button', { name: /^\d 番$/ }).find((each) => each.getAttribute('aria-pressed') === 'true')?.textContent;
const isPressed = (name: string): boolean => button(name).getAttribute('aria-pressed') === 'true';
/** いま見えているもの全部。押せるかどうかも含む */
const seen = (): readonly unknown[] => [...['操作', '標準と違う値', '解説', '計測', '値の欄'].map((name) => region(name).textContent), chosen(), ...[...document.querySelectorAll<HTMLButtonElement>('.figure button')].map((each) => [each.textContent, each.getAttribute('aria-pressed')])];

describe('2 気筒以上の共有 URL（SHR-01・03・04、UI-11）', () => {
  it('同じ状態と、選んだ気筒・並びの図で開く。解説も値も、その気筒のもの。1 つ戻れる', () => {
    showAt(textFor('six-1', 32, { figure: 'row', wave: 'pressure', tab: 'values', cylinder: 4 }));
    expect([chosen(), isPressed('並び'), records(), notice()]).toEqual(['5', true, '1 / 1', null]);
    // 5 番は 120° 遅れ。クランクの 480° は、気筒の 360°
    expect([meter('5 番の角度'), heading()]).toEqual(['360°', '1 サイクル目、5 番の気筒の圧縮行程・燃焼中（345° → 360°）']);
    expect(region('解説').textContent).toContain('この 15° で、5 番は');
    press('◀ Step Back');
    settle();
    expect([records(), meter('5 番の角度'), heading()]).toEqual(['0 / 1', '345°', '共有 URL で開いた状態（5 番の気筒の 345°）']);
    press('Reset');
    expect([records(), meter('5 番の角度'), chosen()]).toEqual(['0 / 0', '600°', '5']);
  });

  it('コピーした URL を開くと、見えるものがすべて同じになる。まとめて進めている間は、コピーを押せない', async () => {
    show();
    choose('four-1');
    steps(26);
    press('波形');
    select('波形の縦軸', 'temperature');
    press('並び');
    press('3 番');
    press('振動');
    const text = await copy();
    expect([text, notice(), within(screen.getByRole('banner')).getByRole('status').textContent]).toEqual([textFor('four-1', 26, { figure: 'row', wave: 'temperature', tab: 'vibration', cylinder: 2 }), null, T.copied]);
    const now = (): readonly unknown[] => [chosen(), heading(), meter('3 番の角度'), meter('3 番の圧力'), meter('正味トルク')];
    const before = now();
    expect(before[1]).toContain('、3 番の気筒の');
    goTo('');
    expect([chosen(), isPressed('断面図')]).toEqual([undefined, true]);
    goTo(text);
    expect(now()).toEqual(before); // 解説も、3 番のもの
    // 開いたものを、もう一度コピーしても、一字ずつ同じ
    expect(await copy()).toBe(text);

    setCost(1);
    press('100 サイクル');
    expect(button(COPY).disabled).toBe(true);
    setCost(0);
    press(TEXTS.ja.controls.end);
    expect(button(COPY).disabled).toBe(false);
  });

  it('組み替えた並びも開ける。並びの欄と「標準と違う値」に出る', () => {
    showAt('v=1&e=idle-1&set=layout:2-180,inertia:0.02&fig=row&tab=rebuild&cyl=2');
    expect([chosen(), isPressed('並び'), notice()]).toEqual(['2', true, null]);
    expect(within(region('値の欄')).getByRole<HTMLSelectElement>('combobox', { name: '気筒の並び' }).value).toBe('2-180');
    const changes = region('標準と違う値').textContent;
    expect([changes.includes('直列 2 気筒（180°）'), changes.includes('はずみ車の慣性 0.02 kg·m²')]).toEqual([true, true]);
  });

  describe('1 気筒へ戻してからコピーした URL を、開ける（2aB-02）', () => {
    const ways: Readonly<Record<string, () => void>> = {
      実験の選び直し: () => choose('kick-start-1'),
      標準に戻す: () => press('戻して始めから: 気筒の並び'),
      組み替え: () => {
        press('組み替え');
        select('気筒の並び', '1');
        press(APPLY);
      },
    };
    it.each(Object.entries(ways))('%s', async (_, back) => {
      show();
      choose('six-1');
      press('並び');
      press('6 番');
      back();
      steps(3);
      const text = await copy();
      expect(text).not.toMatch(/fig=row|cyl=/);
      const { look } = (decodeShare(text) as Extract<ReturnType<typeof decodeShare>, { ok: true }>).shared;
      expect([look.figure, look.cylinder]).toEqual([FIRST_LOOK.figure, 0]);
      const before = seen().filter((each) => typeof each !== 'string'); // 解説と値は、残っている記録の数で変わる
      const angle = meter('角度');
      goTo(text);
      expect([notice(), meter('角度'), seen().filter((each) => typeof each !== 'string')]).toEqual([null, angle, before]);
    });
  });

  it('気筒の数に合わない見え方は、開かずに知らせる（SHR-02）', () => {
    show();
    for (const text of ['v=1&e=idle-1&fig=row', 'v=1&e=four-1&cyl=5', 'v=1&e=kick-start-1&set=layout:4']) {
      goTo(text);
      expect([text, notice(), meter('角度')]).toEqual([text, `${T.problems.unreadable}${T.instead.same}`, '0°']);
    }
    goTo('v=1&e=four-1&set=shaft:0.5');
    expect(notice()).toBe(`${T.problems['out-of-range']}${T.instead.same}`);
  });

  it('長すぎて `last` を省いた URL も、断りなく開き、戻れない（SHR-06、2aR-05）', async () => {
    const text = textFor('six-1', 30, FIRST_LOOK).replace(/&last=[^&]*/, '');
    showAt(text);
    expect([notice(), records(), button('◀ Step Back').disabled, heading()]).toEqual([null, '0 / 0', true, '共有 URL で開いた状態（1 番の気筒の 450°）']);
    expect(await copy()).toBe(text);
  });
});
