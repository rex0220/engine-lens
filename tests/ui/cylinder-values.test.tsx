import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { inspect, type Shake, shakeOrders } from '../../src/engine';
import { accountsOf } from '../../src/explain';
import { MODELS, type SampleId } from '../../src/samples';
import { build, sampleEngine, type Settings, settingsOf } from '../../src/share/experiment';
import { TEXTS } from '../../src/text';
import { degrees, fixed, mass, percent, signed, strength, torque, volume } from '../../src/text/format';
import { createComparer } from '../../src/ui/model/compare';
import { createPlayer, type Player } from '../../src/ui/model/player';
import { averageOf, createRecent } from '../../src/ui/model/recent';
import { button, choose, history, meter, pass, press, region, select, settle, show, slide } from './page';
import { CYCLE } from '../helpers';

// 多気筒の、解説と値の欄（UI-11・UI-15・GEN-04・PHY-10、docs/architecture.md 6.6・6.9）。

const APPLY = 'この値で、始めからやり直す';
const values = (): HTMLElement => region('値の欄');
const write = (name: string, text: string): void => void fireEvent.change(within(values()).getByRole('textbox', { name }), { target: { value: text } });
const cylinder = (number: number): void => press(`${number} 番`);
const told = (): string => region('解説').textContent;
/** 折り返してよいところの印を除く */
const plain = (text: string): string => text.replaceAll('\u200b', '');
const tables = (): string[][][] => within(values()).queryAllByRole('table').map((table) => within(table).getAllByRole('row').map((row) => [...row.children].map(({ textContent }) => plain(textContent))));
const readings = (): Record<string, string> => Object.fromEntries([...values().querySelectorAll('dt')].map((name) => [name.textContent, name.nextElementSibling!.textContent]));
/** 組み替えて、始めからやり直す */
function rebuild(change: () => void): void {
  press('組み替え');
  change();
  press(APPLY);
}
/** 同じ実験を、画面を使わずに進めたもの */
function playerOf(id: SampleId, steps: number, changes: Partial<Settings> = {}): Player {
  const player = createPlayer(build(id, { ...settingsOf(id), ...changes }).engine);
  for (let i = 0; i < steps; i += 1) player.step();
  return player;
}
function skipped(id: SampleId, cycles: number, changes: Partial<Settings> = {}): Player {
  const player = playerOf(id, 0, changes);
  player.skip(cycles);
  while (player.isBusy) player.advance(1, () => true);
  return player;
}
const stepped = (count: number): void => {
  for (let i = 0; i < count; i += 1) press('Step ▶');
  settle();
};

describe('解説（UI-11、2aB-04）', () => {
  it('気筒を替えると、止まっている間も `Run` の間も、すぐその気筒の解説になる。記録は変わらない', () => {
    show();
    choose('four-1');
    expect(told()).toContain('始まり（1 番の気筒の 0°）');
    expect(told()).toContain('2 番から後の気筒は、仮の状態から始めています。落ち着くまで、何十サイクルもかかります。');
    cylinder(2);
    expect(told()).toContain('始まり（2 番の気筒の 180°）');
    stepped(4);
    expect(told()).toContain('1 サイクル目、2 番の気筒の圧縮行程（225° → 240°）');
    cylinder(4);
    expect([told().includes('1 サイクル目、4 番の気筒の膨張行程（405° → 420°）'), history()]).toEqual([true, '4 / 4']);
    press('▶ Run');
    pass(300);
    for (const number of [1, 3, 4]) {
      cylinder(number);
      expect(told()).toContain(`${number} 番の気筒の`);
      pass(5);
      expect(told()).toContain(`${number} 番の気筒の`);
    }
    press('⏸ Pause');
    settle();
    expect(told()).toContain('4 番の気筒の');
  });

  it('実験を選び直す・組み替えると、引き継いだ番号の気筒から書く。1 気筒なら、番号を書かない', () => {
    show();
    choose('six-1');
    cylinder(6);
    stepped(2);
    choose('four-1'); // 6 番が無いので、1 番になる
    expect(told()).toContain('始まり（1 番の気筒の 0°）');
    cylinder(4);
    choose('six-1');
    expect(told()).toContain('始まり（4 番の気筒の 120°）');
    choose('four-1');
    expect(told()).toContain('始まり（4 番の気筒の 360°）');
    cylinder(2);
    rebuild(() => select('気筒の並び', '2-180'));
    expect(told()).toContain('始まり（2 番の気筒の 540°）');
    choose('idle-1');
    expect(told()).toContain('始まり（0°）');
    expect(told()).not.toMatch(/番の気筒|仮の状態/);
  });

  it('「直前へ」の点火は、選んだ気筒の点火。説明にも番号を書く（STP-11）', () => {
    show();
    choose('six-1');
    stepped(60);
    const player = playerOf('six-1', 60);
    for (const number of [1, 3, 6]) {
      slide('履歴', 60);
      cylinder(number);
      const fired = Array.from({ length: 60 }, (_, i) => i + 1).filter((at) => player.recordAt(at).events.some((event) => event.kind === 'spark' && event.cylinder === number - 1)).at(-1)!;
      expect(button('点火').title).toBe(`${number} 番が点火した区間の直前へ戻ります。`);
      press('点火');
      settle();
      expect([meter(`${number} 番の角度`), history()]).toEqual(['345°', `${fired - 1} / 60`]);
    }
    choose('idle-1');
    expect(button('点火').title).toBe('点火した区間の直前へ戻ります。');
  });
});

describe('値の欄（GEN-04、6.6）', () => {
  it('行程ごとの収支を、「この気筒」と「ほかの気筒」に分ける。行程は、選んだ気筒のもの', () => {
    show();
    stepped(1);
    expect(tables()[0]![0]).toEqual(['行程ごとの勢い（J）', '初め', 'ガス', '摩擦と負荷', '終わり']);
    choose('four-1');
    cylinder(3);
    expect(tables()[0]!.slice(1)).toEqual([['まだ進めていません。']]);
    stepped(50);
    const player = playerOf('four-1', 50);
    for (const number of [3, 4]) {
      cylinder(number);
      const { near, far } = createRecent(player).at(50, number - 1);
      const accounts = accountsOf(player.engine, [...far, ...near], number - 1).slice(-4);
      expect(tables()[0]).toEqual([
        ['行程ごとの勢い（J）', '初め', 'この気筒', 'ほかの気筒', '摩擦と負荷', '終わり'],
        ...accounts.map(({ stroke, start, end, before, gas, others, resistance, after }) => [
          `${TEXTS.ja.strokes[stroke]} ${degrees(start)} → ${degrees(end)}`, fixed(before, 1), signed(gas, 1), signed(others!, 1), fixed(-resistance, 1), fixed(after, 1),
        ]),
      ]);
      // 書いた数の足し算も合う（丸めのぶんは、ずれてよい）
      for (const [, before, gas, others, resistance, after] of tables()[0]!.slice(1).map((row) => row.map((text) => Number(text.replaceAll(',', '').replace('−', '-'))))) {
        expect(Math.abs(before! + gas! + others! + resistance! - after!)).toBeLessThan(0.26);
      }
    }
  });

  it('ガスのトルクは「（合計）」と選んだ気筒のぶんを並べ、容積と質量には番号を添える', () => {
    show();
    const single = Object.keys(readings());
    expect(single).toEqual(['ガスのトルク', '摩擦と負荷', '正味トルク', '往復する部品', '容積', 'ガスの質量', '燃料の質量', '時間']);
    choose('six-1');
    stepped(25);
    const { engine, record: { state } } = playerOf('six-1', 25);
    for (const number of [1, 5]) {
      cylinder(number);
      const reading = inspect(engine, state, number - 1);
      const content = state.chambers[number - 1]!;
      expect(readings()).toMatchObject({
        'ガスのトルク（合計）': torque(reading.torque.gas),
        [`${number} 番のガスのトルク`]: torque(reading.torque.cylinderGas),
        '正味トルク': torque(reading.torque.net),
        [`${number} 番の容積`]: volume(reading.volume),
        [`${number} 番のガスの質量`]: mass(content.mass),
        [`${number} 番の燃料の質量`]: mass(content.fuel),
      });
      expect(Object.keys(readings())).toHaveLength(9);
    }
  });
});

describe('振動（PHY-10、6.6）', () => {
  const NAMES = ['一次・上下', '一次・横', '二次・上下', '二次・横'];

  it('2 気筒以上では、偶力の表を足す。打ち消し合う力と偶力は、丸めが残っていても「もともと 0」と書く', () => {
    show();
    press('振動');
    press('10 サイクル');
    settle();
    expect([tables().length, values().textContent.includes('偶力')]).toEqual([1, false]);
    let zeros = 0;
    for (const id of MODELS.multi) {
      choose(id);
      expect(values().textContent).toContain('まだ求められません。');
      press('10 サイクル');
      settle();
      const player = skipped(id, 10);
      const { rpm } = averageOf(createRecent(player).at(player.latest).near, CYCLE);
      const orders = shakeOrders(player.engine, rpm!);
      const [forces, couples] = tables();
      expect([forces![0], couples![0]]).toEqual([['揺れの大きさ', 'おもり無し', 'いま', '消えた割合'], ['偶力の大きさ', 'おもり無し', 'いま', '消えた割合']]);
      const sizes = (pick: (shaking: Shake) => { vertical: number; horizontal: number }): number[] => (['first', 'second'] as const).flatMap((order) => (['vertical', 'horizontal'] as const).map((direction) => pick(orders.plain[order])[direction]));
      for (const [table, whole] of [[forces!, sizes((shaking) => shaking)], [couples!, sizes(({ couple }) => couple)]] as const) {
        expect(table.slice(1).map(([name]) => name)).toEqual(NAMES);
        table.slice(1).forEach(([, , , share], i) => {
          expect(share === 'もともと 0', `${id} ${NAMES[i]}`).toBe(whole[i]! < 1e-6);
          if (whole[i]! > 0 && whole[i]! < 1e-6) zeros += 1;
          if (share !== 'もともと 0') expect(share).toMatch(/^\d+%$/);
        });
      }
    }
    expect(zeros).toBeGreaterThan(3); // ちょうど 0 ではない、丸めの残り
  });

  it('180° の 2 気筒では、一次の偶力が残る。値は、平均の回転数で求めたもの。意味と、仮の値であることも書く', () => {
    show();
    rebuild(() => {
      select('気筒の並び', '2-180');
      write('釣り合いおもり', '50');
    });
    press('振動');
    press('10 サイクル');
    settle();
    const player = skipped('idle-1', 10, { layout: '2-180', weight: 0.5 });
    const { rpm } = averageOf(createRecent(player).at(player.latest).near, CYCLE);
    const { plain: whole, balanced } = shakeOrders(player.engine, rpm!);
    const [forces, couples] = tables();
    expect(couples!.slice(1)).toEqual([
      ['一次・上下', strength(whole.first.couple.vertical), strength(balanced.first.couple.vertical), '50%'],
      ['一次・横', strength(0), strength(balanced.first.couple.horizontal), 'もともと 0'],
      ['二次・上下', strength(0), strength(0), 'もともと 0'],
      ['二次・横', strength(0), strength(0), 'もともと 0'],
    ]);
    expect(whole.first.couple.vertical).toBeGreaterThan(1);
    expect(forces![1]!.at(-1)).toBe('もともと 0'); // 一次の力は、2 つの気筒で打ち消し合う
    expect(values().textContent).toContain(TEXTS.ja.vibration.coupleNote);
    expect(values().textContent).toContain('気筒の間隔は、仮の値です。');
  });
});

describe('前と後（UI-15、6.6）', () => {
  const SWING = '回転の揺れ（速さの差 ÷ 平均）';
  const rows = (): Map<string, string[]> => new Map(tables()[0]!.slice(1).map(([name, ...rest]) => [name!, rest]));

  it('回転の揺れは、いつも並ぶ。偶力は、前か後が 2 気筒以上のときだけ', () => {
    show();
    press('10 サイクル');
    settle();
    rebuild(() => write('圧縮比', '9'));
    press('前と後');
    const shares = (['idle-1', '4'] as const).map((which) => {
      const [changes, id] = which === '4' ? [{ layout: '4' } as const, 'idle-1' as const] : [{}, which];
      const player = skipped(id, 10, changes);
      return percent(createComparer(player, settingsOf(id)).outcome.swing!, 1);
    });
    expect([rows().get(SWING), rows().has('一次の偶力')]).toEqual([[shares[0], 'まだ求められない'], false]);
    choose('idle-1');
    press('10 サイクル');
    settle();
    rebuild(() => select('気筒の並び', '4'));
    press('10 サイクル');
    settle();
    press('前と後');
    expect(rows().get(SWING)).toEqual(shares);
    expect(Number.parseFloat(shares[0]!)).toBeGreaterThan(2 * Number.parseFloat(shares[1]!));
    expect([rows().get('一次の偶力'), rows().get('二次の偶力')]).toEqual([[strength(0), strength(0)], [strength(0), strength(0)]]);
    // 1 気筒へ戻しても、「前」が 4 気筒なら出る
    rebuild(() => select('気筒の並び', '1'));
    press('前と後');
    expect(rows().get('一次の偶力')).toEqual([strength(0), 'まだ求められない']);
  });

  it('180° の 2 気筒の偶力が、別に求めた値と合う', () => {
    show();
    rebuild(() => select('気筒の並び', '2-180'));
    press('10 サイクル');
    settle();
    press('前と後');
    const player = skipped('idle-1', 10, { layout: '2-180' });
    const { couples } = createComparer(player, settingsOf('idle-1')).outcome;
    expect(rows().get('一次の偶力')![1]).toBe(strength(couples!.first));
    expect(couples!.first).toBeGreaterThan(1);
  });

  it('止まった所は、選んだ気筒を替えても、1 番の行程と角度で書く（2aB-03）', () => {
    show();
    rebuild(() => {
      select('気筒の並び', '4');
      write('はずみ車の慣性', '0.001');
    });
    slide('進角', 40);
    press('10 サイクル');
    settle();
    press('前と後');
    const [, first] = rows().get('速さが 0 になったか')!;
    expect(first).toMatch(/^1 サイクル目、1 番の吸気行程の [\d.]+° で逆転$/);
    cylinder(2);
    expect(rows().get('速さが 0 になったか')![1]).toBe(first);
    expect(rows().get('気筒の並び')).toEqual(['1 気筒', '直列 4 気筒']);
  });
});

describe('英語（UI-07）', () => {
  it('解説・値の欄・振動・前と後が、英語になる', () => {
    show();
    choose('four-1');
    stepped(20);
    cylinder(2);
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    const [explanation, panel] = [(): string => region(TEXTS.en.story.title).textContent, (): HTMLElement => region(TEXTS.en.tabs.title)];
    expect(explanation()).toMatch(/Cycle 1, cylinder 2, /);
    for (const tab of ['values', 'vibration', 'compare'] as const) {
      press(TEXTS.en.tabs.names[tab]);
      expect(panel().textContent).not.toMatch(/[ぁ-んァ-ヶ一-龠]/);
      if (tab === 'values') expect(plain(panel().textContent)).toContain(TEXTS.en.values.totalGasTorque);
      if (tab === 'vibration') expect(panel().textContent).toContain(TEXTS.en.vibration.coupleNote);
    }
    expect(sampleEngine('four-1').chambers).toHaveLength(4);
  });
});
