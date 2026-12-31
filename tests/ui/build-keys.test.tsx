import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { full } from '../definitions';
import { area, canRun, checks, chord, choosing, copySample, enter, enterBuild, field, goto, json, jsonText, leave, notice, openPart, partName, pick, rewrite, run, t, type, withDrawing, withTimers, wait, write } from './build-page';
import { button, figure, part, press, region, show } from './page';
import { setCost } from './setup';

// 「作る」の、元に戻す・フォーカス・キーボード・図を押すところ（BLD-02・07・10、docs/architecture.md 11.4・11.5）。

withTimers();
withDrawing();
const open = (): void => {
  show();
  enterBuild();
};
const focused = (): Element | null => document.activeElement;
/** キーボードで押す。ボタンにフォーカスを移してから、Enter と同じ出来事を出す */
const enterOn = (element: HTMLElement): void => {
  act(() => element.focus());
  expect(focused()).toBe(element);
  fireEvent.click(element);
};

describe('元に戻す・やり直す（BLD-07）', () => {
  it('欄を離れるまでを 1 回とする。並び・燃料・写す・「戻す」は、それぞれ 1 回。何を戻したかを読み上げる', () => {
    open();
    openPart('気筒');
    for (const text of ['7', '71', '71.5']) type('内径', text);
    leave();
    for (const text of ['8', '80']) type('内径', text);
    leave();
    press(t.entry.restoreOf('内径', '70'));
    openPart('全体');
    choosing('気筒の並び', '2-360');
    choosing('燃料', 'hydrogen');
    copySample('rotary-1');
    write(jsonText().replace('の写し', ''));
    const seen: string[] = [];
    while (!button(t.bench.undo).disabled) {
      press(t.bench.undo);
      seen.push(notice());
    }
    const { undone, redone, deeds } = t.notices;
    const names = [deeds.json, deeds.copy, '燃料', '気筒の並び', deeds.restore('内径'), '内径', '内径'];
    expect(seen).toEqual(names.map(undone));
    expect(json().name).toBe('標準のアイドルの写し');
    const back: string[] = [];
    while (!button(t.bench.redo).disabled) {
      press(t.bench.redo);
      back.push(notice());
    }
    expect(back).toEqual([...names].reverse().map(redone));
    expect(json()).toEqual({ ...full('rotary-1'), name: 'ロータリーのアイドル' });
  });

  it('戻した後に変えると、やり直しが消える', () => {
    open();
    openPart('気筒');
    type('内径', '80');
    press(t.bench.undo);
    expect(button(t.bench.redo).disabled).toBe(false);
    type('行程', '70');
    expect(button(t.bench.redo).disabled).toBe(true);
  });

  it('⌘Z・Ctrl+Z・Ctrl+Shift+Z・Ctrl+Y でも行き来する。書きかけがあれば、先にそれだけを捨てる。変換中は、何もしない', () => {
    open();
    openPart('気筒');
    type('内径', '80');
    leave();
    type('内径', '8.');
    chord('z');
    expect([field('内径').value, focused(), notice()]).toEqual(['80', field('内径'), t.notices.dropped('内径', '80')]);
    chord('z');
    expect(field('内径').value).toBe('70');
    chord('Z', { shiftKey: true });
    expect(field('内径').value).toBe('80');
    chord('z', { ctrlKey: false, metaKey: true });
    expect(field('内径').value).toBe('70');
    chord('y');
    expect(field('内径').value).toBe('80');
    chord('y', { ctrlKey: false, metaKey: true }); // Mac では ⌘Y を使わない
    chord('z', { ctrlKey: true, altKey: true });
    fireEvent.keyDown(focused()!, { key: 'z' });
    fireEvent.keyDown(focused()!, { key: 'z', ctrlKey: true, isComposing: true });
    expect(field('内径').value).toBe('80');
    // 戻るものが無くても、ブラウザーの「元に戻す」に任せない
    chord('z');
    const event = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true });
    act(() => void focused()!.dispatchEvent(event));
    expect([event.defaultPrevented, field('内径').value]).toEqual([true, '70']);
  });

  it('欄への貼り付けは、前後に打った文字と分けて、それだけで 1 回', () => {
    open();
    openPart('全体');
    const input = field('名前');
    act(() => input.focus());
    for (const [text, kind] of [['a', 'insertText'], ['ab', 'insertText'], ['ab 貼る', 'insertFromPaste'], ['ab 貼るc', 'insertText']] as const) enter(input, text, kind);
    const seen: string[] = [];
    while (!button(t.bench.undo).disabled) {
      press(t.bench.undo);
      seen.push(field('名前').value);
    }
    expect(seen).toEqual(['ab 貼る', 'ab', '標準のアイドルの写し']);
  });

  it('JSON の欄への貼り付け・切り取りも、それだけで 1 回', () => {
    open();
    const written = jsonText();
    act(() => area().focus());
    const steps = [[' ', 'insertText'], ['  ', 'insertText'], ['  \n\n', 'insertFromPaste'], ['  \n\n ', 'insertText'], ['', 'deleteByCut']] as const;
    for (const [before, kind] of steps) enter(area(), before + written, kind);
    const seen: string[] = [];
    while (!button(t.bench.undo).disabled) {
      press(t.bench.undo);
      seen.push(area().value.slice(0, -written.length));
    }
    expect(seen).toEqual(['  \n\n ', '  \n\n', '  ', '']);
  });

  it('JSON の欄で戻すと、変わったところへ目が移る。別の欄にいるときは、動かさない', () => {
    open();
    const written = jsonText();
    act(() => area().focus());
    enter(area(), written.replace('"stroke": 65', '"stroke": 6500'), 'insertText');
    chord('z');
    expect([area().value === written, area().selectionStart]).toEqual([true, written.indexOf('"stroke": 65') + 12]);
    expect(focused()).toBe(area());
  });

  it('いま出していない部品の値を戻しても、部品は替えず、知らせで分かる', () => {
    open();
    openPart('気筒');
    type('内径', '80');
    openPart('排気弁');
    press(t.bench.undo);
    expect([partName(), notice()]).toEqual(['排気弁', t.notices.undone('内径')]);
  });
});

describe('フォーカスと読み上げ（BLD-10、3bB-14 の表）', () => {
  it('「元に戻す」は、ボタンに残る。押せなくなったら、「やり直す」へ移る。逆も', () => {
    open();
    openPart('気筒');
    type('内径', '80');
    leave();
    type('行程', '70');
    enterOn(button(t.bench.undo));
    expect(focused()).toBe(button(t.bench.undo));
    enterOn(button(t.bench.undo));
    expect([button(t.bench.undo).disabled, focused()]).toEqual([true, button(t.bench.redo)]);
    enterOn(button(t.bench.redo));
    enterOn(button(t.bench.redo));
    expect(focused()).toBe(button(t.bench.undo));
  });

  it('元に戻して、フォーカスのあった欄が消えたら、部品のまとまりへ移る', () => {
    open();
    openPart('追加の計算');
    fireEvent.click(screen.getByRole('checkbox', { name: t.entry.calculates.octane }));
    act(() => field('オクタン価').focus());
    chord('z');
    expect(focused()).toBe(document.getElementById('build-part'));
  });

  it('元に戻すか、やり直して、部品ごと消えても、フォーカスは外へ出ない。⌘Z を続けて押せる（3bD-03）', () => {
    const group = (): Element | null => document.getElementById('build-part');
    /** 名前の前から後へ、続けて戻す。フォーカスは、いつも、いまの部品のまとまりか、「JSON を開く」 */
    const back = (times: number, options: object = {}): void => {
      for (let i = 0; i < times; i += 1) {
        chord('z', options);
        expect([i, focused()]).toEqual([i, group() ?? button(t.entry.openJson)]);
      }
    };
    // 読めない JSON をはさんで
    open();
    openPart('気筒');
    type('行程', '70');
    leave();
    write('{ とちゅう');
    leave();
    copySample('rotary-1');
    openPart('ローター');
    act(() => field('偏心量').focus());
    back(1);
    expect(group()).toBeNull();
    back(2);
    expect([group()?.getAttribute('aria-label'), button(t.bench.undo).disabled]).toEqual(['全体', true]);
    back(3, { shiftKey: true });
    expect([button(t.bench.redo).disabled, json().rotor !== undefined]).toEqual([true, true]);
    // 部品を選ぶボタンが消えたとき
    openPart('ローター');
    act(() => button('ローター').focus());
    chord('z');
    chord('z');
    expect(focused()).toBe(group());
  });

  it('並びが変わり、フォーカスのあった欄が押せなくなっても、部品のまとまりへ移る。⌘Z を続けて押せる（3bS の追加 1）', () => {
    for (const [name, place] of [['始め方と操作', 'start.from'], ['クランク', 'balancer.shaft']] as const) {
      cleanup();
      localStorage.clear();
      open();
      copySample('four-1');
      copySample('idle-1');
      openPart(name);
      const now = (): HTMLSelectElement => document.getElementById(`build-${place}`) as HTMLSelectElement;
      expect([place, now().disabled]).toEqual([place, false]);
      act(() => now().focus());
      chord('z');
      expect([place, now().disabled, focused()]).toEqual([place, true, document.getElementById('build-part')]);
      chord('z', { shiftKey: true });
      expect([place, now().disabled, focused()]).toEqual([place, false, document.getElementById('build-part')]);
    }
  });

  it('元に戻して、フォーカスのあった検査の結果が消えたら、検査の題名へ移る（3bD-03）', () => {
    open();
    for (const heavy of ['idle-1', 'six-1'] as const) {
      copySample(heavy);
      openPart('気筒');
      type('行程', '5');
      leave();
      const [first] = document.querySelectorAll<HTMLElement>(`ul[aria-label="${t.check.list}"] button`);
      act(() => first!.focus());
      chord('z');
      wait(100);
      expect([heavy, checks(), focused()]).toEqual([heavy, [], within(region(t.check.title)).getByRole('heading', { level: 2 })]);
    }
  });

  it('調べている間に、前の結果を押したが、もうその場所が無ければ、検査の題名へ移る。あれば、いまの場所へ', () => {
    open();
    copySample('six-1');
    const written = jsonText();
    const title = within(region(t.check.title)).getByRole('heading', { level: 2 });
    const slowly = (text: string): void => {
      setCost(7);
      write(text);
      setCost(0);
      expect([canRun(), checks().length]).toEqual([false, 1]); // 調べ終わるまでは、前の結果
      goto(0);
    };
    rewrite((now) => (now.extra = 1));
    slowly(written);
    expect(focused()).toBe(title);
    write('{');
    slowly(written);
    expect(focused()).toBe(title);
    write(written.replace('"engine-lens-engine"', '"x"'));
    slowly(`\n\n${written}`);
    expect([focused(), area().value.slice(area().selectionStart, area().selectionEnd)]).toEqual([area(), '"engine-lens-engine"']);
  });

  it('消した・足した項目の知らせは、見える所にも、読み上げにも出る。同じ文が続いても、読み上げ直す', () => {
    open();
    openPart('全体');
    choosing('燃料', 'diesel');
    const first = document.querySelector('.told span')!;
    expect(first.closest('[role="status"]')).not.toBeNull();
    choosing('燃料', 'gasoline');
    choosing('燃料', 'diesel');
    expect(document.querySelector('.told span')).not.toBe(first);
  });

  it('「動かせます」は、何度変えても、続けて読み上げない。書きかけの間は、そう書く', () => {
    open();
    wait(1000);
    const heard = region(t.modes.build).querySelector('[role="status"]')!;
    const changes: MutationRecord[] = [];
    const observer = new MutationObserver((records) => void changes.push(...records));
    observer.observe(heard, { childList: true, characterData: true, subtree: true });
    openPart('気筒');
    for (const text of ['71', '72', '73']) {
      type('内径', text);
      wait(2000);
    }
    changes.push(...observer.takeRecords());
    expect([heard.textContent, changes.length]).toEqual([t.check.ok, 0]);
    type('内径', '7.');
    wait(1000);
    expect(heard.textContent).toBe(t.check.unfinished);
    observer.disconnect();
  });
});

describe('キーボードだけで（BLD-10、UI-10）', () => {
  it('写す → 変える → 検査の結果から欄へ → 直す → 動かす。どれも、フォーカスできて名前のあるものだけでできる', () => {
    show();
    enterOn(button(t.modes.names.build));
    choosing(t.bench.source, 'four-1');
    enterOn(button(t.bench.copy));
    enterOn(button('吸気弁'));
    type('閉じる角度', '999');
    expect(canRun()).toBe(false);
    enterOn(within(region(t.check.title)).getByRole('button'));
    expect(focused()).toBe(field('閉じる角度'));
    type('閉じる角度', '230');
    enterOn(button(t.bench.run));
    expect(focused()).toBe(button('▶ Run'));
  });

  it('ボタン・欄・選ぶものには、すべて名前がある。名前は重ならない', () => {
    open();
    for (const sample of ['belt-1', 'six-1', 'rotary-1'] as const) {
      copySample(sample);
      press(t.contents.parts);
      for (const name of within(screen.getByRole('group', { name: t.contents.choose })).getAllByRole('button').map(({ textContent }) => textContent)) {
        press(name);
        const controls = [...screen.getAllByRole('button'), ...screen.getAllByRole('combobox'), ...screen.queryAllByRole('textbox'), ...screen.queryAllByRole('checkbox')];
        const names = controls.map((each) => each.getAttribute('aria-label') ?? (each as HTMLInputElement).labels?.[0]?.textContent ?? each.textContent);
        expect(names.every((each) => each.trim() !== '')).toBe(true);
        expect([sample, name, names.filter((each, i) => names.indexOf(each) !== i)]).toEqual([sample, name, []]);
      }
    }
    expect(screen.getAllByRole('region').map((each) => each.getAttribute('aria-label'))).toEqual([t.modes.build, t.figure.title, t.contents.title, t.check.title]);
  });
});

describe('図で押した所（BLD-02、3bB-10）', () => {
  const press1 = (element: Element | null): void => void fireEvent.click(element!);

  it('断面図と時期の図を押すと、その部品の欄が開き、図の色も替わる。JSON を見ていても、部品の欄に戻る', () => {
    open();
    const colored = (): string => region(t.figure.title).querySelector('.pick')!.className;
    press(t.contents.json);
    press1(part('piston'));
    expect([partName(), colored().includes('pick-cylinder')]).toEqual(['気筒', true]);
    press1(part('flywheel'));
    expect([partName(), colored().includes('pick-crank')]).toEqual(['クランク', true]);
    press1(figure(/^時期の図/).querySelector('[data-part="open-exhaust"]'));
    expect([partName(), colored().includes('pick-exhaust')]).toEqual(['排気弁', true]);
    // 何も描いていない所では、何も起きない
    press1(figure());
    expect(partName()).toBe('排気弁');
  });

  it('いまの JSON に無い部品を押しても、何も起きない。検査を通らない間も、押せる', () => {
    open();
    const written = jsonText();
    rewrite((now) => {
      delete now.cylinders;
      now.rotor = 3;
    });
    openPart('排気口');
    press1(part('piston'));
    expect(partName()).toBe('排気口');
    press(t.contents.json);
    press1(part('piston'));
    expect(partName()).toBeNull();
    press1(part('intake'));
    expect(partName()).toBe('吸気口');
    write(written.replace('"bore": 70', '"bore": 1'));
    press(t.contents.parts);
    press1(part('piston'));
    expect([partName(), checks().length]).toEqual(['気筒', 1]);
    goto(0);
    expect(focused()).toBe(field('内径'));
  });

  it('図は、選んだ部品の見やすい角度になる。角度は build-edit.test.ts で見る', () => {
    open();
    const label = (): string => figure().getAttribute('aria-label')!;
    const seen = ['吸気弁', '排気弁', '始め方と操作'].map((name) => (openPart(name), label()));
    expect(seen).toEqual(['断面図: 吸気', '断面図: 排気', '断面図: 圧縮']);
  });
});

it('動かした後に「作る」へ戻ると、選んでいた部品と、開いていた欄のまま', () => {
  open();
  openPart('排気弁');
  run();
  enterBuild();
  expect(partName()).toBe('排気弁');
  press(t.contents.json);
  press(t.modes.names.run);
  enterBuild();
  expect(area()).toBeDefined();
  expect(pick(t.bench.source).value).toBe('running');
});
