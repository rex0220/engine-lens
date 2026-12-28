import { type ControlKey, controlOf, type Controls, type DieselControls, type Engine, type FuelName, type GasolineControls, MOST_SLIP, parseEngine, type ParseResult, RANGES, type Span, type StartDefinition, type SupplyName } from '../engine';
import { MODELS, type SampleId, SAMPLES } from '../samples';
import { divide, type LayoutId } from './layout';

// 画面で変えられる値（docs/architecture.md 5.11・5.12・6.4・7.4・8.4・9.4、AD-24・AD-29・AD-36・AD-44・AD-51）。単位は、定義の JSON と同じ。
// 実験によって、無い値がある。無い値は、`undefined` を入れるのでなく、項目も置かない。

/** 組み替える値。変えたら、始めからやり直す（DEF-05） */
export interface BuildSettings {
  /** 気筒の並び */
  readonly layout: LayoutId;
  /** はずみ車の慣性（kg·m²） */
  readonly inertia: number;
  /** 圧縮比 */
  readonly ratio: number;
  /** オクタン価。ノッキングを計算する実験だけにある（DEF-12） */
  readonly octane?: number;
  /** 壁の温度（℃）。ディーゼルだけにある（DEF-13） */
  readonly wall?: number;
  /** 燃料の入れ方と、熱い所の温度（℃）。水素だけにある（DEF-14） */
  readonly supply?: SupplyName;
  readonly spot?: number;
  /** ベルトのずれ（コマ）。正なら、弁が遅れる。ベルトのずれの実験だけにある（DEF-15） */
  readonly slip?: number;
  /** 往復する部品の質量（kg）。全気筒の合計 */
  readonly mass: number;
  /** 釣り合いおもりと、バランサー軸の割合 */
  readonly weight: number;
  readonly shaft: number;
  readonly from: StartDefinition['from'];
  readonly rpm: number;
}
/** どちらの燃料にもある操作は必ずあり、片方だけの操作は、その燃料の実験だけにある（AD-35） */
type StartControls = Pick<GasolineControls, 'load' | 'advance'> & Partial<Omit<GasolineControls, 'load' | 'advance'> & Omit<DieselControls, 'load' | 'advance'>>;
/** 組み替える値と、操作の初めの値 */
export interface Settings extends BuildSettings, StartControls {}

export type BuildKey = keyof BuildSettings;
export type SettingKey = keyof Settings;
/** 数で書く、組み替える値 */
export type NumberKey = Exclude<BuildKey, 'layout' | 'supply' | 'slip' | 'from'>;

export const BUILD_KEYS = ['layout', 'inertia', 'ratio', 'octane', 'wall', 'supply', 'spot', 'slip', 'mass', 'weight', 'shaft', 'from', 'rpm'] as const satisfies readonly BuildKey[];
export const CONTROL_KEYS = ['throttle', 'amount', 'load', 'advance', 'spark', 'injection'] as const satisfies readonly ControlKey[];
/** その燃料にある操作 */
export const controlKeysOf = (controls: Controls): readonly ControlKey[] => CONTROL_KEYS.filter((key) => controlOf(controls, key) !== undefined);
/** 並べる順。共有 URL も、この順で書く（5.12） */
export const SETTING_KEYS: readonly SettingKey[] = [...BUILD_KEYS, ...CONTROL_KEYS];

/** 選べる、ベルトのずれ。いちばん早いものから、いちばん遅れるものまで、1 コマごと（9.4） */
export const SLIPS: readonly number[] = Array.from({ length: 2 * MOST_SLIP + 1 }, (_, i) => i - MOST_SLIP);

export const BUILD_RANGES: Readonly<Record<NumberKey, Span>> = {
  inertia: RANGES.inertia,
  ratio: RANGES.compressionRatio,
  octane: RANGES.octane,
  wall: RANGES.wallTemperature,
  spot: RANGES.hotSpot,
  mass: RANGES.reciprocatingMass,
  weight: RANGES.counterweight,
  shaft: RANGES.shaft,
  rpm: RANGES.rpm,
};

/** 見本の値。組み替えた後の値は、エンジンの定義から逆算せず、エンジンと一緒に持つ（AD-29） */
export function settingsOf(sample: SampleId): Settings {
  const { definition, layout } = SAMPLES[sample];
  const { crankshaft, balancer, cylinders: [cylinder], start } = definition;
  if (cylinder === undefined) throw new Error('気筒がありません');
  return {
    layout,
    inertia: crankshaft.inertia,
    ratio: cylinder.compressionRatio,
    ...('octane' in definition ? { octane: definition.octane } : {}),
    ...('wallTemperature' in definition ? { wall: definition.wallTemperature } : {}),
    ...('hotSpot' in definition ? { supply: definition.supply as SupplyName, spot: definition.hotSpot } : {}),
    ...('belt' in definition ? { slip: definition.belt.slip } : {}),
    mass: cylinder.reciprocatingMass,
    weight: balancer.counterweight,
    ...start,
    from: start.from as StartDefinition['from'], // JSON から読むと、ただの文字になる（`supply` も）。値は `parseEngine()` が検査する
    shaft: balancer.shaft,
  };
}

/** 見本に、値を当てはめたエンジン。値は `parseEngine()` が検査する。質量の合計の範囲だけは、エンジンのほうが広いので、ここで調べる（6.3）。 */
export function buildEngine(sample: SampleId, { layout, inertia, ratio, octane, wall, supply, spot, slip, mass, weight, shaft, ...start }: Settings): ParseResult {
  const { definition } = SAMPLES[sample];
  if (!BUILD_RANGES.mass.accepts(mass)) {
    return { ok: false, diagnostics: [{ kind: 'error', where: 'cylinders', message: `往復する部品の質量の合計は、${BUILD_RANGES.mass.expected}にしてください。` }] };
  }
  const rebuilt = {
    ...definition,
    crankshaft: { ...definition.crankshaft, inertia },
    balancer: { counterweight: weight, shaft },
    cylinders: definition.cylinders.map((cylinder) => ({ ...cylinder, compressionRatio: ratio, reciprocatingMass: mass })),
    ...(octane === undefined ? {} : { octane }),
    ...(wall === undefined ? {} : { wallTemperature: wall }),
    ...(supply === undefined ? {} : { supply }),
    ...(spot === undefined ? {} : { hotSpot: spot }),
    // 揚程は組み替えられないので、見本のまま
    ...(slip === undefined ? {} : { belt: { ...('belt' in definition ? definition.belt : {}), slip } }),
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
/** 燃料ごとの、比べる相手。標準のアイドルにはオクタン価が無いので、いちばんノッキングしにくい 100 とする。ベルトのずれも無いので、0 とする（AD-36・AD-44・AD-51） */
const STANDARDS = Object.freeze({
  gasoline: Object.freeze({ ...STANDARD, octane: 100, slip: 0 }),
  diesel: Object.freeze(settingsOf('diesel-idle-1')),
  hydrogen: Object.freeze(settingsOf('hydrogen-idle-1')),
}) satisfies Readonly<Record<FuelName, Settings>>;
/** 軽油の実験の値か */
export const isDieselSettings = ({ amount }: Settings): boolean => amount !== undefined;
const fuelOf = (settings: Settings): FuelName => (isDieselSettings(settings) ? 'diesel' : settings.supply === undefined ? 'gasoline' : 'hydrogen');
/** その実験の値を比べる、標準の値。その実験に無い値が入っていることがある */
export const standardFor = (settings: Settings): Settings => STANDARDS[fuelOf(settings)];

/** 2 つの値で、違うもの。並べる順に返す。 */
export const differing = (one: Settings, other: Settings): readonly SettingKey[] => SETTING_KEYS.filter((key) => one[key] !== other[key]);

/** 標準と違う値（UI-08）。`setting` は組み替える値、`control` はいまの操作の値、`start` は操作の初めの値だけが違うもの。 */
export interface Change {
  readonly kind: 'setting' | 'control' | 'start';
  readonly key: SettingKey;
}

/** 組み立てた値と、いまの操作の値の、標準と違うもの。 */
export function changesFrom(settings: Settings, controls: Controls): readonly Change[] {
  const standard = standardFor(settings);
  return [
    ...BUILD_KEYS.filter((key) => settings[key] !== undefined && settings[key] !== standard[key]).map((key) => ({ kind: 'setting', key }) as const),
    ...controlKeysOf(controls).flatMap((key): readonly Change[] => {
      if (controlOf(controls, key) !== standard[key]) return [{ kind: 'control', key }];
      return settings[key] !== standard[key] ? [{ kind: 'start', key }] : [];
    }),
  ];
}
