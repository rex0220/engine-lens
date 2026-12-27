import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { inspect } from '../../src/engine';
import { isBackfire } from '../../src/explain';
import { build, sampleEngine, settingsOf, STANDARD } from '../../src/share/experiment';
import { type Language, returnedText, TEXTS } from '../../src/text';
import * as f from '../../src/text/format';
import { type Closing, createComparer, type Outcome } from '../../src/ui/model/compare';
import { createPlayer } from '../../src/ui/model/player';
import { createRecent } from '../../src/ui/model/recent';
import { ComparePanel } from '../../src/ui/panels/ComparePanel';
import { HYDROGEN, IGNITED, PLAIN, SAMPLE_IDS } from '../helpers';
import { button, choose, figure, history, meter, press, region, settle, show } from './page';
import { frame } from './setup';

// 水素の、解説・値の欄・「直前へ」・「前と後」の見え方（docs/architecture.md 8.5・8.6、UI-18）。計算の中身は、compare-hydrogen・player・explain-hydrogen で確かめる。

const { ja, en } = TEXTS;
const JAPANESE = /[ぁ-んァ-ヶ一-龠]/;
function step(count: number, name = 'Step ▶'): void {
  for (let i = 0; i < count; i += 1) press(name);
  settle();
}
const values = (): HTMLElement => region('値の欄');
/** 「水素」の組。無ければ null */
const group = (): HTMLElement | null => within(values()).queryByRole('region', { name: ja.values.hydrogen.title });
/** 分けて渡した値は、空白でつなぐ */
const readings = (): readonly string[] => [...group()!.querySelectorAll('dd')].map((each) => (each.children.length === 0 ? each.textContent : [...each.children].map(({ textContent }) => textContent).join(' ')));
const rows = (): Map<string, string[]> => new Map(within(values()).getAllByRole('row').slice(1).map((row) => [...row.children].map(({ textContent }) => textContent)).map(([name, ...rest]) => [name!, rest]));
const story = (): string => region('解説').textContent;
/** 組み替えの欄で、入れ方と熱い所の温度を替えて、始めからやり直す */
function rebuild({ supply, spot }: { readonly supply?: 'port' | 'direct'; readonly spot?: number }): void {
  press('組み替え');
  if (supply !== undefined) fireEvent.change(within(values()).getByRole('combobox', { name: /^燃料の入れ方/ }), { target: { value: supply } });
  if (spot !== undefined) fireEvent.change(within(values()).getByRole('textbox', { name: /^熱い所の温度/ }), { target: { value: String(spot) } });
  press('この値で、始めからやり直す');
}

describe('値の欄の「水素」の組（UI-18、8.5）', () => {
  it('水素の実験だけに出す。計算していないことは、終わりに 1 行だけ書き、ほかの実験の行は変えない（SHR-05、2cA-08）', () => {
    show();
    for (const id of SAMPLE_IDS) {
      choose(id);
      const isHydrogen = HYDROGEN.includes(id);
      const lines = [ja.values.hydrogen.omitted, ja.values.ignition.omitted].map((line) => within(values()).queryAllByText(line).length);
      expect([id, group() !== null, lines]).toEqual([id, isHydrogen, [isHydrogen ? 1 : 0, IGNITED.includes(id) || isHydrogen ? 0 : 1]]);
      if (isHydrogen) expect(values().textContent.endsWith(ja.values.hydrogen.omitted)).toBe(true);
    }
  });

  it('割合と進みは、図と同じ瞬間の値。閉じたときの空気と戻ったガスは、直近の 720° から', () => {
    show();
    choose('backfire-1');
    expect([...group()!.querySelectorAll('dt')].map(({ textContent }) => textContent)).toEqual(['水素の割合', '吸気弁が閉じたときの空気', '熱い所での着火の進み', '火が付いて戻ったガス']);
    expect(readings()).toEqual([expect.stringMatching(/^\d+\.\d%$/), '—', '0%', '—']);
    const player = createPlayer(sampleEngine('backfire-1'));
    let returned = 0;
    for (let i = 1; i <= 30; i += 1) {
      step(1);
      player.step();
      const { hydrogen, autoignition } = inspect(player.engine, player.record.state, 0);
      returned += createRecent(player).at(i).near.at(-1)!.hydrogen!.returned;
      expect([i, ...readings()]).toEqual([i, f.percent(hydrogen!.share, 1), i < 15 ? '—' : '0.2 mg 吸気中に火が付いた', f.progress(autoignition!.progress), returnedText(returned, ja)]);
    }
    expect(readings()[3]).toBe('35.6 mg');
  });

  it('進みは、1% に届いてから、100% まで見える。火が付いた区間の終わりは、次の進みに戻る', () => {
    const player = createPlayer(build('backfire-1', { ...settingsOf('backfire-1'), spot: 530 }).engine);
    show();
    choose('backfire-1');
    rebuild({ spot: 530 });
    press('値');
    const seen: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      step(1);
      player.step();
      seen.push(readings()[2]!);
      expect(readings()[2]).toBe(f.progress(inspect(player.engine, player.record.state, 0).autoignition!.progress));
    }
    expect(seen.some((each) => /^[1-9]\d?%$/.test(each))).toBe(true);
  });

  it('直噴なら、噴いた水素も並べる。長い値は、分けたところだけで折り返す', () => {
    show();
    choose('hydrogen-idle-1');
    rebuild({ supply: 'direct' });
    press('値');
    step(14);
    expect(readings()).toEqual(['0.0%', '—', '0%', '0 mg']);
    step(1);
    const [share, charge, progress, returned] = readings();
    expect([charge, progress, returned]).toEqual([expect.stringMatching(/^\d+\.\d mg 水素 \d\.\d mg$/), '0%', '0 mg']);
    expect(Number.parseFloat(share!)).toBeGreaterThan(10);
    const cell = group()!.querySelectorAll('dd')[1]!;
    expect([cell.className.includes('flex-wrap'), [...cell.children].every((each) => each.className === 'whitespace-nowrap')]).toEqual([true, true]);
    // 燃えた後は、割合だけが変わる
    step(12);
    expect([readings()[1], readings()[0] === share]).toEqual([charge, false]);
  });

  it('直近の 720° より前のものは、残さない', () => {
    show();
    choose('hydrogen-idle-1');
    step(62);
    const before = readings()[1];
    step(1);
    expect([before, readings()[1]].every((each) => /^\d+\.\d mg$/.test(each!))).toBe(true);
    // 2 回目に閉じたら、替わる
    const player = createPlayer(sampleEngine('hydrogen-idle-1'));
    for (let i = 0; i < 63; i += 1) player.step();
    expect(readings()[1]).toBe(f.mass(createRecent(player).at(63).near.at(-1)!.hydrogen!.charge!.air));
    // 2 サイクル目に入ったら、戻ったガスの合計も、前のサイクルの分を落としていく
    choose('backfire-1');
    step(54);
    const burning = createPlayer(sampleEngine('backfire-1'));
    const each: number[] = [];
    for (let i = 1; i <= 54; i += 1) {
      burning.step();
      each.push(createRecent(burning).at(i).near.at(-1)!.hydrogen!.returned);
    }
    const sum = (list: readonly number[]): string => returnedText(list.reduce((total, mass) => total + mass, 0), ja);
    expect([readings()[3], sum(each) === sum(each.slice(-48))]).toEqual([sum(each.slice(-48)), false]);
    // 熱い所を冷ますと、始めから。戻ったガスは 0 mg のまま
    rebuild({ spot: 400 });
    press('値');
    step(20);
    expect(readings()[3]).toBe('0 mg');
  });

  it('見せている間は、その区間の終わりの値を、先に出さない（2cB-07）', () => {
    show();
    choose('backfire-1');
    step(2);
    press('1/200');
    for (const [position, index, first, after] of [[3, 3, '0 mg', '7.8 mg'], [15, 1, '—', '0.2 mg 吸気中に火が付いた']] as const) {
      while (Number(history().split(' / ')[0]) < position - 1) step(1);
      expect(readings()[index]).toBe(first);
      press('Step ▶');
      const seen: (readonly [string, string])[] = [];
      for (let count = 0; meter('角度') !== `${position * 15}°`; count += 1) {
        if (count > 5000) throw new Error('着きません');
        frame();
        seen.push([meter('角度'), readings()[index]!]);
      }
      settle();
      // 着くまでは、前のまま。火の付く 31.2° や、閉じる 220° を過ぎても変わらない
      const moving = seen.filter(([angle]) => angle !== `${position * 15}°`);
      expect([position, moving.length > 5, new Set(moving.map(([, each]) => each))]).toEqual([position, true, new Set([first])]);
      expect(readings()[index]).toBe(after);
    }
  });

  it('`Run` の間も、NaN や無限大が出ない。過去を見ると、そのときの値に戻る', () => {
    show();
    for (const id of HYDROGEN) {
      choose(id);
      press('1/10');
      press('▶ Run');
      for (let count = 0; count < 150; count += 1) {
        frame(50);
        expect(values().textContent).not.toMatch(/NaN|Infinity|undefined|∞/);
      }
      press('⏸ Pause');
      settle();
    }
    choose('backfire-1');
    step(16);
    const late = readings();
    step(13, '◀ Step Back');
    expect([history(), readings()[1], readings()[3]]).toEqual(['3 / 16', '—', '7.8 mg']);
    step(13);
    expect(readings()).toEqual(late);
  });
});

describe('解説の欄（8.6）', () => {
  it('「バックファイア」と書くのは、断面図と同じ区間だけ（AD-45、2cB-01）', () => {
    show();
    choose('backfire-1');
    const player = createPlayer(sampleEngine('backfire-1'));
    const said: number[] = [];
    for (let i = 1; i <= 48; i += 1) {
      step(1);
      player.step();
      const isBack = isBackfire(createRecent(player).at(i).near.at(-1)!.hydrogen!.returned);
      const drawn = [...figure().querySelectorAll('[data-part="port-news"]')].some(({ textContent }) => textContent.startsWith('バックファイア'));
      expect([i, story().includes('バックファイア'), drawn]).toEqual([i, isBack, isBack]);
      if (isBack) said.push(i);
    }
    expect(said).toEqual([3, 4, 6, 7, 10, 11, 12, 15]);
  });

  it('始まりに、しくみと、仮の値であること。`Run` の間は、直近の吸気中の着火', () => {
    show();
    for (const id of HYDROGEN) {
      choose(id);
      expect(story()).toContain(ja.story.hydrogen.assumed);
    }
    press('1/10');
    press('▶ Run');
    for (let count = 0; !story().includes('直近の吸気中の着火は、'); count += 1) {
      if (count > 2000) throw new Error('出ません');
      frame();
    }
    press('⏸ Pause');
    settle();
  });

  it('着火と噴射は、文で書く。同じことを、できごとの行に重ねない（GEN-04）', () => {
    show();
    choose('backfire-1');
    step(3);
    expect(story()).toContain('31.2° で、熱い所に触れた混合気に火が付きました。');
    expect(story()).not.toContain(ja.story.eventNames['intake-ignition']);
    rebuild({ supply: 'direct' });
    step(15);
    expect(story()).toContain('220° で吸気弁が閉じ、水素を 6.4 mg 噴きました。');
    expect(story()).not.toContain('水素の噴射');
    press('English');
    expect(document.body.textContent).toContain('6.4 mg of hydrogen was injected');
  });

  it('水素の文に、自然着火・ノッキング・軽油・オクタン価の言葉が混じらない', () => {
    show();
    for (const id of HYDROGEN) {
      for (const supply of ['port', 'direct'] as const) {
        choose(id);
        if (supply === 'direct') rebuild({ supply });
        for (let i = 0; i < 50; i += 1) {
          expect([id, supply, i, story()]).toEqual([id, supply, i, expect.not.stringMatching(/ノッキング|軽油|オクタン価|自然着火/)]);
          step(1);
        }
      }
    }
  });
});

describe('「直前へ」のボタン（STP-13、8.5）', () => {
  const names = (): readonly string[] => within(screen.getByRole('group', { name: '直前へ' })).getAllByRole('button').map(({ textContent }) => textContent);

  it('水素の実験は、点火とバックファイアの 4 つ。ほかの実験には、バックファイアが無い', () => {
    show();
    for (const id of SAMPLE_IDS) {
      choose(id);
      expect([id, names().includes('バックファイア')]).toEqual([id, HYDROGEN.includes(id)]);
      if (PLAIN.includes(id)) expect(names()).toEqual(['止まった', '逆転', '点火']);
    }
    choose('backfire-1');
    expect(names()).toEqual(['止まった', '逆転', '点火', 'バックファイア']);
    expect(button('バックファイア').title).toBe('吸気中に火が付いた区間の直前へ戻ります。ガスが吸気側へ戻らなかったものも探します。');
  });

  it('押すと、吸気中に火が付いた区間の直前へ戻る。戻らなかったものも探す。1 つ進めると、その解説になる', () => {
    show();
    choose('backfire-1');
    expect(button('バックファイア').disabled).toBe(true);
    step(20);
    const stops: string[] = [];
    while (!button('バックファイア').disabled) {
      press('バックファイア');
      settle();
      stops.push(history());
      press('Step ▶');
      settle();
      expect(story()).toContain('熱い所に触れた混合気に火が付きました');
      press('◀ Step Back');
      settle();
    }
    // 204.1°・134.2°（戻らなかった）・77.9°・31.2° の順に、さかのぼる
    expect(stops).toEqual(['13 / 20', '8 / 20', ...stops.slice(2)]);
    expect(stops.at(-1)).toBe('2 / 20');
    // 起きなければ、押せない
    rebuild({ supply: 'direct' });
    step(48);
    expect([button('バックファイア').disabled, button('点火').disabled]).toEqual([true, false]);
  });
});

describe('「前と後」の、閉じたときの空気とバックファイア（8.5、2cB-04・2cR-04）', () => {
  /** 前と後の結果を渡して、行の文字を読む */
  function told(name: string, before: Partial<Outcome>, after: Partial<Outcome>, language: Language = 'ja'): readonly string[] | null {
    const { outcome } = createComparer(createPlayer(sampleEngine('idle-1')), STANDARD);
    const { unmount } = render(<ComparePanel before={{ ...outcome, ...before }} comparer={{ outcome: { ...outcome, ...after } }} text={TEXTS[language]} />);
    const row = screen.queryAllByRole('row').find((each) => each.firstElementChild!.textContent === name);
    const cells = row === undefined ? null : [...row.children].slice(1).map(({ textContent }) => textContent);
    unmount();
    return cells;
  }
  const closed = (air: number, rate: number | null, isLit = false): Closing => ({ kind: 'closed', charge: { air, share: 0.28, isLit, injection: null }, rate });
  const unknown: Partial<Outcome> = { closing: { kind: 'unknown' }, backfire: { kind: 'unknown' } };
  const both = (name: 'charge' | 'backfire', before: Partial<Outcome>, after: Partial<Outcome>) => (['ja', 'en'] as const).map((language) => told(TEXTS[language].compare[name].name, { ...unknown, ...before }, { ...unknown, ...after }, language));

  it('閉じたときの空気の 5 通り。回転数が違うので、1 秒あたりも並べる', () => {
    expect(both('charge', { closing: closed(1.6897e-4, 1.6912e-3) }, { closing: closed(1.6897e-4, null) })).toEqual([
      ['1 回に 169.0 mg（1 秒に 1.69 g）', '1 回に 169.0 mg'],
      ['169.0 mg each time (1.69 g per second)', '169.0 mg each time'],
    ]);
    expect(both('charge', { closing: closed(2e-7, null, true) }, { closing: { kind: 'open' } })).toEqual([['1 回に 0.2 mg（吸気中に火が付いた）', '閉じていない'], ['0.2 mg each time (ignited during intake)', 'Not closed']]);
    expect(both('charge', { closing: { kind: 'unknown' } }, { closing: null })).toEqual([['まだ求められない', 'まだ求められない'], [en.compare.unknown, en.compare.unknown]]);
  });

  it('バックファイアの 6 通り。0.1 mg に届く区間が無ければ、「戻っていない」と「届いた区間は無い」を分ける', () => {
    expect(both('backfire', { backfire: { kind: 'returned', count: 4, highest: 1.8796e5, mass: 3.562e-5 } }, { backfire: { kind: 'none' } })).toEqual([
      ['4 回火が付いた。最高圧力 0.188 MPa、戻ったガス 35.6 mg', '起きていない'],
      ['Ignited 4 times. Highest 0.188 MPa, 35.6 mg sent back', 'None'],
    ]);
    expect(both('backfire', { backfire: { kind: 'returned', count: 0, highest: 1.2e5, mass: 3e-7 } }, { backfire: { kind: 'returned', count: 1, highest: 1.2e5, mass: 3e-7 } })).toEqual([
      ['それより前に火が付いた。最高圧力 0.120 MPa、戻ったガス 0.3 mg', '1 回火が付いた。最高圧力 0.120 MPa、戻ったガス 0.3 mg'],
      ['Ignited before this range. Highest 0.120 MPa, 0.3 mg sent back', 'Ignited once. Highest 0.120 MPa, 0.3 mg sent back'],
    ]);
    expect(both('backfire', { backfire: { kind: 'lit', count: 1, hasReturned: false } }, { backfire: { kind: 'lit', count: 2, hasReturned: true } })).toEqual([
      ['1 回火が付いた。ガスは戻っていない', '2 回火が付いた。0.1 mg 以上戻った区間は無い'],
      ['Ignited once. No gas went back', 'Ignited 2 times. No section sent back 0.1 mg or more'],
    ]);
    expect(both('backfire', { backfire: { kind: 'unknown' } }, { backfire: null })).toEqual([['まだ求められない', 'まだ求められない'], [en.compare.unknown, en.compare.unknown]]);
  });

  it('水素の実験では、組み替えの違いのすぐ下に 2 行が並ぶ。ノッキングと着火の遅れの行は出ない', () => {
    show();
    choose('backfire-1');
    step(48);
    rebuild({ supply: 'direct' });
    step(48);
    press('前と後');
    const table = rows();
    expect([...table.keys()].slice(0, 4)).toEqual(['燃料の入れ方', ja.compare.charge.name, 'バックファイア', ja.compare.zero.name]);
    expect([table.get(ja.compare.charge.name), table.get('バックファイア')]).toEqual([
      [expect.stringMatching(/^1 回に \d+\.\d mg（吸気中に火が付いた）$/), expect.stringMatching(/^1 回に 220\.\d mg（1 秒に \d\.\d\d g）$/)],
      ['4 回火が付いた。最高圧力 0.188 MPa、戻ったガス 35.6 mg', '起きていない'],
    ]);
    expect([table.has('ノッキング'), table.has('着火の遅れ'), values().textContent.includes(ja.story.knocking.real)]).toEqual([false, false, false]);
  });

  it('ほかの実験には、どちらの行も足さない（SHR-05）', () => {
    show();
    for (const id of SAMPLE_IDS.filter((each) => !HYDROGEN.includes(each))) {
      choose(id);
      step(3);
      press('組み替え');
      fireEvent.change(within(values()).getByRole('textbox', { name: '圧縮比' }), { target: { value: '12' } });
      press('この値で、始めからやり直す');
      press('前と後');
      expect([id, rows().size > 5, rows().has(ja.compare.charge.name), rows().has('バックファイア')]).toEqual([id, true, false, false]);
      press('値');
    }
  });
});

describe('英語の画面（UI-04）', () => {
  it('解説・値の欄・直前へ・前と後が、英語になる', () => {
    show();
    for (const supply of ['port', 'direct'] as const) {
      choose('backfire-1');
      step(48);
      rebuild({ supply, spot: supply === 'port' ? 530 : 600 });
      press('値');
      press('English');
      const panel = region(en.tabs.title);
      for (let i = 0; i < 26; i += 1) {
        step(1);
        expect([supply, i, within(panel).getByRole('region', { name: en.values.hydrogen.title }).textContent, region(en.story.title).textContent]).toEqual([supply, i, expect.not.stringMatching(JAPANESE), expect.not.stringMatching(JAPANESE)]);
      }
      expect(button('Backfire').disabled).toBe(supply === 'direct');
      expect(panel.textContent).toContain(en.values.hydrogen.omitted);
      press(en.tabs.names.compare);
      expect(panel.textContent).toContain(en.compare.charge.name);
      expect(panel.textContent).not.toMatch(JAPANESE);
      press(en.tabs.names.values);
      press('日本語');
    }
  });
});
