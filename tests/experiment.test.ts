import { describe, expect, it } from 'vitest';
import { type Controls, type Engine, initialState, parseEngine, type PistonDefinition, RANGES } from '../src/engine';
import { MODELS, type SampleId, SAMPLES } from '../src/samples';
import { BUILD_KEYS, BUILD_RANGES, buildEngine, changesFrom, controlKeysOf, differing, isDieselSettings, type NumberKey, sampleEngine, SETTING_KEYS, type SettingKey, type Settings, settingsOf, STANDARD, standardFor } from '../src/share/experiment';
import { LAYOUTS, PISTON_LAYOUTS } from '../src/share/layout';
import { longestOf, readNumber, rangeOf, TEXTS, unitOf, writeNumber, writeSetting } from '../src/text';
import { BELT, PISTONS, randomNumbers, sample, SAMPLE_IDS } from './helpers';

const NUMBERS = BUILD_KEYS.filter((key): key is NumberKey => key !== 'layout' && key !== 'supply' && key !== 'slip' && key !== 'from');
/** その値のある実験。オクタン価は `knock-1`、壁の温度は軽油、燃料の入れ方と熱い所の温度は水素、ベルトのずれは `belt-1` だけ */
const holderOf = (key: SettingKey): SampleId => SAMPLE_IDS.find((id) => key in settingsOf(id))!;
const built = (id: (typeof SAMPLE_IDS)[number], changes: Partial<Settings>): Engine => {
  const result = buildEngine(id, { ...settingsOf(id), ...changes });
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.engine;
};
/** 定義の、その場所にある値 */
const valuesOf = ({ crankshaft, balancer, cylinders: [cylinder], start, ...rest }: PistonDefinition) => ({
  inertia: crankshaft.inertia, ratio: cylinder!.compressionRatio, mass: cylinder!.reciprocatingMass, weight: balancer.counterweight, shaft: balancer.shaft, ...start,
  ...('octane' in rest ? { octane: rest.octane } : {}), ...('wallTemperature' in rest ? { wall: rest.wallTemperature } : {}),
  ...('hotSpot' in rest ? { supply: rest.supply, spot: rest.hotSpot } : {}), ...('belt' in rest ? { slip: rest.belt!.slip } : {}),
});
const nameless = (definition: Engine['definition']): PistonDefinition => ({ ...(definition as PistonDefinition), name: '' });

describe('画面で変えられる値（UI-08、AD-24）', () => {
  it('見本の値は、JSON のその場所の値と、気筒の並び。多気筒の実験は、並びだけが標準と違う（AD-28・AD-29）', () => {
    for (const id of PISTONS) {
      const { definition: json, layout } = SAMPLES[id];
      const [{ compressionRatio: ratio, reciprocatingMass: mass }] = (json as unknown as { cylinders: [{ compressionRatio: number; reciprocatingMass: number }] }).cylinders;
      const { octane, wallTemperature: wall, supply, hotSpot: spot, belt } = json as { octane?: number; wallTemperature?: number; supply?: string; hotSpot?: number; belt?: { slip: number } };
      expect(settingsOf(id), id).toEqual({ layout, inertia: json.crankshaft.inertia, weight: json.balancer.counterweight, shaft: json.balancer.shaft, ratio, mass, octane, wall, supply, spot, slip: belt?.slip, ...json.start });
      // 無い値は、`undefined` でなく、項目も無い
      expect(Object.values(settingsOf(id))).not.toContain(undefined);
    }
    expect(MODELS.multi.map((id) => [id, settingsOf(id)])).toEqual([['twin-1', '2-360'], ['four-1', '4'], ['six-1', '6']].map(([id, layout]) => [id, { ...STANDARD, layout }]));
    expect(MODELS.single.map((id) => settingsOf(id).layout)).toEqual(MODELS.single.map(() => '1'));
  });

  it.each(PISTONS)('%s: 標準と違うところは、すべて組み替えの一覧にある。標準に値を当てはめると、同じ定義になる', (id) => {
    const engine = sampleEngine(id);
    const settings = settingsOf(id);
    const usual = isDieselSettings(settings) ? 'diesel-idle-1' : MODELS.hydrogen.includes(id) ? 'hydrogen-idle-1' : 'idle-1';
    // その実験にある値だけを、標準に戻す。オクタン価の標準は 100（AD-36）
    const standard = Object.fromEntries(Object.entries(standardFor(settings)).filter(([key]) => key in settings));
    // ベルトは、標準のアイドルには無い。揚程は組み替えられないので、比べる側に足す（9.4）
    const { slip, ...rest } = settings;
    const belt = (now: number): object => (id === BELT ? { belt: { lift: 9, slip: now } } : {});
    expect({ ...nameless(built(usual, rest).definition), ...belt(slip!) }).toEqual(nameless(engine.definition));
    expect(built(id, {}).definition).toEqual(engine.definition);
    expect(nameless(built(id, standard).definition)).toEqual({ ...nameless(sampleEngine(usual).definition), ...(id === 'knock-1' ? { octane: 100 } : {}), ...belt(0) });
  });

  it('1 つの値を変えると、定義のその値だけが変わる。見本の JSON は変わらない', () => {
    const before = JSON.stringify(SAMPLES);
    const other: Required<Settings> = {
      layout: '1', inertia: 0.21, ratio: 12, octane: 95, wall: 90, supply: 'direct', spot: 555, slip: -3, mass: 0.3, weight: 0.6, shaft: 0.7, from: 'kick', rpm: 1234,
      throttle: 0.9, amount: 0.7, load: 3, advance: -5, spark: false, injection: false,
    };
    for (const key of SETTING_KEYS) {
      if (key === 'layout') continue;
      const id = holderOf(key);
      const { definition } = built(id, { [key]: other[key] });
      expect(valuesOf(nameless(definition))).toEqual({ ...valuesOf(nameless(sampleEngine(id).definition)), [key]: other[key] });
      expect(differing(settingsOf(id), { ...settingsOf(id), [key]: other[key] })).toEqual([key]);
    }
    expect([...differing(STANDARD, { ...other, layout: '4' })]).toEqual([...SETTING_KEYS]);
    expect(JSON.stringify(SAMPLES)).toBe(before);
  });

  it('範囲の外の値は、定義の検査が断る。画面に示す範囲は、その検査と同じ（DEF-07）', () => {
    for (const key of NUMBERS) {
      const { min, max } = BUILD_RANGES[key];
      const id = holderOf(key);
      const isAccepted = (value: number): boolean => buildEngine(id, { ...settingsOf(id), [key]: value }).ok;
      expect([min, max, min - 1e-6, max + 1e-6].map(isAccepted), key).toEqual([true, true, false, false]);
    }
    expect(Object.values(RANGES)).toHaveLength(NUMBERS.length);
  });

  it('標準と違う値は、組み替えの値、いまの操作の値、操作の初めの値だけの違いを、分けて並べる', () => {
    const list = (id: SampleId, changes: Partial<Settings> = {}) => {
      const settings = settingsOf(id);
      return changesFrom(settings, { ...sampleEngine(id).definition.start, ...changes } as Controls).map(({ kind, key }) => `${kind} ${key}`);
    };
    // 多気筒の実験を選んだだけでも、並びが出る（6.4）
    expect(MODELS.multi.map((id) => list(id))).toEqual([['setting layout'], ['setting layout'], ['setting layout']]);
    expect(list('idle-1')).toEqual([]);
    expect(list('light-flywheel-1')).toEqual(['setting inertia']);
    expect(list('early-spark-1')).toEqual(['setting from', 'setting rpm', 'control throttle', 'control advance']);
    expect(list('balancer-1')).toEqual(['setting shaft', 'setting rpm', 'control throttle']);
    // 自然着火を計算する 3 つ。軽油は、ディーゼルのアイドルと比べる（AD-36）
    expect(list('knock-1')).toEqual(['setting inertia', 'setting ratio', 'setting octane', 'setting rpm', 'control throttle', 'control load', 'control advance']);
    expect(list('diesel-idle-1')).toEqual([]);
    expect(list('diesel-cold-1')).toEqual(['setting ratio', 'setting wall', 'setting from', 'setting rpm']);
    // 水素は、水素のアイドルと比べる（AD-44）
    expect(list('hydrogen-idle-1')).toEqual([]);
    expect(list('backfire-1')).toEqual(['setting inertia', 'setting spot', 'setting rpm', 'control throttle', 'control load']);
    expect(list('hydrogen-idle-1', { advance: 10 })).toEqual(['control advance']);
    // ベルトのずれは、標準のアイドルに無いので、ずれなしと比べる（AD-51）
    expect(list('belt-1')).toEqual(['setting inertia', 'setting slip', 'setting rpm', 'control throttle', 'control load']);
    expect(list('diesel-idle-1', { amount: 0.5, advance: 15, injection: false })).toEqual(['control amount', 'control advance', 'control injection']);
    // 進角だけを標準に戻しても、初めの値は違ったまま。Reset すると 40° に戻る
    expect(list('early-spark-1', { advance: 10 })).toEqual(['setting from', 'setting rpm', 'control throttle', 'start advance']);
    expect(list('idle-1', { load: 2, spark: false })).toEqual(['control load', 'control spark']);
  });
});

describe('組み替えられる値の端（DEF-12、6.3）', () => {
  it.each(PISTON_LAYOUTS)('並び %s: どの端の組み合わせでも、初めの状態を作れる（2aC-01）', (layout) => {
    let count = 0;
    for (const ratio of [BUILD_RANGES.ratio.min, BUILD_RANGES.ratio.max]) {
      for (const rpm of [BUILD_RANGES.rpm.min, BUILD_RANGES.rpm.max]) {
        for (const throttle of [0, 1]) {
          const result = buildEngine('idle-1', { ...STANDARD, layout, ratio, rpm, throttle });
          if (!result.ok) throw new Error(JSON.stringify([ratio, rpm, throttle, result.diagnostics]));
          expect(initialState(result.engine).chambers).toHaveLength(LAYOUTS[layout].delays.length);
          count += 1;
        }
      }
    }
    expect(count).toBe(8);
  });
});

describe('組み替える値の書き方と読み方（5.11）', () => {
  it('割合は % で、ほかは定義と同じ単位で書く', () => {
    const { ja } = TEXTS;
    const write = (changes: Partial<Settings>, isShort?: boolean) => Object.entries(changes).map(([key, value]) => writeSetting(ja, key as keyof Settings, value, isShort));
    expect(write({ inertia: 0.005, ratio: 10, mass: 0.25, weight: 0.5, shaft: 0, from: 'kick', rpm: 1000, throttle: 0.124, load: 2.5, advance: -5, spark: false })).toEqual([
      '0.005 kg·m²', '10', '0.25 kg', '50%', '0%', 'キックから', '1,000 rpm', '12.4%', '2.5 N·m', '-5°', 'オフ',
    ]);
    expect(write({ octane: 90, wall: 147, amount: 0.3, injection: true })).toEqual(['90', '147 ℃', '30%', 'オン']);
    expect(write({ supply: 'port', spot: 600 })).toEqual(['吸気管への噴射', '600 ℃']);
    expect([write({ supply: 'direct' }), writeSetting(TEXTS.en, 'supply', 'direct'), writeSetting(TEXTS.en, 'supply', 'port')]).toEqual([['直噴'], 'Direct injection', 'Port injection']);
    expect(write({ inertia: 0.05, ratio: 10, rpm: 1000, throttle: 1, load: 0, advance: 10, spark: true, from: 'running' }, true)).toEqual(['0.05', '10', '1,000', '100%', '0', '10°', 'オン', '回転中から']);
    expect(writeSetting(TEXTS.en, 'from', 'kick')).toBe('Kick');
    expect(NUMBERS.map(unitOf)).toEqual(['kg·m²', '', '', '℃', '℃', 'kg', '%', '%', 'rpm']);
    expect(NUMBERS.map((key) => rangeOf(key).join('〜'))).toEqual(['0.001〜10', '4〜25', '80〜100', '0〜250', '200〜900', '0.01〜5', '0〜100', '0〜100', '100〜6,000']);
  });

  it('欄に書いた数を読む。全角と 3 桁ごとの区切りも読み、数でないものと範囲の外は断る', () => {
    expect(['0.2', ' 0.2 ', '.2', '０．２', '2.'].map((text) => readNumber('inertia', text))).toEqual([0.2, 0.2, 0.2, 0.2, 2]);
    expect(['1,200', '1200.5', '100', '6000'].map((text) => readNumber('rpm', text))).toEqual([1200, 1200.5, 100, 6000]);
    expect(['', ' ', 'x', '0.2x', '1e3', '-500', '+500', '0x200', '.', '1.2.3', 'NaN', 'Infinity', '99.9', '6000.1'].map((text) => readNumber('rpm', text))).toEqual(Array.from({ length: 14 }, () => null));
    expect(['50', '33.3', '0', '100', '7'].map((text) => readNumber('weight', text))).toEqual([0.5, 0.333, 0, 1, 0.07]);
    expect([readNumber('shaft', '100.1'), readNumber('shaft', '0.7')]).toEqual([null, 0.007]);
  });

  it('書いた数を読み戻すと、同じ値になる。範囲の端も書ける', () => {
    expect([writeNumber('weight', 0.07), writeNumber('shaft', 0.29), writeNumber('rpm', 1000)]).toEqual(['7', '29', '1000']); // 0.07 × 100 は、2 進では 7 より少し大きい
    const random = randomNumbers(5);
    for (const key of NUMBERS) {
      const { min, max } = BUILD_RANGES[key];
      const values = Array.from({ length: 200 }, () => min + (max - min) * random());
      const tiny = min === 0 ? [1e-7, 1e-9, 1.5e-12, 5e-324] : [];
      for (const value of [min, max, ...values, ...values.map((each) => Number(each.toPrecision(5))), ...tiny]) {
        const written = writeNumber(key, value);
        expect(written).toMatch(/^\d+(\.\d+)?$/); // 指数の形にしない（1C-04）
        expect(readNumber(key, written), `${key} ${value}`).toBe(value);
      }
    }
  });

  it('違う値は、違う文字になる。範囲をわずかに越える数は断る（1C-04）', () => {
    const { ja } = TEXTS;
    expect(readNumber('shaft', '0.0000001')).toBe(1e-9);
    expect([writeNumber('shaft', 1e-9), writeSetting(ja, 'shaft', 1e-9), writeSetting(ja, 'shaft', 0)]).toEqual(['0.0000001', '0.0000001%', '0%']);
    expect([writeSetting(ja, 'inertia', 0.0500001), writeSetting(ja, 'inertia', 0.05)]).toEqual(['0.0500001 kg·m²', '0.05 kg·m²']);
    expect([writeSetting(ja, 'rpm', 1234.5678), writeSetting(ja, 'advance', -12.5), writeSetting(ja, 'load', 1000)]).toEqual(['1,234.5678 rpm', '-12.5°', '1,000 N·m']);
    expect([readNumber('ratio', '25.00000000001'), readNumber('ratio', '3.99999999999'), readNumber('ratio', '25')]).toEqual([null, null, 25]);
  });

  it('3 桁ごとでない区切りは断る。小数点のつもりの `,` を、10 倍に読まない（1C-05）', () => {
    expect(['1,2', '1,200'].map((text) => readNumber('ratio', text))).toEqual([null, null]);
    expect(['0,5', '0,05', '5,0', '0.5'].map((text) => readNumber('weight', text))).toEqual([null, null, null, 0.005]);
    expect(['1,200', '１，２００', '1,200.5', '12,00', '1,2000', '0,500', ',500', '1,,200', '1200,', '1.200,5', '500.1,2'].map((text) => readNumber('rpm', text))).toEqual([1200, 1200, 1200.5, ...Array.from({ length: 8 }, () => null)]);
  });

  it('数字に似た文字と、数の途中の空白は断る。全角の数字・小数点・区切りは読む（1S-04）', () => {
    expect(['1²', '1₂', '①', '⑩', '1½', '10％', '𝟏𝟎', '1 2', '1　2', '1\t2', '1. 5', '٣'].map((text) => readNumber('weight', text))).toEqual(Array.from({ length: 12 }, () => null));
    expect(['１０', '１．５', '　１０　', '０９'].map((text) => readNumber('weight', text))).toEqual([0.1, 0.015, 0.1, 0.09]);
    expect(readNumber('rpm', '１，２３４．５')).toBe(1234.5);
  });

  it('書いてよいのは 12 文字まで。いまの値がそれより長ければ、その長さまで。いつでも同じ値を書き直せる（1S-03）', () => {
    expect([longestOf('weight', 0.5), longestOf('rpm', 1234.5678901), longestOf('mass', 0.1 + 0.2)]).toEqual([12, 12, '0.30000000000000004'.length]);
    for (const [key, text] of [['weight', '.00000000001'], ['weight', '.12345678901'], ['inertia', '.12345678901'], ['weight', '99.999999999']] as const) {
      const value = readNumber(key, text)!;
      const written = writeNumber(key, value);
      expect([text.length, written.length <= longestOf(key, value)], text).toEqual([12, true]);
      expect(readNumber(key, written.slice(0, longestOf(key, value)))).toBe(value);
    }
  });

  it('組み替えた定義は、`parseEngine()` を通る JSON と同じ値になる', () => {
    const json = sample('kick-start-1');
    json.crankshaft.inertia = readNumber('inertia', '0.2');
    const result = parseEngine(json);
    expect(result.ok && result.engine.definition).toEqual(built('kick-start-1', { inertia: 0.2 }).definition);
    for (const id of SAMPLE_IDS) {
      const { start } = sampleEngine(id).definition;
      expect(controlKeysOf(start)).toEqual(Object.keys(sample(id).start).slice(2));
    }
  });
});
