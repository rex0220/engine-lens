import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MODELS } from '../../src/samples';
import { sampleEngine, settingsOf } from '../../src/share/experiment';
import { FIRST_LOOK } from '../../src/share/look';
import { BUILD_TEXTS, TEXTS } from '../../src/text';
import { textOf } from '../../src/ui/model/opened';
import { createPlayer } from '../../src/ui/model/player';
import { full } from '../definitions';
import type { Json } from '../helpers';
import { canRun, copySample, enterBuild, json, leaveBuild, notice, openPart, pick, rewrite, run, t, type, verdict, volumes } from './build-page';
import { background, button, choose, history as records, meter, openHelp, pass, press, reason, region, settle, show, slide, slider } from './page';
import { frame, isBooked, setCost } from './setup';

// 「作る」へ入る・戻る・動かす（BLD-01・BLD-06、docs/architecture.md 11.5 の「画面の移り変わり」）。

const T = TEXTS.ja;
/** 実験の欄 */
const sample = (): HTMLSelectElement => screen.getByRole<HTMLSelectElement>('combobox', { name: /^実験/ });
const sampleOrNull = (): HTMLElement | null => screen.queryByRole('combobox', { name: /^実験/ });
const isOn = (name: string): boolean => button(name).getAttribute('aria-pressed') === 'true';
/** 開いた後に、`#` の後ろを替える */
function goTo(text: string): void {
  history.replaceState(null, '', text === '' ? '/' : `/#${text}`);
  fireEvent(window, new Event('hashchange'));
}
/** ロータリーを 4 区間動かして、「値」の欄を開いた URL */
function sharedText(): string {
  const player = createPlayer(sampleEngine('rotary-1'));
  for (let i = 0; i < 4; i += 1) player.step();
  return textOf({ sample: 'rotary-1', settings: settingsOf('rotary-1'), player, look: { ...FIRST_LOOK, tab: 'values' } })!;
}
/** 写した定義の、名前と始めの値のほか */
const body = ({ name: _name, start: _start, ...rest }: Json): Json => rest;

describe('「作る」へ入る（BLD-01）', () => {
  it('動いているエンジンの写しから始まる。いまの操作の値が、始めの値になる。実験の欄とコピーは出ない', () => {
    show();
    choose('six-1');
    slide('負荷', 3);
    slide('絞り', 0.5);
    enterBuild();
    expect([isOn('作る'), isOn('動かす'), sampleOrNull(), screen.queryByRole('button', { name: 'URL をコピー' })]).toEqual([true, false, null, null]);
    const written = json();
    expect(body(written)).toEqual(body(full('six-1')));
    expect([written.name, written.start]).toEqual([`${T.samples['six-1']}の写し`, { ...full('six-1').start, throttle: 0.5, load: 3 }]);
    expect([canRun(), verdict()]).toEqual([true, t.check.ok]);
  });

  it('動いているエンジンは止まり、記録は残る。戻ると、止まった所から続けられる。変えても、動いているエンジンは変わらない（BLD-06）', () => {
    show();
    for (let i = 0; i < 5; i += 1) press('Step ▶');
    settle();
    press('▶ Run');
    pass(20);
    enterBuild();
    settle();
    leaveBuild();
    const before = [background(), records(), meter('角度'), meter('回転数')];
    expect(button('▶ Run').disabled).toBe(false);
    enterBuild();
    rewrite((now) => {
      now.name = '別のもの';
      now.cylinders[0].bore = 90;
    });
    for (let i = 0; i < 20; i += 1) frame();
    leaveBuild();
    expect([background(), records(), meter('角度'), meter('回転数')]).toEqual(before);
    const [, most] = records().split(' / ').map(Number);
    press('Step ▶');
    settle();
    expect(records()).toBe(`${most! + 1} / ${most! + 1}`);
  });

  it('まとめて進めている途中なら、そこで打ち切る。確かめていないつまみの値も、先に記録する', () => {
    show();
    setCost(1);
    press('100 サイクル');
    pass(3);
    expect(isBooked()).toBe(true);
    setCost(0);
    enterBuild();
    settle();
    leaveBuild();
    const stopped = records();
    pass(10);
    expect([records(), button('▶ Run').disabled, button('100 サイクル').disabled]).toEqual([stopped, false, false]);
    slide('負荷', 7);
    enterBuild();
    expect(json().start.load).toBe(7); // まだ何も変えていないので、写し直す
    leaveBuild();
    expect(slider('負荷').value).toBe('7');
  });

  it('何も変えずに出たら、次に入ったときに、そのとき動かしているものを写し直す。変えてあれば、それが出る（3bR-02）', () => {
    show();
    enterBuild();
    leaveBuild();
    choose('rotary-1');
    enterBuild();
    expect(body(json())).toEqual(body(full('rotary-1')));
    rewrite((now) => (now.name = '残すもの'));
    leaveBuild();
    choose('diesel-idle-1');
    enterBuild();
    expect(json().name).toBe('残すもの');
  });

  it('変えた後に「元に戻す」で初めに戻しても、もう写し直さない。やり直せる', () => {
    show();
    enterBuild();
    rewrite((now) => (now.name = '一度'));
    press(t.bench.undo);
    leaveBuild();
    choose('rotary-1');
    enterBuild();
    expect(json().cylinders).toHaveLength(1);
    press(t.bench.redo);
    expect(json().name).toBe('一度');
  });
});

describe('「このエンジンを動かす」（BLD-06）', () => {
  it('初めの状態で止まっている。アドレスの # と、組み替えの書きかけは消える。作りかけは残る。「▶ Run」へフォーカスが移り、名前を読み上げる', () => {
    history.replaceState(null, '', `/#${sharedText()}`);
    show();
    choose('idle-1');
    press('組み替え');
    fireEvent.change(within(region('値の欄')).getByRole('textbox', { name: '圧縮比' }), { target: { value: '9.5' } });
    press('Step ▶');
    enterBuild();
    openPart('気筒');
    type('内径', '80');
    openPart('全体');
    type('名前', '太い <b>');
    goTo(sharedText());
    enterBuild();
    run();
    frame(); // 替える前の描画が残っていても、何も起きない
    expect([location.hash, records(), meter('角度'), isBooked(), isOn('動かす')]).toEqual(['', '0 / 0', '0°', false, true]);
    expect(document.activeElement).toBe(button('▶ Run'));
    expect(within(document.body).getAllByRole('status').map(({ textContent }) => textContent)).toContain(t.notices.running('太い <b>'));
    expect(sample().selectedOptions[0]!.textContent).toBe('太い <b>');
    expect(sample().querySelector('optgroup')!.label).toBe(t.own);
    press('組み替え');
    expect(region('値の欄').textContent).toContain(t.ownRebuild.note);
    choose('idle-1');
    press('組み替え');
    expect(within(region('値の欄')).getByRole<HTMLInputElement>('textbox', { name: '圧縮比' }).value).toBe('10');
    enterBuild();
    expect([json().name, json().cylinders[0].bore]).toEqual(['太い <b>', 80]);
  });

  it('実験を写して、何も変えずに動かすと、20 区間の後の画面の値が、元の実験と同じ（BLD-01）', () => {
    const seen = (): string => {
      for (let i = 0; i < 20; i += 1) press('Step ▶');
      settle();
      return region('計測').innerHTML + region('解説').textContent + screen.getByRole('img', { name: /^断面図/ }).outerHTML.replace(/_r_\w+_/g, 'id');
    };
    for (const id of ['four-1', 'rotary-1', 'hydrogen-idle-1'] as const) {
      show();
      choose(id);
      const original = seen();
      cleanup();
      localStorage.clear();
      show();
      enterBuild();
      copySample(id);
      run();
      expect(seen()).toBe(original);
      cleanup();
      localStorage.clear();
    }
  });

  it('ほかの実験を選ぶと、自分のエンジンは実験の欄から消える。作りかけは残るので、もう一度動かせる', () => {
    show();
    enterBuild();
    rewrite((now) => (now.name = '自分の'));
    run();
    expect([...sample().options].map(({ value }) => value)).toEqual(['own', ...Object.values(MODELS).flat()]);
    choose('six-1');
    expect([...sample().options].map(({ value }) => value)).toEqual(Object.values(MODELS).flat());
    enterBuild();
    run();
    expect(sample().value).toBe('own');
  });

  it('自分のエンジンを写すと、名前も写した元も引き継ぐ。いまの操作の値は、始めの値になる（11.6）', () => {
    show();
    enterBuild();
    copySample('belt-1');
    rewrite((now) => (now.name = '名付けた'));
    openPart('クランク');
    type('はずみ車の慣性', '0.3');
    run();
    slide('負荷', 4);
    enterBuild();
    copySample('idle-1');
    fireEvent.change(pick(t.bench.source), { target: { value: 'running' } });
    expect(pick(t.bench.source).selectedOptions[0]!.textContent).toBe(t.bench.running('名付けた'));
    press(t.bench.copy);
    expect([json().name, json().start.load, json().belt]).toEqual(['名付けた', 4, full('belt-1').belt]);
    openPart('クランク');
    expect(region(t.contents.title).textContent).toContain(t.entry.origin(String(full('belt-1').crankshaft.inertia)));
    openPart('始め方と操作');
    expect(region(t.contents.title).textContent).toContain(t.entry.origin(String(full('belt-1').start.load)));
  });

  it('軽油・水素・ベルト・6 気筒・ロータリーも動かせ、始めの値の回転数で始まる', () => {
    show();
    for (const id of ['diesel-idle-1', 'hydrogen-idle-1', 'belt-1', 'six-1', 'rotary-1'] as const) {
      enterBuild();
      copySample(id);
      openPart('始め方と操作');
      type('初めの回転数', '1234');
      run();
      press('Step ▶');
      settle();
      expect([id, records(), reason()]).toEqual([id, '1 / 1', '']);
      press('Reset');
      expect(meter('回転数')).toBe('1,234 rpm');
    }
  });

  it('段 4 までの仮の姿: コピーは押せない。組み替える値の「戻す」は出ない。「前と後」は、まだ動かしていないときの文', () => {
    show();
    enterBuild();
    openPart('クランク');
    type('はずみ車の慣性', '0.2');
    run();
    slide('負荷', 2);
    pass(40);
    expect(button('URL をコピー').disabled).toBe(true);
    const changes = region('標準と違う値');
    expect([...changes.querySelectorAll('[data-change]')].map((each) => [each.getAttribute('data-change'), each.querySelector('button') !== null])).toEqual([['inertia', false], ['load', true]]);
    press('組み替え');
    press(t.ownRebuild.open);
    expect([isOn('作る'), document.activeElement]).toEqual([true, region(t.modes.build)]);
  });
});

describe('共有 URL と、開き直し（BLD-01、SHR-07、11.5）', () => {
  /** 「作る」で、作りかけを変えたところ */
  const begun = (): void => {
    show();
    enterBuild();
    rewrite((now) => (now.name = '作りかけ'));
  };

  it('「作る」にいるときに正しい URL を開くと、「動かす」へ移り、そのエンジンになる。作りかけは変わらない', () => {
    begun();
    goTo(sharedText());
    expect([isOn('動かす'), sample().value, records(), isOn('値')]).toEqual([true, 'rotary-1', '1 / 1', true]);
    enterBuild();
    expect(json().name).toBe('作りかけ');
  });

  it('開けない URL では、画面も、作りかけも、動いているエンジンも変わらない。知らせを閉じると、「作る」の段へフォーカスが移る', () => {
    begun();
    goTo('v=1&e=nothing');
    expect([isOn('作る'), json().name, screen.getByRole('alert').textContent.includes(T.share.instead.same)]).toEqual([true, '作りかけ', true]);
    press(T.share.close);
    expect([document.activeElement, screen.queryByRole('alert')]).toEqual([region(t.modes.build), null]);
    leaveBuild();
    expect(sample().value).toBe('idle-1');
    // 「動かす」の側でも、同じ場所に出る
    goTo('v=1&e=nothing');
    const main = (): Element => document.querySelector('main')!;
    expect(document.querySelector('.notice')!.compareDocumentPosition(main()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    press(T.share.close);
    expect(document.activeElement).toBe(button('URL をコピー'));
  });

  it('# が空になると、「動かす」の標準のアイドルの初め。作りかけは変わらない', () => {
    history.replaceState(null, '', `/#${sharedText()}`);
    begun();
    goTo('');
    expect([isOn('動かす'), sample().value, records()]).toEqual([true, 'idle-1', '0 / 0']);
    enterBuild();
    expect(json().name).toBe('作りかけ');
  });

  it('ページを読み直すと、いつも「動かす」。「作る」へ入ると、保存したものが出る', () => {
    begun();
    cleanup();
    show();
    expect([isOn('動かす'), sample().value]).toEqual([true, 'idle-1']);
    choose('six-1');
    enterBuild();
    expect(json().name).toBe('作りかけ');
  });

  it('コピーの途中で「作る」へ入ったら、後から届いた知らせは出さない', async () => {
    let fail = (): void => {};
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => new Promise<void>((_, no) => (fail = () => no(new Error('だめ')))) } });
    show();
    press('URL をコピー');
    enterBuild();
    await act(async () => fail());
    expect(screen.queryByRole('alert')).toBeNull();
    leaveBuild();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('「作る」と、ほかのもの', () => {
  it('案内を「作る」で開いて閉じても、何も変わらず、? へ戻る', () => {
    show();
    enterBuild();
    openPart('気筒');
    type('内径', '85');
    const before = background();
    const help = openHelp();
    expect(background()).toBe(before);
    act(() => help.close());
    act(() => void help.dispatchEvent(new Event('close')));
    expect(document.activeElement).toBe(button('使い方'));
    expect(json().cylinders[0].bore).toBe(85);
  });

  it('言語を替えても、作りかけ・選んだ部品・知らせは残り、文だけが替わる（UI-10）', () => {
    show();
    enterBuild();
    openPart('気筒');
    copySample('six-1');
    press('English');
    expect([region('Build').getAttribute('aria-label'), button('Cylinder').getAttribute('aria-pressed')]).toEqual(['Build', 'true']);
    expect(document.querySelector('.told [role="status"]')!.textContent).toContain(TEXTS.en.samples['six-1']);
    press(BUILD_TEXTS.en.parts.whole);
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' }).value).toBe('直列 6 気筒の写し'); // 写したときの言語のまま
    press('日本語');
    expect(notice()).toBe(t.notices.copied(T.samples['six-1']));
  });

  it('localStorage が使えなくても、入って、変えて、動かせる', () => {
    vi.stubGlobal('localStorage', undefined);
    show();
    enterBuild();
    rewrite((now) => (now.cylinders[0].bore = 100));
    expect(volumes()).toContain('510.5 cc');
    run();
    expect(records()).toBe('0 / 0');
  });
});
