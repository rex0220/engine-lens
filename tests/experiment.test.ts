import { describe, expect, it } from 'vitest';
import { type Controls, type Engine, type EngineDefinition, parseEngine, RANGES } from '../src/engine';
import { SAMPLES, sampleEngine } from '../src/samples';
import { BUILD_KEYS, BUILD_RANGES, buildEngine, changesFrom, CONTROL_KEYS, differing, type NumberKey, SETTING_KEYS, type Settings, settingsOf, STANDARD } from '../src/share/experiment';
import { readNumber, rangeOf, TEXTS, unitOf, writeNumber, writeSetting } from '../src/text';
import { engineOf, randomNumbers, sample, SAMPLE_IDS } from './helpers';

const NUMBERS = BUILD_KEYS.filter((key): key is NumberKey => key !== 'from');
const built = (id: (typeof SAMPLE_IDS)[number], changes: Partial<Settings>): Engine => {
  const result = buildEngine(id, { ...settingsOf(sampleEngine(id).definition), ...changes });
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.engine;
};
const nameless = (definition: EngineDefinition): EngineDefinition => ({ ...definition, name: '' });

describe('画面で変えられる値（UI-08、AD-24）', () => {
  it('定義から読んだ値は、JSON のその場所の値', () => {
    const json = sample('idle-1');
    Object.assign(json.crankshaft, { inertia: 0.11 });
    Object.assign(json.balancer, { counterweight: 0.12, shaft: 0.13 });
    Object.assign(json.cylinders[0], { compressionRatio: 14, reciprocatingMass: 0.15 });
    json.start = { from: 'kick', rpm: 1600, throttle: 0.17, load: 18, advance: 19, spark: false };
    expect(settingsOf(engineOf(json).definition)).toEqual({ inertia: 0.11, weight: 0.12, shaft: 0.13, ratio: 14, mass: 0.15, from: 'kick', rpm: 1600, throttle: 0.17, load: 18, advance: 19, spark: false });
  });

  it.each(SAMPLE_IDS)('%s: 標準と違うところは、すべて組み替えの一覧にある。標準に値を当てはめると、同じ定義になる', (id) => {
    const engine = sampleEngine(id);
    expect(nameless(built('idle-1', settingsOf(engine.definition)).definition)).toEqual(nameless(engine.definition));
    expect(built(id, {}).definition).toEqual(engine.definition);
    expect(nameless(built(id, STANDARD).definition)).toEqual(nameless(sampleEngine('idle-1').definition));
  });

  it('1 つの値を変えると、定義のその値だけが変わる。見本の JSON は変わらない', () => {
    const before = JSON.stringify(SAMPLES);
    const other: Settings = { inertia: 0.2, ratio: 12, mass: 0.3, weight: 0.6, shaft: 0.7, from: 'kick', rpm: 1234, throttle: 0.9, load: 3, advance: -5, spark: false };
    for (const key of SETTING_KEYS) {
      const settings = settingsOf(built('idle-1', { [key]: other[key] }).definition);
      expect(settings).toEqual({ ...STANDARD, [key]: other[key] });
      expect(differing(STANDARD, settings)).toEqual([key]);
    }
    expect([...differing(STANDARD, other)]).toEqual([...SETTING_KEYS]);
    expect(JSON.stringify(SAMPLES)).toBe(before);
  });

  it('範囲の外の値は、定義の検査が断る。画面に示す範囲は、その検査と同じ（DEF-07）', () => {
    for (const key of NUMBERS) {
      const { min, max } = BUILD_RANGES[key];
      const isAccepted = (value: number): boolean => buildEngine('idle-1', { ...STANDARD, [key]: value }).ok;
      expect([min, max, min - 1e-6, max + 1e-6].map(isAccepted), key).toEqual([true, true, false, false]);
    }
    expect(Object.values(RANGES)).toHaveLength(NUMBERS.length);
  });

  it('標準と違う値は、組み替えの値、いまの操作の値、操作の初めの値だけの違いを、分けて並べる', () => {
    const list = (engine: Engine, changes: Partial<Controls> = {}) => changesFrom(engine, { ...engine.definition.start, ...changes }).map(({ kind, key }) => `${kind} ${key}`);
    expect(list(sampleEngine('idle-1'))).toEqual([]);
    expect(list(sampleEngine('light-flywheel-1'))).toEqual(['setting inertia']);
    expect(list(sampleEngine('early-spark-1'))).toEqual(['setting from', 'setting rpm', 'control throttle', 'control advance']);
    expect(list(sampleEngine('balancer-1'))).toEqual(['setting shaft', 'setting rpm', 'control throttle']);
    // 進角だけを標準に戻しても、初めの値は違ったまま。Reset すると 40° に戻る
    expect(list(sampleEngine('early-spark-1'), { advance: 10 })).toEqual(['setting from', 'setting rpm', 'control throttle', 'start advance']);
    expect(list(sampleEngine('idle-1'), { load: 2, spark: false })).toEqual(['control load', 'control spark']);
  });
});

describe('組み替える値の書き方と読み方（5.11）', () => {
  it('割合は % で、ほかは定義と同じ単位で書く', () => {
    const { ja } = TEXTS;
    const write = (changes: Partial<Settings>, isShort?: boolean) => Object.entries(changes).map(([key, value]) => writeSetting(ja, key as keyof Settings, value, isShort));
    expect(write({ inertia: 0.005, ratio: 10, mass: 0.25, weight: 0.5, shaft: 0, from: 'kick', rpm: 1000, throttle: 0.124, load: 2.5, advance: -5, spark: false })).toEqual([
      '0.005 kg·m²', '10', '0.25 kg', '50%', '0%', 'キックから', '1,000 rpm', '12.4%', '2.5 N·m', '-5°', 'オフ',
    ]);
    expect(write({ inertia: 0.05, ratio: 10, rpm: 1000, throttle: 1, load: 0, advance: 10, spark: true, from: 'running' }, true)).toEqual(['0.05', '10', '1,000', '100%', '0', '10°', 'オン', '回転中から']);
    expect(writeSetting(TEXTS.en, 'from', 'kick')).toBe('Kick');
    expect(NUMBERS.map(unitOf)).toEqual(['kg·m²', '', 'kg', '%', '%', 'rpm']);
    expect(NUMBERS.map((key) => rangeOf(key).join('〜'))).toEqual(['0.001〜10', '4〜25', '0.01〜5', '0〜100', '0〜100', '100〜6,000']);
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
      for (const value of [min, max, ...Array.from({ length: 200 }, () => Number((min + (max - min) * random()).toPrecision(5)))]) {
        expect(readNumber(key, writeNumber(key, value)), `${key} ${value}`).toBe(value);
      }
    }
  });

  it('組み替えた定義は、`parseEngine()` を通る JSON と同じ値になる', () => {
    const json = sample('kick-start-1');
    json.crankshaft.inertia = readNumber('inertia', '0.2');
    const result = parseEngine(json);
    expect(result.ok && result.engine.definition).toEqual(built('kick-start-1', { inertia: 0.2 }).definition);
    expect(CONTROL_KEYS).toEqual(Object.keys(json.start).slice(2));
  });
});
