import { fireEvent, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { SampleId } from '../../src/samples';
import { TEXTS } from '../../src/text';
import { enterBuild, run, t as build } from './build-page';
import { background, button, choose, history, pass, press, region, settle, show, slide, slider } from './page';
import { frame, isBooked, setCost } from './setup';

// 計算に時間がかかるときの画面（BLD-09・ENG-08、docs/architecture.md 11.6）。`setCost` は、時刻を 1 回読むたびに過ぎるミリ秒。計算は、読むたびに 1 区間進む。

const t = TEXTS.ja;
const story = (): string => region(t.story.title).textContent.replace(t.story.title, '');
/** 終わりまで進める。途中で一度でも `seen` が真になったか */
function finish(seen: () => boolean): boolean {
  let found = seen();
  for (let count = 0; isBooked(); count += 1) {
    if (count > 5000) throw new Error('動きが終わりません');
    frame();
    found ||= seen();
  }
  return found;
}
const isWorking = (): boolean => story() === t.story.working;

/** 同じことを、時間のかからないときと、かかるときに行う。終わりの画面と、途中で「計算しています」が出たか */
function twice(sample: SampleId, tab: string, act: () => void, cost: number): readonly [string, string, boolean] {
  const pages: string[] = [];
  let isSeen = false;
  for (const each of [0, cost]) {
    show();
    choose(sample);
    press(tab);
    settle();
    setCost(each);
    act();
    isSeen = finish(isWorking);
    setCost(0);
    pages.push(background());
    document.body.replaceChildren();
  }
  return [pages[0]!, pages[1]!, isSeen];
}

describe('重いエンジンの画面（BLD-09）', () => {
  it.each([
    ['idle-1', '値', 3],
    ['idle-1', '前と後', 50],
    ['six-1', '振動', 3],
    ['rotary-1', '前と後', 3],
  ] as const)('%s の「%s」: まとめて進めた後、分けて求め直しても、終わりの画面は同じ（1 区間 %i ミリ秒）', (sample, tab, cost) => {
    const [plain, slow, isSeen] = twice(sample, tab, () => press('10 サイクル'), cost);
    expect(slow).toBe(plain);
    expect(isSeen).toBe(true);
  });

  it('次の行程を分けて進めても、終わりの画面は同じ。途中は「止める」を押せる', () => {
    const [plain, slow, isSeen] = twice('six-1', '値', () => press('次の行程'), 25);
    expect(slow).toBe(plain);
    expect(isSeen).toBe(true);
  });

  it('次の行程の途中で「止める」を押すと、すぐに止まる', () => {
    show();
    setCost(50);
    press('次の行程');
    expect([button('Step ▶').disabled, story()]).toEqual([true, t.story.working]);
    press('■ 止める');
    const now = history();
    expect(button('Step ▶').disabled).toBe(false);
    settle();
    expect(history()).toBe(now);
    expect(Number(now.split(/\D+/)[0])).toBeLessThan(12);
  });

  it('履歴で離れた所へ移ると、つまみはすぐ動き、解説は後から出る。続けて動かしても、最後に選んだ記録になる', () => {
    show();
    press('10 サイクル');
    settle();
    setCost(9);
    for (const position of [100, 250, 333]) {
      slide('履歴', position);
      expect([slider('履歴').value, slider('履歴').disabled, isWorking()]).toEqual([String(position), false, true]);
      frame();
    }
    finish(() => false);
    setCost(0);
    const slow = background();
    slide('履歴', 0);
    slide('履歴', 333);
    settle();
    expect(slow).toBe(background());
    expect(isWorking()).toBe(false);
  });

  /** 「前と後」の「いつの値か」。前、後の順 */
  const whens = (): readonly string[] => {
    press('前と後');
    return within(region('値の欄')).getAllByRole('row').map((row) => [...row.children].map(({ textContent }) => textContent!)).find(([name]) => name === t.compare.when.name)!.slice(1);
  };
  /** 標準のアイドルを離れて、写したものを動かす。「前」が、離れたときの結果になる */
  const leaveAndRun = (): void => {
    choose('six-1');
    setCost(0);
    choose('idle-1');
    enterBuild();
    press(build.bench.copy);
    run();
  };
  /** 10 サイクル進めて、直近の区間を求め直している途中にする */
  const fillAfterSkip = (): void => {
    setCost(20);
    press('10 サイクル');
    for (let count = 0; !isWorking(); count += 1) {
      if (count > 5000) throw new Error('求め直しません');
      frame();
    }
  };

  it('「前と後」も、求めた所までの結果を、何度ぶんかと一緒に出しながら、分けて求める（UI-08）', () => {
    show();
    press('組み替え');
    fireEvent.change(within(region('値の欄')).getByRole('textbox', { name: 'はずみ車の慣性' }), { target: { value: '0.3' } });
    press(t.rebuild.apply);
    press('前と後');
    fillAfterSkip();
    const seen = new Set<number>();
    finish(() => {
      const [, degrees] = / (\d+)°$/.exec(whens()[1]!) ?? [];
      if (degrees !== undefined) seen.add(Number(degrees));
      return false;
    });
    expect([...seen].filter((degrees) => degrees < 720).length).toBeGreaterThan(5);
    expect(whens()[1]).toBe('10 サイクル目までの 720°');
  });

  it('求め直している途中で離れても、組み替えても、「前」は 1 サイクルぶんの結果（AD-64、5.11）', () => {
    show();
    fillAfterSkip();
    leaveAndRun();
    expect(whens()[0]).toBe('10 サイクル目までの 720°');
    choose('idle-1');
    press('組み替え');
    fillAfterSkip();
    fireEvent.change(within(region('値の欄')).getByRole('textbox', { name: 'はずみ車の慣性' }), { target: { value: '0.3' } });
    press(t.rebuild.apply);
    setCost(0);
    expect(whens()[0]).toBe('10 サイクル目までの 720°');
  });

  it('まとめて進めている間に離れると、「前」は、そこまで進めた結果。「止める」を押してから離れたときと同じ（AD-64）', () => {
    show();
    // 止めないほうを先に見る。後にすると、覚えなくても、前に覚えたものが残って見える
    const found = [false, true].map((isStopped) => {
      setCost(3);
      press('10 サイクル');
      pass(6);
      expect(button('Step ▶').disabled).toBe(true);
      if (isStopped) press('■ 止める');
      leaveAndRun();
      const [before] = whens();
      choose('idle-1');
      return before;
    });
    expect(found[0]).toMatch(/^\d サイクル目までの \d+°$/);
    expect(found[1]).toBe(found[0]);
  });

  it('求めている途中で別の実験を選ぶと、前のものの続きは行わない', () => {
    show();
    press('10 サイクル');
    settle();
    setCost(9);
    slide('履歴', 300);
    expect(isBooked()).toBe(true);
    choose('kick-start-1');
    setCost(0);
    settle();
    expect([history(), isWorking()]).toEqual([expect.stringMatching(/^0\D+0/), false]);
  });
});
