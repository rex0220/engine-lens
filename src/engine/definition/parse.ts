import { flankFault, mouthAreaOf, type RotarySize } from '../rotary';
import { finish, prepareFirstState } from '../start';
import { snapAngle } from '../units';
import { compileEngine, type Engine, rotarySizeOf } from './compile';
import {
  ANY_VALVES, type AreaPlace, AREAS, BALANCER, BELT, CRANKSHAFT, CYLINDER, DELAYS, edgesOf, EXHAUST_SPAN, exhaustBounds, flankBounds, FUELS, HOT_SPOT, MAX_CYLINDERS, MAX_LETTERS, OCTANE,
  PISTON_SHARES, PISTON_VALVES, pistonAreaOf, PORT_SHARES, portBounds, POSITIVE, RADIUS_PER_ECCENTRICITY, radiusBounds, ROD_PER_STROKE, rodBounds, ROTARY_PORTS, ROTOR, START_RPM, STARTS, SUPPLIES, valveBounds, WALL,
} from './limits';
import { type Fields, isFields, type Path, writePath } from './path';
import { DIESEL_CONTROLS, GASOLINE_CONTROLS, type Range } from './ranges';
import type { CylinderDefinition, Diagnostic, EngineDefinition, FuelName, IntakeDefinition, PistonDefinition, Problem, RotaryDefinition, RotorDefinition, ValveDefinition } from './types';

// 定義の検査（docs/architecture.md 3.2・11.4）。範囲は limits.ts。知らせは、種類と値だけで、文は `src/text/` で作る（AD-61）。

export const FORMAT = 'engine-lens-engine';
export const VERSION = 1;

export type ParseResult =
  | { readonly ok: true; readonly engine: Engine }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };
/** すぐ済むところまでの結果（AD-66）。`rest` は、初めの状態を作る、残りの検査。`next()` の 1 回が、長くて 15° の 1 区間で、終わると結果を返す */
export type Checked =
  | { readonly ok: true; readonly definition: EngineDefinition; readonly rest: Generator<void, ParseResult> }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

/** 燃料によって、書けないことのある項目と、書ける燃料（DEF-12〜14） */
const OWNERS: ReadonlyMap<string, readonly FuelName[]> = new Map<string, readonly FuelName[]>([
  ...['octane', 'belt'].map((where) => [where, ['gasoline']] as const),
  ...['intake.throttleArea', 'start.throttle', 'start.spark'].map((where) => [where, ['gasoline', 'hydrogen']] as const),
  ...['supply', 'hotSpot'].map((where) => [where, ['hydrogen']] as const),
  ...['wallTemperature', 'start.amount', 'start.injection'].map((where) => [where, ['diesel']] as const),
]);
/** 画面の並びを崩す文字と、URL に書けない文字。制御文字、文字の向きを変える文字、片方だけのサロゲート（11.4） */
const WRONG_LETTER = /[\p{Cc}\p{Bidi_Control}\p{Cs}]/u;

const keysOf = <T extends object>(ranges: T): (keyof T & string)[] => Object.keys(ranges) as (keyof T & string)[];

type Report = (where: Path, problem: Problem) => void;

/** 形と値は正しいが、まだ動かせないところ（DEF-08・DEF-09・DEF-11〜16、設計書 6.3・7.3・8.3・9.3・10.3）。 */
function unsupportedIn(definition: EngineDefinition): readonly Diagnostic[] {
  const found: Diagnostic[] = [];
  const report: Report = (where, problem) => void found.push({ kind: 'unsupported', where, ...problem });
  if ('rotor' in definition) unsupportedRotary(definition, report);
  else unsupportedPistons(definition, report);
  return found;
}
/** ロータリーの定義に、書けないもの。型の上では書けないが、JSON には書いてあるかもしれない */
function unsupportedRotary(definition: RotaryDefinition, report: Report): void {
  const { fuel, start, balancer }: Pick<EngineDefinition, 'fuel' | 'start' | 'balancer'> = definition;
  if (fuel !== 'gasoline') report(['fuel'], { code: 'unsupported', reason: 'rotary-fuel', fuel });
  if ('octane' in definition) report(['octane'], { code: 'unsupported', reason: 'rotary-octane' });
  if ('belt' in definition) report(['belt'], { code: 'unsupported', reason: 'rotary-belt' });
  if (start.from !== 'running') report(['start', 'from'], { code: 'unsupported', reason: 'rotary-kick' });
  if (balancer.shaft !== 0) report(['balancer', 'shaft'], { code: 'unsupported', reason: 'rotary-shaft' });
}
function unsupportedPistons({ balancer, cylinders, start, ...definition }: PistonDefinition, report: Report): void {
  if (!DELAYS.some((delays) => delays.length === cylinders.length && delays.every((delay, i) => delay === cylinders[i]?.delay))) {
    report(['cylinders'], { code: 'unsupported', reason: 'layout' });
  }
  const [first] = cylinders;
  if (cylinders.some((cylinder) => keysOf(CYLINDER).some((key) => key !== 'delay' && cylinder[key] !== first?.[key]))) {
    report(['cylinders'], { code: 'unsupported', reason: 'unequal' });
  }
  if (cylinders.length > 1 && start.from !== 'running') report(['start', 'from'], { code: 'unsupported', reason: 'multi-kick' });
  if (cylinders.length > 1 && balancer.shaft !== 0) report(['balancer', 'shaft'], { code: 'unsupported', reason: 'multi-shaft' });
  if (cylinders.length > 1 && 'octane' in definition) report(['octane'], { code: 'unsupported', reason: 'multi-octane' });
  if (cylinders.length > 1 && 'belt' in definition) report(['belt'], { code: 'unsupported', reason: 'multi-belt' });
  if ('octane' in definition && 'belt' in definition) report(['belt'], { code: 'unsupported', reason: 'octane-belt' });
  if (cylinders.length > 1 && definition.fuel !== 'gasoline') report(['fuel'], { code: 'unsupported', reason: 'multi-fuel', fuel: definition.fuel });
}

type Numbers<K extends string> = Readonly<Partial<Record<K, number>>>;
/** 面積の項目と、その値。正しくない項目は undefined */
type Areas = Readonly<Record<AreaPlace, number | undefined>>;
const areasOf = (intake: Numbers<'area' | 'throttleArea'>, exhaust: Numbers<'area'>): Areas => ({ 'intake.area': intake.area, 'intake.throttleArea': intake.throttleArea, 'exhaust.area': exhaust.area });
const areaPathOf = (place: AreaPlace): Path => place.split('.');

/** ロータリーの、項目をまたぐ範囲（10.3）。比べる値が、どれも正しいときだけ調べる。 */
function checkRotary(rotor: Numbers<keyof RotorDefinition>, intake: Numbers<'area' | 'throttleArea'>, exhaust: Numbers<keyof ValveDefinition>, report: Report): void {
  const { eccentricity, radius, width, compressionRatio } = rotor;
  const [open, close] = [exhaust.open, exhaust.close].map((angle) => (angle === undefined ? undefined : snapAngle(angle)));
  const isTimed = open !== undefined && close !== undefined && exhaustBounds(open).accepts(close);
  if (open !== undefined && close !== undefined && !isTimed) report(['exhaust', 'close'], { code: 'exhaust-close', open, min: EXHAUST_SPAN.min, max: EXHAUST_SPAN.max, ...edgesOf(exhaustBounds(open)) });
  if (eccentricity === undefined || radius === undefined) return;
  if (!radiusBounds(eccentricity).accepts(radius)) {
    report(['rotor', 'radius'], { code: 'times', base: 'eccentricity', value: eccentricity, ...RADIUS_PER_ECCENTRICITY });
    return;
  }
  if (width === undefined) return;
  const size = rotarySizeOf({ eccentricity, radius, width });
  if (compressionRatio !== undefined) checkFlank(size, compressionRatio, report);
  checkPorts(size, areasOf(intake, exhaust), isTimed ? mouthAreaOf(size, open, close) : null, report);
}
/** 圧縮比が高すぎると、ローターの横腹がハウジングに当たる。低すぎると、横腹がへこむ（AD-54） */
function checkFlank(size: RotarySize, compressionRatio: number, report: Report): void {
  const fault = flankFault(size, compressionRatio);
  if (fault === null) return;
  const { least, most } = edgesOf(flankBounds(size));
  report(['rotor', 'compressionRatio'], { code: 'flank', fault, limit: fault === 'flat' ? least : most });
}
/** ポートと絞りの面積。`mouth` は、時期で決まる排気口の広さ（m²）。時期が誤っていれば null */
function checkPorts(size: RotarySize, areas: Areas, mouth: number | null, report: Report): void {
  for (const place of AREAS) {
    const area = areas[place];
    const bounds = portBounds(size, place, mouth);
    const fault = area === undefined ? null : bounds.faultOf(area);
    if (fault === null) continue;
    const { least, most } = edgesOf(bounds);
    const { min, max } = PORT_SHARES[place];
    report(areaPathOf(place), fault === 'mouth' ? { code: 'port-area', fault, limit: most } : { code: 'port-area', fault, ...(fault === 'least' ? { limit: least, share: min } : { limit: most, share: max }) });
  }
}

/** エンジンを組み立てた後の、残りの検査。値がどれも範囲の中でも、組み合わせが極端だと、2 番から後の気筒を初めの角度まで回せない（2aC-01） */
function* checkStart(engine: Engine): Generator<void, ParseResult> {
  if ((yield* prepareFirstState(engine)) !== null) return { ok: true, engine };
  const isRotary = engine.rotor !== null;
  return { ok: false, diagnostics: [{ kind: 'unsupported', where: [isRotary ? 'rotor' : 'cylinders'], code: 'unsupported', reason: isRotary ? 'rotary-start' : 'piston-start' }] };
}

/** `JSON.parse` した値を検査し、動かせるエンジンにする。見つかる誤りは、まとめて返す（DEF-02・DEF-03・DEF-08）。 */
export function parseEngine(input: unknown): ParseResult {
  const checked = checkDefinition(input);
  return checked.ok ? finish(checked.rest) : checked;
}

/** 検査のうち、すぐ済むところ。形と範囲、未対応、エンジンの組み立て（AD-66）。通っても、`rest` を終わりまで進めないと、動かせるかどうかは決まらない */
export function checkDefinition(input: unknown): Checked {
  const errors: Diagnostic[] = [];
  const report: Report = (where, problem) => void errors.push({ kind: 'error', where, ...problem });
  const failed = (diagnostics: readonly Diagnostic[]): Checked => ({ ok: false, diagnostics });

  if (!isFields(input)) {
    report([], { code: 'not-object' });
    return failed(errors);
  }
  // 形式か版が違えば、ほかの項目の意味も分からないので、ここでやめる
  if (input.format !== FORMAT) {
    report(['format'], { code: 'format', format: FORMAT });
    return failed(errors);
  }
  if (input.version !== VERSION) {
    report(['version'], { code: 'version', version: VERSION });
    return failed(errors);
  }

  const checkFields = (fields: Fields, where: Path, keys: readonly string[], optional: readonly string[] = []): void => {
    for (const key of keys) if (!Object.hasOwn(fields, key)) report([...where, key], { code: 'missing' });
    for (const key of Object.keys(fields)) {
      if (keys.includes(key) || optional.includes(key)) continue;
      const path = [...where, key];
      const fuels = OWNERS.get(writePath(path));
      report(path, fuels === undefined ? { code: 'unknown' } : { code: 'other-fuel', fuels });
    }
  };
  /** 項目の値が条件に合えば返す。項目が無いことは checkFields が知らせる。 */
  const read = <T>(fields: Fields, where: Path, key: string, accepts: (value: unknown) => value is T, problem: Problem): T | undefined => {
    if (!Object.hasOwn(fields, key)) return undefined;
    const value = fields[key];
    if (accepts(value)) return value;
    report([...where, key], problem);
    return undefined;
  };
  const readChoice = <T extends string>(fields: Fields, where: Path, key: string, choices: readonly T[]): T | undefined =>
    read(fields, where, key, (value): value is T => choices.some((each) => each === value), { code: 'choice', choices });
  const readNumber = (fields: Fields, where: Path, key: string, { min, max, excluded, isWhole, accepts }: Range): number | undefined => {
    const value = read(fields, where, key, (v): v is number => typeof v === 'number' && Number.isFinite(v), { code: 'type', type: 'number' });
    if (value === undefined) return undefined;
    if (accepts(value)) return value + 0; // -0 を 0 にそろえる
    report([...where, key], { code: 'range', min, max, excluded, isWhole });
    return undefined;
  };
  const readNumbers = <K extends string>(fields: Fields, where: Path, ranges: Readonly<Partial<Record<K, Range>>>): Partial<Record<K, number>> => {
    const values: Partial<Record<K, number>> = {};
    for (const [key, range] of Object.entries(ranges) as [K, Range][]) values[key] = readNumber(fields, where, key, range);
    return values;
  };
  /** 名前と ID。画面と URL に書くので、使えない文字を断る */
  const readText = (fields: Fields, where: Path, key: string, max: number): string | undefined => {
    const text = read(fields, where, key, (value): value is string => typeof value === 'string' && value !== '' && [...value].length <= max, { code: 'text', max });
    const letter = WRONG_LETTER.exec(text ?? '')?.[0].codePointAt(0);
    if (letter === undefined) return text;
    report([...where, key], { code: 'letters', letter });
    return undefined;
  };
  /** 中の項目を調べる。オブジェクトでないときは、それだけを知らせる。 */
  const section = (key: string, keys: readonly string[]): Fields => {
    const fields = read(top, [], key, isFields, { code: 'type', type: 'object' });
    if (fields !== undefined) checkFields(fields, [key], keys);
    return fields ?? {};
  };

  const top: Fields = input;
  // 燃料が決まらなければ、ガソリンの形とみなして、ほかの誤りも知らせる
  const isDiesel = top.fuel === 'diesel';
  const isHydrogen = top.fuel === 'hydrogen';
  // 形は、cylinders か rotor の、どちらか 1 つで決まる（DEF-16）
  const [hasCylinders, hasRotor] = [Object.hasOwn(top, 'cylinders'), Object.hasOwn(top, 'rotor')];
  const isRotary = hasRotor && !hasCylinders;
  const ports = hasCylinders === hasRotor ? ANY_VALVES : isRotary ? ROTARY_PORTS : PISTON_VALVES;
  /** その燃料では、必ず書く項目 */
  const own = isDiesel ? ['wallTemperature'] : isHydrogen ? ['supply', 'hotSpot'] : [];
  checkFields(
    top,
    [],
    ['format', 'version', 'name', 'crankshaft', 'balancer', isRotary ? 'rotor' : 'cylinders', 'intake', 'exhaust', 'fuel', 'start', ...own],
    ['rotor', ...(isDiesel || isHydrogen ? [] : ['octane', 'belt'])],
  );
  if (hasRotor && hasCylinders) report(['rotor'], { code: 'both-shapes' });
  const name = readText(top, [], 'name', MAX_LETTERS.name);
  const crankshaft = readNumbers(section('crankshaft', keysOf(CRANKSHAFT)), ['crankshaft'], CRANKSHAFT);
  const balancer = readNumbers(section('balancer', keysOf(BALANCER)), ['balancer'], BALANCER);
  const intakeRanges: Readonly<Partial<Record<keyof IntakeDefinition, Range>>> = isDiesel ? ports.intake : { ...ports.intake, throttleArea: POSITIVE }; // 軽油には、絞りが無い
  const intake = readNumbers(section('intake', keysOf(intakeRanges)), ['intake'], intakeRanges);
  const exhaust = readNumbers(section('exhaust', keysOf(ports.exhaust)), ['exhaust'], ports.exhaust);
  const fuel = readChoice(top, [], 'fuel', FUELS);

  const octane = isDiesel || isHydrogen ? undefined : readNumber(top, [], 'octane', OCTANE);
  const belt = isDiesel || isHydrogen || !Object.hasOwn(top, 'belt') ? undefined : readNumbers(section('belt', keysOf(BELT)), ['belt'], BELT);
  const wallTemperature = isDiesel ? readNumber(top, [], 'wallTemperature', WALL) : undefined;
  const supply = isHydrogen ? readChoice(top, [], 'supply', SUPPLIES) : undefined;
  const hotSpot = isHydrogen ? readNumber(top, [], 'hotSpot', HOT_SPOT) : undefined;

  const { ranges: controlRanges, toggle } = isDiesel ? DIESEL_CONTROLS : GASOLINE_CONTROLS;
  const startFields = section('start', ['from', 'rpm', ...Object.keys(controlRanges), toggle]);
  const start = {
    from: readChoice(startFields, ['start'], 'from', STARTS),
    rpm: readNumber(startFields, ['start'], 'rpm', START_RPM),
    ...readNumbers<string>(startFields, ['start'], controlRanges),
    [toggle]: read(startFields, ['start'], toggle, (v): v is boolean => typeof v === 'boolean', { code: 'choice', choices: [true, false] }),
  };

  const rotor = isRotary ? readNumbers(section('rotor', keysOf(ROTOR)), ['rotor'], ROTOR) : undefined;
  if (rotor !== undefined) checkRotary(rotor, intake, exhaust, report);

  const cylinders: Partial<CylinderDefinition>[] = [];
  const list = read(top, [], 'cylinders', (v): v is readonly unknown[] => Array.isArray(v), { code: 'type', type: 'array' }) ?? [];
  if (Array.isArray(top.cylinders) && (list.length < 1 || list.length > MAX_CYLINDERS)) {
    report(['cylinders'], { code: 'count', max: MAX_CYLINDERS });
  }
  const ids = new Set<string>();
  const areas = areasOf(intake, exhaust);
  const wrongAreas = new Set<AreaPlace>(); // 知らせは、面積の項目ごとに 1 つ
  for (const [index, value] of list.slice(0, MAX_CYLINDERS).entries()) {
    const where = ['cylinders', index];
    if (!isFields(value)) {
      report(where, { code: 'type', type: 'object' });
      continue;
    }
    checkFields(value, where, ['id', ...keysOf(CYLINDER)]);
    const id = readText(value, where, 'id', MAX_LETTERS.id);
    if (id !== undefined && ids.has(id)) report([...where, 'id'], { code: 'same-id', id });
    if (id !== undefined) ids.add(id);
    const numbers = readNumbers(value, where, CYLINDER);
    const { stroke, rod, delay, bore } = numbers;
    if (index === 0 && delay !== undefined && delay !== 0) report([...where, 'delay'], { code: 'first-delay' });
    // 部品をまたぐ範囲。比べる値が、どちらも正しいときだけ調べる
    if (stroke !== undefined && rod !== undefined && !rodBounds(stroke).accepts(rod)) report([...where, 'rod'], { code: 'times', base: 'stroke', value: stroke, ...ROD_PER_STROKE });
    cylinders.push({ ...numbers, ...(id === undefined ? {} : { id }) });
    if (bore === undefined) continue;
    const piston = pistonAreaOf(bore);
    for (const place of AREAS) {
      const area = areas[place];
      if (area === undefined || wrongAreas.has(place) || valveBounds(piston, place).accepts(area)) continue;
      wrongAreas.add(place);
      report(areaPathOf(place), { code: 'piston-share', cylinder: index, piston, ...PISTON_SHARES[place] });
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
  return { ok: true, definition: engine.definition, rest: checkStart(engine) };
}
