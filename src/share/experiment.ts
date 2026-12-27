import { controlOf, type Controls, type Engine, type GasolineControls, parseEngine, type ParseResult, RANGES, type Span, type StartDefinition } from '../engine';
import { MODELS, type SampleId, SAMPLES } from '../samples';
import { divide, type LayoutId } from './layout';

// 画面で変えられる値（docs/architecture.md 5.11・5.12・6.4、AD-24・AD-29）。単位は、定義の JSON と同じ。

/** 組み替える値。変えたら、始めからやり直す（DEF-05） */
export interface BuildSettings {
  /** 気筒の並び */
  readonly layout: LayoutId;
  /** はずみ車の慣性（kg·m²） */
  readonly inertia: number;
  /** 圧縮比 */
  readonly ratio: number;
  /** 往復する部品の質量（kg）。全気筒の合計 */
  readonly mass: number;
  /** 釣り合いおもりと、バランサー軸の割合 */
  readonly weight: number;
  readonly shaft: number;
  readonly from: StartDefinition['from'];
  readonly rpm: number;
}
/** 組み替える値と、操作の初めの値。いまは、ガソリンの実験だけ（7.10 の 1） */
export interface Settings extends BuildSettings, GasolineControls {}

export type BuildKey = keyof BuildSettings;
export type SettingKey = keyof Settings;
/** 数で書く、組み替える値 */
export type NumberKey = Exclude<BuildKey, 'layout' | 'from'>;

export const BUILD_KEYS = ['layout', 'inertia', 'ratio', 'mass', 'weight', 'shaft', 'from', 'rpm'] as const satisfies readonly BuildKey[];
export const CONTROL_KEYS = ['throttle', 'load', 'advance', 'spark'] as const satisfies readonly (keyof GasolineControls)[];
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

/** 見本の値。組み替えた後の値は、エンジンの定義から逆算せず、エンジンと一緒に持つ（AD-29） */
export function settingsOf(sample: SampleId): Settings {
  const { definition: { crankshaft, balancer, cylinders: [cylinder], start }, layout } = SAMPLES[sample];
  if (cylinder === undefined) throw new Error('気筒がありません');
  return {
    layout,
    inertia: crankshaft.inertia,
    ratio: cylinder.compressionRatio,
    mass: cylinder.reciprocatingMass,
    weight: balancer.counterweight,
    ...start,
    from: start.from as StartDefinition['from'], // JSON から読むと、ただの文字になる。値は `parseEngine()` が検査する
    shaft: balancer.shaft,
  };
}

/** 見本に、値を当てはめたエンジン。値は `parseEngine()` が検査する。質量の合計の範囲だけは、エンジンのほうが広いので、ここで調べる（6.3）。 */
export function buildEngine(sample: SampleId, { layout, inertia, ratio, mass, weight, shaft, ...start }: Settings): ParseResult {
  const { definition } = SAMPLES[sample];
  if (!BUILD_RANGES.mass.accepts(mass)) {
    return { ok: false, diagnostics: [{ kind: 'error', where: 'cylinders', message: `往復する部品の質量の合計は、${BUILD_RANGES.mass.expected}にしてください。` }] };
  }
  const rebuilt = {
    ...definition,
    crankshaft: { ...definition.crankshaft, inertia },
    balancer: { counterweight: weight, shaft },
    cylinders: definition.cylinders.map((cylinder) => ({ ...cylinder, compressionRatio: ratio, reciprocatingMass: mass })),
    start,
  };
  return parseEngine(divide(rebuilt, layout));
}

/** 動かす実験: 見本と、組み替えの値と、それを当てはめたエンジン。 */
export interface Build {
  readonly sample: SampleId;
  readonly settings: Settings;
  readonly engine: Engine;
}
/** 値を当てはめて組み立てる。値が検査を通らなければ例外。画面は、通る値だけを渡す */
export function build(sample: SampleId, settings: Settings = settingsOf(sample)): Build {
  const result = buildEngine(sample, settings);
  if (!result.ok) throw new Error(`${sample} の値が検査を通りません: ${JSON.stringify(result.diagnostics)}`);
  return { sample, settings, engine: result.engine };
}
/** 見本のエンジン。 */
export const sampleEngine = (sample: SampleId): Engine => build(sample).engine;

/** 気筒の並びを組み替えられる実験か（UI-14）。標準のアイドルと、それを気筒に分けたもの */
export const canDivide = (sample: SampleId): boolean => sample === 'idle-1' || MODELS.multi.includes(sample);
/** 2 気筒以上では使えない値（DEF-11、PHY-10）。無しと、「回っているところから」に決まる */
export const SINGLE_ONLY = Object.freeze({ shaft: 0, from: 'running' }) satisfies Partial<BuildSettings>;
export const isSingleOnly = (key: SettingKey): key is keyof typeof SINGLE_ONLY => Object.hasOwn(SINGLE_ONLY, key);

/** 標準の値。いちばん新しい `idle` の値とする（5.4） */
export const STANDARD: Settings = Object.freeze(settingsOf('idle-1'));

/** 2 つの値で、違うもの。並べる順に返す。 */
export const differing = (one: Settings, other: Settings): readonly SettingKey[] => SETTING_KEYS.filter((key) => one[key] !== other[key]);

/** 標準と違う値（UI-08）。`setting` は組み替える値、`control` はいまの操作の値、`start` は操作の初めの値だけが違うもの。 */
export interface Change {
  readonly kind: 'setting' | 'control' | 'start';
  readonly key: SettingKey;
}

/** 組み立てた値と、いまの操作の値の、標準と違うもの。 */
export function changesFrom(settings: Settings, controls: Controls): readonly Change[] {
  return [
    ...BUILD_KEYS.filter((key) => settings[key] !== STANDARD[key]).map((key) => ({ kind: 'setting', key }) as const),
    ...CONTROL_KEYS.flatMap((key): readonly Change[] => {
      if (controlOf(controls, key) !== STANDARD[key]) return [{ kind: 'control', key }];
      return settings[key] !== STANDARD[key] ? [{ kind: 'start', key }] : [];
    }),
  ];
}
