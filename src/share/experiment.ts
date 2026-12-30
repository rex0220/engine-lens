import { between, checkDefinition, type Checked, type ControlKey, controlOf, type Controls, type DieselControls, type Engine, type EngineDefinition, type Fields, finish, type FuelName, type GasolineControls, MOST_SLIP, type ParseResult, type Path, RANGES, type Span, type StartDefinition, type SupplyName } from '../engine';
import { MODELS, type SampleId, SAMPLES } from '../samples';
import { divide, type LayoutId, layoutOf, ROTARY } from './layout';

// 画面で変えられる値（docs/architecture.md 5.11・5.12・6.4・7.4・8.4・9.4・10.4、AD-24・AD-29・AD-36・AD-44・AD-51・AD-57）。単位は、定義の JSON と同じ。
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
  /** 往復する部品の質量（kg）。全気筒の合計。ロータリーでは、ローターの質量 */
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
/** ロータリーの圧縮比。見本の形では、14.09 で横腹がハウジングに当たる。組み替えでは、形は変えられない（10.4） */
const ROTARY_RATIO = between(4, 14);
/** その並びで、組み替えられる範囲。ロータリーで違うのは、圧縮比だけ */
export const rangeFor = (key: NumberKey, layout: LayoutId): Span => (key === 'ratio' && layout === ROTARY ? ROTARY_RATIO : BUILD_RANGES[key]);

/** 定義に書いてある、画面で変えられる値。`count` は、質量の合計を求める気筒の数 */
function read(definition: EngineDefinition, layout: LayoutId, count: number): Settings {
  const { crankshaft, balancer, start } = definition;
  const [cylinder] = 'cylinders' in definition ? definition.cylinders : [];
  const part = 'rotor' in definition ? definition.rotor : cylinder;
  if (part === undefined) throw new Error('気筒がありません');
  return {
    layout,
    inertia: crankshaft.inertia,
    ratio: part.compressionRatio,
    ...('octane' in definition && definition.octane !== undefined ? { octane: definition.octane } : {}),
    ...('wallTemperature' in definition ? { wall: definition.wallTemperature } : {}),
    ...('hotSpot' in definition ? { supply: definition.supply, spot: definition.hotSpot } : {}),
    ...('belt' in definition && definition.belt !== undefined ? { slip: definition.belt.slip } : {}),
    mass: 'mass' in part ? part.mass : part.reciprocatingMass * count,
    weight: balancer.counterweight,
    ...start,
    shaft: balancer.shaft,
  };
}
/** 見本の値。組み替えた後の値は、エンジンの定義から逆算せず、エンジンと一緒に持つ（AD-29） */
export function settingsOf(sample: SampleId): Settings {
  const { definition, layout } = SAMPLES[sample]; // 気筒に分ける前の定義なので、質量は、もう合計
  return read(definition as unknown as EngineDefinition, layout, 1); // JSON から読むと、選ぶ値が、ただの文字の型になる。中身は `parseEngine()` が検査する
}
/** 自分のエンジンの値（11.6）。`definition` は、検査を通ったもの */
export function settingsFrom(definition: EngineDefinition): Settings {
  const layout = layoutOf(definition as unknown as Fields);
  if (layout === undefined) throw new Error('動かせない並びです');
  return read(definition, layout, 'cylinders' in definition ? definition.cylinders.length : 1);
}

/** 見本に、値を当てはめた定義の検査。すぐ済むところまで行う（AD-66）。ピストンの質量の合計（6.3）と、ロータリーの圧縮比（10.4）の範囲だけは、エンジンのほうが広いので、ここで調べる。 */
export function checkBuild(sample: SampleId, { layout, inertia, ratio, octane, wall, supply, spot, slip, mass, weight, shaft, ...start }: Settings): Checked {
  const own = SAMPLES[sample].definition;
  const no = (where: Path, code: 'rebuild-ratio' | 'rebuild-mass', { min, max }: Span): Checked => ({ ok: false, diagnostics: [{ kind: 'error', where, code, min, max }] });
  const common = {
    crankshaft: { ...own.crankshaft, inertia },
    balancer: { counterweight: weight, shaft },
    ...(octane === undefined ? {} : { octane }),
    ...(wall === undefined ? {} : { wallTemperature: wall }),
    ...(supply === undefined ? {} : { supply }),
    ...(spot === undefined ? {} : { hotSpot: spot }),
    // 揚程は組み替えられないので、見本のまま
    ...(slip === undefined ? {} : { belt: { ...('belt' in own ? own.belt : {}), slip } }),
    start,
  };
  // ピストンとロータリーの間で替えたら、形とポートは、標準のアイドルか、ロータリーのアイドルのもの（10.4）
  if (layout === ROTARY) {
    if (!ROTARY_RATIO.accepts(ratio)) return no(['rotor', 'compressionRatio'], 'rebuild-ratio', ROTARY_RATIO);
    const definition = 'rotor' in own ? own : SAMPLES['rotary-1'].definition;
    return checkDefinition({ ...definition, ...common, rotor: { ...definition.rotor, compressionRatio: ratio, mass } });
  }
  if (!BUILD_RANGES.mass.accepts(mass)) return no(['cylinders'], 'rebuild-mass', BUILD_RANGES.mass);
  const definition = 'rotor' in own ? SAMPLES['idle-1'].definition : own;
  const cylinders = definition.cylinders.map((cylinder) => ({ ...cylinder, compressionRatio: ratio, reciprocatingMass: mass }));
  return checkDefinition(divide({ ...definition, ...common, cylinders }, layout));
}
/** 見本に、値を当てはめたエンジン */
export function buildEngine(sample: SampleId, settings: Settings): ParseResult {
  const checked = checkBuild(sample, settings);
  return checked.ok ? finish(checked.rest) : checked;
}

/** 見本と、組み替えの値。「作る」では、写した元（11.6） */
export interface Origin {
  readonly sample: SampleId;
  readonly settings: Settings;
}
/** 動かす実験: 見本と、組み替えの値と、それを当てはめたエンジン。 */
export interface Build extends Origin {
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

/** 気筒の並びを組み替えられる実験か（UI-14・UI-22）。標準のアイドルと、それを気筒に分けたものと、ロータリー */
export const canDivide = (sample: SampleId): boolean => sample === 'idle-1' || MODELS.multi.includes(sample) || MODELS.rotary.includes(sample);
/** その実験の `set` に書ける並びか。共有 URL と、ブラウザーの保存で、同じ決まりにする（3bC-02） */
export const isLayoutFor = (sample: SampleId, layout: LayoutId): boolean => layout === SAMPLES[sample].layout || canDivide(sample);
/** 2 気筒以上とロータリーでは使えない値（DEF-11、PHY-10）。無しと、「回っているところから」に決まる */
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
/** 形で別のものになる値。往復する部品と、ローター（AD-57） */
export const WEIGHT_KEYS = ['mass', 'weight'] as const satisfies readonly NumberKey[];
export type WeightKey = (typeof WEIGHT_KEYS)[number];
export const isWeightKey = (key: SettingKey): key is WeightKey => WEIGHT_KEYS.some((each) => each === key);
const weightsOf = ({ mass, weight }: Settings): Pick<Settings, WeightKey> => Object.freeze({ mass, weight });
const WEIGHTS = Object.freeze({ piston: weightsOf(STANDARD), rotary: weightsOf(settingsOf('rotary-1')) });
/** その並びの形の、標準の質量とおもり */
export const weightsFor = (layout: LayoutId): Pick<Settings, WeightKey> => (layout === ROTARY ? WEIGHTS.rotary : WEIGHTS.piston);

/** その実験の値を比べる、標準の値。その実験に無い値が入っていることがある。質量とおもりは、いまの形のものと比べる（AD-57） */
export const standardFor = (settings: Settings): Settings => (settings.layout === ROTARY ? { ...STANDARDS.gasoline, ...WEIGHTS.rotary } : STANDARDS[fuelOf(settings)]);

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
