import { fireEvent, render, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { type Engine, initialState, inspect, type State } from '../../src/engine';
import { build, type Settings, settingsOf, SLIPS } from '../../src/share/experiment';
import { type Language, TEXTS } from '../../src/text';
import { createPlayer, type Player } from '../../src/ui/model/player';
import { createRecent } from '../../src/ui/model/recent';
import { widthOf } from '../../src/ui/panels/chart';
import { Cutaway } from '../../src/ui/panels/Cutaway';
import { WaveChart } from '../../src/ui/panels/WaveChart';
import { BELT, SAMPLE_IDS, withState } from '../helpers';
import { choose, figure, history, meter, part, press, reason, region, select, settle, show, slide } from './page';
import { setCalm } from './setup';

// ベルトのずれの実験の、選ぶ欄・組み替え・断面図・波形（docs/architecture.md 9.4・9.5、UI-19）。

const WAVE = /^(波形|Waveform)/;
const label = (): string => figure().getAttribute('aria-label')!;
const parts = (name: string, of?: RegExp): readonly Element[] => [...figure(of).querySelectorAll(`[data-part="${name}"]`)];
const writtenIn = (of: Element): readonly string[] => [...of.querySelectorAll('[data-part="closeup-text"]')].map(({ textContent }) => textContent);
/** 拡大図の下の、揚程とすき間 */
const written = (): readonly string[] => writtenIn(figure());
function step(count: number): void {
  for (let i = 0; i < count; i += 1) press('Step ▶');
  settle();
}
const changes = (): string => region('標準と違う値').textContent;
const values = (): HTMLElement => region('値の欄');
const slip = (name: RegExp = /^ベルトのずれ/): HTMLSelectElement => within(values()).getByRole<HTMLSelectElement>('combobox', { name });
const slipOrNull = (): HTMLElement | null => within(values()).queryByRole('combobox', { name: /^ベルトのずれ/ });
const APPLY = 'この値で、始めからやり直す';
/** 組み替えの欄で、ずれを替えて、始めからやり直す */
function slipBy(teeth: number): void {
  press('組み替え');
  fireEvent.change(slip(), { target: { value: String(teeth) } });
  press(APPLY);
}
const rebuilt = (settings: Partial<Settings>): Engine => build(BELT, { ...settingsOf(BELT), ...settings }).engine;
const playerAt = (engine: Engine, steps: number): Player => {
  const player = createPlayer(engine);
  for (let i = 0; i < steps; i += 1) player.step();
  player.seek(player.latest);
  return player;
};

describe('組み替え（UI-08・UI-14、9.4）', () => {
  it('「ベルトのずれ」と、拡大図は、この実験にだけ出る（SHR-05）', () => {
    show();
    press('組み替え');
    for (const id of SAMPLE_IDS) {
      choose(id);
      const isBelt = id === BELT;
      expect([id, slipOrNull() !== null, parts('closeup').length, region('断面図').textContent.includes(TEXTS.ja.cutaway.belt.note), region('断面図').textContent.includes(TEXTS.ja.cutaway.note)]).toEqual([id, isBelt, Number(isBelt), isBelt, !isBelt]);
      if (!isBelt) expect(label()).not.toMatch(/すき間|衝突/);
    }
  });

  it('選ぶ欄は、いちばん早いほうから遅れるほうへ、17 個。始め方の「回転中から」は、排気の初め。どちらの言語でも', () => {
    show();
    choose(BELT);
    press('組み替え');
    const names = (name: RegExp): readonly string[] => [...within(values()).getByRole<HTMLSelectElement>('combobox', { name }).options].map(({ textContent }) => textContent);
    expect([slip().value, [...slip().options].map(({ value }) => Number(value))]).toEqual(['5', SLIPS]);
    expect(names(/^ベルトのずれ/)).toEqual(['8', '7', '6', '5', '4', '3', '2', '1'].map((teeth) => `${teeth} コマ早い`).concat('ずれなし', ['1', '2', '3', '4', '5', '6', '7', '8'].map((teeth) => `${teeth} コマ遅れ`)));
    expect(names(/^始め方/)).toEqual(['回転中から（排気の初め）', 'キックから（圧縮の初め）']);
    choose('idle-1');
    expect(names(/^始め方/)[0]).toBe('回転中から（吸気の上死点）');
    choose(BELT);
    press('English');
    const { en } = TEXTS;
    const english = (name: string): readonly string[] => [...within(region(en.tabs.title)).getByRole<HTMLSelectElement>('combobox', { name: new RegExp(`^${name}`) }).options].map(({ textContent }) => textContent);
    expect(english('Belt slip').slice(6, 11)).toEqual(['2 teeth early', '1 tooth early', 'No slip', '1 tooth late', '2 teeth late']);
    expect(english(en.settings.names.from)[0]).toBe('Running (start of exhaust)');
  });

  it('組み替えると、始めからになり、標準と違う値に出る。戻すと「ずれなし」になり、行も消える', () => {
    show();
    choose(BELT);
    step(3);
    slipBy(-1);
    expect([history(), changes()]).toEqual(['0 / 0', expect.stringContaining('ベルトのずれ 1 コマ早い（標準 ずれなし）')]);
    press('戻して始めから: ベルトのずれ');
    expect([slip().value, history(), changes().includes('ベルトのずれ')]).toEqual(['0', '0 / 0', false]);
  });

  it('5 つの「標準と違う値」は、どの順で戻しても、1 つも並ばなくなる', () => {
    show();
    const buttons = ['戻して始めから: はずみ車の慣性', '戻して始めから: ベルトのずれ', '戻して始めから: 初めの回転数', '戻す: 絞り', '戻す: 負荷'];
    const orders = [...buttons.map((_, i) => [...buttons.slice(i), ...buttons.slice(0, i)]), [...buttons].reverse()];
    for (const order of orders) {
      choose('idle-1');
      choose(BELT);
      expect(within(region('標準と違う値')).getAllByRole('button')).toHaveLength(5);
      for (const name of order) press(name);
      settle();
      // 組み替えの後に絞りか負荷を戻すと、初めの値の行に替わる（5.11）。どれか 1 つを戻せば、始めからになって、一度に無くなる
      const rest = within(region('標準と違う値')).queryAllByRole('button').map((each) => each.getAttribute('aria-label')!);
      for (const name of rest) expect(name).toMatch(/^戻して始めから: (絞り|負荷)の初めの値$/);
      const lastRebuild = Math.max(...order.map((name, i) => (name.startsWith('戻して始めから') ? i : -1)));
      expect([order[0], rest.length]).toEqual([order[0], order.length - 1 - lastRebuild]);
      if (rest.length > 0) press(rest[0]!);
      expect([order[0], changes()]).toEqual([order[0], '標準と違う値: なし']);
    }
  });

  it('5 コマのうち、ずれだけを戻せば、当たらずに回り続ける', () => {
    show();
    choose(BELT);
    press('戻して始めから: ベルトのずれ');
    press('10 サイクル');
    settle();
    expect([history(), parts('collision').length, label().includes('のすき間')]).toEqual(['480 / 480', 0, true]);
  });
});

describe('断面図（UI-03・UI-19、9.5）', () => {
  it('始まりから当たるまで、図の数値と、読み上げが、同じすき間を書く', () => {
    show();
    choose(BELT);
    const seen: string[] = [];
    for (let i = 0; i <= 11; i += 1) {
      if (i > 0) step(1);
      const [lift, gap] = written();
      expect(written()).toHaveLength(2);
      const valve = lift!.startsWith('吸気弁') ? '吸気弁' : '排気弁';
      if (i < 11) expect([i, label().endsWith(`${valve}の${gap}`), parts('collision').length, part('turning')]).toEqual([i, true, 0, null]);
      seen.push(`${meter('角度')} ${lift} ${gap}`);
    }
    // 540° では、まだどちらの弁も開いていない（ずれた分、遅れて開く）
    expect([seen[0], seen[10], seen[11]]).toEqual(['540° 排気弁の揚程 0.00 mm すき間 72.22 mm', '690° 排気弁の揚程 9.00 mm すき間 3.68 mm', '705.0° 排気弁の揚程 8.63 mm 衝突 0.00 mm']);
  });

  it('当たったら、弁に「×」、向きの矢印の代わりに「衝突」。読み上げは、すき間の代わりに書く。帯は描かない', () => {
    show();
    choose(BELT);
    step(10);
    expect([parts('arrow').length, parts('closeup-gap').length]).toEqual([1, 1]);
    step(1);
    expect([parts('arrow').length, parts('closeup-gap').length, parts('collision').length, part('turning')?.textContent]).toEqual([0, 0, 1, '衝突']);
    expect(label()).toBe('断面図: 排気、排気弁がピストンに衝突');
    expect(reason()).toBe('');
    // 弁の下の面と、ピストンの上の面が、図でも拡大図でも、同じ高さにある
    const y = (name: string, axis = 'y'): number => Number(part(name)!.getAttribute(axis));
    const shift = (name: string): number => Number(/translate\(\S+ (\S+?)\)/.exec(part(name)!.getAttribute('transform')!)![1]);
    expect([shift('exhaust') - y('piston'), shift('closeup-valve') - y('closeup-crown')]).toEqual([expect.closeTo(0, 6), expect.closeTo(0, 5)]);
    // 小さい図では、拡大図と文字を出さず、「×」は大きくする
    press('波形');
    expect([parts('closeup').length, parts('collision').length, part('collision')!.getAttribute('transform'), label()]).toEqual([0, 1, expect.stringContaining('scale(1.6)'), '断面図: 排気、排気弁がピストンに衝突']);
    press('English');
    expect(figure(/^Cutaway/).getAttribute('aria-label')).toContain('exhaust valve hit the piston');
  });

  it('早まる向きでは、吸気弁が当たる。計算のすき間は 0 よりわずかに大きいが、0.00 mm と書く（2dB-02）', () => {
    show();
    choose(BELT);
    slipBy(-5);
    step(12);
    expect([meter('角度'), written(), label()]).toEqual(['716.9°', [expect.stringMatching(/^吸気弁の揚程 \d\.\d\d mm$/), '衝突 0.00 mm'], '断面図: 排気、吸気弁がピストンに衝突']);
  });

  it('当たった後、Step Back で戻って、もう一度 Step しても、同じ図になる。「視差効果を減らす」でも同じ', () => {
    show();
    choose(BELT);
    step(11);
    const drawn = (): string => figure().innerHTML.replace(/_r_[0-9a-z]+_/g, 'id');
    const [hit, before] = [drawn(), ((): string => (press('◀ Step Back'), settle(), drawn()))()];
    expect(before).not.toBe(hit);
    step(1);
    expect(drawn()).toBe(hit);
    setCalm(true);
    press('◀ Step Back');
    settle();
    expect(drawn()).toBe(before);
    step(1);
    expect(drawn()).toBe(hit);
  });

  it('当たった後に操作しても、図の衝突は変わらない。もう一度押すと、記録は増えない', () => {
    show();
    choose(BELT);
    step(11);
    slide('負荷', 0);
    settle();
    expect([history(), written()[1], part('turning')?.textContent, parts('collision').length]).toEqual(['12 / 12', '衝突 0.00 mm', '衝突', 1]);
    step(1);
    expect(history()).toBe('12 / 12');
  });
});

describe('断面図の部品だけを描く（UI-01・UI-19）', () => {
  const SIZE = { width: 460, height: 420 };
  const draw = (engine: Engine, state: State, options: Partial<Parameters<typeof Cutaway>[0]> = {}) => {
    const { container, unmount } = render(<Cutaway engine={engine} shown={{ position: 1, state, events: [], elapsed: null }} cylinder={0} size={SIZE} isSmall={false} strongest={null} returned={null} text={TEXTS.ja} {...options} />);
    const svg = container.querySelector('svg')!.cloneNode(true) as SVGSVGElement;
    unmount();
    return svg;
  };
  const closeupOf = (svg: SVGSVGElement): string => svg.querySelector('[data-part="closeup"]')!.innerHTML.replace(/_r_[0-9a-z]+_/g, 'id');
  const at = (engine: Engine, angle: number, omega = 100): State => withState(initialState(engine), { angle, omega });

  it('同じ角度なら、正転でも逆転でも、同じ拡大図になる', () => {
    const engine = rebuilt({ slip: 4 });
    for (const angle of [0, 15, 359.999999, 360, 600, 705, 711.7]) expect(closeupOf(draw(engine, at(engine, angle)))).toBe(closeupOf(draw(engine, at(engine, angle, -100))));
  });

  it.each<[string, Partial<Settings>, number, 'intake' | 'exhaust']>([
    ['遅れて、排気弁が狭い', { slip: 4 }, 690, 'exhaust'],
    ['遅れて、排気弁が当たった', { slip: 5 }, 704.980649, 'exhaust'],
    ['早まって、吸気弁が狭い', { slip: -4 }, 15, 'intake'],
    ['早まって、吸気弁が当たった', { slip: -5 }, 716.902589, 'intake'],
  ])('%s: 点線の先は、拡大している弁の、下の面の左の端（2dD-06）', (_, changes, angle, valve) => {
    const engine = rebuilt(changes);
    const svg = draw(engine, at(engine, angle));
    const placeOf = (name: string): readonly number[] => /^translate\((\S+) (\S+)\)$/.exec(svg.querySelector(`[data-part="${name}"]`)!.getAttribute('transform')!)!.slice(1).map(Number);
    const [x, y] = placeOf(valve) as [number, number];
    const [, endX, endY] = /L(\S+) (\S+)$/.exec(svg.querySelector('[data-part="closeup-link"]')!.getAttribute('d')!)!.map(Number) as [number, number, number];
    expect(inspect(engine, at(engine, angle)).valves![valve].lift * 1000).toBeGreaterThan(5);
    // 弁の傘の半分の幅は 13 mm。線は、1 mm だけ手前で止まる
    expect([endX, endY]).toEqual([expect.closeTo(x - 13 - 1, 9), expect.closeTo(y, 9)]);
    expect(svg.querySelector('[data-part="closeup-text"]')!.textContent).toContain(TEXTS.ja.valves.lifts[valve]);
  });

  it('すき間が 3 mm より狭ければ、幅の広い帯。3 mm ちょうどからは、まん中の線', () => {
    const engine = rebuilt({ slip: 4 });
    const wideAt = (angle: number): readonly [number, number] => {
      const state = at(engine, angle);
      const { intake, exhaust } = inspect(engine, state).valves!;
      const band = draw(engine, state).querySelector('[data-part="closeup-gap"]')!;
      return [Math.min(intake.clearance, exhaust.clearance) * 1000, Number(band.getAttribute('width'))];
    };
    for (let angle = 660; angle < 720; angle += 2.5) {
      const [clearance, width] = wideAt(angle);
      expect([angle, width]).toEqual([angle, clearance < 3 ? 62 : 3]);
    }
    // 排気弁のすき間が 3 mm になる角度を、挟んで求める
    let [wide, narrow] = [660, 705];
    for (let i = 0; i < 60; i += 1) {
      const middle = (wide + narrow) / 2;
      if (wideAt(middle)[0] >= 3) wide = middle;
      else narrow = middle;
    }
    expect([wideAt(wide), wideAt(narrow)]).toEqual([[expect.closeTo(3, 9), 3], [expect.closeTo(3, 9), 62]]);
  });

  it('当たっていなければ、すき間がどれだけ狭くても、帯を、弁より後に、1 ピクセル以上の太さで描く', () => {
    const engine = rebuilt({ slip: 2, ratio: 22.96 });
    let tightest = Infinity;
    for (let angle = 700; angle < 720; angle += 0.25) {
      const svg = draw(engine, at(engine, angle));
      const [band, valve] = ['gap', 'valve'].map((name) => svg.querySelector(`[data-part="closeup-${name}"]`)!) as [Element, Element];
      const scale = SIZE.height / Number(svg.getAttribute('viewBox')!.split(' ')[3]);
      expect(Number(band.getAttribute('height')) * Math.min(scale, SIZE.width / Number(svg.getAttribute('viewBox')!.split(' ')[2]))).toBeGreaterThan(1 - 1e-9);
      expect(valve.compareDocumentPosition(band) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(writtenIn(svg)[1]).not.toContain(' 0.00');
      tightest = Math.min(tightest, inspect(engine, at(engine, angle)).valves!.exhaust.clearance);
    }
    expect(tightest).toBeLessThan(1e-5);
  });

  // 幅 320 の窓、低い窓、縦長の窓、ふつうの窓の、断面図の大きさ
  it.each([[288, 193], [282, 135], [342, 711], [840, 423], [460, 420]])('幅 %d・高さ %d の図で、拡大図の枠と文字が、図の外に出ない。圧縮比 4 と 25、バランサー軸の有無、2 つの言語', (width, height) => {
    for (const ratio of [4, 10, 25]) for (const shaft of [0, 1]) for (const teeth of [0, 2, 5, -5]) {
      const player = playerAt(rebuilt({ ratio, shaft, slip: teeth }), 14);
      for (const language of ['ja', 'en'] as const satisfies readonly Language[]) {
        for (const position of [0, 8, player.latest]) {
          const svg = draw(player.engine, player.recordAt(position).state, { size: { width, height }, text: TEXTS[language] });
          const [left, top, across, tall] = svg.getAttribute('viewBox')!.split(' ').map(Number) as [number, number, number, number];
          const place = `圧縮比 ${ratio}・軸 ${shaft}・${teeth} コマ・${language}・${position}`;
          const frame = svg.querySelector('[data-part="closeup-frame"]')!;
          const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((name) => Number(frame.getAttribute(name))) as [number, number, number, number];
          expect([x > left, y > top, x + w < -35, y + h < top + tall, w > 40, h >= 44], place).toEqual(Array(6).fill(true));
          const zoom = svg.querySelector('[data-part="closeup-zoom"]')!;
          const font = Number(zoom.getAttribute('font-size'));
          const scale = Math.min(width / across, height / tall);
          expect([font * scale > 11.9, zoom.textContent], place).toEqual([true, '×3']);
          expect(Number(zoom.getAttribute('x')) - font, place).toBeGreaterThan(left);
          const lines = [...svg.querySelectorAll('[data-part="closeup-text"]')];
          for (const line of lines) {
            expect(Number(line.getAttribute('x')) - (widthOf(line.textContent) * font) / 12, `${place} ${line.textContent}`).toBeGreaterThan(left);
            expect(Number(line.getAttribute('y')), place).toBeLessThan(top + tall);
            // バランサー軸のおもり（中心の高さ 0）に、重ならない
            if (shaft > 0) expect(Number(line.getAttribute('y')), place).toBeLessThanOrEqual(-24 + 1e-9);
          }
          expect(lines.map(({ textContent }) => textContent).join(''), place).toMatch(/\d\.\d\d mm.*\d\.\d\d mm/);
        }
      }
    }
  });
});

describe('波形（UI-05・UI-19、9.5）', () => {
  const xOf = (element: Element): number => Number(/translate\((\S+) /.exec(element.getAttribute('transform')!)![1]);
  /** 弁の棒の、両端の横の場所 */
  const barsOf = (name: string): readonly number[] => parts(name, WAVE).flatMap((each) => /^M(\S+) \S+H(\S+)$/.exec(each.getAttribute('d')!)!.slice(1).map(Number));

  it('弁の棒は、ずれた分だけ右へ動く。ほかの行は動かない', () => {
    show();
    choose(BELT);
    slipBy(0);
    press('波形');
    const [from, to] = [barsOf('intake-open'), barsOf('intake-open')];
    expect(from).toEqual(to);
    const plain = { intake: barsOf('intake-open'), exhaust: barsOf('exhaust-open'), spark: xOf(part('spark-angle', WAVE)!) };
    // 吸気 −10°〜220° は、0° をまたぐので 2 本。排気 500°〜730° も 2 本
    expect([plain.intake.length, plain.exhaust.length]).toEqual([4, 4]);
    // 0° と 720° の場所から、1° の幅を求める
    const degree = (Math.max(...plain.intake) - Math.min(...plain.intake)) / 720;
    slipBy(1);
    press('波形');
    const late = { intake: barsOf('intake-open'), exhaust: barsOf('exhaust-open'), spark: xOf(part('spark-angle', WAVE)!) };
    // 吸気 5°〜235° は 1 本になる。排気 515°〜745°
    expect(late.intake).toEqual([expect.closeTo(Math.min(...plain.intake) + 5 * degree, 6), expect.closeTo(Math.min(...plain.intake) + 235 * degree, 6)]);
    expect(late.exhaust).toHaveLength(4);
    expect(Math.min(...late.exhaust.filter((x) => x > Math.min(...plain.intake) + 100 * degree)) - Math.min(...plain.exhaust.filter((x) => x > Math.min(...plain.intake) + 100 * degree))).toBeCloseTo(15 * degree, 6);
    expect(late.spark).toBe(plain.spark);
  });

  it('当たったら、起きたことの行に、「×」と名前。当たる前と、ほかの実験には無い', () => {
    show();
    choose(BELT);
    press('波形');
    const names = (): readonly string[] => parts('ignition-name', WAVE).map(({ textContent }) => textContent);
    step(10);
    expect([parts('collision-angle', WAVE).length, names()]).toEqual([0, []]);
    step(1);
    expect([parts('collision-angle', WAVE).length, names()]).toEqual([1, ['衝突']]);
    // 縦軸を替えても、操作しても、残る
    select('波形の縦軸', 'pressure');
    slide('負荷', 0);
    settle();
    expect([history(), parts('collision-angle', WAVE).length, names()]).toEqual(['12 / 12', 1, ['衝突']]);
    press('◀ Step Back');
    press('◀ Step Back');
    settle();
    expect(names()).toEqual([]);
  });

  const drawWave = (player: Player, position = player.latest) => {
    player.seek(position);
    const { container, unmount } = render(<WaveChart engine={player.engine} shown={player.shown} span={createRecent(player).at(position)} cylinder={0} wave="torque" size={{ width: 840, height: 423 }} isSmall={false} text={TEXTS.ja} />);
    const svg = container.querySelector('svg')!.cloneNode(true) as SVGSVGElement;
    unmount();
    return svg;
  };
  const markOf = (svg: SVGSVGElement): number => xOf(svg.querySelector('[data-part="collision-angle"]')!);
  /** いまの点の、横の場所 */
  const hereOf = (svg: SVGSVGElement): number => {
    const here = svg.querySelector('[data-part="here"]')!;
    return Number(here.getAttribute('cx') ?? xOf(here));
  };

  it('印の場所は、当たった角度。ちょうど 0° で当たったら、右の端の 720° に描き、いまの点も、そこにある（2dR-06）', () => {
    const [late, edge] = [playerAt(rebuilt({}), 14), playerAt(rebuilt({ slip: -5, ratio: 9.58483698 }), 14)];
    expect([late.record.state.angle, edge.record.state.angle, edge.record.state.cycle]).toEqual([704.980649, 0, 1]);
    const right = markOf(drawWave(edge));
    const left = Math.min(...[...drawWave(edge).querySelectorAll('[data-part="intake-open"]')].map((each) => Number(/^M(\S+)/.exec(each.getAttribute('d')!)![1])));
    // 5 コマ早い吸気弁は 635°〜145° なので、左の端が 0° になる
    expect(markOf(drawWave(late))).toBeCloseTo(left + ((right - left) * 704.980649) / 720, 6);
    expect(hereOf(drawWave(edge))).toBeCloseTo(right, 6);
  });

  it('小さい波形と、大きくても低い波形では、衝突の印も、ほかの上の端の印も描かない（7.5、2dD-05）', () => {
    const player = playerAt(rebuilt({}), 14);
    const marksIn = (size: { readonly width: number; readonly height: number }, isSmall: boolean): readonly number[] => {
      const { container, unmount } = render(<WaveChart engine={player.engine} shown={player.shown} span={createRecent(player).at(player.latest)} cylinder={0} wave="torque" size={size} isSmall={isSmall} text={TEXTS.ja} />);
      const counts = ['collision-angle', 'intake-open', 'exhaust-open', 'spark-angle'].map((name) => container.querySelectorAll(`[data-part="${name}"]`).length);
      unmount();
      return counts;
    };
    expect(marksIn({ width: 840, height: 423 }, false).every((count) => count > 0)).toBe(true);
    expect([marksIn({ width: 840, height: 423 }, true), marksIn({ width: 840, height: 149 }, false)]).toEqual([[0, 0, 0, 0], [0, 0, 0, 0]]);
  });

  it('衝突した区間の記録が無くても、いまの状態から、同じ所に描く', () => {
    // 0° で当たるほうは、いまの点も、区間の初めの 0° でなく、右の端に出る
    for (const changes of [{}, { slip: -5, ratio: 9.58483698 }]) {
      const { engine, record } = playerAt(rebuilt(changes), 14);
      const opened = createPlayer(engine, { opening: { state: record.state } });
      const [svg, whole] = [drawWave(opened), drawWave(playerAt(engine, 14))];
      expect([opened.latest, markOf(svg), hereOf(svg)]).toEqual([0, markOf(whole), hereOf(whole)]);
    }
  });
});
