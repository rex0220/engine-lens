import { describe, expect, it } from 'vitest';
import { type Diagnostic, checkDefinition, FUELS, isFields } from '../src/engine';
import { changeFuel, changeLayout, isWhole, near } from '../src/share/change';
import { LAYOUT_IDS, layoutOf, PISTON_LAYOUTS } from '../src/share/layout';
import { build, settingsOf } from '../src/share/experiment';
import { at, full, KINDS, pathsIn, put, randomDefinition, SOURCES } from './definitions';
import { type Json, randomNumbers } from './helpers';

// 気筒の並びと燃料を欄で替えたときの、定義の直し方（BLD-02・AD-62、docs/architecture.md 11.3・11.9、付録 I.4・I.7）。

const found = (json: unknown): readonly Diagnostic[] => {
  const result = checkDefinition(json);
  return result.ok ? [] : result.diagnostics;
};
const errorsOf = (json: unknown): readonly Diagnostic[] => found(json).filter(({ kind }) => kind === 'error');
const layout = (json: Json, to: (typeof LAYOUT_IDS)[number], isEach = true): Json => changeLayout(json, to, isEach);
const fuel = (json: Json, to: (typeof FUELS)[number]): Json => changeFuel(json, to);
const [idle, rotary] = [full('idle-1'), full('rotary-1')];
/** 並び 6 つ × 燃料 3 つの、標準のアイドルから作ったもの */
const STATES = LAYOUT_IDS.flatMap((to) => FUELS.map((name) => fuel(layout(idle, to), name)));

describe('並びと燃料を替える道（3bA-06、11.3）', () => {
  it.each([true, false])('どの組から、どの組へ直に替えても、「エラー」が無い（1 気筒の大きさをそのまま: %s）', (isEach) => {
    const ends = { 通る: 0, 未対応: 0, エラー: 0 };
    for (const from of STATES) {
      for (const next of [...LAYOUT_IDS.map((to) => layout(from, to, isEach)), ...FUELS.map((to) => fuel(from, to))]) {
        if (next === from) continue; // もうその並びか燃料なら、何もしない
        const diagnostics = found(next);
        ends[diagnostics.length === 0 ? '通る' : diagnostics.some(({ kind }) => kind === 'error') ? 'エラー' : '未対応'] += 1;
      }
    }
    expect(ends).toEqual({ 通る: 56, 未対応: 70, エラー: 0 });
  });

  it('燃料と並びの、どちらを先に替えても、同じ定義になる', () => {
    for (const to of LAYOUT_IDS) for (const name of FUELS) expect(layout(fuel(idle, name), to), `${to} ${name}`).toEqual(fuel(layout(idle, to), name));
  });

  it('元の定義は書き換えない。形と燃料に合わない項目は残らない', () => {
    for (const source of SOURCES) {
      const before = JSON.stringify(source);
      for (const to of LAYOUT_IDS) {
        for (const name of FUELS) {
          const next = fuel(layout(source, to), name);
          const keys = pathsIn(next).map((path) => path.filter((key) => typeof key === 'string').join('.'));
          const only = { diesel: ['wallTemperature', 'start.amount', 'start.injection'], hydrogen: ['supply', 'hotSpot', 'intake.throttleArea', 'start.throttle', 'start.spark'], gasoline: ['intake.throttleArea', 'start.throttle', 'start.spark'] };
          for (const key of new Set(Object.values(only).flat())) expect(keys.includes(key), `${source.name} → ${to} ${name}: ${key}`).toBe(only[name].includes(key));
          if (name !== 'gasoline' || to !== '1') expect(keys.filter((key) => /^(octane|belt)/.test(key))).toEqual([]);
          expect(Object.hasOwn(next, 'rotor')).toBe(to === 'rotary');
          expect(Object.hasOwn(next, 'cylinders')).toBe(to !== 'rotary');
        }
      }
      expect(JSON.stringify(source)).toBe(before);
    }
  });

  it('でたらめな定義から替えても、書き誤りになるのは、換算や形の違いで範囲を外れた数だけ', () => {
    const random = randomNumbers(77);
    for (let i = 0; i < 200; i += 1) {
      const source = randomDefinition(KINDS[i % KINDS.length]!, random);
      for (const isEach of [true, false]) for (const next of [...LAYOUT_IDS.map((to) => layout(source, to, isEach)), ...FUELS.map((to) => fuel(source, to))]) {
        for (const { code } of errorsOf(next)) {
          expect(['range', 'times', 'piston-share', 'port-area'], JSON.stringify([source, next, errorsOf(next)])).toContain(code);
          // 行程のちょうど 5 倍のコンロッドは、丸めの分だけ 5 倍を超えることがある（付録 I.9）
          if (code === 'times') expect(next.cylinders[0].rod / next.cylinders[0].stroke, JSON.stringify(source)).toBeLessThan(5 * (1 + 7e-6));
        }
      }
    }
  });
});

describe('項目ごとの扱い（11.3 の表）', () => {
  it('1 気筒の大きさをそのまま: 同じ寸法の気筒を増やす。名前・はずみ車・摩擦・操作・圧縮比・時期は残す', () => {
    const four = layout(idle, '4');
    expect(four).toEqual({ ...idle, cylinders: [0, 540, 180, 360].map((delay, i) => ({ ...idle.cylinders[0], id: String(i + 1), delay })) });
    expect(layout(four, '1')).toEqual(idle);
  });

  it('合計の排気量をそろえる: 「組み替え」と同じ割合。寸法の違いは 100 万分の 3 まで（AD-62）', () => {
    for (const to of PISTON_LAYOUTS.filter((each) => each !== '1')) {
      const [mine, usual] = [layout(idle, to, false), build('idle-1', { ...settingsOf('idle-1'), layout: to }).engine.definition as Json];
      for (const path of pathsIn(usual)) {
        const [one, other] = [at(mine, path), at(usual, path)];
        if (typeof other === 'number' && other !== 0) expect(Math.abs((one as number) / other - 1), `${to} ${path.join('.')}`).toBeLessThan(3e-6);
        else expect(one, `${to} ${path.join('.')}`).toEqual(other);
      }
    }
    expect(layout(idle, '4', false).cylinders[0].bore).toBe(44.09724);
  });

  it('行って戻ると、4 桁までの数は元の数。100.07 mm は 100.0698 mm になる（3bA-05）', () => {
    const random = randomNumbers(5);
    const paths = [['cylinders', 0, 'bore'], ['cylinders', 0, 'stroke'], ['cylinders', 0, 'rod'], ['cylinders', 0, 'reciprocatingMass'], ['intake', 'area'], ['intake', 'throttleArea'], ['exhaust', 'area']] as const;
    for (let i = 0; i < 300; i += 1) {
      const json = paths.reduce((each, path) => put(each, path, Number((10 ** (4 * random() - 1)).toPrecision(1 + Math.floor(random() * 4)))), idle);
      for (const to of ['2-360', '2-180', '4', '6'] as const) expect(layout(layout(json, to, false), '1', false), `${to} ${JSON.stringify(json)}`).toEqual(json);
    }
    expect(layout(layout(put(idle, ['cylinders', 0, 'bore'], 100.07), '4', false), '1', false).cylinders[0].bore).toBe(100.0698);
    expect([70.0001, 44.09723673682, 1 / 3, 12345678, 0].map(near)).toEqual([70, 44.09724, 0.3333333, 12345680, 0]);
  });

  it('続けて替えても、ずれは重ならない。戻らないものはまれで、ずれは 100 万分の 6 まで（付録 I.4・I.9）', () => {
    const random = randomNumbers(6);
    const paths = [['cylinders', 0, 'bore'], ['cylinders', 0, 'stroke'], ['cylinders', 0, 'rod'], ['cylinders', 0, 'reciprocatingMass'], ['intake', 'area'], ['intake', 'throttleArea'], ['exhaust', 'area']] as const;
    let missed = 0;
    for (let i = 0; i < 1000; i += 1) {
      const json = paths.reduce((each, path) => put(each, path, Number((10 ** (4 * random() - 1)).toPrecision(3))), idle);
      const back = (['2-360', '4', '6', '1'] as const).reduce((each, to) => layout(each, to, false), json);
      const errors = paths.map((path) => Math.abs((at(back, path) as number) / (at(json, path) as number) - 1));
      expect(Math.max(...errors), JSON.stringify(json)).toBeLessThan(6e-6);
      if (errors.some((error) => error > 0)) missed += 1;
    }
    // 近い数を広く（10 万分の 1 で）探すと、20 個ほどになる
    expect(missed).toBeLessThan(5);
  });

  it('ピストン → ロータリーは、標準のロータリーの形。ロータリー → ピストンは、標準のアイドルを、合計 250 cc で分ける', () => {
    const changed = { ...idle, name: '自分の', crankshaft: { inertia: 0.02, friction: 2, frictionPerSpeed: 0.01 }, start: { ...idle.start, rpm: 1500, load: 3, throttle: 0.5, advance: 20 } };
    expect(layout(changed, 'rotary')).toEqual({ ...rotary, name: changed.name, crankshaft: changed.crankshaft, start: changed.start });
    for (const isEach of [true, false]) {
      const four = layout(rotary, '4', isEach);
      expect(four).toEqual({ ...layout(idle, '4', false), name: rotary.name });
      const [{ bore, stroke }] = four.cylinders;
      expect((Math.PI * bore ** 2 * stroke * 4) / 4 / 1000).toBeCloseTo(250.1, 1);
    }
  });

  it('2 気筒以上とロータリーでは、バランサー軸 0 と「回転中から」。オクタン価とベルトは消える', () => {
    const kick = { ...full('kick-start-1'), balancer: { counterweight: 0.3, shaft: 0.5 }, octane: 90, belt: { slip: 1, lift: 9 } };
    for (const to of LAYOUT_IDS.filter((each) => each !== '1')) {
      const next = layout(kick, to);
      expect([next.balancer.shaft, next.start.from, next.octane, next.belt], to).toEqual([0, 'running', undefined, undefined]);
    }
    expect(layout(kick, '2-360').balancer.counterweight).toBe(0.3);
  });

  it('気筒の ID は、残る気筒ではそのまま。増えた気筒は、その番号か、空いているいちばん小さい数', () => {
    const idsOf = (json: Json): readonly unknown[] => json.cylinders.map(({ id }: Json) => id);
    const named = (...ids: readonly unknown[]): Json => ({ ...layout(idle, '2-360'), cylinders: layout(idle, '2-360').cylinders.map((each: Json, i: number) => ({ ...each, id: ids[i] })) });
    expect(idsOf(layout(named('前', '後ろ'), '4'))).toEqual(['前', '後ろ', '3', '4']);
    expect(idsOf(layout(named('4', '3'), '4'))).toEqual(['4', '3', '1', '2']);
    expect(idsOf(layout(named('前', '後ろ'), '1'))).toEqual(['前']);
  });

  it('燃料を替えると、その燃料の項目を標準の値で足す。進角と噴射の時期は、標準の値にする。圧縮比と寸法は変えない（P49）', () => {
    const own = put(put(idle, ['start', 'advance'], 33), ['cylinders', 0, 'compressionRatio'], 9);
    const [diesel, hydrogen] = [full('diesel-idle-1'), full('hydrogen-idle-1')];
    const toDiesel = fuel(own, 'diesel');
    expect(toDiesel).toEqual({
      ...own, fuel: 'diesel', wallTemperature: diesel.wallTemperature, intake: { open: -10, close: 220, area: 400 },
      start: { from: 'running', rpm: 1000, amount: diesel.start.amount, load: 0, advance: diesel.start.advance, injection: true },
    });
    expect(fuel(own, 'hydrogen')).toEqual({ ...own, fuel: 'hydrogen', supply: hydrogen.supply, hotSpot: hydrogen.hotSpot, start: { ...own.start, advance: hydrogen.start.advance } });
    expect(fuel(toDiesel, 'gasoline')).toEqual({ ...own, start: idle.start });
    // 軽油から替えたときの絞りの面積は、ピストンに対する割合を、標準と同じにする
    const wide = put(toDiesel, ['cylinders', 0, 'bore'], 140);
    expect(fuel(wide, 'gasoline').intake.throttleArea).toBe(200);
  });
});

describe('手で書いた、壊れた JSON から替える（BLD-02・09、3bR-01）', () => {
  const BROKEN = [null, [], {}, 3, '70', true, Infinity, undefined];
  const PARTS = ['cylinders', 'rotor', 'intake', 'exhaust', 'balancer', 'start'];
  const BASES = [idle, full('kick-start-1'), full('knock-1'), full('belt-1'), full('diesel-idle-1'), full('hydrogen-idle-1'), full('twin-1'), rotary, { ...idle, rotor: rotary.rotor }] as const;

  it.each(BASES.map((base, i) => [i === BASES.length - 1 ? '気筒とローターの両方' : base.name, base] as const))('%s: 例外が無く、元を書き換えず、作り直した部品に誤りが残らない', (_, base) => {
    const hasBoth = Object.hasOwn(base, 'rotor') && Object.hasOwn(base, 'cylinders');
    for (const path of pathsIn(base, true).filter((each) => each.length > 0)) {
      for (const value of BROKEN) {
        const broken = put(base, path, value);
        const before = JSON.stringify(broken);
        const context = `${path.join('.')} = ${JSON.stringify(value)}`;
        const isPart = path.length === 1 && PARTS.includes(path[0] as string);
        for (const to of LAYOUT_IDS) {
          for (const isEach of [true, false]) {
            const next = layout(broken, to, isEach);
            // 部品のまるごとが壊れていれば、作り直して、誤りが残らない。`{}` は項目が足りないだけで、両方を書いたときの弁は、どちらの形のものか分からない
            if (!isPart || hasBoth) continue;
            expect(isWhole(next), context).toBe(true);
            expect(layoutOf(next), context).toBe(to);
            const errors = errorsOf(next);
            if (isFields(value)) expect(errors.every(({ code }) => code === 'missing'), context).toBe(true);
            else expect(errors, context).toEqual([]);
          }
        }
        for (const name of FUELS) fuel(broken, name);
        expect(JSON.stringify(broken), context).toBe(before);
      }
    }
  });

  it('文字や null を、数とみなさない。換算すると無限大になる数も、書いてあるまま残す', () => {
    for (const value of ['70', null, true, 1.5e308]) {
      const next = layout(layout(put(idle, ['cylinders', 0, 'bore'], value), '4', false), '1', false);
      expect(next.cylinders[0].bore).toBe(typeof value === 'number' ? next.cylinders[0].bore : value);
      expect(errorsOf(next).map(({ where }) => where.join('.')), String(value)).toEqual(['cylinders.0.bore']);
    }
    expect(layout(put(layout(idle, '4', false), ['cylinders', 0, 'bore'], 1.5e308), '1', false).cylinders[0].bore).toBe(1.5e308);
    expect(layout(put(idle, ['intake', 'area'], '400'), '4', false).intake).toEqual({ open: -10, close: 220, area: '400', throttleArea: 12.5 });
  });

  it('壊れた弁を作り直すときの面積は、残っている気筒の大きさに合わせる', () => {
    const wide = put(put(idle, ['cylinders', 0, 'bore'], 140), ['exhaust'], undefined);
    expect(layout(wide, '1').exhaust).toEqual({ open: 500, close: 730, area: 1600 });
    expect(layout(put(wide, ['cylinders', 0, 'bore'], '140'), '1').exhaust.area).toBe(400);
  });

  it('両方を書いたものは、選んだほうだけが残る。知らない燃料は、ガソリンとして扱う', () => {
    const both = { ...idle, rotor: { ...rotary.rotor, width: 50 } };
    expect([layoutOf(both), isWhole(both)]).toEqual([undefined, false]);
    expect(layout(both, 'rotary').rotor.width).toBe(50);
    expect([layout(both, 'rotary').cylinders, layout(both, '1').rotor]).toEqual([undefined, undefined]);
    expect(layout(both, '1').cylinders).toEqual(idle.cylinders);
    const water = { ...idle, fuel: 'water', octane: 90 };
    expect(layout(water, '2-360')).toEqual({ ...layout(idle, '2-360'), fuel: 'water' });
  });
});
