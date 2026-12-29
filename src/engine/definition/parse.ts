import { firstState } from '../start';
import { snapAngle } from '../units';
import { compressionLimits, flankFault, mouthAreaOf, type RotarySize, wallFaceOf } from '../rotary';
import { compileEngine, type Engine, MM2, rotarySizeOf } from './compile';
import { ANY, between, DIESEL_CONTROLS, GASOLINE_CONTROLS, type Range, type Span } from './ranges';
import type {
  BalancerDefinition,
  BeltDefinition,
  CrankshaftDefinition,
  CylinderDefinition,
  Diagnostic,
  EngineDefinition,
  FuelName,
  IntakeDefinition,
  PistonDefinition,
  RotaryDefinition,
  RotorDefinition,
  StartDefinition,
  SupplyName,
  ValveDefinition,
} from './types';

export const FORMAT = 'engine-lens-engine';
export const VERSION = 1;

export type ParseResult =
  | { readonly ok: true; readonly engine: Engine }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

type Fields = Readonly<Record<string, unknown>>;

const POSITIVE: Range = { accepts: (value) => value > 0, expected: '0 より大きい数' };

const CRANKSHAFT: Readonly<Record<keyof CrankshaftDefinition, Span>> = {
  inertia: between(0.001, 10),
  friction: between(0.1, 100),
  frictionPerSpeed: between(0.0001, 0.1),
};
const BALANCER: Readonly<Record<keyof BalancerDefinition, Span>> = {
  counterweight: between(0, 1),
  shaft: between(0, 1),
};
const CYLINDER = {
  bore: between(20, 200),
  stroke: between(20, 200),
  rod: POSITIVE, // stroke との比は、別に調べる
  compressionRatio: between(4, 25),
  reciprocatingMass: between(0.001, 5), // 合計 0.01 kg を、6 気筒に分けられるように（6.3）
  delay: { accepts: (value: number) => value >= 0 && value < 720, expected: '0 以上 720 未満' },
} satisfies Readonly<Record<Exclude<keyof CylinderDefinition, 'id'>, Range>>;
type ValveRanges = Readonly<Record<keyof ValveDefinition, Range>>;
/** 弁とポートの時期。面積は、ピストンの面積か、部屋の壁との比で、別に調べる */
const PISTON_VALVES: Readonly<Record<'intake' | 'exhaust', ValveRanges>> = {
  intake: { open: between(-60, 40), close: between(150, 280), area: POSITIVE },
  exhaust: { open: between(440, 570), close: between(680, 780), area: POSITIVE },
};
/** 排気の close は、open と比べる */
const ROTARY_PORTS: typeof PISTON_VALVES = {
  intake: { open: between(-60, 80), close: between(250, 380), area: POSITIVE },
  exhaust: { open: between(640, 800), close: ANY, area: POSITIVE },
};
/** 形が決まらなければ、時期の範囲も決まらない */
const ANY_VALVE: ValveRanges = { open: ANY, close: ANY, area: POSITIVE };
/** ロータリーの形（10.3） */
const ROTOR = {
  eccentricity: between(3, 25),
  radius: between(20, 250), // eccentricity との比は、別に調べる
  width: between(15, 200),
  compressionRatio: between(4, 25), // 形で決まる上限と下限は、別に調べる
  mass: between(0.01, 5),
} satisfies Readonly<Record<keyof RotorDefinition, Range>>;
const START_RPM = between(100, 6000);
/** 着火の遅れの式が使える範囲（AD-31） */
const OCTANE = between(80, 100);
/** 壁の温度（℃） */
const WALL = between(0, 250);
/** 熱い所の温度（℃）（AD-42） */
const HOT_SPOT = between(200, 900);
/** ベルトのずれの、いちばん大きいもの（コマ）。早まる向きも、遅れる向きも同じ */
export const MOST_SLIP = 8;
/** ベルトのずれと、弁の揚程（9.3） */
const BELT: Readonly<Record<keyof BeltDefinition, Range>> = {
  slip: { accepts: (value) => Number.isInteger(value) && Math.abs(value) <= MOST_SLIP, expected: `-${MOST_SLIP} 以上 ${MOST_SLIP} 以下の整数` },
  lift: between(1, 15),
};
/** 画面で組み替えられる数の範囲（設計書 5.11）。往復する部品の質量は、全気筒の合計（6.4）。 */
export const RANGES = Object.freeze({
  inertia: CRANKSHAFT.inertia,
  counterweight: BALANCER.counterweight,
  shaft: BALANCER.shaft,
  compressionRatio: CYLINDER.compressionRatio,
  reciprocatingMass: between(0.01, 5),
  rpm: START_RPM,
  octane: OCTANE,
  wallTemperature: WALL,
  hotSpot: HOT_SPOT,
});

const ROD_PER_STROKE = { min: 1, max: 5 };
/** ピストンの面積に対する、弁と絞りの面積の割合 */
const VALVE_SHARE = { min: 0.01, max: 0.3 };
const THROTTLE_SHARE = { min: 0.0001, max: 0.3 };
/** ロータリーの頂点までの長さの、偏心量に対する割合 */
const RADIUS_PER_ECCENTRICITY = { min: 5, max: 11 };
/** ロータリーの排気口が、開いてから閉じるまで（度） */
const EXHAUST_SPAN = between(365, 450);
/** 1 室の壁の弦 × 幅に対する、ポートと絞りの面積の割合 */
const PORT_SHARE = { min: 0.005, max: 0.15 };
const PORT_THROTTLE_SHARE = { min: 0.00005, max: 0.15 };
/** 十進でちょうど境目の値が、2 進の丸め誤差で外れないように広げる割合 */
const ROUNDING = 1e-12;
/** ほかの値 `base` の min〜max 倍に入っているか。 */
const isWithin = (value: number, base: number, { min, max }: { readonly min: number; readonly max: number }): boolean =>
  value >= base * min * (1 - ROUNDING) && value <= base * max * (1 + ROUNDING);

/** 知らせに書く、上限と下限。書いた数を入れれば通るように、小数点の後 `digits` 桁で、上限は切り捨て、下限は切り上げる（3aR-02） */
const atMost = (limit: number, digits: number): number => Math.floor(limit * 10 ** digits) / 10 ** digits;
const atLeast = (limit: number, digits: number): number => Math.ceil(limit * 10 ** digits) / 10 ** digits;

const FUELS: readonly FuelName[] = ['gasoline', 'diesel', 'hydrogen'];
const SUPPLIES: readonly SupplyName[] = ['port', 'direct'];
const STARTS: readonly StartDefinition['from'][] = ['running', 'kick'];
const MAX_CYLINDERS = 6;
/** 動かせる並び。気筒ごとの遅れを、1 番から順に書いたもの（DEF-09） */
const DELAYS: readonly (readonly number[])[] = [[0], [0, 360], [0, 180], [0, 540, 180, 360], [0, 480, 240, 600, 120, 360]];

/** 燃料によって、書けないことのある項目と、書ける燃料（DEF-12〜14） */
const OWNERS: ReadonlyMap<string, string> = new Map([
  ...['octane', 'belt'].map((where) => [where, 'ガソリン'] as const),
  ...['intake.throttleArea', 'start.throttle', 'start.spark'].map((where) => [where, 'ガソリンと水素'] as const),
  ...['supply', 'hotSpot'].map((where) => [where, '水素'] as const),
  ...['wallTemperature', 'start.amount', 'start.injection'].map((where) => [where, '軽油'] as const),
]);

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const keysOf = <T extends object>(ranges: T): (keyof T & string)[] => Object.keys(ranges) as (keyof T & string)[];

type Report = (where: string, message: string) => void;

/** 形と値は正しいが、まだ動かせないところ（DEF-08・DEF-09・DEF-11〜16、設計書 6.3・7.3・8.3・9.3・10.3）。 */
function unsupportedIn(definition: EngineDefinition): readonly Diagnostic[] {
  const found: Diagnostic[] = [];
  const report: Report = (where, message) => void found.push({ kind: 'unsupported', where, message });
  if ('rotor' in definition) unsupportedRotary(definition, report);
  else unsupportedPistons(definition, report);
  return found;
}
/** ロータリーの定義に、書けないもの。型の上では書けないが、JSON には書いてあるかもしれない */
function unsupportedRotary(definition: RotaryDefinition, report: Report): void {
  const { fuel, start, balancer }: Pick<EngineDefinition, 'fuel' | 'start' | 'balancer'> = definition;
  if (fuel !== 'gasoline') report('fuel', `ロータリーには、まだ${fuel === 'diesel' ? '軽油' : '水素'}を使えません。`);
  if ('octane' in definition) report('octane', 'ロータリーでは、まだノッキングを計算できません。');
  if ('belt' in definition) report('belt', 'ロータリーには弁が無いので、ベルトのずれは計算できません。');
  if (start.from !== 'running') report('start.from', 'ロータリーは、まだキックでは始められません。');
  if (balancer.shaft !== 0) report('balancer.shaft', 'ロータリーには、まだバランサー軸を付けられません。');
}
function unsupportedPistons({ balancer, cylinders, start, ...definition }: PistonDefinition, report: Report): void {
  if (!DELAYS.some((delays) => delays.length === cylinders.length && delays.every((delay, i) => delay === cylinders[i]?.delay))) {
    report('cylinders', 'この気筒の数と遅れの並びは、まだ動かせません。');
  }
  const [first] = cylinders;
  if (cylinders.some((cylinder) => keysOf(CYLINDER).some((key) => key !== 'delay' && cylinder[key] !== first?.[key]))) {
    report('cylinders', '寸法や質量の違う気筒を並べたエンジンは、まだ動かせません。');
  }
  if (cylinders.length > 1 && start.from !== 'running') report('start.from', '気筒が 2 つ以上のエンジンは、まだキックでは始められません。');
  if (cylinders.length > 1 && balancer.shaft !== 0) report('balancer.shaft', '気筒が 2 つ以上のエンジンには、まだバランサー軸を付けられません。');
  if (cylinders.length > 1 && 'octane' in definition) report('octane', '気筒が 2 つ以上のエンジンでは、まだノッキングを計算できません。');
  if (cylinders.length > 1 && 'belt' in definition) report('belt', '気筒が 2 つ以上のエンジンでは、まだベルトのずれを計算できません。');
  if ('octane' in definition && 'belt' in definition) report('belt', 'ノッキングとベルトのずれは、まだ一緒に計算できません。');
  if (cylinders.length > 1 && definition.fuel === 'diesel') report('fuel', '気筒が 2 つ以上のエンジンには、まだ軽油を使えません。');
  if (cylinders.length > 1 && definition.fuel === 'hydrogen') report('fuel', '気筒が 2 つ以上のエンジンには、まだ水素を使えません。');
}

type Numbers<K extends string> = Readonly<Partial<Record<K, number>>>;
/** ロータリーの、項目をまたぐ範囲（10.3）。比べる値が、どれも正しいときだけ調べる。 */
function checkRotary(rotor: Numbers<keyof RotorDefinition>, intake: Numbers<'area' | 'throttleArea'>, exhaust: Numbers<keyof ValveDefinition>, report: Report): void {
  const { eccentricity, radius, width, compressionRatio } = rotor;
  // 組み立てるときと同じ格子にそろえてから調べる。差を取ってから丸めると、組み立てた後に範囲を外れることがある（3aC-02）
  const [open, close] = [exhaust.open, exhaust.close].map((angle) => (angle === undefined ? undefined : snapAngle(angle)));
  const isTimed = open !== undefined && close !== undefined && EXHAUST_SPAN.accepts(snapAngle(close - open));
  if (open !== undefined && close !== undefined && !isTimed) {
    const { min, max } = EXHAUST_SPAN;
    report('exhaust.close', `排気口が開く角度（${open}°）の ${min}〜${max}° 後（${snapAngle(open + min)} 以上 ${snapAngle(open + max)} 以下）にしてください。`);
  }
  if (eccentricity === undefined || radius === undefined) return;
  if (!isWithin(radius, eccentricity, RADIUS_PER_ECCENTRICITY)) {
    report('rotor.radius', `偏心量（${eccentricity} mm）の ${RADIUS_PER_ECCENTRICITY.min}〜${RADIUS_PER_ECCENTRICITY.max} 倍にしてください。`);
    return;
  }
  if (width === undefined) return;
  const size = rotarySizeOf({ eccentricity, radius, width });
  if (compressionRatio !== undefined) checkFlank(size, compressionRatio, report);
  checkPorts(size, { ...intake, exhaust: exhaust.area }, isTimed ? mouthAreaOf(size, open, close) : null, report);
}
/** 圧縮比が高すぎると、ローターの横腹がハウジングに当たる。低すぎると、横腹がへこむ（AD-54） */
function checkFlank(size: RotarySize, compressionRatio: number, report: Report): void {
  const fault = flankFault(size, compressionRatio);
  if (fault === null) return;
  const limits = compressionLimits(size);
  report('rotor.compressionRatio', fault === 'touching'
    ? `この形では ${atMost(limits.touching, 2)} までにしてください。それより高いと、ローターの横腹がハウジングに当たります。`
    : `この形では ${atLeast(limits.flat, 2)} からにしてください。それより低いと、ローターの横腹がへこみます。`);
}
/** ポートと絞りの面積。`mouth` は、時期で決まる排気口の広さ（m²）。時期が誤っていれば null で、排気の上限が決まらないので、上限を調べない（AD-55、3aR-04） */
function checkPorts(size: RotarySize, areas: Numbers<'area' | 'throttleArea' | 'exhaust'>, mouth: number | null, report: Report): void {
  const face = wallFaceOf(size) / MM2;
  const check = (where: string, area: number | undefined, { min, max }: typeof PORT_SHARE, widest = Infinity): void => {
    if (area === undefined) return;
    const most = widest / MM2;
    const [lowest, highest] = [face * min, face * max];
    if (area < lowest * (1 - ROUNDING)) report(where, `${atLeast(lowest, 1)} mm² 以上（1 室の壁の、弦 × 幅の ${min * 100}% 以上）にしてください。`);
    // 組み立てと同じ単位で比べる。mm² に割り戻すと、最後の桁だけ口を越えるものが通る（3aS-03）
    else if (area * MM2 > widest && most < highest) report(where, `この時期の口は ${atMost(most, 1)} mm² までです。それ以下にしてください。`);
    else if (area > highest * (1 + ROUNDING)) report(where, `${atMost(highest, 1)} mm² 以下（1 室の壁の、弦 × 幅の ${max * 100}% 以下）にしてください。`);
  };
  check('intake.area', areas.area, PORT_SHARE);
  check('intake.throttleArea', areas.throttleArea, PORT_THROTTLE_SHARE);
  if (mouth === null) check('exhaust.area', areas.exhaust, { ...PORT_SHARE, max: Infinity });
  else check('exhaust.area', areas.exhaust, PORT_SHARE, mouth);
}

/** `JSON.parse` した値を検査し、動かせるエンジンにする。見つかる誤りは、まとめて返す（DEF-02・DEF-03・DEF-08）。 */
export function parseEngine(input: unknown): ParseResult {
  const errors: Diagnostic[] = [];
  const report: Report = (where, message) => void errors.push({ kind: 'error', where, message });
  const failed = (diagnostics: readonly Diagnostic[]): ParseResult => ({ ok: false, diagnostics });

  if (!isFields(input)) {
    report('', '定義は、JSON のオブジェクトにしてください。');
    return failed(errors);
  }
  // 形式か版が違えば、ほかの項目の意味も分からないので、ここでやめる
  if (input.format !== FORMAT) {
    report('format', `形式は "${FORMAT}" にしてください。`);
    return failed(errors);
  }
  if (input.version !== VERSION) {
    report('version', `読める版は ${VERSION} だけです。`);
    return failed(errors);
  }

  const pathOf = (where: string, key: string): string => {
    if (!/^\w+$/.test(key)) return `${where}[${JSON.stringify(key)}]`; // `intake.area` という名前と、intake の中の area を区別する
    return where === '' ? key : `${where}.${key}`;
  };
  const checkFields = (fields: Fields, where: string, keys: readonly string[], optional: readonly string[] = []): void => {
    for (const key of keys) if (!Object.hasOwn(fields, key)) report(pathOf(where, key), '項目がありません。');
    for (const key of Object.keys(fields)) {
      if (keys.includes(key) || optional.includes(key)) continue;
      const path = pathOf(where, key);
      const owner = OWNERS.get(path);
      report(path, owner === undefined ? '知らない項目です。' : `${owner}の定義だけに書ける項目です。`);
    }
  };
  /** 項目の値が条件に合えば返す。項目が無いことは checkFields が知らせる。 */
  const read = <T>(fields: Fields, where: string, key: string, accepts: (value: unknown) => value is T, expected: string): T | undefined => {
    if (!Object.hasOwn(fields, key)) return undefined;
    const value = fields[key];
    if (accepts(value)) return value;
    report(pathOf(where, key), `${expected}にしてください。`);
    return undefined;
  };
  const readObject = (fields: Fields, where: string, key: string): Fields =>
    read(fields, where, key, isFields, 'オブジェクト') ?? {};
  const readNumber = (fields: Fields, where: string, key: string, range: Range): number | undefined => {
    const value = read(fields, where, key, (v): v is number => typeof v === 'number' && Number.isFinite(v), '数');
    if (value === undefined) return undefined;
    if (range.accepts(value)) return value + 0; // -0 を 0 にそろえる
    report(pathOf(where, key), `${range.expected}にしてください。`);
    return undefined;
  };
  const readNumbers = <K extends string>(fields: Fields, where: string, ranges: Readonly<Partial<Record<K, Range>>>): Partial<Record<K, number>> => {
    const values: Partial<Record<K, number>> = {};
    for (const [key, range] of Object.entries(ranges) as [K, Range][]) values[key] = readNumber(fields, where, key, range);
    return values;
  };
  const isText = (max: number) => (value: unknown): value is string =>
    typeof value === 'string' && value !== '' && [...value].length <= max;
  /** 中の項目を調べる。オブジェクトでないときは、それだけを知らせる。 */
  const section = (key: string, keys: readonly string[]): Fields => {
    const fields = readObject(top, '', key);
    if (isFields(top[key])) checkFields(fields, key, keys);
    return fields;
  };

  const top: Fields = input;
  // 燃料が決まらなければ、ガソリンの形とみなして、ほかの誤りも知らせる
  const isDiesel = top.fuel === 'diesel';
  const isHydrogen = top.fuel === 'hydrogen';
  // 形は、cylinders か rotor の、どちらか 1 つで決まる（DEF-16）
  const [hasCylinders, hasRotor] = [Object.hasOwn(top, 'cylinders'), Object.hasOwn(top, 'rotor')];
  const isRotary = hasRotor && !hasCylinders;
  const ports = hasCylinders === hasRotor ? { intake: ANY_VALVE, exhaust: ANY_VALVE } : isRotary ? ROTARY_PORTS : PISTON_VALVES;
  /** その燃料では、必ず書く項目 */
  const own = isDiesel ? ['wallTemperature'] : isHydrogen ? ['supply', 'hotSpot'] : [];
  checkFields(
    top,
    '',
    ['format', 'version', 'name', 'crankshaft', 'balancer', isRotary ? 'rotor' : 'cylinders', 'intake', 'exhaust', 'fuel', 'start', ...own],
    ['rotor', ...(isDiesel || isHydrogen ? [] : ['octane', 'belt'])],
  );
  if (hasRotor && hasCylinders) report('rotor', 'cylinders と一緒には書けません。ピストンなら cylinders、ロータリーなら rotor だけを書いてください。');
  const name = read(top, '', 'name', isText(100), '1〜100 文字の文字列');
  const crankshaft = readNumbers(section('crankshaft', keysOf(CRANKSHAFT)), 'crankshaft', CRANKSHAFT);
  const balancer = readNumbers(section('balancer', keysOf(BALANCER)), 'balancer', BALANCER);
  const intakeRanges: ValveRanges & { readonly throttleArea?: Range } = isDiesel ? ports.intake : { ...ports.intake, throttleArea: POSITIVE }; // 軽油には、絞りが無い
  const intake = readNumbers<keyof IntakeDefinition>(section('intake', keysOf(intakeRanges)), 'intake', intakeRanges);
  const exhaust = readNumbers(section('exhaust', keysOf(ports.exhaust)), 'exhaust', ports.exhaust);
  const fuel = read(top, '', 'fuel', (v): v is FuelName => FUELS.some((known) => known === v), `${FUELS.map((known) => `"${known}"`).join('・')} のどれか`);

  const octane = isDiesel || isHydrogen ? undefined : readNumber(top, '', 'octane', OCTANE);
  const belt = isDiesel || isHydrogen || !Object.hasOwn(top, 'belt') ? undefined : readNumbers(section('belt', keysOf(BELT)), 'belt', BELT);
  const wallTemperature = isDiesel ? readNumber(top, '', 'wallTemperature', WALL) : undefined;
  const supply = isHydrogen ? read(top, '', 'supply', (v): v is SupplyName => SUPPLIES.some((known) => known === v), '"port" か "direct" ') : undefined;
  const hotSpot = isHydrogen ? readNumber(top, '', 'hotSpot', HOT_SPOT) : undefined;

  const { ranges: controlRanges, toggle } = isDiesel ? DIESEL_CONTROLS : GASOLINE_CONTROLS;
  const startFields = section('start', ['from', 'rpm', ...Object.keys(controlRanges), toggle]);
  const from = read(startFields, 'start', 'from', (v): v is StartDefinition['from'] => STARTS.some((known) => known === v), '"running" か "kick" ');
  const start = {
    from,
    rpm: readNumber(startFields, 'start', 'rpm', START_RPM),
    ...readNumbers(startFields, 'start', controlRanges as Readonly<Record<string, Range>>),
    [toggle]: read(startFields, 'start', toggle, (v): v is boolean => typeof v === 'boolean', 'true か false '),
  };

  const rotor = isRotary ? readNumbers(section('rotor', keysOf(ROTOR)), 'rotor', ROTOR) : undefined;
  if (rotor !== undefined) checkRotary(rotor, intake, exhaust, report);

  const cylinders: Partial<CylinderDefinition>[] = [];
  const list = read(top, '', 'cylinders', (v): v is readonly unknown[] => Array.isArray(v), '配列') ?? [];
  if (Array.isArray(top.cylinders) && (list.length < 1 || list.length > MAX_CYLINDERS)) {
    report('cylinders', `気筒は 1〜${MAX_CYLINDERS} 個にしてください。`);
  }
  const ids = new Set<string>();
  const wrongAreas = new Set<string>(); // 知らせは、面積の項目ごとに 1 つ
  for (const [index, value] of list.slice(0, MAX_CYLINDERS).entries()) {
    const where = `cylinders[${index}]`;
    if (!isFields(value)) {
      report(where, 'オブジェクトにしてください。');
      continue;
    }
    checkFields(value, where, ['id', ...keysOf(CYLINDER)]);
    const id = read(value, where, 'id', isText(20), '1〜20 文字の文字列');
    if (id !== undefined && ids.has(id)) report(`${where}.id`, `"${id}" という気筒が 2 つあります。`);
    if (id !== undefined) ids.add(id);
    const numbers = readNumbers(value, where, CYLINDER);
    const { stroke, rod, delay, bore } = numbers;
    if (index === 0 && delay !== undefined && delay !== 0) report(`${where}.delay`, '1 番の気筒の遅れは 0 にしてください。');
    // 部品をまたぐ範囲。比べる値が、どちらも正しいときだけ調べる
    if (stroke !== undefined && rod !== undefined && !isWithin(rod, stroke, ROD_PER_STROKE)) {
      report(`${where}.rod`, `行程（${stroke} mm）の ${ROD_PER_STROKE.min}〜${ROD_PER_STROKE.max} 倍にしてください。`);
    }
    cylinders.push({ ...numbers, ...(id === undefined ? {} : { id }) });
    if (bore === undefined) continue;
    const piston = (Math.PI * bore ** 2) / 4;
    for (const [key, area, share] of [
      ['intake.area', intake.area, VALVE_SHARE],
      ['intake.throttleArea', intake.throttleArea, THROTTLE_SHARE],
      ['exhaust.area', exhaust.area, VALVE_SHARE],
    ] as const) {
      if (area === undefined || wrongAreas.has(key) || isWithin(area, piston, share)) continue;
      wrongAreas.add(key);
      report(key, `${where} のピストンの面積（${piston.toFixed(1)} mm²）の ${share.min * 100}〜${share.max * 100}% にしてください。`);
    }
  }
  if (errors.length > 0) return failed(errors);

  // 誤りが無ければ、すべての項目がそろっている
  const definition = {
    name, crankshaft, balancer, ...(rotor === undefined ? { cylinders } : { rotor }), intake, exhaust, fuel,
    ...(octane === undefined ? {} : { octane }), // 書いていなければ、項目も作らない。公開した定義の形を変えないため（SHR-05）
    ...(belt === undefined ? {} : { belt }),
    ...(wallTemperature === undefined ? {} : { wallTemperature }),
    ...(isHydrogen ? { supply, hotSpot } : {}),
    start,
  } as unknown as EngineDefinition;
  const unsupported = unsupportedIn(definition);
  if (unsupported.length > 0) return failed(unsupported);
  const engine = compileEngine(definition);
  // 値がどれも範囲の中でも、組み合わせが極端だと、2 番から後の気筒を初めの角度まで回せない（2aC-01）
  if (firstState(engine) === null) {
    const [where, others] = isRotary ? ['rotor', 'B 室と C 室'] : ['cylinders', '2 番から後の気筒'];
    return failed([{ kind: 'unsupported', where, message: `この値の組み合わせでは、${others}の、初めの状態を計算できません。` }]);
  }
  return { ok: true, engine };
}
