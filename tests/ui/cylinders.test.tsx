import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { cylinderAngle, inspect, type State } from '../../src/engine';
import { MODELS, SAMPLE_IDS, type SampleId } from '../../src/samples';
import { sampleEngine } from '../../src/share/experiment';
import { LAYOUTS } from '../../src/share/layout';
import { TEXTS } from '../../src/text';
import { degrees, pressure } from '../../src/text/format';
import { createPlayer } from '../../src/ui/model/player';
import { button, choose, figure, history, meter, part, pass, press, region, select, settle, show, slide } from './page';
import { frame } from './setup';
import { CYCLE } from '../helpers';

// 多気筒の画面（UI-11〜15、docs/architecture.md 6.4・6.5・6.9）。値の欄は cylinder-values.test.tsx、共有 URL は share-multi.test.tsx。

const APPLY = 'この値で、始めからやり直す';
const ROW = /^並び/;
const values = (): HTMLElement => region('値の欄');
const field = (name: string): HTMLInputElement => within(values()).getByRole<HTMLInputElement>('textbox', { name });
const list = (name: string): HTMLSelectElement => within(values()).getByRole<HTMLSelectElement>('combobox', { name });
const write = (name: string, text: string): void => void fireEvent.change(field(name), { target: { value: text } });
const pick = (layout: string): void => select('気筒の並び', layout);
const cylinder = (number: number): void => press(`${number} 番`);
const cylinders = (): string[] => screen.queryAllByRole('button', { name: /^\d 番$/ }).map(({ textContent }) => textContent);
const chosen = (): string | undefined => screen.queryAllByRole('button', { name: /^\d 番$/ }).find((each) => each.getAttribute('aria-pressed') === 'true')?.textContent;
/** 図の欄の名前。大きい図が先 */
const figures = (): string[] => screen.getAllByRole('region').map((each) => each.getAttribute('aria-label')!).filter((name) => /^(断面図|波形|並び|PV 線図)$/.test(name));
const changes = (): string[] => [...region('標準と違う値').querySelectorAll('[data-change]')].map(({ textContent }) => textContent);
/** 並びの図の、気筒ごとの部品 */
const member = (number: number): Element => figure(ROW).querySelector(`[data-cylinder="${number}"]`)!;
/** 同じ実験を、画面を使わずに進めた状態 */
function stateOf(id: SampleId, steps: number): State {
  const player = createPlayer(sampleEngine(id));
  for (let i = 0; i < steps; i += 1) player.step();
  return player.record.state;
}

describe('気筒を選ぶ（UI-11）', () => {
  it('1 気筒では、気筒のボタンも並びの図も出さない。2 気筒以上では、気筒の数だけ出る', () => {
    show();
    for (const id of SAMPLE_IDS) {
      choose(id);
      const count = LAYOUTS[({ 'twin-1': '2-360', 'four-1': '4', 'six-1': '6' } as Partial<Record<SampleId, '2-360' | '4' | '6'>>)[id] ?? '1'].delays.length;
      expect([cylinders(), chosen()], id).toEqual(count === 1 ? [[], undefined] : [Array.from({ length: count }, (_, i) => String(i + 1)), '1']);
      expect(figures(), id).toEqual(count === 1 ? ['断面図', '波形', 'PV 線図'] : ['断面図', '波形', '並び', 'PV 線図']);
      expect(screen.queryByRole('button', { name: '並び' }) !== null, id).toBe(count > 1);
    }
  });

  it('気筒を替えると、計測・断面図・波形・PV 線図が、その気筒のものになる。記録と再生は変わらない', () => {
    show();
    choose('four-1');
    for (let i = 0; i < 30; i += 1) press('Step ▶');
    settle();
    const state = stateOf('four-1', 30);
    const engine = sampleEngine('four-1');
    const seen = new Set<string>();
    for (const [i, delay] of LAYOUTS['4'].delays.entries()) {
      cylinder(i + 1);
      const reading = inspect(engine, state, i);
      expect([chosen(), history(), meter('回転数')]).toEqual([String(i + 1), '30 / 30', `${Math.round(reading.rpm)} rpm`]);
      expect([meter(`${i + 1} 番の角度`), meter(`${i + 1} 番の圧力`)]).toEqual([degrees(cylinderAngle(state.angle, delay, CYCLE)), pressure(reading.pressure)]);
      expect(figure().getAttribute('aria-label')).toContain(`${i + 1} 番、`);
      expect(screen.getByRole('img', { name: /^PV 線図/ }).getAttribute('aria-label')).toBe(`PV 線図: ${i + 1} 番`);
      seen.add(`${part('near', /^波形/)!.innerHTML} ${part('near', /^PV 線図/)!.innerHTML}`);
    }
    expect(seen.size).toBe(4);
    // `Run` の間に替えても、止まらない
    press('▶ Run');
    pass(3);
    cylinder(2);
    pass(3);
    expect([button('⏸ Pause').disabled, chosen()]).toEqual([false, '2']);
  });

  it('「次の行程」は、選んだ気筒の上死点か下死点まで進む（STP-11）', () => {
    show();
    choose('six-1');
    cylinder(5); // 120° 遅れ。初めは、気筒の 600°
    expect(meter('5 番の角度')).toBe('600°');
    press('次の行程');
    settle();
    expect([meter('5 番の角度'), history()]).toEqual(['0°', '8 / 8']);
    press('次の行程');
    settle();
    expect([meter('5 番の角度'), history()]).toEqual(['180°', '20 / 20']);
    cylinder(1);
    expect(meter('1 番の角度')).toBe('300°');
  });

  it('正味トルクの波形にだけ、選んだ気筒のガスのトルクを細い線で重ね、説明を添える（UI-13）', () => {
    show();
    const own = (): Element | null => part('own', /^波形/);
    press('波形');
    expect(own()).toBeNull();
    choose('four-1');
    press('Step ▶');
    settle();
    expect(own()!.querySelector('path')!.getAttribute('d')).toMatch(/^M/);
    expect(region('波形').textContent).toContain('細い青の線は、1 番のガスのトルクです。');
    cylinder(3);
    expect(region('波形').textContent).toContain('細い青の線は、3 番のガスのトルクです。');
    select('波形の縦軸', 'pressure');
    expect([own(), figure(/^波形/).getAttribute('aria-label')]).toEqual([null, '波形: 3 番、圧力']);
    expect(region('波形').textContent).not.toContain('細い青の線');
  });
});

describe('並びの図（UI-12）', () => {
  it('図の気筒か、一覧の行を押すと、その気筒を選ぶ。小さい図でも選べる', () => {
    show();
    choose('six-1');
    fireEvent.click(member(4)); // 小さい図
    expect(chosen()).toBe('4');
    expect(figure(ROW).querySelector('[data-row]')).toBeNull(); // 小さい図には、一覧も行程の名前も無い
    expect(figure(ROW).querySelector('[data-part="stroke"]')).toBeNull();
    press('並び');
    fireEvent.click(member(6));
    expect([chosen(), figures()]).toEqual(['6', ['並び', '断面図', '波形', 'PV 線図']]);
    fireEvent.click(figure(ROW).querySelector('[data-row="2"]')!);
    expect(chosen()).toBe('2');
    expect(meter('2 番の角度')).toBe('240°');
    // 行に重なる縦線は、押す操作を受けない（2aD-03）。happy-dom は当たりを調べないので、Chrome でも確かめる
    const above = [...figure(ROW).querySelectorAll('[data-row] ~ *')].filter(({ tagName }) => tagName !== 'g' && tagName !== 'text');
    expect(above.map((each) => [each.getAttribute('data-part'), each.getAttribute('pointer-events')])).toEqual([['now', 'none']]);
  });

  it('燃えている間も行程の名前を出し、燃えていることは、別の印と色で示す（2aB-06）', () => {
    show();
    choose('four-1');
    press('並び');
    const engine = sampleEngine('four-1');
    const names = TEXTS.ja.strokes;
    let burned = 0;
    for (let i = 1; i <= 50; i += 1) {
      press('Step ▶');
      settle();
      const state = stateOf('four-1', i);
      for (const number of [1, 2, 3, 4]) {
        const { stroke, burning } = inspect(engine, state, number - 1);
        const of = (name: string): Element | null => member(number).querySelector(`[data-part="${name}"]`);
        expect([names[stroke], TEXTS.ja.row.shortStrokes[stroke]]).toContain(of('stroke')!.textContent);
        expect([of('flame') !== null, of('gas')!.getAttribute('fill') === 'var(--color-burning)']).toEqual([burning, burning]);
        burned += Number(burning);
      }
    }
    expect(burned).toBeGreaterThan(5);
  });

  it('読み上げの一覧に、番号・行程・燃焼・気筒の角度・点火のクランクの角度がある。動いても、自動では読み上げない', () => {
    show();
    choose('twin-1');
    press('並び');
    const items = (): string[] => within(region('並び')).getAllByRole('listitem').map(({ textContent }) => textContent);
    // 初めの 2 番は、燃え始めたところから動かす（DEF-11）
    expect(items()).toEqual(['1 番: 吸気行程、気筒の角度 0°、点火はクランクの 350°', '2 番: 膨張行程・燃焼中、気筒の角度 360°、点火はクランクの 710°']);
    for (let i = 0; i < 24; i += 1) press('Step ▶');
    settle();
    expect(items()).toEqual(['1 番: 膨張行程・燃焼中、気筒の角度 360°、点火はクランクの 350°', '2 番: 吸気行程、気筒の角度 0°、点火はクランクの 710°']);
    slide('進角', 30);
    settle();
    expect(items()[0]).toContain('点火はクランクの 330°');
    screen.getByRole('checkbox').click();
    settle();
    expect(items()[0]).toBe('1 番: 膨張行程・燃焼中、気筒の角度 360°');
    expect(figure(ROW).querySelectorAll('[data-part="spark-angle"]')).toHaveLength(0);
    expect(region('並び').querySelector('[aria-live], [role="status"]')).toBeNull();
  });
});

describe('気筒の並びを組み替える（UI-14）', () => {
  it('実験の欄は「単気筒」「多気筒」「ディーゼル」「水素」「ロータリー」に分かれる。並びの欄が出るのは、組み替えられる 5 つの実験だけ', () => {
    show();
    const groups = [...screen.getByRole('combobox', { name: /^実験/ }).querySelectorAll('optgroup')];
    expect(groups.map(({ label, children }) => [label, ...[...children].map((each) => (each as HTMLOptionElement).value)])).toEqual([['単気筒', ...MODELS.single], ['多気筒', ...MODELS.multi], ['ディーゼル', ...MODELS.diesel], ['水素', ...MODELS.hydrogen], ['ロータリー', ...MODELS.rotary]]);
    press('組み替え');
    const seen = SAMPLE_IDS.filter((id) => {
      choose(id);
      return within(values()).queryByRole('combobox', { name: '気筒の並び' }) !== null;
    });
    expect(seen).toEqual(['idle-1', 'twin-1', 'four-1', 'six-1', 'rotary-1']);
    choose('six-1');
    expect([list('気筒の並び').value, [...list('気筒の並び').options].map(({ value }) => value)]).toEqual(['6', ['1', '2-360', '2-180', '4', '6', 'rotary']]);
  });

  it('1 気筒から 4 気筒に組み替えると「前と後」が並び、標準と違う値にも出て、1 気筒に戻せる', () => {
    show();
    press('10 サイクル');
    settle();
    press('組み替え');
    pick('4');
    expect(field('往復する部品の質量（合計）').value).toBe('0.25');
    expect(cylinders()).toEqual([]); // 押すまでは、何も変わらない
    press(APPLY);
    expect([cylinders().length, history(), changes()]).toEqual([4, '0 / 0', ['気筒の並び 直列 4 気筒（標準 1 気筒） 戻して始めから']]);
    press('前と後');
    const row = within(values()).getByRole('row', { name: /^気筒の並び/ });
    expect([...row.children].map(({ textContent }) => textContent)).toEqual(['気筒の並び', '1 気筒', '直列 4 気筒']);
    press('戻して始めから: 気筒の並び');
    expect([cylinders(), changes(), meter('角度')]).toEqual([[], [], '0°']);
  });

  describe('使えない 2 つの欄の書きかけ（6.4、2aB-05）', () => {
    const fixed = (): (string | boolean)[] => [field('バランサー軸').value, field('バランサー軸').disabled, list('始め方').value, list('始め方').disabled];

    it('2 気筒以上を選ぶと、0% と「回っているところから」を見せ、範囲の検査から外す。1 気筒へ戻すと、書きかけが戻る', () => {
      show();
      press('組み替え');
      write('バランサー軸', '999'); // 範囲の外
      select('始め方', 'kick');
      expect([fixed(), button(APPLY).disabled]).toEqual([['999', false, 'kick', false], true]);
      pick('4');
      expect([fixed(), button(APPLY).disabled]).toEqual([['0', true, 'running', true], false]);
      expect(within(values()).getAllByText('1 気筒のときだけ')).toHaveLength(2);
      pick('1');
      expect([fixed(), button(APPLY).disabled]).toEqual([['999', false, 'kick', false], true]);
      expect(within(values()).queryByText('1 気筒のときだけ')).toBeNull();
    });

    it('2 気筒以上でやり直すと、書きかけは消える。その後に 1 気筒へ戻しても、決まった値のまま', () => {
      show();
      press('組み替え');
      write('バランサー軸', '50');
      select('始め方', 'kick');
      write('圧縮比', '9');
      press(APPLY);
      expect(changes().map((each) => each.split('（')[0])).toEqual(['圧縮比 9', 'バランサー軸 50%', '始め方 キックから']);
      press('Step ▶'); // 動かしてから組み替えると、いまの結果が「前」になる（5.11）
      settle();
      write('バランサー軸', '70');
      pick('2-180');
      press(APPLY);
      // 1 気筒で当てはめてあった値も、0% と「回っているところから」に替わり、「前と後」に出る
      expect(changes().map((each) => each.split('（')[0])).toEqual(['気筒の並び 直列 2 気筒', '圧縮比 9']);
      press('前と後');
      const rows = within(values()).getAllByRole('row').map((row) => [...row.children].map(({ textContent }) => textContent));
      expect(rows).toEqual(expect.arrayContaining([['バランサー軸', '50%', '0%'], ['始め方', 'キックから', '回転中から'], ['気筒の並び', '1 気筒', '直列 2 気筒（180°）']]));
      press('組み替え');
      pick('1');
      expect(fixed()).toEqual(['0', false, 'running', false]);
      press(APPLY);
      expect([fixed(), changes().map((each) => each.split('（')[0])]).toEqual([['0', false, 'running', false], ['圧縮比 9']]);
    });

    it('値が初めから決まった値と同じで、変わらなくても、やり直すと書きかけは消える', () => {
      show();
      press('組み替え');
      write('バランサー軸', '40');
      select('始め方', 'kick');
      pick('4');
      press(APPLY);
      pick('1');
      expect(fixed()).toEqual(['0', false, 'running', false]);
    });

    it('「標準と違う値」で 1 つ戻しても、控えてある書きかけは残る。実験を選び直すと消える', () => {
      show();
      press('組み替え');
      write('圧縮比', '9');
      press(APPLY);
      write('バランサー軸', '40');
      pick('4');
      press('戻して始めから: 圧縮比');
      expect([list('気筒の並び').value, field('圧縮比').value, fixed()]).toEqual(['4', '10', ['0', true, 'running', true]]);
      pick('1');
      expect(field('バランサー軸').value).toBe('40');
      choose('four-1');
      expect(fixed()).toEqual(['0', true, 'running', true]);
      pick('1');
      expect(fixed()).toEqual(['0', false, 'running', false]);
    });
  });
});

describe('気筒の数が変わったときの見え方（2aB-02）', () => {
  /** 6 気筒で、6 番・並び・振動を見ているところ */
  const start = (): void => {
    show();
    choose('six-1');
    press('波形');
    select('波形の縦軸', 'temperature');
    press('並び');
    cylinder(6);
    press('振動');
  };
  const look = (): unknown[] => [figures()[0], chosen(), button('振動').getAttribute('aria-pressed'), figure(/^波形/).getAttribute('aria-label')];

  it('実験の選び直し・標準に戻す・組み替えの、どれで 1 気筒になっても、断面図と、番号の無い画面に戻る', () => {
    const after = ['断面図', undefined, 'true', '波形: 温度'];
    start();
    choose('balancer-1');
    expect(look()).toEqual(after);
    choose('six-1');
    press('並び');
    cylinder(6);
    press('戻して始めから: 気筒の並び');
    expect(look()).toEqual(after);
    choose('six-1');
    press('並び');
    cylinder(6);
    press('組み替え');
    pick('1');
    press(APPLY);
    press('振動');
    expect(look()).toEqual(after);
  });

  it('番号があれば引き継ぎ、無ければ 1 番にする。並びの図は、2 気筒以上の間は変わらない', () => {
    start();
    choose('four-1');
    expect(look()).toEqual(['並び', '1', 'true', '波形: 1 番、温度']);
    cylinder(2);
    choose('twin-1');
    expect(look()).toEqual(['並び', '2', 'true', '波形: 2 番、温度']);
    choose('six-1');
    expect(look()).toEqual(['並び', '2', 'true', '波形: 2 番、温度']);
  });
});

describe('値が壊れない（UI-05・UI-11〜13）', () => {
  it.each(MODELS.multi)('%s: どの図と気筒と値の欄でも、動かしている間に NaN や無限大が出ない', (id) => {
    show();
    choose(id);
    press('1/10');
    press('▶ Run');
    const last = cylinders().length;
    for (const [name, wave] of [['並び', 'torque'], ['波形', 'torque'], ['波形', 'pressure'], ['波形', 'temperature'], ['PV 線図', 'speed'], ['断面図', 'speed']] as const) {
      press('波形');
      select('波形の縦軸', wave);
      press(name);
      for (const number of [last, 1]) {
        cylinder(number);
        press(number === 1 ? '値' : '振動');
        for (let count = 0; count < 12; count += 1) {
          frame(100);
          expect(document.body.innerHTML).not.toMatch(/NaN|Infinity|undefined|∞/);
        }
      }
    }
  });
});
