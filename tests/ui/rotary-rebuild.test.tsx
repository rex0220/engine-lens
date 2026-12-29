import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ROTARY } from '../helpers';
import { button, choose, history, meter, press, region, select, settle, show } from './page';

// ピストンとロータリーの間の組み替え（UI-08・14・22、AD-57、docs/architecture.md 10.4・10.9）。組み立てたエンジンは ../rotary-rebuild.test.ts。

const APPLY = 'この値で、始めからやり直す';
const values = (): HTMLElement => region('値の欄');
const field = (name: string): HTMLInputElement => within(values()).getByRole<HTMLInputElement>('textbox', { name });
const fieldOrNull = (name: string): HTMLElement | null => within(values()).queryByRole('textbox', { name });
const list = (name: string): HTMLSelectElement => within(values()).getByRole<HTMLSelectElement>('combobox', { name });
const write = (name: string, text: string): void => void fireEvent.change(field(name), { target: { value: text } });
const pick = (layout: string): void => select('気筒の並び', layout);
const changes = (): string[] => [...region('標準と違う値').querySelectorAll('[data-change]')].map(({ textContent }) => textContent.split('（')[0]!);
const rows = (): string[][] => within(values()).getAllByRole('row').map((row) => [...row.children].map(({ textContent }) => textContent));

const [PISTON, WHOLE, ROTOR, WEIGHT] = ['往復する部品の質量', '往復する部品の質量（合計）', 'ローターの質量', '釣り合いおもり'];
/** いま出ている質量の欄の名前と、質量とおもりの値 */
const weights = (): readonly [string, string, string] => {
  const [name] = [ROTOR, WHOLE, PISTON].filter((each) => fieldOrNull(each) !== null);
  return [name!, field(name!).value, field(WEIGHT).value];
};
const open = (id: Parameters<typeof choose>[0]): void => {
  show();
  choose(id);
  press('組み替え');
};
/** 動かしてから組み替えると、いまの結果が「前」になる（5.11） */
const stepOnce = (): void => {
  press('Step ▶');
  settle();
};

describe('質量とおもりの欄（AD-57、設計書 10.4 の表）', () => {
  it('やり直す前に形を選び直すと、その形の標準の値を見せる。元へ戻すと、どちらの形の書きかけも戻る', () => {
    open('idle-1');
    expect(weights()).toEqual([PISTON, '0.25', '50']);
    write(PISTON, '0.3');
    write(WEIGHT, '66');
    pick('4');
    expect(weights()).toEqual([WHOLE, '0.3', '66']); // ピストンどうしなら、そのまま
    pick('rotary');
    expect(weights()).toEqual([ROTOR, '0.84', '100']);
    write(ROTOR, '1.1');
    write(WEIGHT, '80');
    pick('1');
    expect(weights()).toEqual([PISTON, '0.3', '66']);
    pick('rotary');
    expect(weights()).toEqual([ROTOR, '1.1', '80']);
    expect(history()).toBe('0 / 0');
  });

  it('範囲の外の書きかけは、別の形を選んでいる間は、やり直すことを妨げない', () => {
    open('idle-1');
    write(PISTON, '99');
    expect(button(APPLY).disabled).toBe(true);
    pick('rotary');
    expect(button(APPLY).disabled).toBe(false);
    pick('1');
    expect([field(PISTON).value, button(APPLY).disabled]).toEqual(['99', true]);
  });

  it('やり直すと、見せていた値になり、両方の控えが消える。「前と後」に、並びと一緒に出る', () => {
    open('idle-1');
    stepOnce();
    write(PISTON, '0.3');
    write(WEIGHT, '66');
    pick('rotary');
    write(WEIGHT, '90');
    press(APPLY);
    expect([weights(), changes(), history()]).toEqual([[ROTOR, '0.84', '90'], ['気筒の並び ロータリー', '釣り合いおもり 90%'], '0 / 0']);
    press('前と後');
    expect(rows()).toEqual(expect.arrayContaining([['気筒の並び', '1 気筒', 'ロータリー'], ['往復する部品かローターの質量', '0.25 kg', '0.84 kg'], ['釣り合いおもり', '50%', '90%']]));
    press('組み替え');
    // 元の形へ戻すと、前に書いた値でも、前に当てはめた値でもなく、標準の値。もう一度ロータリーにしても同じ
    pick('1');
    expect(weights()).toEqual([PISTON, '0.25', '50']);
    press(APPLY);
    pick('rotary');
    expect(weights()).toEqual([ROTOR, '0.84', '100']);
  });

  it('替えた先に書いた値が、いまの値とたまたま同じでも、控えは消える', () => {
    open('idle-1');
    write(PISTON, '0.3');
    write(WEIGHT, '66');
    pick('rotary');
    write(ROTOR, '0.25');
    write(WEIGHT, '50');
    press(APPLY);
    expect([weights(), changes()]).toEqual([[ROTOR, '0.25', '50'], ['気筒の並び ロータリー', 'ローターの質量 0.25 kg', '釣り合いおもり 50%']]);
    pick('1');
    expect(weights()).toEqual([PISTON, '0.25', '50']);
  });

  it('値を変えずに形だけを替えても、質量とおもりは置き換わる。その後に元の形へ戻すと、変えてあった値でなく、標準の値', () => {
    open('idle-1');
    write(PISTON, '0.4');
    write(WEIGHT, '10');
    press(APPLY);
    expect([weights(), changes()]).toEqual([[PISTON, '0.4', '10'], ['往復する部品の質量 0.4 kg', '釣り合いおもり 10%']]);
    pick('rotary');
    press(APPLY);
    expect([weights(), changes()]).toEqual([[ROTOR, '0.84', '100'], ['気筒の並び ロータリー']]);
    pick('2-360');
    press(APPLY);
    expect([weights(), changes()]).toEqual([[WHOLE, '0.25', '50'], ['気筒の並び 直列 2 気筒']]);
  });

  it('ロータリーのままなら、質量とおもりの書きかけも、当てはめた値も残る', () => {
    open(ROTARY);
    write(ROTOR, '1');
    write('圧縮比', '9');
    press(APPLY);
    expect([weights(), changes()]).toEqual([[ROTOR, '1', '100'], ['気筒の並び ロータリー', '圧縮比 9', 'ローターの質量 1 kg']]);
    write(WEIGHT, '20');
    press('戻して始めから: 圧縮比');
    expect([weights(), field('圧縮比').value]).toEqual([[ROTOR, '1', '20'], '10']);
  });
});

describe('標準と違う値から戻す（UI-08、AD-57）', () => {
  it('ロータリーのアイドルで「戻して始めから」を押すと、1 気筒の標準のアイドルになる', () => {
    open(ROTARY);
    stepOnce();
    press('戻して始めから: 気筒の並び');
    expect([weights(), changes(), meter('角度'), history()]).toEqual([[PISTON, '0.25', '50'], [], '0°', '0 / 0']);
    expect(screen.queryByRole('group', { name: '部屋' })).toBeNull();
  });

  it('ピストンの並びに変えた質量とおもりは、並びだけを戻しても変わらない（SHR-05）', () => {
    open('four-1');
    write(WHOLE, '0.3');
    press(APPLY);
    press('戻して始めから: 気筒の並び');
    expect([weights(), changes()]).toEqual([[PISTON, '0.3', '50'], ['往復する部品の質量 0.3 kg']]);
  });
});

describe('圧縮比と、使えない欄（10.4）', () => {
  it('圧縮比の範囲は、ロータリーでは 4〜14。14 を越えたまま替えると、直すまで押せない', () => {
    open('idle-1');
    write('圧縮比', '16');
    expect(button(APPLY).disabled).toBe(false);
    pick('rotary');
    const ratio = field('圧縮比');
    expect([ratio.value, ratio.getAttribute('aria-invalid'), button(APPLY).disabled]).toEqual(['16', 'true', true]);
    expect(document.getElementById(ratio.getAttribute('aria-describedby')!)!.textContent).toMatch(/4.*14/);
    write('圧縮比', '14');
    expect([field('圧縮比').getAttribute('aria-invalid'), button(APPLY).disabled]).toEqual(['false', false]);
    press(APPLY);
    expect(changes()).toEqual(['気筒の並び ロータリー', '圧縮比 14']);
    pick('1');
    expect(document.getElementById(field('圧縮比').getAttribute('aria-describedby')!)!.textContent).toMatch(/4.*25/);
  });

  it('バランサー軸は 0%、始め方は「回転中から（吸気の始まり）」に決まり、使えない。1 気筒を選ぶと、書きかけが戻る', () => {
    open('idle-1');
    write('バランサー軸', '40');
    select('始め方', 'kick');
    pick('rotary');
    const from = list('始め方');
    expect([field('バランサー軸').value, field('バランサー軸').disabled, from.value, from.disabled, from.selectedOptions[0]!.textContent]).toEqual(['0', true, 'running', true, '回転中から（吸気の始まり）']);
    expect(within(values()).getAllByText('1 気筒のときだけ')).toHaveLength(2);
    pick('1');
    expect([field('バランサー軸').value, list('始め方').value]).toEqual(['40', 'kick']);
  });
});

describe('形が変わったときの見え方（2aB-02、UI-20）', () => {
  const chosen = (): string | undefined => screen.queryAllByRole('button', { name: /^([A-C] 室|\d 番)$/ }).find((each) => each.getAttribute('aria-pressed') === 'true')?.textContent;
  const largest = (): string => screen.getAllByRole('region').map((each) => each.getAttribute('aria-label')!).find((name) => /^(断面図|波形|並び|行程の一覧|PV 線図)$/.test(name))!;

  it('部屋の番号があれば引き継ぎ、無ければ 1 番にする。4 つ目の図は、「並び」と「行程の一覧」が入れ替わる', () => {
    open('six-1');
    press('並び');
    press('3 番');
    pick('rotary');
    press(APPLY);
    expect([largest(), chosen()]).toEqual(['行程の一覧', 'C']);
    pick('2-360');
    press(APPLY);
    expect([largest(), chosen()]).toEqual(['並び', '1']);
    choose('six-1');
    press('5 番');
    choose(ROTARY);
    expect([largest(), chosen()]).toEqual(['行程の一覧', 'A']);
    press('B 室');
    choose('idle-1');
    expect([largest(), chosen()]).toEqual(['断面図', undefined]);
  });
});
