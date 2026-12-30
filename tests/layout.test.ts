import { describe, expect, it } from 'vitest';
import type { GasolineDefinition } from '../src/engine';
import { MODELS, SAMPLE_IDS, type SampleId, SAMPLES } from '../src/samples';
import { build, BUILD_RANGES, buildEngine, canDivide, isSingleOnly, sampleEngine, SETTING_KEYS, type Settings, settingsOf, SINGLE_ONLY, STANDARD } from '../src/share/experiment';
import { divide, isLayoutId, LAYOUT_IDS, LAYOUTS, PISTON_LAYOUTS } from '../src/share/layout';
import { figuresFor, FIRST_LOOK, type Look, lookFor } from '../src/share/look';
import { LANGUAGES, type Language, nameSetting, TEXTS, writeSetting } from '../src/text';
import { cylindersOf, MULTI } from './helpers';

// 気筒の並びと、多気筒の実験（DEF-09〜11、UI-14、設計書 6.4・6.5）。

const definitionOf = (settings: Partial<Settings>): GasolineDefinition => build('idle-1', { ...STANDARD, ...settings }).engine.definition as GasolineDefinition;
const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);
/** 割合の差が、2 進の丸めの程度か */
const isSame = (a: number, b: number): boolean => Math.abs(a / b - 1) < 1e-14;

describe('気筒の並び（DEF-09、AD-28）', () => {
  it('並びと位相は、設計書 6.4 の表のとおり。どれも 720° を等しく分けるか、180° の 2 気筒', () => {
    expect(PISTON_LAYOUTS.map((id) => [id, ...LAYOUTS[id].delays])).toEqual([['1', 0], ['2-360', 0, 360], ['2-180', 0, 180], ['4', 0, 540, 180, 360], ['6', 0, 480, 240, 600, 120, 360]]);
    for (const id of PISTON_LAYOUTS) {
      const gaps = [...LAYOUTS[id].delays].sort((a, b) => a - b).map((delay, i, all) => (all[i + 1] ?? 720) - delay);
      expect(gaps, id).toEqual(id === '2-180' ? [180, 540] : Array(gaps.length).fill(720 / gaps.length));
    }
    expect([...PISTON_LAYOUTS].sort()).toEqual(Object.keys(LAYOUTS).sort());
    // ロータリーは、分けるのでなく形が違うので、位相の表に無い（AD-57）
    expect(LAYOUT_IDS).toEqual([...PISTON_LAYOUTS, 'rotary']);
    expect(['4', 'rotary', '3', '', 'toString', ' 4'].map(isLayoutId)).toEqual([true, true, false, false, false, false]);
  });

  it('寸法の割合は、気筒の数の 3 乗根の逆数', () => {
    for (const { delays, scale } of Object.values(LAYOUTS)) expect(isSame(scale ** 3 * delays.length, 1)).toBe(true);
  });

  it.each(PISTON_LAYOUTS)('並び %s: 総排気量・往復する部品の質量・絞りの面積の合計と、圧縮比・摩擦・はずみ車は変わらない。弁の面積は、寸法の 2 乗（DEF-10）', (layout) => {
    const [one, other] = [definitionOf({}), definitionOf({ layout })];
    const { delays, scale } = LAYOUTS[layout];
    const [[cylinder], { cylinders }] = [one.cylinders as [GasolineDefinition['cylinders'][number]], other];
    const displacement = ({ cylinders: all }: GasolineDefinition) => sum(all.map(({ bore, stroke }) => bore * bore * stroke));
    expect(isSame(displacement(other), displacement(one))).toBe(true);
    expect(isSame(sum(cylinders.map(({ reciprocatingMass }) => reciprocatingMass)), cylinder.reciprocatingMass)).toBe(true);
    expect(isSame(other.intake.throttleArea * delays.length, one.intake.throttleArea)).toBe(true);
    expect([isSame(other.intake.area, one.intake.area * scale ** 2), isSame(other.exhaust.area, one.exhaust.area * scale ** 2)]).toEqual([true, true]);
    for (const [i, { id, delay, bore, stroke, rod, compressionRatio }] of cylinders.entries()) {
      expect([id, delay, compressionRatio]).toEqual([String(i + 1), delays[i], cylinder.compressionRatio]);
      expect([isSame(bore, cylinder.bore * scale), isSame(stroke / bore, cylinder.stroke / cylinder.bore), isSame(rod / bore, cylinder.rod / cylinder.bore)]).toEqual([true, true, true]);
    }
    // 分けて変わるところのほかは、すべて同じ
    const rest = ({ cylinders: _c, intake: { area: _a, throttleArea: _t, ...intake }, exhaust: { area: _e, ...exhaust }, ...others }: GasolineDefinition) => ({ ...others, intake, exhaust });
    expect(rest(other)).toEqual(rest(one));
  });

  it('1 気筒に分けても、見本の定義のまま。見本の JSON は変わらない（SHR-05）', () => {
    const before = JSON.stringify(SAMPLES);
    for (const id of MODELS.single) expect(divide(SAMPLES[id].definition as unknown as GasolineDefinition, '1')).toEqual(SAMPLES[id].definition);
    for (const layout of PISTON_LAYOUTS) divide(SAMPLES['idle-1'].definition as unknown as GasolineDefinition, layout);
    expect(JSON.stringify(SAMPLES)).toBe(before);
  });
});

describe('多気筒の実験と、組み替え（UI-14、AD-29）', () => {
  it('3 つの実験は、標準のアイドルの並びだけを替えたもの。組み替えて作ったエンジンと、ビットまで同じ', () => {
    for (const [id, layout] of [['twin-1', '2-360'], ['four-1', '4'], ['six-1', '6']] as const) {
      expect(sampleEngine(id).definition).toEqual(definitionOf({ layout }));
      expect(build(id, STANDARD).engine.definition).toEqual(sampleEngine('idle-1').definition);
    }
  });

  it('選ぶ欄は「単気筒」「多気筒」「ディーゼル」「水素」「ロータリー」に分け、すべての実験が 1 回ずつ出る。並びを組み替えられるのは、標準のアイドルと、多気筒の 3 つと、ロータリーだけ', () => {
    expect(MODELS).toEqual({
      single: ['idle-1', 'light-flywheel-1', 'kick-start-1', 'early-spark-1', 'balancer-1', 'knock-1', 'belt-1'],
      multi: ['twin-1', 'four-1', 'six-1'],
      diesel: ['diesel-idle-1', 'diesel-cold-1'],
      hydrogen: ['hydrogen-idle-1', 'backfire-1'],
      rotary: ['rotary-1'],
    });
    expect(Object.values(MODELS).flat().sort()).toEqual([...SAMPLE_IDS].sort());
    expect(SAMPLE_IDS.filter(canDivide)).toEqual(['idle-1', 'twin-1', 'four-1', 'six-1', 'rotary-1']);
  });

  it('組み立てた値は、エンジンと一緒に持つ。分けた後の質量から逆算しない（AD-29）', () => {
    const settings: Settings = { ...STANDARD, layout: '6', mass: 0.3, ratio: 9.5 };
    const { settings: kept, engine } = build('six-1', settings);
    expect(kept).toBe(settings);
    expect(cylindersOf(engine).map(({ reciprocatingMass }) => reciprocatingMass)).toEqual(Array(6).fill(0.3 / 6));
    expect(build('six-1').settings).toEqual({ ...STANDARD, layout: '6' });
  });

  it.each(PISTON_LAYOUTS)('並び %s: 質量の範囲は、合計で決まる。エンジンが通すだけの重い合計も、軽い合計も断る（6.3）', (layout) => {
    const { min, max } = BUILD_RANGES.mass;
    const isAccepted = (mass: number): boolean => buildEngine('idle-1', { ...STANDARD, layout, mass }).ok;
    expect([min, max, min - 1e-6, max + 1e-6].map(isAccepted)).toEqual([true, true, false, false]);
  });

  it.each(MULTI)('並び %s: バランサー軸とキックは断る。決まった値（0 と「回っているところから」）なら通る（DEF-11、PHY-10）', (layout) => {
    const isAccepted = (changes: Partial<Settings>): boolean => buildEngine('idle-1', { ...STANDARD, layout, ...changes }).ok;
    expect([{ shaft: 0.5 }, { from: 'kick' } as const, { ...SINGLE_ONLY }].map(isAccepted)).toEqual([false, false, true]);
    expect(SETTING_KEYS.filter(isSingleOnly)).toEqual(['shaft', 'from']);
    // 標準の値は、どれも決まった値のまま。1 気筒へ戻しても、組み替えるだけでは変わらない
    expect(STANDARD).toMatchObject(SINGLE_ONLY);
  });

  it('値を通らないものを組み立てると、わけの付いた例外になる', () => {
    expect(() => build('four-1', { ...settingsOf('four-1'), mass: 100 })).toThrow('rebuild-mass');
    expect(() => build('four-1', { ...settingsOf('four-1'), shaft: 0.5 })).toThrow('multi-shaft');
  });

  it('2 気筒以上の質量は「（合計）」と書く。並びの名前は、2 つの言語にある', () => {
    for (const language of Object.keys(LANGUAGES) as Language[]) {
      const text = TEXTS[language];
      const names = (layout: Settings['layout'], sample: SampleId = 'idle-1') => SETTING_KEYS.map((key) => nameSetting(text, key, { ...settingsOf(sample), layout }));
      expect(names('1')).toEqual(SETTING_KEYS.map((key) => text.settings.names[key]));
      expect(names('4').filter((name, i) => name !== names('1')[i])).toEqual([text.settings.total(text.settings.names.mass)]);
      // 軽油の進角は、噴射の時期（7.4）
      expect(names('1', 'diesel-idle-1').filter((name, i) => name !== names('1')[i])).toEqual([text.settings.timing]);
      const layouts = LAYOUT_IDS.map((id) => writeSetting(text, 'layout', id));
      expect(new Set(layouts).size).toBe(LAYOUT_IDS.length);
      expect(MODELS.multi.map((id: SampleId) => text.samples[id].length > 0)).toEqual([true, true, true]);
    }
    expect(writeSetting(TEXTS.ja, 'layout', '4')).toBe('直列 4 気筒');
    expect(nameSetting(TEXTS.ja, 'mass', settingsOf('six-1'))).toBe('往復する部品の質量（合計）');
  });
});

describe('気筒の数に合わせた見え方（UI-11・UI-12、2aB-02）', () => {
  it('並びの図は、2 気筒以上だけ。順は、断面図・波形・並び・PV 線図', () => {
    expect([1, 2, 4, 6].map((count) => figuresFor(count).join(' '))).toEqual(['section wave pv', ...Array(3).fill('section wave row pv')]);
  });

  it('無い番号は 1 番へ、1 気筒の「並び」は断面図へ戻す。ほかの見え方は変えない', () => {
    const look: Look = { figure: 'row', wave: 'pressure', tab: 'vibration', cylinder: 3 };
    expect([6, 4, 2, 1].map((count) => lookFor(look, count))).toEqual([look, look, { ...look, cylinder: 0 }, { ...look, cylinder: 0, figure: 'section' }]);
    expect(lookFor({ ...look, figure: 'pv' }, 1)).toEqual({ ...look, figure: 'pv', cylinder: 0 });
    expect(lookFor(FIRST_LOOK, 1)).toEqual(FIRST_LOOK);
  });
});
