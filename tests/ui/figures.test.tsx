import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { initialState, inspect } from '../../src/engine';
import { MODELS } from '../../src/samples';
import { sampleEngine } from '../../src/share/experiment';
import { TEXTS } from '../../src/text';
import { createPlayer } from '../../src/ui/model/player';
import { createRecent } from '../../src/ui/model/recent';
import { Cutaway } from '../../src/ui/panels/Cutaway';
import { PvChart } from '../../src/ui/panels/PvChart';
import { WaveChart } from '../../src/ui/panels/WaveChart';
import { run } from '../helpers';
import { button, choose, figure, history, meter, part, pass, press, region, select, settle, show, slide } from './page';
import { frame, isBooked, setCalm } from './setup';

const WAVE = /^波形/;
const PV = /^PV 線図/;
/** 折れ線の点（ピクセル） */
const pointsOf = (path: Element): (readonly [number, number])[] =>
  [...path.getAttribute('d')!.matchAll(/[ML](\S+) ([^ML]+)/g)].map(([, x, y]) => [Number(x), Number(y)] as const);
/** 濃い線の点。区切りごとに分ける */
const near = (of: RegExp) => [...part('near', of)!.children].map(pointsOf);
const far = (of: RegExp) => [...part('far', of)!.children].map(pointsOf);
const here = (of: RegExp): readonly [number, number] => {
  const dot = part('here', of)!;
  return [Number(dot.getAttribute('cx')), Number(dot.getAttribute('cy'))];
};
const expectClose = (a: readonly number[], b: readonly number[]): void => a.forEach((value, i) => expect(Math.abs(value - b[i]!)).toBeLessThan(0.11));
/** 図の動きを終わらせる。`Run` なら止める */
function settleOrPause(): void {
  if (screen.queryByRole('button', { name: '⏸ Pause' }) !== null) press('⏸ Pause');
  settle();
}
/** 欄の中の表。行ごとの文字 */
const rows = (): string[][] => within(region('値の欄')).getAllByRole('row').map((row) => [...row.children].map(({ textContent }) => textContent));
/** 値の欄の「名前 値」 */
const reading = (name: string): string => within(region('値の欄')).getByText(name, { selector: 'dt' }).nextElementSibling!.textContent;

describe('図を選ぶ（UI-01）', () => {
  it('大きく見る図を選ぶと、残りの 2 つが小さい図になる。小さい図の題には、行程と縦軸の名前も出す', () => {
    show();
    const names = (): string[] => screen.getAllByRole('region').map((each) => each.getAttribute('aria-label')!).filter((name) => /断面図|波形|PV 線図/.test(name));
    const headings = (): string[] => screen.getAllByRole('heading', { level: 2 }).map((each) => each.textContent);
    expect([names(), button('断面図').getAttribute('aria-pressed')]).toEqual([['断面図', '波形', 'PV 線図'], 'true']);
    expect(headings()).toContain('波形: 正味トルク');
    press('波形');
    expect([names(), button('波形').getAttribute('aria-pressed')]).toEqual([['波形', '断面図', 'PV 線図'], 'true']);
    expect(headings()).toContain('断面図: 吸気');
    press('次の行程');
    settle();
    expect(headings()).toContain('断面図: 圧縮');
    press('PV 線図');
    expect(names()).toEqual(['PV 線図', '断面図', '波形']);
  });

  it('図・縦軸・タブは、1 つを替えても、ほかはそのまま', () => {
    show();
    press('波形');
    select('波形の縦軸', 'temperature');
    press('振動');
    press('断面図');
    expect([button('振動').getAttribute('aria-pressed'), figure(WAVE).getAttribute('aria-label')]).toEqual(['true', '波形: 温度']);
    choose('kick-start-1'); // 実験を替えても、見え方は保つ
    expect([button('断面図').getAttribute('aria-pressed'), button('振動').getAttribute('aria-pressed'), figure(WAVE).getAttribute('aria-label')]).toEqual(['true', 'true', '波形: 温度']);
  });

  it('文字は、大きい断面図だけに出す。弁と点火の印は、大きい波形だけに出す', () => {
    show();
    expect([part('gas-name') !== null, part('intake-open', WAVE)]).toEqual([true, null]);
    press('波形');
    expect([part('gas-name'), part('intake-open', WAVE) !== null]).toEqual([null, true]);
  });

  it('見え方を替えても、記録も、動いている図も、つまみの待ち時間も変わらない（UI-04、5.5）', () => {
    const play = (change: () => void): readonly unknown[] => {
      show();
      press('▶ Run');
      pass(20);
      slide('負荷', 5);
      pass(3);
      change();
      pass(40);
      const result = [history(), meter('角度'), meter('回転数'), isBooked()];
      press('⏸ Pause');
      settle();
      document.body.replaceChildren();
      return result;
    };
    const expected = play(() => undefined);
    expect(expected[0]).not.toBe('1 / 1');
    expect(
      play(() => {
        press('波形');
        select('波形の縦軸', 'pressure');
        press('PV 線図');
        press('振動');
      }),
    ).toEqual(expected);
  });
});

describe('波形（UI-05）', () => {
  it('横軸は 0〜720°。10 サイクルの後は、濃い線も薄い線も、1 サイクルぶん', () => {
    show();
    press('波形');
    expect([near(WAVE), far(WAVE)]).toEqual([[], []]);
    const [left] = here(WAVE);
    press('10 サイクル');
    settle();
    const [line, ...rest] = near(WAVE).flat().reduce<(readonly [number, number])[][]>(([all = []], point) => [[...all, point]], []);
    expect(rest).toEqual([]);
    const right = line!.at(-1)![0];
    expect([line![0]![0], far(WAVE).length]).toEqual([left, 1]);
    expectClose(here(WAVE), line!.at(-1)!); // 720° に着いた記録では、いまの位置は右の端
    expect(far(WAVE)[0]!.at(-1)![0]).toBe(right);
    // 半サイクル進めると、濃い線は左の半分に描き直し、その下に前のサイクルが薄く残る
    for (let count = 0; count < 2; count += 1) press('次の行程');
    settle();
    expect(here(WAVE)[0]).toBeCloseTo((left + right) / 2, 0);
    expect(far(WAVE).map((points) => [points[0]![0], points.at(-1)![0]])).toEqual([[here(WAVE)[0], right], [left, here(WAVE)[0]]].map((ends) => ends.map((x) => expect.closeTo(x, 0))));
  });

  it('描いている途中も、波形と PV 線図の線は、いまの位置の点で終わる', () => {
    show();
    const ambient = here(PV)[0];
    for (const name of ['Step ▶', '次の行程', '◀ Step Back', '▶ Run']) {
      press(name);
      for (let count = 0; count < 40; count += 1) {
        frame();
        for (const of of [WAVE, PV]) {
          const lines = near(of);
          if (lines.length === 0) continue;
          expectClose(here(of), lines.at(-1)!.at(-1)!);
          // まだ 1 サイクル目なので、先まで描いていれば、点より右（PV 線図の吸気でも、容積の大きいほう）に出る
          if (meter('角度') !== '0°') expect(Math.max(...lines.flat().map(([x]) => x))).toBeLessThan(here(of)[0] + 0.11);
        }
        if (Number.parseFloat(meter('角度')) > 150) break;
      }
      settleOrPause();
    }
    expect(here(PV)[0]).toBeGreaterThan(ambient);
  });

  it('いまの位置の点の、縦の位置は、計測の値と合う', () => {
    show();
    press('波形');
    select('波形の縦軸', 'speed');
    press('▶ Run');
    pass(150);
    press('⏸ Pause');
    settle();
    // 目盛りの文字の場所から、縦の位置を読む
    const labels = [...figure(WAVE).querySelectorAll('text')].filter((text) => /^[\d,]+$/.test(text.textContent)).map((text) => [Number(text.textContent.replace(',', '')), Number(text.getAttribute('y')) - 4.2] as const);
    const [[low, bottom], [high, top]] = [labels[0]!, labels.at(-1)!];
    const value = low + ((high - low) * (here(WAVE)[1] - bottom)) / (top - bottom);
    expect(value).toBeCloseTo(Number.parseFloat(meter('回転数').replace(',', '')), 0);
  });

  it('負荷を変えた直後も、いまの点は、目盛りの中の、線の先にある。`Step Back` すると元に戻る（1D-01）', () => {
    const inside = (): void => {
      const [, y] = here(WAVE);
      const ticks = [...figure(WAVE).querySelectorAll('text')].filter((text) => /^[-\u2212]?[\d,.]+$/.test(text.textContent)).map((text) => Number(text.getAttribute('y')) - 4.2);
      expect(y).toBeGreaterThanOrEqual(Math.min(...ticks) - 0.11);
      expect(y).toBeLessThanOrEqual(Math.max(...ticks) + 0.11);
      expectClose(here(WAVE), near(WAVE).at(-1)!.at(-1)!);
    };
    show();
    press('波形');
    press('Step ▶');
    settle();
    inside();
    const before = [here(WAVE), meter('正味トルク')];
    slide('負荷', 50);
    pass(30);
    settle();
    expect(meter('正味トルク')).toBe('-53.0 N·m');
    inside();
    // 同じ角度で、縦に下がる
    const [above, below] = near(WAVE).at(-1)!.slice(-2) as [readonly [number, number], readonly [number, number]];
    expect(above[0]).toBe(below[0]);
    expect(below[1] - above[1]).toBeGreaterThan(100);
    slide('負荷', 10);
    pass(30);
    settle();
    inside();
    press('◀ Step Back');
    press('◀ Step Back');
    settle();
    expect([here(WAVE), meter('正味トルク')]).toEqual(before);
    inside();
  });

  it('逆転すると、線は左へ戻る', () => {
    show();
    choose('light-flywheel-1');
    press('10 サイクル');
    settle();
    const turned = here(WAVE)[0];
    press('次の行程');
    let before = turned;
    while (isBooked()) {
      frame();
      expect(here(WAVE)[0]).toBeLessThanOrEqual(before);
      before = here(WAVE)[0];
    }
    const [line] = near(WAVE).slice(-1);
    expect(before).toBeLessThan(turned - 10);
    expect(line!.at(-1)![0]).toBeCloseTo(before, 0);
  });

  it('正味トルクだけ、0 の上と下を塗り分ける', () => {
    show();
    press('波形');
    for (let count = 0; count < 2; count += 1) press('次の行程'); // 吸気では、ずっと負
    settle();
    const zero = Number([...figure(WAVE).querySelectorAll('text')].find(({ textContent }) => textContent === '0')!.getAttribute('y')) - 4.2;
    const fills = (): string[][] => ['.fill-ok', '.fill-error'].map((name) => [...part('fill', WAVE)!.querySelectorAll(name)].map((path) => path.getAttribute('d')!));
    const heights = (paths: string[]): number[] => paths.flatMap((d) => [...d.matchAll(/ ([\d.]+)/g)].map(([, y]) => Number(y)));
    const [above, below] = fills().map(heights);
    expect(Math.max(...above!)).toBeCloseTo(zero, 0);
    expect(Math.min(...below!)).toBeCloseTo(zero, 0);
    expect([Math.min(...above!) < zero - 1, Math.max(...below!) > zero + 20]).toEqual([true, true]);
    select('波形の縦軸', 'pressure');
    expect(fills().flat().join('')).toBe('');
  });

  it('弁の開いている範囲と点火の角度を出す。点火は、進角に合わせて動き、切ると消える', () => {
    show();
    press('波形');
    const left = here(WAVE)[0];
    const width = (Number(/H(\S+)/.exec([...figure(WAVE).querySelectorAll('path')].find((path) => path.getAttribute('class') === 'stroke-faint')!.getAttribute('d')!)![1]) - left) / 720;
    const spans = (name: string): number[][] =>
      [...figure(WAVE).querySelectorAll(`[data-part="${name}"]`)].map((path) => /M(\S+) \S+?H(\S+)/.exec(path.getAttribute('d')!)!.slice(1).map((x) => Math.round((Number(x) - left) / width)));
    // 見本の弁の時期: 吸気 -10° → 220°、排気 500° → 730°
    expect([spans('intake-open'), spans('exhaust-open')]).toEqual([[[0, 220], [710, 720]], [[0, 10], [500, 720]]]);
    const spark = (): number => Math.round((Number(/translate\((\S+)/.exec(part('spark-angle', WAVE)!.getAttribute('transform')!)![1]) - left) / width);
    expect(spark()).toBe(350);
    slide('進角', -20);
    settle();
    expect(spark()).toBe(380);
    screen.getByRole('checkbox').click();
    settle();
    expect(part('spark-angle', WAVE)).toBeNull();
  });
});

describe('大気圧より低い圧力から始まるとき（UI-05）', () => {
  it('大気圧の線は、いつも PV 線図の中にある', () => {
    const engine = sampleEngine('idle-1');
    const state = run(engine, initialState(engine), ({ angle }) => angle === 90).state;
    expect(inspect(engine, state).pressure).toBeLessThan(50_000);
    const size = { width: 480, height: 360 };
    render(<PvChart engine={engine} shown={{ state, events: [], position: 0, elapsed: null }} cylinder={0} span={{ near: [], far: [] }} size={size} isSmall={false} text={TEXTS.ja} />);
    const ambient = Number(/M\S+ (\S+?)H/.exec(part('ambient', PV)!.getAttribute('d')!)![1]);
    expect([ambient > 20, ambient < here(PV)[1] - 50]).toEqual([true, true]);
  });
});

describe('低い図（UI-10）', () => {
  it.each([[246, 74], [246, 149], [246, 150], [558, 486]])('%d × %d でも、目盛りは下から上へ並び、いまの点と文字は図の中に入る', (width, height) => {
    const player = createPlayer(sampleEngine('idle-1'));
    for (let count = 0; count < 60; count += 1) player.step();
    player.seek(60);
    const common = { engine: player.engine, shown: player.shown, cylinder: 0, span: createRecent(player).at(60), size: { width, height }, isSmall: false, text: TEXTS.ja };
    render(<WaveChart {...common} wave="torque" />);
    render(<PvChart {...common} />);
    for (const name of [WAVE, PV]) {
      const texts = [...figure(name).querySelectorAll('text')];
      const levels = texts.filter((text) => text.getAttribute('text-anchor') === 'end' && /^-?[\d.]+$/.test(text.textContent)).map((text) => [Number(text.textContent), Number(text.getAttribute('y'))] as const);
      expect(levels.length).toBeGreaterThan(1);
      levels.slice(1).forEach(([value, y], i) => expect([value > levels[i]![0], y < levels[i]![1] - 11]).toEqual([true, true]));
      for (const text of texts) {
        expect(Number(text.getAttribute('y'))).toBeGreaterThan(9);
        expect(Number(text.getAttribute('y'))).toBeLessThan(height);
      }
      const [x, y] = here(name);
      expect(x > 0 && x < width && y > 0 && y < height).toBe(true);
    }
    expect(part('intake-open', WAVE) !== null).toBe(height >= 150);
  });
});

describe('図の文字は、どの言語でも図の中に入る（UI-04・UI-10）', () => {
  /** 文字の幅（ピクセル）。英字の割合は、macOS の Chrome で 12 ピクセルの文字を測った、いちばん広い名前のもの */
  const wide = (text: string, font: number, letters = 0.562): number => [...text].reduce((sum, letter) => sum + (letter > '\u2e80' ? 1 : letters) * font, 0);

  it.each(['ja', 'en'] as const)('%s: 波形の弁と火花の名前は、左の欄に入る。行程の名前は、入らなければ短くする', (language) => {
    const text = TEXTS[language];
    const player = createPlayer(sampleEngine('idle-1'));
    for (const width of [246, 390, 900]) {
      const { container, unmount } = render(<WaveChart engine={player.engine} shown={player.shown} cylinder={0} span={createRecent(player).at(0)} wave="torque" size={{ width, height: 300 }} isSmall={false} text={text} />);
      const texts = [...container.querySelectorAll('text')];
      const marks = texts.filter((each) => each.getAttribute('text-anchor') === 'end' && (Object.values(text.wave.marks) as string[]).includes(each.textContent));
      expect(marks.length).toBeGreaterThanOrEqual(3);
      for (const mark of marks) expect(Number(mark.getAttribute('x')) - wide(mark.textContent, 12)).toBeGreaterThan(0);
      const names = [text.strokes, text.wave.shortStrokes].map((each) => Object.values(each) as string[]);
      const strokes = names.map((each) => texts.filter((one) => one.getAttribute('text-anchor') === 'middle' && each.includes(one.textContent)));
      const shown = strokes.find((each) => each.length === 4)!;
      const gap = Number(shown[1]!.getAttribute('x')) - Number(shown[0]!.getAttribute('x'));
      for (const { textContent } of shown) expect(wide(textContent, 12)).toBeLessThan(gap);
      if (width === 900) expect(shown.map(({ textContent }) => textContent)).toEqual(names[0]);
      unmount();
    }
  });

  it.each([[768, 342, 711], [320, 288, 193], [1280, 840, 423]])('幅 %d の窓: 断面図のガスの名前は、英語でも右の端に入る', (_, width, height) => {
    const player = createPlayer(sampleEngine('idle-1'));
    for (let count = 0; count < 48; count += 1) {
      player.step();
      player.seek(player.shown.position);
      const { container, unmount } = render(<Cutaway engine={player.engine} shown={player.shown} cylinder={0} size={{ width, height }} isSmall={false} strongest={0} returned={null} text={TEXTS.en} />);
      const [left, , across] = container.querySelector('svg')!.getAttribute('viewBox')!.split(' ').map(Number) as [number, number, number];
      const name = container.querySelector('[data-part="gas-name"]')!;
      const font = Number(name.parentElement!.getAttribute('font-size'));
      expect(font * Math.min(width / across, height / (height / (width / across)))).toBeGreaterThan(11.9);
      expect(Number(name.getAttribute('x')) + wide(name.textContent, font, 0.602)).toBeLessThan(left + across);
      unmount();
    }
  });
});

describe('PV 線図（UI-05）', () => {
  it('線は行程ごとに色が変わり、切れ目なくつながる。点は線の先にある', () => {
    show();
    press('PV 線図');
    press('10 サイクル');
    settle();
    const colors = [...part('near', PV)!.children].map((path) => path.getAttribute('stroke'));
    const strokes = colors.filter((color, i) => color !== colors[i - 1]);
    expect(strokes).toEqual(['intake', 'compression', 'expansion', 'exhaust'].map((name) => `var(--color-${name})`));
    const lines = near(PV);
    lines.slice(1).forEach((line, i) => expectClose(line[0]!, lines[i]!.at(-1)!));
    expectClose(here(PV), lines.at(-1)!.at(-1)!);
    expect(far(PV)).toHaveLength(1);
    // 圧力がいちばん高いのは、膨張行程。大気圧の線より上にある
    const highest = lines.map((line) => Math.min(...line.map(([, y]) => y)));
    const ambient = Number(/M\S+ (\S+?)H/.exec(part('ambient', PV)!.getAttribute('d')!)![1]);
    expect(highest.indexOf(Math.min(...highest))).toBe(colors.indexOf('var(--color-expansion)'));
    expect(Math.min(...highest)).toBeLessThan(ambient - 50);
  });
});

describe('値の欄（5.10）', () => {
  it('直近の 4 行程の収支を、古い順に出す。いまの行程は、見せ終えた区間まで', () => {
    show();
    expect(rows().slice(1)).toEqual([['まだ進めていません。']]);
    press('10 サイクル');
    settle();
    expect(rows().slice(1).map(([name]) => name)).toEqual(['吸気 0° → 180°', '圧縮 180° → 360°', '膨張 360° → 540°', '排気 540° → 720°']);
    for (const [, before, gas, resistance, after] of rows().slice(1)) {
      expect(gas).toMatch(/^[+-]?\d/);
      expect(resistance).toMatch(/^-/);
      expect(Math.abs(Number(before) + Number(gas) + Number(resistance) - Number(after))).toBeLessThan(0.21);
    }
    press('Step ▶');
    pass(10);
    expect(rows().slice(1).map(([name]) => name)).toEqual(['吸気 0° → 180°', '圧縮 180° → 360°', '膨張 360° → 540°', '排気 540° → 720°']);
    settle();
    expect(rows().slice(1).map(([name]) => name)).toEqual(['圧縮 180° → 360°', '膨張 360° → 540°', '排気 540° → 720°', '吸気 0° → 15°']);
    press('◀ Step Back');
    pass(1);
    expect(rows().at(-1)![0]).toBe('排気 540° → 720°');
  });

  it('逆転した行程は、角度が減る', () => {
    setCalm(true);
    show();
    choose('light-flywheel-1');
    press('10 サイクル');
    settle();
    press('次の行程');
    settle();
    expect(rows().slice(1).map(([name]) => name)).toEqual(['吸気 0° → 180°', '圧縮 180° → 327.8°', '圧縮 327.8° → 261.8°']);
  });

  it('トルクの内訳は、足すと正味トルクになり、計測と合う', () => {
    show();
    press('10 サイクル');
    settle();
    for (let count = 0; count < 3; count += 1) press('Step ▶');
    settle();
    const number = (text: string): number => Number.parseFloat(text);
    expect(reading('正味トルク')).toBe(meter('正味トルク'));
    expect(number(reading('ガスのトルク')) + number(reading('摩擦と負荷'))).toBeCloseTo(number(reading('正味トルク')), 0);
    expect(['容積', 'ガスの質量', '燃料の質量', '時間'].map((name) => /^[\d.]+ (.*)$/.exec(reading(name))![1])).toEqual(['cm³', 'mg', 'mg', 's']);
  });
});

describe('値が壊れない（UI-05）', () => {
  const LOOKS = [['波形', 'torque'], ['波形', 'pressure'], ['波形', 'temperature'], ['波形', 'speed'], ['PV 線図', 'torque']] as const;
  // 多気筒は、気筒と並びの図も替えながら、cylinders.test.tsx で見る
  it.each(MODELS.single.flatMap((id) => LOOKS.map(([name, wave]) => [id, name, wave] as const)))('%s: %s（%s）を動かしても、NaN や無限大が出ない', (id, name, wave) => {
    show();
    choose(id);
    press('波形');
    select('波形の縦軸', wave);
    press(name);
    press('1/10');
    press('▶ Run');
    for (let count = 0; count < 60; count += 1) {
      frame(100);
      expect(document.body.innerHTML).not.toMatch(/NaN|Infinity|undefined|∞/);
    }
  });
});
