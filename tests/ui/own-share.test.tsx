import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { type Engine, initialState } from '../../src/engine';
import { build, type Origin, settingsOf } from '../../src/share/experiment';
import { FIRST_LOOK, type Look } from '../../src/share/look';
import { writeOwn } from '../../src/share/own';
import { BUILD_TEXTS, type Language, TEXTS } from '../../src/text';
import { openText, writtenOf } from '../../src/ui/model/opened';
import { createPlayer, type Player } from '../../src/ui/model/player';
import { full } from '../definitions';
import { engineOf, type Json } from '../helpers';
import { canRun, enterBuild, json, leaveBuild, openPart, rewrite, run, t, type } from './build-page';
import { button, choose, history as records, meter, pass, press, region, select, settle, show, slide } from './page';
import { frame, isBooked, setCost } from './setup';

// 自分のエンジンの共有 URL を、コピーする・開く（SHR-07・SHR-01・02・06、AD-66、docs/architecture.md 11.4・11.7）。書き方と検査は share-own.test.ts で確かめる。

const COPY = 'URL をコピー';
const T = TEXTS.ja.share;
const copied: string[] = [];
let answer: () => Promise<void>;
beforeEach(() => {
  copied.length = 0;
  answer = () => Promise.resolve();
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: (text: string): Promise<void> => {
        copied.push(text);
        return answer();
      },
    },
  });
});
const copy = async (): Promise<void> => {
  press(COPY);
  await act(async () => {});
};
function showAt(text: string): void {
  history.replaceState(null, '', `/#${text}`);
  show();
}
function goTo(text: string): void {
  history.replaceState(null, '', text === '' ? '/' : `/#${text}`);
  fireEvent(window, new Event('hashchange'));
}
const notice = (): string | null => document.querySelector('.notice [role="alert"]')?.textContent ?? null;
const isOn = (name: string): boolean => button(name).getAttribute('aria-pressed') === 'true';
const sample = (): HTMLSelectElement => screen.getByRole<HTMLSelectElement>('combobox', { name: /^実験/ });
/** 実験の欄の、選んだ名前と、その組 */
const chosen = (): readonly (string | undefined)[] => {
  const option = sample().selectedOptions[0]!;
  return [option.closest('optgroup')!.label, option.textContent];
};
const named = (json: Json, name: string): Json => ({ ...json, name });
const IDLE: Origin = { sample: 'idle-1', settings: settingsOf('idle-1') };
function textOf(engine: Engine, steps: number, origin: Origin = IDLE, look: Look = FIRST_LOOK, move: (player: Player) => void = () => {}): string {
  const player = createPlayer(engine);
  for (let i = 0; i < steps; i += 1) player.step();
  move(player);
  const written = writtenOf({ ...origin, origin, player, look });
  if (!written.ok) throw new Error(written.why);
  return written.text;
}
const four = (name = '四つ'): Engine => engineOf(named(full('four-1'), name));

describe('コピーする（SHR-07・SHR-06）', () => {
  it('動かした自分のエンジンの URL をコピーし、開くと、同じ記録・見え方・写した元になる', async () => {
    show();
    choose('six-1');
    enterBuild();
    openPart('クランク');
    type('はずみ車の慣性', '0.2');
    run();
    for (let i = 0; i < 5; i += 1) press('Step ▶');
    settle();
    press('振動');
    await copy();
    expect(notice()).toBeNull();
    expect(within(screen.getByRole('banner')).getByRole('status').textContent).toBe(T.copied);
    const [address] = copied as [string];
    expect(address).toMatch(/^http.*#v=1&e=six-1&own=name:/);
    const before = [region('計測').textContent, region('写した元と違う値').textContent];
    cleanup();
    showAt(address.split('#')[1]!);
    settle();
    expect(records()).toBe('1 / 1');
    // 開いた側の作りかけには、動いているものが無いので、「『作る』で戻す」は出ない
    expect([region('計測').textContent, region('写した元と違う値').textContent]).toEqual([before[0], before[1]!.replace(t.ownChanges.restore, '')]);
    expect(before[1]).toContain(t.ownChanges.restore);
    expect([isOn('振動'), chosen()]).toEqual([true, [t.shared, t.copyOf(TEXTS.ja.samples['six-1'])]]);
  });

  it('長くて直前の記録を省いたら、そう知らせる。省いても超えるなら、コピーせず、わけを知らせる', async () => {
    const long = (letter: string): Json => {
      const six = full('six-1');
      return { ...six, name: letter.repeat(100), cylinders: six.cylinders.map((each: Json, i: number) => ({ ...each, id: letter.repeat(19) + i })) };
    };
    for (const [letter, told, count, sizes] of [['あ', T.short, 1, true], ['🏍', T.tooLong, 0, false]] as const) {
      copied.length = 0;
      show();
      enterBuild();
      rewrite((now) => Object.assign(now, long(letter)));
      run();
      for (let i = 0; i < 26; i += 1) press('Step ▶');
      settle();
      await copy();
      expect([letter, notice(), copied.length]).toEqual([letter, told, count]);
      if (sizes) {
        const opened = openText(copied[0]!.split('#')[1]!);
        expect(typeof opened === 'string' ? opened : opened.player.latest).toBe(0);
      }
      expect(within(screen.getByRole('banner')).getByRole('status').textContent).toBe(sizes ? T.copied : '');
      press(T.close);
      expect([notice(), document.activeElement]).toEqual([null, button(COPY)]);
      cleanup();
      localStorage.clear();
    }
  });

  it('自動でコピーできなければ、手でコピーする欄を出す。省いたことも、続けて知らせる', async () => {
    answer = () => Promise.reject(new Error('だめ'));
    show();
    enterBuild();
    rewrite((now) => {
      const six = full('six-1');
      Object.assign(now, { ...six, name: 'あ'.repeat(100), cylinders: six.cylinders.map((each: Json, i: number) => ({ ...each, id: 'い'.repeat(19) + i })) });
    });
    run();
    for (let i = 0; i < 26; i += 1) press('Step ▶');
    settle();
    await copy();
    expect(notice()).toBe(`${T.manual}${T.short}`);
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: T.address }).value).toBe(copied[0]);
  });
});

describe('開く（SHR-07、11.4・11.7）', () => {
  it('ページを開くと、「共有されたエンジン」として、止まって開く。1 つ戻れて、Reset は、そのエンジンの初めに戻る', () => {
    const json = { ...named(full('idle-1'), '贈りもの'), start: { ...full('idle-1').start, rpm: 1500 } };
    showAt(textOf(engineOf(json), 7));
    expect([chosen(), records(), meter('角度'), isBooked(), notice()]).toEqual([[t.shared, '贈りもの'], '1 / 1', '105°', false, null]);
    press('◀ Step Back');
    settle();
    expect(records()).toBe('0 / 1');
    press('Reset');
    expect([records(), meter('角度'), meter('回転数'), chosen()[1]]).toEqual(['0 / 0', '0°', '1,500 rpm', '贈りもの']);
  });

  it('検査が長いものは、終わるまで標準のアイドルを出して「調べています」と知らせ、終わると替わる。閉じるボタンは無い', () => {
    setCost(1);
    showAt(textOf(four(), 3, { sample: 'six-1', settings: settingsOf('six-1') }));
    expect([notice(), screen.queryByRole('button', { name: T.close }), sample().value, records()]).toEqual([T.checking, null, 'idle-1', '0 / 0']);
    let frames = 0;
    while (notice() !== null) {
      frame();
      frames += 1;
      if (frames > 100) throw new Error('終わらない');
    }
    // 1 回の描画で 12 ミリ秒ぶんずつ。6 気筒の写した元と、4 気筒のエンジンで、192 区間
    expect(frames).toBeGreaterThan(8);
    expect([chosen(), records()]).toEqual([[t.shared, '四つ'], '1 / 1']);
    expect(region('計測').textContent).toContain('45°');
    expect(isBooked()).toBe(false);
  });

  it('検査を通らなければ、わけと、代わりに出しているものを知らせる。開いた後なら、画面はそのまま', () => {
    const text = `v=1&e=idle-1&own=${writeOwn(engineOf(full('idle-1')).definition)}`;
    showAt(text.replace('bore:70', 'bore:7000'));
    expect([notice(), sample().value]).toEqual([`${T.problems.unfit}${T.instead.start}`, 'idle-1']);
    press('Step ▶');
    settle();
    goTo(text.replace('ratio:10', 'ratio:99'));
    expect([notice(), records()]).toEqual([`${T.problems.unfit}${T.instead.same}`, '1 / 1']);
  });

  it('区間を進めてから分かる誤りも、同じように知らせる', () => {
    setCost(1);
    const six = engineOf(full('six-1'));
    const text = `v=1&e=idle-1&own=${writeOwn(six.definition)}`.replace('stroke:65,', 'stroke:20,').replace('rod:120', 'rod:80').replace('ratio:10', 'ratio:25').replace(/iopen:-?\d+,iclose:\d+,iarea:[\d.]+,ithrottle:[\d.]+,eopen:\d+,eclose:\d+,earea:[\d.]+/, 'iopen:-60,iclose:220,iarea:1000,ithrottle:1000,eopen:500,eclose:780,earea:1000').replace(/bore:[\d.]+/, 'bore:70').replace(/rpm:\d+,throttle:[\d.]+/, 'rpm:100,throttle:1').replace(/stroke:[\d.]+/, 'stroke:20').replace(/rod:[\d.]+/, 'rod:80');
    showAt(text);
    for (let i = 0; i < 100 && notice() === T.checking; i += 1) frame();
    expect([notice(), sample().value]).toEqual([`${T.problems.unfit}${T.instead.start}`, 'idle-1']);
  });

  it('開いている途中で、ほかの実験を選ぶ・組み替える・動かす・別の URL を開くと、前の URL は開かない（BLD-09）', () => {
    setCost(1);
    const text = textOf(four(), 3);
    const waits = (): void => {
      expect(notice()).toBe(T.checking);
      for (let i = 0; i < 60; i += 1) frame();
    };
    showAt(text);
    expect(notice()).toBe(T.checking);
    choose('rotary-1');
    pass(60);
    expect([sample().value, notice(), location.hash]).toEqual(['rotary-1', null, '']);

    goTo(text);
    expect([sample().value, records()]).toEqual(['rotary-1', '0 / 0']);
    goTo(textOf(engineOf(named(full('knock-1'), '後のもの')), 2));
    pass(60);
    expect(chosen()).toEqual([t.shared, '後のもの']);

    goTo(textOf(four('捨てる'), 1));
    waits();
    expect(chosen()).toEqual([t.shared, '捨てる']);

    // 「作る」で動かしても
    setCost(0);
    enterBuild();
    rewrite((now) => (now.name = '自分の'));
    setCost(1);
    goTo(text);
    expect(notice()).toBe(T.checking);
    expect(canRun()).toBe(true);
    run();
    pass(60);
    expect([chosen(), notice()]).toEqual([[t.own, '自分の'], null]);
  });

  it('待っている間も、いままでのものを動かせる。コピーしても、待つのをやめない', async () => {
    show();
    setCost(1);
    goTo(textOf(four(), 3));
    expect(notice()).toBe(T.checking);
    press('Step ▶');
    await copy();
    expect([notice(), copied.length]).toEqual([T.checking, 1]);
    pass(60);
    expect([chosen()[1], records(), notice()]).toEqual(['四つ', '1 / 1', null]);
  });

  it('「作る」にいるときに開くと、「動かす」へ移る。作りかけには触れない（3bR-02）', () => {
    show();
    enterBuild();
    rewrite((now) => (now.name = '作りかけ'));
    goTo(textOf(four(), 1));
    expect([isOn('動かす'), chosen()]).toEqual([true, [t.shared, '四つ']]);
    enterBuild();
    expect(json().name).toBe('作りかけ');
    leaveBuild();
    // 開けないものなら、動かない
    enterBuild();
    goTo(textOf(four(), 1).replace('bore:', 'bone:'));
    expect([isOn('作る'), notice()]).toEqual([true, `${T.problems.unreadable}${T.instead.same}`]);
  });

  it('公開済みの実験の URL は、いままでどおり、その場で開く（SHR-05）', () => {
    setCost(1);
    showAt('v=1&e=six-1');
    expect([notice(), sample().value]).toEqual([null, 'six-1']);
    expect(region('標準と違う値')).toBeTruthy();
  });

  it.each(['ja', 'en'] as const)('知らせの文がある（%s）', (language: Language) => {
    show();
    if (language === 'en') press('English');
    const s = TEXTS[language].share;
    setCost(1);
    goTo(textOf(four(), 1));
    expect(notice()).toBe(s.checking);
    pass(60);
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: new RegExp(`^${TEXTS[language].sample}`) }).selectedOptions[0]!.closest('optgroup')!.label).toBe(BUILD_TEXTS[language].shared);
  });
});

describe('ほかの記録と混ざらない', () => {
  it('共有されたエンジンから、実験を選び直すと、公開済みの実験に戻る', () => {
    showAt(textOf(four(), 1));
    select(/^実験/, 'idle-1');
    expect([sample().value, region('標準と違う値').textContent]).toEqual(['idle-1', '標準と違う値: なし']);
    expect(initialState(build('idle-1').engine).angle).toBe(0);
    slide('負荷', 1);
  });
});
