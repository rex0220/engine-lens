import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { inspect, shake, shakeOrders } from '../../src/engine';
import { SAMPLE_IDS, type SampleId } from '../../src/samples';
import { sampleEngine, STANDARD } from '../../src/share/experiment';
import { LANGUAGES, type Language, TEXTS } from '../../src/text';
import { createComparer } from '../../src/ui/model/compare';
import { createPlayer, type Player } from '../../src/ui/model/player';
import { averageOf, createRecent } from '../../src/ui/model/recent';
import { ComparePanel } from '../../src/ui/panels/ComparePanel';
import { Cutaway } from '../../src/ui/panels/Cutaway';
import { changed, CYCLE, engineOf } from '../helpers';
import { button, choose, figure, history, meter, part, pass, press, region, select, settle, show, slide, slider } from './page';
import { frame, setCalm, setCost } from './setup';

const APPLY = 'この値で、始めからやり直す';
const values = (): HTMLElement => region('値の欄');
const field = (name: string): HTMLInputElement => within(values()).getByRole<HTMLInputElement>('textbox', { name });
const write = (name: string, text: string): void => void fireEvent.change(field(name), { target: { value: text } });
/** 「標準と違う値」の行。値ごとの文字 */
const changes = (): string[] => [...region('標準と違う値').querySelectorAll('[data-change]')].map(({ textContent }) => textContent);
/** 表の行。名前から引く */
const rows = (): Map<string, string[]> => new Map(within(values()).getAllByRole('row').slice(1).map((row) => [...row.children].map(({ textContent }) => textContent)).map(([name, ...rest]) => [name!, rest]));
/** 「組み替え」で値を書いて、やり直す */
function rebuild(written: Readonly<Record<string, string>>): void {
  press('組み替え');
  for (const [name, text] of Object.entries(written)) write(name, text);
  press(APPLY);
}

describe('標準と違う値（UI-08）', () => {
  it('実験が初めから変えてある値も、いつも出す。無ければ「なし」', () => {
    show();
    const seen = Object.fromEntries(SAMPLE_IDS.map((id) => {
      choose(id);
      return [id, region('標準と違う値').textContent];
    }));
    expect(seen).toEqual({
      'idle-1': '標準と違う値: なし',
      'light-flywheel-1': '標準と違う値: はずみ車の慣性 0.005 kg·m²（標準 0.05） 戻して始めから',
      'kick-start-1': '標準と違う値: 始め方 キックから（標準 回転中から） 戻して始めから初めの回転数 700 rpm（標準 1,000） 戻して始めから絞り 100%（標準 12.4%） 戻す',
      'early-spark-1': '標準と違う値: 始め方 キックから（標準 回転中から） 戻して始めから初めの回転数 700 rpm（標準 1,000） 戻して始めから絞り 100%（標準 12.4%） 戻す進角 40°（標準 10°） 戻す',
      'balancer-1': '標準と違う値: バランサー軸 50%（標準 0%） 戻して始めから初めの回転数 3,000 rpm（標準 1,000） 戻して始めから絞り 47%（標準 12.4%） 戻す',
      'twin-1': '標準と違う値: 気筒の並び 直列 2 気筒（360°）（標準 1 気筒） 戻して始めから',
      'four-1': '標準と違う値: 気筒の並び 直列 4 気筒（標準 1 気筒） 戻して始めから',
      'six-1': '標準と違う値: 気筒の並び 直列 6 気筒（標準 1 気筒） 戻して始めから',
      'knock-1': '標準と違う値: はずみ車の慣性 0.2 kg·m²（標準 0.05） 戻して始めから圧縮比 13（標準 10） 戻して始めからオクタン価 90（標準 100） 戻して始めから初めの回転数 1,700 rpm（標準 1,000） 戻して始めから絞り 100%（標準 12.4%） 戻す負荷 16 N·m（標準 0） 戻す進角 14°（標準 10°） 戻す',
      'diesel-idle-1': '標準と違う値: なし',
      'diesel-cold-1': '標準と違う値: 圧縮比 10（標準 18） 戻して始めから壁の温度 27 ℃（標準 147） 戻して始めから始め方 キックから（標準 回転中から） 戻して始めから初めの回転数 700 rpm（標準 1,000） 戻して始めから',
      'belt-1': '標準と違う値: はずみ車の慣性 0.2 kg·m²（標準 0.05） 戻して始めからベルトのずれ 5 コマ遅れ（標準 ずれなし） 戻して始めから初めの回転数 1,500 rpm（標準 1,000） 戻して始めから絞り 100%（標準 12.4%） 戻す負荷 15 N·m（標準 0） 戻す',
      'hydrogen-idle-1': '標準と違う値: なし',
      'backfire-1': '標準と違う値: はずみ車の慣性 0.2 kg·m²（標準 0.05） 戻して始めから熱い所の温度 600 ℃（標準 400） 戻して始めから初めの回転数 1,500 rpm（標準 1,000） 戻して始めから絞り 100%（標準 12.4%） 戻す負荷 12 N·m（標準 0） 戻す',
      'rotary-1': '標準と違う値: 気筒の並び ロータリー（標準 1 気筒） 戻して始めから',
    });
  });

  it('組み替えの値を戻すと、その値だけが標準になって、始めからになる', () => {
    show();
    choose('kick-start-1');
    press('10 サイクル');
    settle();
    press('戻して始めから: 初めの回転数');
    expect([history(), meter('回転数'), meter('角度')]).toEqual(['0 / 0', '1,000 rpm', '180°']);
    expect(changes()).toEqual(['始め方 キックから（標準 回転中から） 戻して始めから', '絞り 100%（標準 12.4%） 戻す']);
    expect(document.activeElement).toBe(region('標準と違う値')); // 押したボタンは消えるが、フォーカスは近くに残る
    press('戻して始めから: 始め方');
    expect([changes(), meter('角度')]).toEqual([['絞り 100%（標準 12.4%） 戻す'], '0°']);
  });

  it('操作の値を戻すのは、1 回の操作。その後、初めの値の違いが残り、それを戻すと始めからになる', () => {
    show();
    choose('early-spark-1');
    press('Step ▶');
    settle();
    press('戻す: 進角');
    expect([history(), slider('進角').value, meter('角度')]).toEqual(['2 / 2', '10', '195°']);
    expect(changes().at(-1)).toBe('進角の初めの値 40°（標準 10°） 戻して始めから');
    press('Reset');
    expect([slider('進角').value, changes().at(-1)]).toEqual(['40', '進角 40°（標準 10°） 戻す']);
    press('戻す: 進角');
    press('戻して始めから: 進角の初めの値');
    expect([history(), slider('進角').value, changes().length]).toEqual(['0 / 0', '10', 3]);
    press('Reset');
    expect(slider('進角').value).toBe('10');
  });

  it('点火と負荷の違いも出す。`Run` の間に操作の値を戻しても、`Run` は続く', () => {
    show();
    fireEvent.click(screen.getByRole('checkbox', { name: '点火する' }));
    press('▶ Run');
    slide('負荷', 2.5);
    pass(60);
    expect(changes()).toEqual(['負荷 2.5 N·m（標準 0） 戻す', '点火 オフ（標準 オン） 戻す']);
    press('戻す: 点火');
    pass(2);
    expect([changes(), button('⏸ Pause').disabled]).toEqual([['負荷 2.5 N·m（標準 0） 戻す'], false]);
  });

  it('まとめて進めている間は、戻せず、組み替えられない（5.5）', () => {
    show();
    choose('kick-start-1');
    press('組み替え');
    write('圧縮比', '9');
    setCost(1);
    press('100 サイクル');
    pass(2);
    expect(['戻して始めから: 始め方', '戻す: 絞り', APPLY].map((name) => button(name).disabled)).toEqual([true, true, true]);
    fireEvent.submit(button(APPLY).closest('form')!);
    expect(button('■ 止める').disabled).toBe(false);
    press('■ 止める');
    settle();
    expect(['戻して始めから: 始め方', '戻す: 絞り', APPLY].map((name) => button(name).disabled)).toEqual([false, false, false]);
  });
});

describe('組み替え（UI-08、5.11）', () => {
  it('いまの値と範囲を出す。押すまでは、何も変わらない', () => {
    show();
    press('Step ▶');
    settle();
    press('組み替え');
    const names = ['はずみ車の慣性', '圧縮比', '往復する部品の質量', '釣り合いおもり', 'バランサー軸', '初めの回転数'];
    expect(names.map((name) => field(name).value)).toEqual(['0.05', '10', '0.25', '50', '0', '1000']);
    expect(names.map((name) => document.getElementById(field(name).getAttribute('aria-describedby')!)!.textContent)).toEqual(['0.001〜10', '4〜25', '0.01〜5', '0〜100', '0〜100', '100〜6,000']);
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: '始め方' }).value).toBe('running');
    expect(button(APPLY).disabled).toBe(true);
    expect(names.map((name) => field(name).maxLength)).toEqual(names.map(() => 12)); // 長い数で、並びをくずさない（1C-04）
    write('はずみ車の慣性', '0.2');
    write('バランサー軸', '50');
    select('始め方', 'kick');
    expect([history(), meter('角度'), changes(), part('shaft'), button(APPLY).disabled]).toEqual(['1 / 1', '15°', [], null, false]);
    press(APPLY);
    expect([history(), meter('角度')]).toEqual(['0 / 0', '180°']);
    expect(changes().map((each) => each.replace(/（.*/, ''))).toEqual(['はずみ車の慣性 0.2 kg·m²', 'バランサー軸 50%', '始め方 キックから']);
    expect([part('shaft') === null, field('はずみ車の慣性').value, button(APPLY).disabled]).toEqual([false, '0.2', true]);
  });

  it('12 文字で書いた値が、当てはめて 13 文字になっても、同じ欄に書き直せる（1S-03）', () => {
    show();
    press('組み替え');
    write('釣り合いおもり', '.12345678901');
    expect(field('釣り合いおもり').maxLength).toBe(12);
    press(APPLY);
    expect([field('釣り合いおもり').value, field('釣り合いおもり').maxLength, field('バランサー軸').maxLength]).toEqual(['0.12345678901', 13, 12]);
    write('釣り合いおもり', '0.5');
    expect(field('釣り合いおもり').maxLength).toBe(13); // 書きかけの間も、いまの値の長さまで
  });

  it('範囲の外の値と、数でないものは、その場で理由を出す。ほかの値が正しくても押せない', () => {
    show();
    press('組み替え');
    write('圧縮比', '12');
    for (const [name, text, range] of [['はずみ車の慣性', '0', '0.001〜10'], ['初めの回転数', 'abc', '100〜6,000'], ['釣り合いおもり', '', '0〜100']] as const) {
      const before = field(name).value;
      write(name, text);
      expect(field(name).getAttribute('aria-invalid')).toBe('true');
      expect(document.getElementById(field(name).getAttribute('aria-describedby')!)!.textContent).toBe(`${range} の数を書いてください`);
      expect(button(APPLY).disabled).toBe(true);
      fireEvent.submit(field(name).closest('form')!); // Enter を押しても、組み替わらない
      expect(changes()).toEqual([]);
      write(name, before);
      expect([field(name).getAttribute('aria-invalid'), button(APPLY).disabled]).toEqual(['false', false]);
    }
    write('圧縮比', '10.0'); // 同じ値なら、変えたことにならない
    expect(button(APPLY).disabled).toBe(true);
  });

  it('書きかけの値は、欄を替えても、ほかの値を戻しても残る。実験を選び直すと消える', () => {
    show();
    choose('light-flywheel-1');
    press('組み替え');
    write('圧縮比', '12');
    write('はずみ車の慣性', '3');
    press('前と後');
    press('組み替え');
    expect(field('圧縮比').value).toBe('12');
    press('戻して始めから: はずみ車の慣性');
    expect([field('圧縮比').value, field('はずみ車の慣性').value]).toEqual(['12', '0.05']);
    fireEvent.submit(field('圧縮比').closest('form')!);
    expect(changes()).toEqual(['圧縮比 12（標準 10） 戻して始めから']);
    write('初めの回転数', '700');
    choose('idle-1');
    expect([field('圧縮比').value, field('初めの回転数').value]).toEqual(['10', '1000']);
  });

  it('いまの操作の値を、初めの値に引き継ぐ。まだ記録にしていないつまみの値も。Reset しても残る（AD-24）', () => {
    show();
    slide('負荷', 1.5);
    press('Step ▶');
    fireEvent.pointerDown(slider('進角'));
    slide('進角', 25);
    rebuild({ 圧縮比: '9' });
    expect([slider('負荷').value, slider('進角').value, history()]).toEqual(['1.5', '25', '0 / 0']);
    press('Step ▶');
    press('Reset');
    expect([slider('負荷').value, slider('進角').value]).toEqual(['1.5', '25']);
    expect(changes()).toEqual(['圧縮比 9（標準 10） 戻して始めから', '負荷 1.5 N·m（標準 0） 戻す', '進角 25°（標準 10°） 戻す']);
  });

  it('`Run` の間に組み替えると、`Run` を終えてから始めからになる。速さと見え方は保つ', () => {
    show();
    press('1/200');
    press('波形');
    press('▶ Run');
    pass(20);
    rebuild({ 初めの回転数: '1,500' });
    expect([history(), meter('回転数'), button('▶ Run').disabled]).toEqual(['0 / 0', '1,500 rpm', false]);
    pass(3);
    expect([history(), button('1/200').getAttribute('aria-pressed'), button('波形').getAttribute('aria-pressed')]).toEqual(['0 / 0', 'true', 'true']);
  });
});

describe('前と後（UI-08、5.11）', () => {
  it('組み替えるまでは、まだだと書く。組み替えると、前の結果と、いまの結果が並ぶ', () => {
    setCalm(true);
    show();
    choose('light-flywheel-1');
    press('前と後');
    expect(values().textContent).toContain('まだ組み替えていません。');
    for (const name of ['10 サイクル', '10 サイクル', '10 サイクル', '10 サイクル', '10 サイクル']) {
      press(name);
      settle();
    }
    expect(meter('回転数')).toBe('0 rpm');
    rebuild({ はずみ車の慣性: '0.05' });
    press('前と後');
    expect(Object.fromEntries(rows())).toMatchObject({
      はずみ車の慣性: ['0.005 kg·m²', '0.05 kg·m²'],
      '速さが 0 になったか': ['1 サイクル目の圧縮行程の 327.8° で逆転（点火の前）', 'なっていない'],
      平均の回転数: ['267 rpm', 'まだ求められない'],
      台を揺らす力の最大: [expect.stringMatching(/^\d+ N$/), 'まだ求められない'],
      いつの値か: ['1 サイクル目までの 447.0°', '始めたところ'],
    });
    press('10 サイクル');
    settle();
    expect(rows().get('平均の回転数')![0]).toBe('267 rpm');
    expect(rows().get('平均の回転数')![1]).toMatch(/^9\d\d rpm$/);
    expect(rows().get('いつの値か')![1]).toBe('10 サイクル目までの 720°');
    expect(rows().get('最高圧力')![1]).toMatch(/^\d\.\d\d MPa$/);
    expect(rows().has('途中で操作を変えたか')).toBe(false);
    expect(values().textContent).toContain('サイクルの数が違います');
    choose('idle-1');
    expect(values().textContent).toContain('まだ組み替えていません。');
  });

  it('サイクルの数が同じなら、違うとは書かない。バランサーの有無では、揺らす力だけが変わる（Q13）', () => {
    show();
    choose('balancer-1');
    press('10 サイクル');
    settle();
    rebuild({ バランサー軸: '0' });
    press('10 サイクル');
    settle();
    press('前と後');
    const table = rows();
    expect(values().textContent).not.toContain('サイクルの数が違います');
    expect([...table].filter(([, [before, after]]) => before !== after).map(([name]) => name)).toEqual(['バランサー軸', '台を揺らす力の最大']);
    const [balanced, plain] = table.get('台を揺らす力の最大')!.map((text) => Number.parseFloat(text));
    expect(balanced! < plain! - 100).toBe(true);
  });

  it('負荷で止めてから、負荷をかける前へ戻って組み替えると、終わりの操作の値の違いが出る（1B-07）', () => {
    setCalm(true);
    show();
    press('10 サイクル');
    settle();
    slide('負荷', 50);
    press('10 サイクル');
    settle();
    press('10 サイクル');
    settle();
    expect(meter('回転数')).toBe('0 rpm');
    slide('履歴', 480);
    rebuild({ はずみ車の慣性: '0.1' });
    press('前と後');
    expect(rows().get('負荷の終わりの値')).toEqual(['50 N·m', '0 N·m']);
    expect(rows().get('途中で操作を変えたか')).toEqual(['変えた', '変えていない']);
    expect(rows().get('速さが 0 になったか')![0]).toMatch(/^11 サイクル目の..行程の [\d.]+° で(停止|逆転)/);
    expect([...rows().keys()].includes('負荷の初めの値')).toBe(false);
  });

  it('動かさずに続けて組み替えたときは、動かした結果のほうを「前」に残す', () => {
    show();
    choose('kick-start-1');
    press('10 サイクル');
    settle();
    press('前と後');
    press('戻して始めから: 始め方');
    press('戻して始めから: 初めの回転数');
    expect(rows().get('始め方')).toEqual(['キックから', '回転中から']);
    expect(rows().get('初めの回転数')).toEqual(['700 rpm', '1,000 rpm']);
    expect(rows().get('いつの値か')).toEqual(['11 サイクル目までの 720°', '始めたところ']);
    // 動かしてから組み替えると、替わる
    press('Step ▶');
    settle();
    rebuild({ 圧縮比: '9' });
    press('前と後');
    expect([rows().has('始め方'), rows().get('圧縮比')]).toEqual([false, ['10', '9']]);
    // 一度も動かしていなくても、違う値は分かる
    choose('idle-1');
    rebuild({ 圧縮比: '9' });
    press('前と後');
    expect([rows().get('圧縮比'), rows().get('平均の回転数')]).toEqual([['10', '9'], ['まだ求められない', 'まだ求められない']]);
  });

  it('古い記録が捨てられていれば、残っている記録では、と断る', () => {
    const { outcome } = createComparer(skipped('idle-1', 1), STANDARD);
    render(<ComparePanel before={{ ...outcome, isCut: true }} comparer={{ outcome }} text={TEXTS.ja} />);
    const row = screen.getByRole('row', { name: /^速さが 0 になったか/ });
    expect([...row.children].slice(1).map(({ textContent }) => textContent)).toEqual(['残っている記録では、なっていない', 'なっていない']);
  });
});

/** 図の範囲の上の、矢印の先（mm）。無ければ null */
function tipOf(svg: ParentNode): readonly [x: number, y: number] | null {
  const arrow = svg.querySelector('[data-part="shake"]');
  if (arrow === null) return null;
  const angle = (Number(/rotate\((.*?)\)/.exec(arrow.getAttribute('transform')!)![1]) * Math.PI) / 180;
  const length = -Number(/L0 (\S+?)L/.exec(arrow.getAttribute('d')!)![1]);
  return [length * Math.sin(angle), -length * Math.cos(angle)];
}
function skipped(id: SampleId, cycles: number): Player {
  const player = createPlayer(sampleEngine(id));
  player.skip(cycles);
  while (player.isBusy) player.advance(1, () => true);
  return player;
}

describe('振動（UI-09・PHY-08、5.7・5.10）', () => {
  it('矢印は「振動」を選んでいる間だけ、断面図に出る。大きい図には、大きさも書く', () => {
    show();
    expect([part('shake'), part('shake-size')]).toEqual([null, null]);
    press('振動');
    expect([part('shake') === null, part('shake-size')!.textContent]).toEqual([false, '69 N']);
    press('波形'); // 小さい図では、矢印だけ
    expect([part('shake') === null, part('shake-size')]).toEqual([false, null]);
    press('値');
    expect(part('shake')).toBeNull();
  });

  it('矢印の向きと長さは、いまの力と合う。いちばん長いときが、出ている 2 サイクルの最大', () => {
    const player = skipped('idle-1', 3);
    const { near, far } = createRecent(player).at(player.latest);
    const strongest = Math.max(...[...far, ...near].map((section) => section.strongestShake));
    const lengths: number[] = [];
    for (let position = player.latest - 48; position <= player.latest; position += 1) {
      const { state } = player.recordAt(position);
      const { container, unmount } = render(<Cutaway engine={player.engine} shown={{ state, events: [], position, elapsed: null }} cylinder={0} size={{ width: 600, height: 600 }} isSmall={false} strongest={strongest} returned={null} text={TEXTS.ja} />);
      const { vertical, horizontal } = shake(player.engine, state);
      const [x, y] = tipOf(container)!;
      // 図では、下が正
      expect(x).toBeCloseTo((74 * horizontal) / strongest, 6);
      expect(y).toBeCloseTo((-74 * vertical) / strongest, 6);
      expect(container.querySelector('[data-part="shake-size"]')!.textContent).toBe(`${Math.round(Math.hypot(vertical, horizontal))} N`);
      lengths.push(Math.hypot(x, y));
      unmount();
    }
    expect(Math.max(...lengths)).toBeLessThanOrEqual(74 + 1e-9);
    expect(Math.max(...lengths)).toBeGreaterThan(70);
  });

  it('止まっていれば、矢印を描かず「0 N」と書く。揺れが無くても、NaN や無限大が出ない（1B-08）', () => {
    setCalm(true);
    show();
    choose('light-flywheel-1');
    press('振動');
    expect(document.body.innerHTML).not.toMatch(/NaN|Infinity|undefined|∞/);
    for (let count = 0; count < 5; count += 1) {
      press('10 サイクル');
      settle();
      expect(document.body.innerHTML).not.toMatch(/NaN|Infinity|undefined|∞/);
    }
    expect([meter('回転数'), part('shake'), part('shake-size')!.textContent]).toEqual(['0 rpm', null, '0 N']);
  });

  it('大きな力でも、大きさの文字は図の中に入る', () => {
    const engine = engineOf(changed('idle-1', (json) => {
      json.cylinders[0].reciprocatingMass = 5;
      json.start.rpm = 6000;
    }));
    for (const language of Object.keys(LANGUAGES) as Language[]) {
      for (const [width, height] of [[288, 193], [282, 135], [342, 711], [840, 423]] as const) {
        const player = createPlayer(engine);
        const { container, unmount } = render(<Cutaway engine={engine} shown={player.shown} cylinder={0} size={{ width, height }} isSmall={false} strongest={0} returned={null} text={TEXTS[language]} />);
        const [left, top, , tall] = container.querySelector('svg')!.getAttribute('viewBox')!.split(' ').map(Number) as [number, number, number, number];
        const size = container.querySelector('[data-part="shake-size"]')!;
        const font = Number(size.closest('[font-size]')!.getAttribute('font-size'));
        expect(size.textContent).toMatch(/^\d+\.\d kN$/);
        for (const text of size.parentElement!.children) {
          const wide = [...text.textContent].reduce((sum, letter) => sum + (letter > '\u2e80' ? 1 : 0.61), 0) * font;
          expect(Number(text.getAttribute('x')) - wide, `${language} ${width} ${text.textContent}`).toBeGreaterThan(left);
          expect(Number(text.getAttribute('y')) + 0.25 * font, `${language} ${height} ${text.textContent}`).toBeLessThan(top + tall);
        }
        unmount();
      }
    }
  });

  it('一次・二次の大きさは、直近 720° の平均の回転数での値。おもり無しが 0 なら「もともと 0」', () => {
    show();
    press('振動');
    expect(values().textContent).toContain('まだ求められません。');
    expect(within(values()).queryByRole('table')).toBeNull();
    choose('balancer-1');
    press('10 サイクル');
    settle();
    const player = skipped('balancer-1', 10);
    const { rpm } = averageOf(createRecent(player).at(player.latest).near, CYCLE);
    const { plain, balanced } = shakeOrders(player.engine, rpm!);
    const newtons = (value: number): string => `${Math.round(value).toLocaleString('en-US')} N`;
    expect(Object.fromEntries(rows())).toEqual({
      '一次・上下': [newtons(plain.first.vertical), newtons(balanced.first.vertical), '100%'],
      '一次・横': ['0 N', '0 N', 'もともと 0'],
      '二次・上下': [newtons(plain.second.vertical), newtons(balanced.second.vertical), '0%'],
      '二次・横': ['0 N', '0 N', 'もともと 0'],
    });
    expect(plain.first.vertical).toBeGreaterThan(700);
    expect(values().textContent).toContain(`直近 720° の平均の ${Math.round(rpm!).toLocaleString('en-US')} rpm で`);
    choose('idle-1');
    press('10 サイクル');
    settle();
    expect([rows().get('一次・上下')![2], rows().get('一次・横')!.slice(1)]).toEqual(['50%', [rows().get('一次・上下')![1], 'もともと 0']]);
  });

  it('いまの力は、図と同じ瞬間の値。表は、見せ終えた区間まで', () => {
    show();
    press('振動');
    const now = (name: string): string => within(values()).getByText(name, { selector: 'dt' }).nextElementSibling!.textContent;
    press('Step ▶');
    pass(12);
    expect(values().textContent).toContain('まだ求められません。');
    expect(now('いまの力の大きさ')).toBe(part('shake-size')!.textContent);
    settle();
    expect(rows().size).toBe(4);
    expect(values().textContent).toContain('直近 15° の平均の');
    const player = createPlayer(sampleEngine('idle-1'));
    player.step();
    const { vertical, horizontal } = shake(player.engine, player.record.state);
    expect([now('いまの力（上が正）'), now('いまの力（右が正）')]).toEqual([`+${Math.round(vertical)} N`, `${Math.round(horizontal)} N`.replace(/^(?=\d)/, '+')]);
    expect(inspect(player.engine, player.record.state).rpm).toBeGreaterThan(0);
  });

  it.each(SAMPLE_IDS)('%s: 「振動」と「前と後」を出して動かしても、NaN や無限大が出ない', (id) => {
    show();
    choose(id);
    for (const tab of ['振動', '前と後']) {
      rebuild({ 圧縮比: tab === '振動' ? '9.5' : '9' });
      press(tab);
      press('1/10');
      press('▶ Run');
      for (let count = 0; count < 60; count += 1) {
        frame(100);
        expect(document.body.innerHTML).not.toMatch(/NaN|Infinity|undefined|∞/);
      }
    }
  });
});

describe('2 つの言語（UI-04）', () => {
  it('組み替え・前と後・振動・標準と違う値も、英語になる。書きかけの値は変わらない', () => {
    show();
    choose('early-spark-1');
    press('10 サイクル');
    settle();
    rebuild({ はずみ車の慣性: '0.2' });
    write('圧縮比', '11');
    press('English');
    const english = (name: string): void => {
      press(name);
      expect(document.body.textContent.replace('標準のアイドル', '')).not.toMatch(/[ぁ-んァ-ヶ一-龠]/);
    };
    for (const name of ['Rebuild', 'Before/after', 'Vibration', 'Next stroke']) english(name);
    settle();
    english('Before/after');
    english('Rebuild');
    expect(within(region('Values')).getByRole<HTMLInputElement>('textbox', { name: 'Compression ratio' }).value).toBe('11');
    expect(figure(/^Cutaway/)).toBeDefined();
  });
});
