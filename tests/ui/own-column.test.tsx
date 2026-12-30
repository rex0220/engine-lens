import { describe, expect, it } from 'vitest';
import { sampleEngine } from '../../src/share/experiment';
import { widthOf } from '../../src/ui/panels/chart';
import { beltShaped, cycleOf, nameOf, SHAPES } from '../own-shapes';
import { drawn, figureOf, LANGUAGES, numbers, viewOf } from './drawn';

// 端の寸法の断面図の、文字・拡大図・バランサー軸の場所（docs/architecture.md 11.5、AD-63）。文字の本物の幅は、Chrome で確かめる（付録 I.10）。

interface Box {
  readonly name: string;
  readonly x: readonly [number, number];
  readonly y: readonly [number, number];
}
/** 描いた文字の場所。幅は見積もり。高さは、字の上の端から、下の端まで */
function textBoxes(svg: SVGSVGElement): readonly Box[] {
  return [...svg.querySelectorAll('text')].filter((each) => each.dataset.part !== 'closeup-zoom').map((each) => {
    const font = Number(each.closest('[font-size]')!.getAttribute('font-size'));
    const [x, y] = numbers(each, 'x', 'y') as [number, number];
    const width = (widthOf(each.textContent) * font) / 12;
    const isEnd = each.closest('[text-anchor]')?.getAttribute('text-anchor') === 'end';
    return { name: each.textContent, x: isEnd ? [x - width, x] : [x, x + width], y: [y - font * 0.8, y + font * 0.08] };
  });
}
const overlap = (a: Box, b: Box): boolean => Math.min(a.x[1], b.x[1]) - Math.max(a.x[0], b.x[0]) > 1e-6 && Math.min(a.y[1], b.y[1]) - Math.max(a.y[0], b.y[0]) > 1e-6;

describe('端の寸法の断面図の、左の列（AD-63、11.5）', () => {
  /** ふつうの窓、狭い窓、低い窓、文字を 200% にした狭い窓 */
  const SIZES = [[587, 394], [300, 330], [282, 208], [282, 169], [340, 132]].map(([width, height]) => ({ width: width!, height: height! }));

  it.each(SHAPES.map((shape) => [nameOf(shape), shape] as const))('%s: 文字・拡大図の枠・バランサー軸が、重ならず、切れない', (_, shape) => {
    for (const shaft of [0, 0.5, 1]) for (const lift of [1, 15]) {
      const engine = beltShaped(shape, lift, (json) => (json.balancer.shaft = shaft));
      for (const size of SIZES) for (const strongest of [null, 5000]) for (const language of LANGUAGES) for (const [angle, omega] of [[15, 100], [105, 0], [555, -100]] as const) {
        const svg = drawn(figureOf(engine, angle, { size, language, strongest, omega }));
        const [left, top, width, height] = viewOf(svg) as [number, number, number, number];
        const place = `軸 ${shaft}・揚程 ${lift}・${size.width}×${size.height}・揺らす力 ${strongest}・${language}・${angle}°`;
        const letters = textBoxes(svg);
        const [x, y, wide, tall] = numbers(svg.querySelector('[data-part="closeup-frame"]')!, 'x', 'y', 'width', 'height') as [number, number, number, number];
        const boxes: Box[] = [...letters, { name: '枠', x: [x, x + wide], y: [y, y + tall] }];
        const wheel = svg.querySelector('[data-part="shaft"]');
        expect(wheel !== null, place).toBe(shaft > 0);
        if (wheel !== null) {
          const [centerX, centerY] = /translate\((\S+) (\S+)\)/.exec(wheel.getAttribute('transform')!)!.slice(1).map(Number) as [number, number];
          const radius = 24 * Math.sqrt(shaft);
          boxes.push({ name: '軸', x: [centerX - radius, centerX + radius], y: [centerY - radius, centerY + radius] });
        }
        const hit = boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => overlap(a, b)).map((b) => `${a.name}・${b.name}`));
        // 幅の見積もりは、本物の字より広い。左右は、1 ピクセルまで許す（幅 282 の図の「under 0.01 mm」など）
        const pixel = width / size.width;
        const cut = letters.filter((each) => each.y[0] < top || each.y[1] > top + height || each.x[0] < left - pixel || each.x[1] > left + width + pixel).map(({ name }) => name);
        expect([hit, cut], place).toEqual([[], []]);
        // 倍率の札は、枠の中か、左の外の、切れない所にある
        const [middle, font] = numbers(svg.querySelector('[data-part="closeup-zoom"]')!, 'x', 'font-size') as [number, number];
        expect(middle - font * 0.6, place).toBeGreaterThan(left);
        // 数値の行は、上から順に並ぶ
        const rows = [...svg.querySelectorAll('[data-part="closeup-text"]')].map((each) => Number(each.getAttribute('y')));
        expect([rows[0]! > y + tall, rows.every((each, i) => i === 0 || each > rows[i - 1]!)], place).toEqual([true, true]);
      }
    }
  });

  it.each(SHAPES.map((shape) => [nameOf(shape), shape] as const))('%s: クランクが回って、数値の行の数が変わっても、図の大きさと、軸と文字の場所は変わらない', (_, shape) => {
    const seen = new Set<number>();
    for (const size of SIZES) {
      const engine = beltShaped(shape, 9, (json) => (json.balancer.shaft = 1));
      const places = new Set(cycleOf(engine).map((angle) => {
        const svg = drawn(figureOf(engine, angle, { size, strongest: 5000, language: 'en' }));
        seen.add(svg.querySelectorAll('[data-part="closeup-text"]').length);
        return JSON.stringify([svg.getAttribute('viewBox'), /translate\([^)]+\)/.exec(svg.querySelector('[data-part="shaft"]')!.getAttribute('transform')!)![0], ...[...svg.querySelectorAll('text[data-pick], [data-part="gas-name"], [data-part="shake-size"]')].map((each) => [each.getAttribute('x'), each.getAttribute('y')])]);
      }));
      expect(places.size, `${size.width}×${size.height}`).toBe(1);
    }
    expect([...seen].every((count) => count >= 2 && count <= 4)).toBe(true);
  });

  it.each(SHAPES.map((shape) => [nameOf(shape), shape] as const))('%s: 拡大図の枠の中に、1 サイクルのどこでも、弁の下の面と、狭ければすき間がある', (_, shape) => {
    for (const lift of [1, 15]) {
      const engine = beltShaped(shape, lift);
      for (const angle of cycleOf(engine)) {
        const svg = drawn(figureOf(engine, angle));
        const [y, tall] = numbers(svg.querySelector('[data-part="closeup-frame"]')!, 'y', 'height') as [number, number];
        const face = Number(/translate\(\S+ (\S+)\)/.exec(svg.querySelector('[data-part="closeup-valve"]')!.getAttribute('transform')!)![1]);
        const place = `揚程 ${lift}・${angle}°`;
        expect([face > y, face <= y + tall - 10 + 1e-9], place).toEqual([true, true]);
        const [gap, crown] = ['gap', 'crown'].map((name) => svg.querySelector(`[data-part="closeup-${name}"]`)!) as [Element, Element];
        const [from, length] = numbers(gap, 'y', 'height') as [number, number];
        expect(from, place).toBe(face);
        expect(from + length, place).toBeLessThanOrEqual(Math.max(y + tall, Number(crown.getAttribute('y'))) + 1e-9);
      }
    }
  });

  it('図の 48 mm より大きい文字になる形では、管の名前を書かない。読み上げの名前は変わらない', () => {
    const tall = beltShaped([20, 200, 5, 25], 1);
    const names = (svg: SVGSVGElement): number => svg.querySelectorAll('text[data-pick="intake"], text[data-pick="exhaust"]').length;
    const [big, small] = [{ width: 1162, height: 782 }, { width: 300, height: 330 }].map((size) => drawn(figureOf(tall, 105, { size }))) as [SVGSVGElement, SVGSVGElement];
    expect(small.getAttribute('aria-label')).toBe(big.getAttribute('aria-label'));
    expect(names(small)).toBe(0);
    expect(names(drawn(figureOf(sampleEngine('idle-1'), 105, { size: { width: 300, height: 330 } })))).toBe(2);
  });
});
