import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { initialState } from '../../src/engine';
import { type SampleId } from '../../src/samples';
import { sampleEngine, settingsOf } from '../../src/share/experiment';
import { FIRST_LOOK, type Look } from '../../src/share/look';
import { TEXTS } from '../../src/text';
import { textOf } from '../../src/ui/model/opened';
import { createPlayer, type Player } from '../../src/ui/model/player';
import { button, choose, history as records, meter, part, pass, press, reason, region, select, settle, show, slide, slider } from './page';
import { frame, isBooked, setCost } from './setup';

const COPY = 'URL をコピー';
const T = TEXTS.ja.share;

/** コピーしたもの。`answer` で、コピーのでき方を替える */
const copied: string[] = [];
let answer: () => Promise<void>;
beforeEach(() => {
  copied.length = 0;
  answer = () => Promise.resolve();
  const clipboard = {
    writeText: (text: string): Promise<void> => {
      copied.push(text);
      return answer();
    },
  };
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });
});

/** 動かした記録の、`#` の後ろの文字 */
function textFor(sample: SampleId, move: (player: Player) => void, look: Look = FIRST_LOOK): string {
  const player = createPlayer(sampleEngine(sample));
  move(player);
  return textOf({ sample, settings: settingsOf(sample), player, look })!;
}
const steps = (count: number) => (player: Player): void => {
  for (let i = 0; i < count; i += 1) player.step();
};
/** `#` の後ろに書いて、ページを開く */
function showAt(text: string): void {
  history.replaceState(null, '', `/#${text}`);
  show();
}
/** 開いた後に、`#` の後ろを替える */
function goTo(text: string): void {
  history.replaceState(null, '', text === '' ? '/' : `/#${text}`);
  fireEvent(window, new Event('hashchange'));
}
const copy = async (): Promise<void> => {
  press(COPY);
  await act(async () => {});
};
/** 知らせ。無ければ null */
const notice = (): string | null => screen.queryByRole('alert')?.textContent ?? null;
const status = (): string => within(screen.getByRole('banner')).getByRole('status').textContent;
const heading = (): string => within(region('解説')).getByRole('heading').textContent;
const isPressed = (name: string): boolean => button(name).getAttribute('aria-pressed') === 'true';
const sample = (): string => screen.getByRole<HTMLSelectElement>('combobox', { name: /^実験/ }).value;

describe('共有 URL を開く（SHR-01〜04、STP-10）', () => {
  it('同じ実験・角度・状態・見え方で、止まって開く。1 つ戻れて、Reset は定義の初めに戻る', () => {
    const text = textFor('light-flywheel-1', (player) => {
      while (player.record.state.omega !== 0 || player.record.position === 0) player.step();
    }, { figure: 'pv', wave: 'pressure', tab: 'vibration', cylinder: 0 });
    showAt(text);
    expect([sample(), records(), meter('角度'), meter('回転数'), isBooked(), notice()]).toEqual(['light-flywheel-1', '1 / 1', '327.8°', '0 rpm', false, null]);
    expect(['PV 線図', '振動'].map(isPressed)).toEqual([true, true]);
    expect(region('波形').textContent).toContain('圧力');
    // その瞬間に起きたことと、直前の区間だけの収支だという断り
    expect(heading()).toBe('1 サイクル目の圧縮行程で逆転（315° → 327.8°）');
    expect(region('解説').textContent).toContain(TEXTS.ja.story.only);
    expect(region('解説').textContent).toContain(TEXTS.ja.story.partial);
    press('◀ Step Back');
    settle();
    expect([records(), meter('角度'), heading()]).toEqual(['0 / 1', '315°', '共有 URL で開いた状態（315°）']);
    expect(button('◀ Step Back').disabled).toBe(true);
    press('Reset');
    expect([records(), meter('角度'), heading(), sample()]).toEqual(['0 / 0', '0°', '始まり（0°）', 'light-flywheel-1']);
  });

  it('短い URL は、その実験の初めを開く。何も書かれていなければ、標準のアイドル', () => {
    showAt('v=1&e=kick-start-1');
    expect([sample(), records(), meter('角度'), heading()]).toEqual(['kick-start-1', '0 / 0', '180°', '始まり（180°）']);
    goTo('');
    expect([sample(), records(), meter('角度'), notice()]).toEqual(['idle-1', '0 / 0', '0°', null]);
  });

  it('組み替えた値と操作の値も開く。「前」は無い', () => {
    showAt('v=1&e=idle-1&set=inertia:0.02,load:2&tab=compare');
    expect(region('標準と違う値').textContent).toContain('はずみ車の慣性 0.02 kg·m²');
    expect(slider('負荷').value).toBe('2');
    expect(region('値の欄').textContent).toBe(`値の欄値組み替え前と後振動${TEXTS.ja.compare.none}`);
  });

  it('途中から始めた「前と後」では、残っている記録のことだけを書く', () => {
    showAt(textFor('idle-1', steps(30)));
    press('Step ▶');
    press('組み替え');
    fireEvent.change(within(region('値の欄')).getByRole('textbox', { name: '圧縮比' }), { target: { value: '9.5' } });
    press(TEXTS.ja.rebuild.apply);
    press('Step ▶');
    slide('負荷', 3);
    fireEvent.pointerUp(slider('負荷'));
    settle();
    press('前と後');
    const rowOf = (name: string): string[] => [...within(region('値の欄')).getByRole('rowheader', { name }).parentElement!.querySelectorAll('td')].map(({ textContent }) => textContent);
    expect(rowOf('途中で操作を変えたか')).toEqual(['残っている記録では、変えていない', '変えた']);
    expect(rowOf('速さが 0 になったか')).toEqual(['残っている記録では、なっていない', 'なっていない']);

    // 開いたところまでに変えていれば、そう書く
    goTo(textFor('idle-1', (player) => {
      steps(3)(player);
      player.control({ load: 1 });
      steps(3)(player);
    }));
    press('組み替え');
    fireEvent.change(within(region('値の欄')).getByRole('textbox', { name: '圧縮比' }), { target: { value: '9.5' } });
    press(TEXTS.ja.rebuild.apply);
    press('前と後');
    expect(rowOf('途中で操作を変えたか')).toEqual(['変えた', '変えていない']);
  });

  it('`Run` の間の解説に、「始めてから」と書かない', () => {
    showAt(textFor('idle-1', steps(26)));
    press('▶ Run');
    while (!region('解説').textContent.includes('1 つ目の行程')) frame();
    expect(region('解説').textContent).toContain('動かし始めてから、1 つ目の行程です。');
  });

  it('`Run` の間・まとめて進めている間に開くと、それを終えて、止まって開く。速さと言語は残り、「前」・書きかけ・つまみの値は消える', () => {
    const text = textFor('early-spark-1', steps(3));
    show();
    press('1/200');
    press('組み替え');
    fireEvent.change(within(region('値の欄')).getByRole('textbox', { name: '圧縮比' }), { target: { value: '9.5' } });
    press(TEXTS.ja.rebuild.apply);
    fireEvent.change(within(region('値の欄')).getByRole('textbox', { name: '圧縮比' }), { target: { value: '11' } });
    press('▶ Run');
    pass(5);
    slide('負荷', 3); // 0.3 秒たつ前に開く
    goTo(text);
    expect([sample(), records(), button('1/200').getAttribute('aria-pressed'), slider('負荷').value]).toEqual(['early-spark-1', '1 / 1', 'true', '0']);
    settle();
    pass(40);
    expect([records(), button('▶ Run').disabled]).toEqual(['1 / 1', false]);
    press('組み替え');
    expect(within(region('値の欄')).getByRole<HTMLInputElement>('textbox', { name: '圧縮比' }).value).toBe('10');
    press('前と後');
    expect(region('値の欄').textContent).toContain(TEXTS.ja.compare.none);

    setCost(5);
    press('100 サイクル');
    frame();
    expect(button(COPY).disabled).toBe(true);
    goTo('v=1&e=balancer-1');
    settle();
    expect([sample(), records(), button(COPY).disabled]).toEqual(['balancer-1', '0 / 0', false]);
  });

  it('初めから読めなければ、標準のアイドルを出して知らせる。後から読めなければ、画面はそのまま（SHR-02）', () => {
    showAt('v=1&e=idle-9');
    expect([sample(), records(), notice()]).toEqual(['idle-1', '0 / 0', `${T.problems['unknown-sample']}${T.instead.start}`]);
    choose('kick-start-1');
    expect(notice()).toBeNull();
    press('1/200');
    press('▶ Run');
    pass(10);
    const before = records();
    expect(before).toBe('1 / 1');
    for (const [text, problem] of [['v=9', 'newer'], ['v=1&e=idle-1&set=ratio:100', 'out-of-range'], ['v=1&e=idle-1&fig', 'unreadable'], [textFor('idle-1', steps(3)).replace('&now=0,45,', '&now=0,46,'), 'impossible']] as const) {
      goTo(text);
      expect([sample(), records(), notice()]).toEqual(['kick-start-1', before, `${T.problems[problem]}${T.instead.same}`]);
    }
    expect(isBooked()).toBe(true); // Run は続く
    press('English');
    expect(notice()).toBe(`${TEXTS.en.share.problems.impossible} ${TEXTS.en.share.instead.same}`);
    press('Close');
    expect([notice(), document.activeElement]).toEqual([null, button('Copy URL')]);
  });

  it('直前の記録がつながらなければ、いまの状態だけを開いて知らせる。読める URL を開き直すと、知らせは消える', () => {
    const text = textFor('idle-1', steps(6));
    showAt(text.replace('&last=0,75,', '&last=0,60,'));
    expect([records(), meter('角度'), notice()]).toEqual(['0 / 0', '90°', T.dropped]);
    goTo(text);
    expect([records(), notice()]).toEqual(['1 / 1', null]);
  });

  it('見本を選び直す・組み替えると、アドレスの `#` の後ろを消す。ほかの操作では消さない', () => {
    const text = textFor('idle-1', steps(3));
    showAt(text);
    const { length } = history;
    for (const name of ['Step ▶', '◀ Step Back', '次の行程', 'Reset', '波形', 'English', '日本語']) press(name);
    expect(location.hash).toBe(`#${text}`);
    choose('light-flywheel-1');
    expect([location.hash, location.href.endsWith('/'), history.length]).toEqual(['', true, length]);
    goTo(text);
    choose('light-flywheel-1');
    goTo('v=1&e=light-flywheel-1');
    press('戻して始めから: はずみ車の慣性');
    expect([location.hash, region('標準と違う値').textContent]).toEqual(['', '標準と違う値: なし']);
  });
});

describe('アドレスの見張り', () => {
  it('画面を消したら、見張るのをやめる', () => {
    const [added, removed] = [vi.spyOn(window, 'addEventListener'), vi.spyOn(window, 'removeEventListener')];
    show();
    cleanup();
    const listeners = (spy: typeof added | typeof removed): unknown[] => spy.mock.calls.filter(([type]) => type === 'hashchange').map(([, listener]) => listener);
    expect(listeners(added).length).toBeGreaterThan(0);
    expect(listeners(removed)).toEqual(listeners(added));
  });
});

describe('「URL をコピー」（SHR-01・SHR-03）', () => {
  const opened = (): string => copied.at(-1)!.split('#')[1]!;

  it('いまの記録と見え方の URL をコピーする。同じページで開くと、同じになる', async () => {
    showAt('v=1&e=balancer-1');
    for (let i = 0; i < 4; i += 1) press('Step ▶');
    settle();
    press('波形');
    select('波形の縦軸', 'temperature');
    press('振動');
    const seen = [records(), meter('角度'), meter('圧力')];
    await copy();
    expect(copied).toEqual([`${location.origin}/#${textFor('balancer-1', steps(4), { figure: 'wave', wave: 'temperature', tab: 'vibration', cylinder: 0 })}`]);
    expect([status(), notice(), location.hash]).toEqual([T.copied, null, '#v=1&e=balancer-1']);
    goTo('');
    expect(['断面図', '値'].map(isPressed)).toEqual([true, true]); // 見え方も初めに戻る
    goTo(opened());
    expect([records(), meter('角度'), meter('圧力')]).toEqual(['1 / 1', ...seen.slice(1)]);
    expect(['波形', '振動'].map(isPressed)).toEqual([true, true]);
    expect(part('note', /^波形/)).toBeDefined();
  });

  it('`Run` を続けたまま、つまみの値を先に記録にして、いまの記録の URL を作る（5.5）', async () => {
    show();
    press('▶ Run');
    pass(5);
    slide('負荷', 3);
    expect(records()).toBe('1 / 1');
    await copy();
    expect([records(), button('⏸ Pause').disabled]).toEqual(['2 / 2', false]);
    expect(opened()).toBe(textFor('idle-1', (player) => {
      player.step();
      player.control({ load: 3 });
    }));
    pass(60);
    expect(records()).not.toBe('2 / 2');
  });

  it('「コピーしました」は 5 秒で消える。もう一度押すと、そこから 5 秒', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const wait = (milliseconds: number): void => act(() => void vi.advanceTimersByTime(milliseconds));
    try {
      show();
      expect(status()).toBe('');
      await copy();
      wait(4900);
      expect(status()).toBe(T.copied);
      await copy();
      wait(4900);
      expect(status()).toBe(T.copied);
      wait(200);
      expect(status()).toBe('');
      expect(button(COPY)).toBeDefined(); // 名前は、いつも同じ
    } finally {
      vi.useRealTimers();
    }
  });

  it('自動でコピーできなければ、URL の欄を出し、選んでおく。次にコピーできたら消える', async () => {
    show();
    press('Step ▶');
    settle();
    answer = () => Promise.reject(new Error('許されていない'));
    await copy();
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: T.address });
    expect([notice(), field.value, field.readOnly, status()]).toEqual([T.manual, copied[0], true, '']);
    expect([document.activeElement, field.selectionStart, field.selectionEnd]).toEqual([field, 0, field.value.length]);
    // 欄に戻ったときも、全部を選ぶ
    button(COPY).focus();
    field.setSelectionRange(3, 3);
    act(() => field.focus());
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, field.value.length]);
    button(COPY).focus();
    await copy();
    expect(document.activeElement).toBe(field); // 同じ URL でも、もう一度選ぶ
    answer = () => Promise.resolve();
    await copy();
    expect([notice(), status()]).toEqual([null, T.copied]);
    // https でないページには、クリップボードが無い
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    await copy();
    expect([notice(), status()]).toEqual([T.manual, '']);
  });

  it('続けて押したときは、最後に押したものの結果だけを出す', async () => {
    show();
    const waiting: { readonly done: () => void; readonly fail: () => void }[] = [];
    answer = () => new Promise((done, fail) => waiting.push({ done, fail: () => fail(new Error()) }));
    press(COPY);
    press(COPY);
    await act(async () => waiting[1]!.done());
    expect([status(), notice()]).toEqual([T.copied, null]);
    await act(async () => waiting[0]!.fail());
    expect([status(), notice()]).toEqual([T.copied, null]);
  });

  describe('コピーの許しを待つ間に（1F-01）', () => {
    let waiting: { readonly done: () => void; readonly fail: () => void };
    beforeEach(() => {
      answer = () => new Promise((done, fail) => (waiting = { done, fail: () => fail(new Error()) }));
    });
    const shown = (): readonly unknown[] => [notice(), status(), screen.queryByRole('textbox', { name: T.address })];
    const moves: Readonly<Record<string, () => void>> = {
      見本を選び直す: () => choose('kick-start-1'),
      同じ見本を選び直す: () => choose('idle-1'),
      組み替える: () => {
        press('組み替え');
        fireEvent.change(within(region('値の欄')).getByRole('textbox', { name: '圧縮比' }), { target: { value: '8' } });
        press(TEXTS.ja.rebuild.apply);
      },
      'URL を開く': () => goTo('v=1&e=balancer-1'),
      '開けない URL にする': () => goTo('v=9'),
      '`#` の後ろを消す': () => goTo(''),
    };
    const cases = Object.keys(moves).flatMap((name) => (['done', 'fail'] as const).map((end) => [name, end] as const));

    it.each(cases)('%sと、前のコピーの結果（%s）は、どこにも出ない', async (name, end) => {
      showAt('v=1&e=light-flywheel-1');
      if (name === '同じ見本を選び直す') choose('kick-start-1');
      press(COPY);
      moves[name]!();
      const before = shown();
      expect(before[0]).toBe(name === '開けない URL にする' ? `${T.problems.newer}${T.instead.same}` : null);
      await act(async () => waiting[end]());
      expect(shown()).toEqual(before);
      // 次のコピーは、ふつうに働く
      press(COPY);
      await act(async () => waiting.done());
      expect(shown()).toEqual([null, T.copied, null]);
    });

    it('進めただけなら、押したときの URL の結果を出す', async () => {
      show();
      press(COPY);
      press('Step ▶');
      settle();
      await act(async () => waiting.fail());
      expect([notice(), screen.getByRole<HTMLInputElement>('textbox', { name: T.address }).value]).toEqual([T.manual, copied[0]]);
      expect(copied[0]).toMatch(/#v=1&e=idle-1$/);
    });
  });

  it('知らせを閉じると、フォーカスは「URL をコピー」へ。まとめて進めている間は「止める」へ移る（1F-10）', async () => {
    show();
    answer = () => Promise.reject(new Error('許されていない'));
    await copy();
    press('閉じる');
    expect([notice(), document.activeElement]).toEqual([null, button(COPY)]);
    await copy();
    setCost(1);
    press('100 サイクル');
    pass(3);
    expect(button(COPY).disabled).toBe(true);
    press('閉じる');
    expect([notice(), document.activeElement]).toEqual([null, button(TEXTS.ja.controls.end)]);
    press(TEXTS.ja.controls.end);
    expect(button(COPY).disabled).toBe(false);
  });

  it('URL にできない状態は、そう知らせる（1C-07）', async () => {
    const { chambers: [{ mass, energy }], cycleEnergy, omega } = initialState(sampleEngine('idle-1'));
    showAt(`v=1&e=idle-1&now=0,0,${omega},1000000,${cycleEnergy},${mass},${energy},0,0,,,0.124,0,10,1`);
    expect([notice(), records(), reason()]).toEqual([null, '0 / 0', '']);
    await copy();
    expect(status()).toBe(T.copied);
    press('Step ▶');
    await copy();
    expect([notice(), status(), copied.length]).toEqual([T.tooFar, '', 1]);
    press('閉じる');
    expect(notice()).toBeNull();
    // 理由は、時間とサイクルだけではない（1E-01）
    expect([T.tooFar, TEXTS.en.share.tooFar].map((text) => /温度|temperature/.test(text))).toEqual([true, true]);
  });
});
