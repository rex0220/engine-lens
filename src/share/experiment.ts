import { type Controls, type Engine, type EngineDefinition, parseEngine, type ParseResult, RANGES, type Span, type StartDefinition } from '../engine';
import { type SampleId, sampleEngine, SAMPLES } from '../samples';

// 画面で変えられる値（docs/architecture.md 5.11・5.12、AD-24）。単位は、定義の JSON と同じ。

/** 組み替える値。変えたら、始めからやり直す（DEF-05） */
export interface BuildSettings {
  /** はずみ車の慣性（kg·m²） */
  readonly inertia: number;
  /** 圧縮比 */
  readonly ratio: number;
  /** 往復する部品の質量（kg） */
  readonly mass: number;
  /** 釣り合いおもりと、バランサー軸の割合 */
  readonly weight: number;
  readonly shaft: number;
  readonly from: StartDefinition['from'];
  readonly rpm: number;
}
/** 組み替える値と、操作の初めの値 */
export interface Settings extends BuildSettings, Controls {}

export type BuildKey = keyof BuildSettings;
export type SettingKey = keyof Settings;
/** 数で書く、組み替える値 */
export type NumberKey = Exclude<BuildKey, 'from'>;

export const BUILD_KEYS = ['inertia', 'ratio', 'mass', 'weight', 'shaft', 'from', 'rpm'] as const satisfies readonly BuildKey[];
export const CONTROL_KEYS = ['throttle', 'load', 'advance', 'spark'] as const satisfies readonly (keyof Controls)[];
/** 並べる順。共有 URL も、この順で書く（5.12） */
export const SETTING_KEYS: readonly SettingKey[] = [...BUILD_KEYS, ...CONTROL_KEYS];

export const BUILD_RANGES: Readonly<Record<NumberKey, Span>> = {
  inertia: RANGES.inertia,
  ratio: RANGES.compressionRatio,
  mass: RANGES.reciprocatingMass,
  weight: RANGES.counterweight,
  shaft: RANGES.shaft,
  rpm: RANGES.rpm,
};

/** 定義から、画面で変えられる値を読む。 */
export function settingsOf({ crankshaft, balancer, cylinders: [cylinder], start }: EngineDefinition): Settings {
  if (cylinder === undefined) throw new Error('気筒がありません');
  return {
    inertia: crankshaft.inertia,
    ratio: cylinder.compressionRatio,
    mass: cylinder.reciprocatingMass,
    weight: balancer.counterweight,
    ...start,
    shaft: balancer.shaft,
  };
}

/** 見本に、値を当てはめたエンジン。値は `parseEngine()` が検査する。質量の合計の範囲だけは、エンジンのほうが広いので、ここで調べる（6.3）。 */
export function buildEngine(sample: SampleId, { inertia, ratio, mass, weight, shaft, ...start }: Settings): ParseResult {
  const json = SAMPLES[sample];
  if (!BUILD_RANGES.mass.accepts(mass)) {
    return { ok: false, diagnostics: [{ kind: 'error', where: 'cylinders', message: `往復する部品の質量の合計は、${BUILD_RANGES.mass.expected}にしてください。` }] };
  }
  return parseEngine({
    ...json,
    crankshaft: { ...json.crankshaft, inertia },
    balancer: { counterweight: weight, shaft },
    cylinders: json.cylinders.map((cylinder) => ({ ...cylinder, compressionRatio: ratio, reciprocatingMass: mass })),
    start,
  });
}

/** 標準の値。いちばん新しい `idle` の値とする（5.4） */
export const STANDARD: Settings = Object.freeze(settingsOf(sampleEngine('idle-1').definition));

/** 2 つの値で、違うもの。並べる順に返す。 */
export const differing = (one: Settings, other: Settings): readonly SettingKey[] => SETTING_KEYS.filter((key) => one[key] !== other[key]);

/** 標準と違う値（UI-08）。`setting` は組み替える値、`control` はいまの操作の値、`start` は操作の初めの値だけが違うもの。 */
export interface Change {
  readonly kind: 'setting' | 'control' | 'start';
  readonly key: SettingKey;
}

/** 動かしているエンジンと、いまの操作の値の、標準と違うもの。 */
export function changesFrom(engine: Engine, controls: Controls): readonly Change[] {
  const settings = settingsOf(engine.definition);
  return [
    ...BUILD_KEYS.filter((key) => settings[key] !== STANDARD[key]).map((key) => ({ kind: 'setting', key }) as const),
    ...CONTROL_KEYS.flatMap((key): readonly Change[] => {
      if (controls[key] !== STANDARD[key]) return [{ kind: 'control', key }];
      return settings[key] !== STANDARD[key] ? [{ kind: 'start', key }] : [];
    }),
  ];
}
