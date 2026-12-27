import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { type EngineEvent, initialState } from '../../src/engine';
import { build, sampleEngine, settingsOf } from '../../src/share/experiment';
import { type Language, TEXTS } from '../../src/text';
import { createPlayer } from '../../src/ui/model/player';
import { createRecent } from '../../src/ui/model/recent';
import { widthOf } from '../../src/ui/panels/chart';
import { Cutaway } from '../../src/ui/panels/Cutaway';
import { WaveChart } from '../../src/ui/panels/WaveChart';
import { HYDROGEN, IGNITED, PLAIN, SAMPLE_IDS, withState } from '../helpers';
import { button, choose, figure, history, meter, part, press, region, select, settle, show, slide, slider } from './page';
import { frame, setCalm } from './setup';

// 水素の 2 つの実験の、選ぶ欄・組み替え・断面図・波形（docs/architecture.md 8.4・8.5、UI-18）。

const WAVE = /^(波形|Waveform)/;
const label = (): string => figure().getAttribute('aria-label')!;
const parts = (name: string, of?: RegExp): readonly Element[] => [...figure(of).querySelectorAll(`[data-part="${name}"]`)];
const news = (): readonly string[] => parts('port-news').map(({ textContent }) => textContent);
/** 断面図に出ている、水素の印 */
const MARKS = ['intake-ignition', 'backflow', 'plume'] as const;
const marks = (): readonly string[] => MARKS.filter((name) => parts(name).length > 0);
function step(count: number): void {
  for (let i = 0; i < count; i += 1) press('Step ▶');
  settle();
}
const changes = (): string => region('標準と違う値').textContent;
const values = (): HTMLElement => region('値の欄');
const supply = (): HTMLSelectElement => within(values()).getByRole<HTMLSelectElement>('combobox', { name: /^燃料の入れ方/ });
const spot = (): HTMLInputElement => within(values()).getByRole<HTMLInputElement>('textbox', { name: /^熱い所の温度/ });
const APPLY = 'この値で、始めからやり直す';
/** 組み替えの欄で、入れ方を替えて、始めからやり直す */
function supplyBy(way: 'port' | 'direct'): void {
  press('組み替え');
  fireEvent.change(supply(), { target: { value: way } });
  press(APPLY);
}
const xOf = (element: Element): number => Number(/translate\((\S+) /.exec(element.getAttribute('transform')!)![1]);
/** 印の濃さ */
const opacities = (name: string): readonly (string | null)[] => parts(name, WAVE).map((each) => each.closest('[opacity]')!.getAttribute('opacity'));
const named = (): readonly string[] => parts('ignition-name', WAVE).map(({ textContent }) => textContent);

describe('水素の操作と組み替え（UI-06・UI-08・UI-14、8.4）', () => {
  it('操作は、ガソリンと同じ 4 つ', () => {
    show();
    for (const id of HYDROGEN) {
      choose(id);
      const controls = within(region('操作')).getAllByRole('slider').map((each) => each.closest('label')!.textContent.replace(/[\d.,-].*$/, '').trim());
      expect([id, controls.slice(-3), screen.queryByRole('checkbox', { name: '点火する' }) !== null, screen.queryByRole('checkbox', { name: '噴射する' })]).toEqual([id, ['絞り', '負荷', '進角'], true, null]);
    }
  });

  it('「燃料の入れ方」と「熱い所の温度」は、水素にだけ出る', () => {
    show();
    press('組み替え');
    for (const id of SAMPLE_IDS) {
      choose(id);
      const has = (role: 'combobox' | 'textbox', name: RegExp): boolean => within(values()).queryByRole(role, { name }) !== null;
      expect([id, has('combobox', /^燃料の入れ方/), has('textbox', /^熱い所の温度/)]).toEqual([id, HYDROGEN.includes(id), HYDROGEN.includes(id)]);
    }
    choose('backfire-1');
    expect([supply().value, [...supply().options].map(({ textContent }) => textContent), spot().value]).toEqual(['port', ['吸気管への噴射', '直噴'], '600']);
  });

  it('組み替えると、その値で始めからになり、標準と違う値に出る。戻せる。範囲の外は断る', () => {
    show();
    choose('hydrogen-idle-1');
    expect(changes()).toBe('標準と違う値: なし');
    step(3);
    supplyBy('direct');
    expect([history(), changes()]).toEqual(['0 / 0', '標準と違う値: 燃料の入れ方 直噴（標準 吸気管への噴射） 戻して始めから']);
    for (const [written, isRefused] of [['199', true], ['901', true], ['', true], ['200', false], ['900', false], ['455', false]] as const) {
      fireEvent.change(spot(), { target: { value: written } });
      expect([written, button(APPLY).disabled]).toEqual([written, isRefused]);
    }
    press(APPLY);
    expect(changes()).toContain('熱い所の温度 455 ℃（標準 400）');
    press('戻して始めから: 燃料の入れ方');
    expect([supply().value, changes()]).toEqual(['port', '標準と違う値: 熱い所の温度 455 ℃（標準 400） 戻して始めから']);
    press('戻して始めから: 熱い所の温度');
    expect(changes()).toBe('標準と違う値: なし');
  });

  it('バックファイアの実験は、直噴に替えるか、熱い所を 400 ℃ に戻すと、何も起きなくなる（付録 F.3）', () => {
    show();
    choose('backfire-1');
    step(3);
    expect(marks()).toEqual(['intake-ignition', 'backflow']);
    press('戻して始めから: 熱い所の温度');
    for (let i = 0; i < 16; i += 1) {
      step(1);
      expect([meter('角度'), marks(), news()]).toEqual([`${(i + 1) * 15}°`, [], []]);
    }
    choose('backfire-1');
    supplyBy('direct');
    for (let i = 0; i < 16; i += 1) {
      step(1);
      expect([meter('角度'), marks(), news()]).toEqual([`${(i + 1) * 15}°`, i === 14 ? ['plume'] : [], i === 14 ? ['水素 6.4 mg'] : []]);
    }
  });
});

describe('断面図（UI-03・UI-18）', () => {
  it('熱い所と、入れ方に合うノズルを、いつも描く。水素でない実験には、どちらも無い', () => {
    show();
    const drawn = (): readonly number[] => ['hot-spot', 'port-nozzle', 'direct-nozzle', 'plug', 'nozzle'].map((name) => parts(name).length);
    const note = (): string => region('断面図').textContent;
    for (const id of SAMPLE_IDS) {
      choose(id);
      const isHydrogen = HYDROGEN.includes(id);
      expect([id, drawn().slice(0, 3), note().includes(TEXTS.ja.cutaway.hydrogenMarks), note().includes(TEXTS.ja.cutaway.marks)]).toEqual([id, isHydrogen ? [1, 1, 0] : [0, 0, 0], isHydrogen, IGNITED.includes(id)]);
    }
    choose('hydrogen-idle-1');
    expect(drawn()).toEqual([1, 1, 0, 1, 0]);
    supplyBy('direct');
    expect(drawn()).toEqual([1, 0, 1, 1, 0]);
    // 小さい図にも描く
    press('波形');
    expect(drawn()).toEqual([1, 0, 1, 1, 0]);
  });

  it('熱い所は、排気弁と一緒に動く', () => {
    show();
    choose('hydrogen-idle-1');
    /** 排気弁の傘の高さと、熱い所の高さの差 */
    const gap = (): readonly number[] => {
      const [, valve] = /translate\(18 (\S+)\)/.exec(part('exhaust')!.getAttribute('transform')!)!;
      return [Number(part('hot-spot')!.getAttribute('cy')) - Number(valve), Number(valve)];
    };
    const [closed, shut] = gap();
    const heights = new Set<number>();
    for (let i = 0; i < 48; i += 1) {
      step(1);
      expect(gap()[0]).toBeCloseTo(closed!, 9);
      heights.add(gap()[1]!);
    }
    expect([closed! < 0, Math.max(...heights) > shut! + 3]).toEqual([true, true]);
  });

  it('火の付いた区間に炎、ガスの戻った区間に矢印と量が出る。同じ区間とは限らない（2cB-01）', () => {
    show();
    choose('backfire-1');
    const seen: string[] = [];
    for (let i = 0; i < 25; i += 1) {
      step(1);
      if (marks().length + news().length > 0) seen.push(`${meter('角度')} ${marks().join('+')} ${news().join()}`);
    }
    expect(seen).toEqual([
      '45° intake-ignition+backflow バックファイア 7.8 mg', '60° backflow バックファイア 3.6 mg',
      '90° intake-ignition+backflow バックファイア 3.8 mg', '105° backflow バックファイア 7.5 mg',
      '135° intake-ignition ', '150° backflow バックファイア 5.5 mg', '165° backflow バックファイア 6.9 mg', '180° backflow バックファイア 0.3 mg',
      // 204° の火の区間で戻ったのは 0.0005 mg。「バックファイア」と書くのは、次の区間だけ
      '210° intake-ignition ', '225° backflow バックファイア 0.2 mg',
    ]);
  });

  it('読み上げの名前に、吸気中の着火と、戻った量を足す', () => {
    show();
    choose('backfire-1');
    step(3);
    expect(label()).toBe('断面図: 燃焼中、吸気中の着火、バックファイア 7.8 mg');
    step(1);
    expect(label()).toBe('断面図: 吸気、バックファイア 3.6 mg');
    step(1);
    expect([label(), meter('角度')]).toEqual(['断面図: 吸気', '75°']);
    press('English');
    press('◀ Step Back');
    settle();
    expect(figure(/^Cutaway/).getAttribute('aria-label')).toBe('Cutaway: Intake, Backfire 3.6 mg');
    press('◀ Step Back');
    settle();
    expect(figure(/^Cutaway/).getAttribute('aria-label')).toBe('Cutaway: Burning, Intake ignition, Backfire 7.8 mg');
    press('日本語');
  });

  it.each(['Step', 'Step Back', '視差効果を減らす', '10 サイクル'])('%s の後でも、着いた図に残る（2bB-04）', (way) => {
    show();
    choose('backfire-1');
    if (way === '視差効果を減らす') setCalm(true);
    step(3);
    if (way === 'Step Back') {
      step(1);
      press('◀ Step Back');
      settle();
    }
    if (way === '10 サイクル') {
      choose('backfire-1');
      press('10 サイクル');
      settle();
      // まとめて進めた後も、着いた記録の区間のもの。1 つ戻って進んでも同じ
      const seen = [marks(), news()];
      press('◀ Step Back');
      step(1);
      expect([marks(), news()]).toEqual(seen);
      return;
    }
    expect([meter('角度'), marks(), news()]).toEqual(['45°', ['intake-ignition', 'backflow'], ['バックファイア 7.8 mg']]);
  });

  it('動いている間、炎は付いた角度から出て、矢印と量は、着くまで出ない（2cB-07）', () => {
    show();
    choose('backfire-1');
    step(2);
    press('1/200');
    press('Step ▶');
    const seen: string[] = [];
    for (let count = 0; count < 5000; count += 1) {
      const now = `${marks().join('+')}|${news().join()}|${label()}`;
      if (seen.at(-1) !== now) seen.push(now);
      if (seen.length === 3) break;
      frame();
    }
    expect(seen).toEqual(['||断面図: 吸気', 'intake-ignition||断面図: 燃焼中、吸気中の着火', 'intake-ignition+backflow|バックファイア 7.8 mg|断面図: 燃焼中、吸気中の着火、バックファイア 7.8 mg']);
    settle();
  });

  it('戻る動きの間も同じ。火の付いた角度を逆に通ると、炎が消える', () => {
    show();
    choose('backfire-1');
    step(3);
    press('1/200');
    press('◀ Step Back');
    const seen: string[] = [];
    for (let count = 0; count < 5000 && seen.length < 2; count += 1) {
      frame();
      const now = `${marks().join('+')}|${news().join()}`;
      if (seen.at(-1) !== now) seen.push(now);
    }
    expect(seen).toEqual(['intake-ignition|', '|']);
    settle();
    expect([meter('角度'), marks(), news()]).toEqual(['30°', [], []]);
  });

  it('Run の間は、炎だけが出て、止めると、着いた区間の矢印と量が出る', () => {
    show();
    choose('backfire-1');
    press('1/200');
    press('▶ Run');
    const seen = new Set<string>();
    for (let count = 0; !history().startsWith('4 '); count += 1) {
      if (count > 5000) throw new Error('4 区間目に着かない');
      frame();
      seen.add(`${marks().join('+')}|${news().join()}`);
    }
    expect([...seen]).toEqual(['|', 'intake-ignition|']);
    press('⏸ Pause');
    settle();
    expect(marks()).toContain('backflow');
    expect(news()[0]).toMatch(/^バックファイア \d\.\d mg$/);
  });

  it('操作の記録で止まっているときは、前の区間のものを出さない（ほかの印と同じ）', () => {
    show();
    choose('backfire-1');
    step(3);
    slide('負荷', 5);
    settle();
    expect([history(), meter('角度'), marks(), news()]).toEqual(['4 / 4', '45°', [], []]);
    press('◀ Step Back');
    settle();
    expect(marks()).toEqual(['intake-ignition', 'backflow']);
  });

  it('直噴では、吸気弁が閉じた区間に、噴射の印と量が出る。量は、着いてから', () => {
    show();
    choose('backfire-1');
    supplyBy('direct');
    step(14);
    press('1/200');
    press('Step ▶');
    const seen: string[] = [];
    for (let count = 0; count < 5000; count += 1) {
      const now = `${marks().join('+')}|${news().join()}`;
      if (seen.at(-1) !== now) seen.push(now);
      if (seen.length === 3) break;
      frame();
    }
    expect(seen).toEqual(['|', 'plume|', 'plume|水素 6.4 mg']);
    settle();
    expect([meter('角度'), label(), parts('mist').length]).toEqual(['225°', '断面図: 圧縮、水素 6.4 mg', 0]);
    step(1);
    expect([marks(), news()]).toEqual([[], []]);
  });

  it('直噴でも、火花を切ると、残った水素に、次の吸気で火が付いて、バックファイアが起きる（2cR-05、付録 F.3）', () => {
    show();
    choose('backfire-1');
    supplyBy('direct');
    fireEvent.click(screen.getByRole('checkbox', { name: '点火する' }));
    settle();
    step(49);
    expect([meter('角度'), marks(), news()]).toEqual(['15°', ['intake-ignition', 'backflow'], ['バックファイア 0.5 mg']]);
  });
});

describe('断面図の部品だけを描く（UI-01・UI-18）', () => {
  const engine = sampleEngine('backfire-1');
  const draw = (language: Language, options: Partial<Parameters<typeof Cutaway>[0]>) => {
    const state = withState(initialState(engine), { angle: 45, omega: 150 });
    const { container, unmount } = render(<Cutaway engine={engine} shown={{ position: 1, state, events: [], elapsed: null }} cylinder={0} size={{ width: 460, height: 420 }} isSmall={false} strongest={null} returned={7.8e-6} text={TEXTS[language]} {...options} />);
    const lines = [...container.querySelectorAll('[data-part="port-news"]')];
    const result = { lines: lines.map(({ textContent }) => textContent), ys: lines.map((each) => Number(each.getAttribute('y'))), name: container.querySelector('svg')!.getAttribute('aria-label'), arrow: container.querySelectorAll('[data-part="backflow"]').length, plume: container.querySelectorAll('[data-part="plume"]').length };
    unmount();
    return result;
  };

  it('0.1 mg に届かなければ、矢印も文字も、読み上げの名前も出さない（AD-45）', () => {
    for (const [returned, arrow] of [[null, 0], [0, 0], [0.99e-7, 0], [1e-7, 1]] as const) {
      const { arrow: drawn, lines, name } = draw('ja', { returned });
      expect([returned, drawn, lines, name]).toEqual([returned, arrow, arrow === 1 ? ['バックファイア 0.1 mg'] : [], arrow === 1 ? '断面図: 吸気、バックファイア 0.1 mg' : '断面図: 吸気']);
    }
  });

  it('狭い欄では、名前と量を 2 行に分ける。小さい図では、文字を出さず、矢印は出す。読み上げの名前は変わらない', () => {
    // 幅 320・高さ 568 の窓の欄
    const narrow = { width: 280, height: 210 };
    expect([draw('ja', {}).lines, draw('ja', { size: narrow }).lines, draw('ja', { isSmall: true }).lines]).toEqual([['バックファイア 7.8 mg'], ['バックファイア', '7.8 mg'], []]);
    expect([draw('ja', { isSmall: true }).arrow, draw('ja', { size: narrow }).name, draw('ja', { isSmall: true }).name]).toEqual([1, ...Array.from({ length: 2 }, () => '断面図: 吸気、バックファイア 7.8 mg')]);
    expect(draw('en', {}).lines).toEqual(['Backfire 7.8 mg']);
  });

  it('同じ区間で噴いて、戻ってもいれば、上から順に、重ねずに並べる', () => {
    const direct = build('backfire-1', { ...settingsOf('backfire-1'), supply: 'direct' }).engine;
    const events: readonly EngineEvent[] = [{ kind: 'injection', angle: 40, cylinder: 0, injected: 7.8e-6 }];
    const state = withState(initialState(direct), { angle: 45, omega: 150 });
    for (const [size, lines] of [[{ width: 460, height: 420 }, ['水素 7.8 mg', 'バックファイア 7.8 mg']], [{ width: 280, height: 210 }, ['水素 7.8 mg', 'バックファイア', '7.8 mg']]] as const) {
      const drawn = draw('ja', { engine: direct, shown: { position: 1, state, events, elapsed: null }, size });
      expect([drawn.lines, drawn.plume]).toEqual([lines, 1]);
      expect(drawn.ys.every((y, i) => i === 0 || y - drawn.ys[i - 1]! > 10)).toBe(true);
    }
  });
});

describe('波形（UI-05・UI-18）', () => {
  it('吸気中の着火の印が、付いた角度に出る。名前は、いちばん新しいものだけ', () => {
    show();
    press('波形');
    choose('backfire-1');
    step(2);
    expect([parts('ignition-angle', WAVE), named()]).toEqual([[], []]);
    step(1);
    expect([opacities('ignition-angle'), named()]).toEqual([['1'], ['吸気中の着火']]);
    step(21);
    const xs = parts('ignition-angle', WAVE).map(xOf);
    // 31.2°・77.9°・134.2°・204.1°（付録 F.3）。いまの角度の点の場所から、角度に直す
    const here = (): number => Number(part('here', WAVE)!.getAttribute('cx'));
    const [x360] = [here()];
    press('◀ Step Back');
    settle();
    const perDegree = (x360 - here()) / 15;
    expect(xs.map((x) => Math.round((360 - (x360 - x) / perDegree) * 2) / 2)).toEqual([31, 78, 134, 204]);
    expect(named()).toHaveLength(1);
    // 次のサイクルでは、前の 720° の印を薄くする
    step(28);
    expect([meter('角度'), opacities('ignition-angle')]).toEqual(['45°', ['0.45', '1', '1', '1', '1']]);
  });

  it('直噴では、噴いた角度に「水素の噴射」。火花を切ると、吸気中の着火と並ぶ', () => {
    show();
    choose('backfire-1');
    supplyBy('direct');
    fireEvent.click(screen.getByRole('checkbox', { name: '点火する' }));
    settle();
    press('波形');
    step(14);
    expect([parts('injection-angle', WAVE), named()]).toEqual([[], []]);
    step(1);
    expect([parts('injection-angle', WAVE).length, parts('ignition-angle', WAVE).length, named()]).toEqual([1, 0, ['水素の噴射']]);
    step(34);
    expect([opacities('injection-angle'), opacities('ignition-angle'), named()]).toEqual([['1'], ['1'], ['吸気中の着火']]);
    step(14);
    expect([meter('角度'), opacities('injection-angle'), opacities('ignition-angle'), named()]).toEqual(['225°', ['0.45', '1'], ['1'], ['水素の噴射']]);
  });

  it('アイドルでは、印が無い。印の行は、2 つの水素の実験にある。着火待ちの帯は無い', () => {
    show();
    press('波形');
    select('波形の縦軸', 'pressure');
    const top = (): number => Number(/^M\S+ (\S+)V/.exec(figure(WAVE).querySelector('path.stroke-here')!.getAttribute('d')!)![1]);
    for (const id of [...PLAIN.slice(0, 2), ...HYDROGEN]) {
      choose(id);
      step(5);
      expect([id, top(), parts('ignition-angle', WAVE).length, parts('wait', WAVE)]).toEqual([id, HYDROGEN.includes(id) ? 70 : 56, id === 'backfire-1' ? 1 : 0, []]);
    }
  });

  it('動いている間、印は、起きるまで出ない（2cB-07）', () => {
    show();
    press('波形');
    choose('backfire-1');
    step(2);
    press('1/200');
    press('Step ▶');
    const at = (): number => Number(part('here', WAVE)!.getAttribute('cx'));
    let first: readonly [number, number] | null = null;
    for (let count = 0; count < 5000 && first === null; count += 1) {
      const [mark] = parts('ignition-angle', WAVE);
      if (mark !== undefined) first = [at(), xOf(mark)];
      else frame();
    }
    // 出たのは、いまの点が、印の所に着いてから。1 回の描画で進むのは、0.2° に届かない
    expect(first![0] >= first![1]).toBe(true);
    expect(first![0] - first![1]).toBeLessThan(1);
    settle();
  });

  it('狭い図で、印のあいだに名前が入らなければ、短い名前にする。どの幅でも、名前は、ほかの印に重ならない（UI-01）', () => {
    const player = createPlayer(build('backfire-1', { ...settingsOf('backfire-1'), supply: 'direct', spark: false }).engine);
    for (let i = 0; i < 49; i += 1) player.step();
    const { position, state, events } = player.record;
    const span = createRecent(player).at(position);
    for (const [language, long, short] of [['ja', '吸気中の着火', '着火'], ['en', 'Intake ignition', 'Lit']] as const) {
      const seen = new Set<string>();
      for (let width = 260; width <= 900; width += 20) {
        const { container, unmount } = render(<WaveChart engine={player.engine} shown={{ position, state, events, elapsed: null }} cylinder={0} span={span} wave="torque" size={{ width, height: 300 }} isSmall={false} text={TEXTS[language]} />);
        const name = container.querySelector('[data-part="ignition-name"]')!;
        const [x, wide] = [Number(name.getAttribute('x')), widthOf(name.textContent)];
        const from = name.getAttribute('text-anchor') === 'start' ? x : x - wide;
        const others = [...container.querySelectorAll('[data-part="ignition-angle"], [data-part="injection-angle"]')].map(xOf);
        expect([language, width, others.length, others.some((each) => each + 7 > from && each - 7 < from + wide)]).toEqual([language, width, 2, false]);
        seen.add(name.textContent);
        unmount();
      }
      expect([...seen]).toEqual([short, long]);
    }
  });

  it('読み上げの名前に、いちばん新しい印を足す', () => {
    show();
    press('波形');
    select('波形の縦軸', 'pressure');
    choose('backfire-1');
    step(3);
    expect(figure(WAVE).getAttribute('aria-label')).toBe('波形: 圧力、31.2° で吸気中の着火');
    press('English');
    expect(figure(WAVE).getAttribute('aria-label')).toBe('Waveform: Pressure, Intake ignition at 31.2°');
    press('日本語');
    choose('hydrogen-idle-1');
    step(3);
    expect(figure(WAVE).getAttribute('aria-label')).toBe('波形: 圧力');
  });
});

describe('この段で作っていないもの（8.10 の 3・4 まで）', () => {
  it('値の欄・「直前へ」・前と後・解説に、自然着火とノッキングのものを出さない', () => {
    show();
    for (const id of HYDROGEN) {
      choose(id);
      step(25);
      press('値');
      expect(values().textContent).not.toMatch(/着火の遅れ|着火の進み|オクタン価/);
      // 前と後の表は、組み替えると出る
      supplyBy('direct');
      step(25);
      press('前と後');
      const rows = [...values().querySelectorAll('tr')].map((row) => row.textContent);
      expect([id, rows.length > 5, rows.filter((row) => /ノッキング|着火の遅れ/.test(row))]).toEqual([id, true, []]);
      expect([id, screen.queryByRole('button', { name: 'ノッキング' }), screen.queryByRole('button', { name: '自然着火' })]).toEqual([id, null, null]);
      expect(region('解説').textContent).not.toMatch(/ノッキング|軽油|オクタン価|自然着火/);
    }
  });

  it('できごとの行には、「吸気中の着火」と「水素の噴射」を書く（GEN-04）', () => {
    show();
    choose('backfire-1');
    step(3);
    expect(region('解説').textContent).toContain('吸気中の着火');
    supplyBy('direct');
    step(15);
    expect(region('解説').textContent).toContain('水素の噴射');
    expect(region('解説').textContent).not.toContain('軽油');
    press('English');
    expect(document.body.textContent).toContain('hydrogen injection');
  });

  it('URL のコピーを押すと、URL にできないと知らせる（8.7）', () => {
    show();
    choose('backfire-1');
    step(3);
    press('URL をコピー');
    expect(document.body.textContent).toContain(TEXTS.ja.share.tooFar);
  });
});

describe('水素の実験でも、値が壊れない（UI-05）', () => {
  it.each(HYDROGEN.flatMap((id) => (['port', 'direct'] as const).flatMap((way) => (['torque', 'temperature'] as const).map((wave) => [id, way, wave] as const))))('%s・%s: 波形（%s）と、残りの図を動かしても、NaN や無限大が出ない', (id, way, wave) => {
    show();
    choose(id);
    if (way === 'direct') supplyBy(way);
    press('波形');
    select('波形の縦軸', wave);
    if (wave === 'temperature') press('PV 線図');
    press('1/10');
    press('▶ Run');
    for (let count = 0; count < 60; count += 1) {
      frame(100);
      expect(document.body.innerHTML).not.toMatch(/NaN|Infinity|undefined|∞/);
    }
    expect(slider('履歴').max).not.toBe('0');
  });
});
