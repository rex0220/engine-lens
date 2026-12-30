import { type ChamberState, checkDefinition, type Controls, controlOf, cylinderAngle, type Engine, finish, initialState, type Lit, mapCylinders, type Opening, type PerCylinder, restoreState, type State } from '../engine';
import { isSampleId, type SampleId } from '../samples';
import { type Build, buildEngine, checkBuild, controlKeysOf, differing, isLayoutFor, type SettingKey, type Settings, settingsOf } from './experiment';
import { isLayoutId, type LayoutId } from './layout';
import { FIGURES, figuresFor, FIRST_LOOK, type Look, TABS, WAVES } from './look';
import { readOwn, writeOwn } from './own';

// 共有 URL の `#` の後ろ（docs/architecture.md 5.12・6.7・7.7・8.7・9.7・10.7・11.7、SHR-01〜07）。
//
// 同じ記録と見え方からは、いつも同じ文字ができる。読むときは、他人が作ったものとして検査する。

/** URL で開くもの。自分のエンジンなら、`sample` と `settings` は、写した元（11.7） */
export interface Shared extends Build {
  /** 自分のエンジンか。定義のまるごとを、`own` に書く（SHR-07） */
  readonly isOwn?: boolean;
  /** いまの状態と、直前の記録の状態 */
  readonly opening: Opening;
  readonly look: Look;
}

/**
 * 開けない理由。unreadable: 書き方が違う、newer: 知らない版、unknown-sample: 知らない見本、
 * out-of-range: 組み替えの値が範囲の外、unfit: 自分のエンジンの値が検査を通らない、impossible: そのエンジンではありえない状態。
 */
export type ShareProblem = 'unreadable' | 'newer' | 'unknown-sample' | 'out-of-range' | 'unfit' | 'impossible';
export type ShareResult = { readonly ok: true; readonly shared: Shared } | { readonly ok: false; readonly problem: ShareProblem };

const VERSION = '1';
/** これより長い文字は読まず、書かない（SHR-06） */
export const MAX_LENGTH = 2000;
/** 書く順 */
const KEYS = ['v', 'e', 'set', 'own', 'now', 'last', 'fig', 'wave', 'tab', 'cyl'] as const;
type Key = (typeof KEYS)[number];

const write = (value: number | boolean | string): string => String(typeof value === 'boolean' ? Number(value) : value);
const readBoolean = (text: string | undefined): boolean | null => (text === '1' ? true : text === '0' ? false : null);
/** 数を読む。同じ値の書き方を 1 通りにするため、書き戻して同じ文字になるものだけを読む。 */
function readNumber(text = ''): number | null {
  const value = Number(text);
  return Number.isFinite(value) && String(value) === text ? value : null;
}

/** 状態の値と、書く順。気筒の中身は、1 番から順に、気筒の数だけ続ける。操作の値は、その後ろ */
const WHOLE_KEYS = ['cycle', 'angle', 'omega', 'time', 'cycleEnergy'] as const;
const CONTENT_KEYS = ['mass', 'energy', 'fuel', 'fired', 'age', 'duration'] as const;
/** 着火の進みを計算する実験だけ、気筒の中身の後ろに足す値（7.7・8.7）。軽油の `from` と `waited` は、噴いた角度と、噴いてからの時間 */
const IGNITION_KEYS = { gasoline: ['progress', 'reference'], diesel: ['progress', 'from', 'waited'], hydrogen: ['progress', 'burned', 'lit'] } as const;
type ContentKey = (typeof CONTENT_KEYS)[number] | (typeof IGNITION_KEYS)[keyof typeof IGNITION_KEYS][number];
const contentKeysOf = ({ ignitionDelay, definition }: Engine): readonly ContentKey[] => (ignitionDelay === null ? CONTENT_KEYS : [...CONTENT_KEYS, ...IGNITION_KEYS[definition.fuel]]);
/** 水素の、この回の吸気で火が付いたかの印。URL には、この並びの番号で書くので、公開した後は並べ替えない（SHR-01） */
const LITS = ['none', 'returning', 'settled'] as const satisfies readonly Lit[];

/** 状態を `,` でつなぐ。燃えていないときの `age` のように、そのときに無い値は空。`String()` は、読み戻すとビットまで同じになる、いちばん短い十進で書く。 */
function writeState(engine: Engine, state: State): string {
  const keys = contentKeysOf(engine);
  const contents = state.chambers.flatMap(({ mass, energy, fuel, fired, burn, autoignition, hydrogen }) => {
    const injected = autoignition?.injected;
    const values: Readonly<Record<ContentKey, number | boolean | null | undefined>> = {
      mass, energy, fuel, fired, age: burn?.age, duration: burn?.duration,
      progress: autoignition?.progress, reference: autoignition?.reference, from: injected?.angle, waited: injected?.age,
      burned: hydrogen?.burned, lit: hydrogen === null ? null : LITS.indexOf(hydrogen.lit),
    };
    return keys.map((key) => values[key] ?? '');
  });
  return [...WHOLE_KEYS.map((key) => state[key]), ...contents, ...controlKeysOf(state.controls).map((key) => controlOf(state.controls, key) ?? '')].map(write).join();
}

/** 読んだ値。書き方の違うものは null */
type Read<T> = { readonly [K in keyof T]: T[K] | null };
const isRead = <T extends object>(values: Read<T>): values is T & Read<T> => !Object.values(values).includes(null);
/** あるときだけ、まとめて書く数。どれも空なら null。1 つだけ空のように、書き方が違えば undefined */
function readTogether<K extends string>(texts: Readonly<Record<K, string | undefined>>): Readonly<Record<K, number>> | null | undefined {
  const entries = Object.entries<string | undefined>(texts);
  if (entries.every(([, text]) => text === '')) return null;
  const numbers = Object.fromEntries(entries.map(([key, text]) => [key, readNumber(text)])) as Read<Record<K, number>>;
  return isRead(numbers) ? numbers : undefined;
}

/** 着火の進みと、その後ろの値。`reference` か、`from` と `waited` の、その燃料に無いほうは、空と同じに読む */
function readAutoignition(progress: string, { reference = '', from = '', waited = '' }: Readonly<Partial<Record<ContentKey, string>>>): ChamberState['autoignition'] | undefined {
  const [value, endGas, injected] = [readNumber(progress), readTogether({ reference }), readTogether({ angle: from, age: waited })];
  return value === null || endGas === undefined || injected === undefined ? undefined : { progress: value, reference: endGas?.reference ?? null, injected };
}
/** 水素の、燃えた後のガスの質量と、印。印は、並びの番号と、一字ずつ同じものだけを読む */
function readMixture(burned: string, mark: string | undefined): ChamberState['hydrogen'] | undefined {
  const [value, lit] = [readNumber(burned), LITS.find((_, i) => String(i) === mark)];
  return value === null || lit === undefined ? undefined : { burned: value, lit };
}
function readContent(texts: Readonly<Partial<Record<ContentKey, string>>>): ChamberState | null {
  const { mass, energy, fuel, fired, age, duration, progress, burned, lit } = texts;
  const content: Read<Pick<ChamberState, 'mass' | 'energy' | 'fuel' | 'fired'>> = { mass: readNumber(mass), energy: readNumber(energy), fuel: readNumber(fuel), fired: readBoolean(fired) };
  const burn = readTogether({ age, duration });
  const autoignition = progress === undefined ? null : readAutoignition(progress, texts);
  const hydrogen = burned === undefined ? null : readMixture(burned, lit);
  return isRead(content) && burn !== undefined && autoignition !== undefined && hydrogen !== undefined ? { ...content, burn, autoignition, hydrogen } : null;
}
/** `writeState()` の書いたものを読む。値の数が、その実験の気筒の数と燃料に合わなければ null。ありうる状態かどうかは調べない。 */
function readState(text: string, engine: Engine): State | null {
  const parts = text.split(',');
  const [contentKeys, controlKeys] = [contentKeysOf(engine), controlKeysOf(engine.definition.start)];
  const end = WHOLE_KEYS.length + contentKeys.length * engine.chambers.length;
  if (parts.length !== end + controlKeys.length) return null;

  const [cycle, angle, omega, time, cycleEnergy] = parts;
  const whole: Read<Pick<State, (typeof WHOLE_KEYS)[number]>> = { cycle: readNumber(cycle), angle: readNumber(angle), omega: readNumber(omega), time: readNumber(time), cycleEnergy: readNumber(cycleEnergy) };
  const contents = mapCylinders(engine.chambers, (_, i) => {
    const from = WHOLE_KEYS.length + contentKeys.length * i;
    return readContent(Object.fromEntries(contentKeys.map((key, at) => [key, parts[from + at]])));
  });
  const areRead = (list: PerCylinder<ChamberState | null>): list is PerCylinder<ChamberState> => !list.includes(null);
  // その燃料の操作を、すべて読む。範囲は、`restoreState()` が調べる
  const controls = Object.fromEntries(controlKeys.map((key, i) => [key, readSetting(key, parts[end + i] ?? '')])) as unknown as Read<Controls>;
  return isRead(whole) && areRead(contents) && isRead(controls) ? { ...whole, chambers: contents, controls } : null;
}

function readSetting(key: SettingKey, text: string): Settings[SettingKey] | null {
  if (key === 'from') return text === 'running' || text === 'kick' ? text : null;
  if (key === 'layout') return isLayoutId(text) ? text : null;
  if (key === 'supply') return text === 'port' || text === 'direct' ? text : null;
  return key === 'spark' || key === 'injection' ? readBoolean(text) : readNumber(text);
}
/** `set` を読む。その実験に無い名前、重なった名前、見本と同じ値、並びを組み替えられない実験の `layout` は断る。 */
function readSettings(text: string, sample: SampleId): Settings | null {
  const usual = settingsOf(sample);
  const isSettingKey = (name: string): name is SettingKey => Object.hasOwn(usual, name);
  const changes = new Map<SettingKey, Settings[SettingKey]>();
  for (const item of text.split(',')) {
    const [name = '', written = '', ...rest] = item.split(':');
    if (!isSettingKey(name) || changes.has(name) || rest.length > 0) return null;
    const value = readSetting(name, written);
    if (value === null || value === usual[name] || (name === 'layout' && !isLayoutFor(sample, value as LayoutId))) return null;
    changes.set(name, value);
  }
  return { ...usual, ...Object.fromEntries(changes) };
}

/** 見え方の値を読む。書いてなければ、初めの見え方。初めの見え方と同じものは、書かないので断る。 */
function readChoice<T extends string>(text: string | undefined, choices: readonly [T, ...T[]]): T | null {
  const [first, ...others] = choices;
  return text === undefined ? first : (others.find((each) => each === text) ?? null);
}

/** 外から来た状態を検査する。だめなら null */
function readable(engine: Engine, state: State, isOwn: boolean): State | null {
  // 180° に着いた気筒は、いつも「点火済み」を消すので、エンジンはこの状態を作らない。開けると、点火が 1 回抜ける。公開済みの実験の URL では、いままでどおり開く（3bA-03、SHR-05）
  const isLitTooEarly = isOwn && engine.rotor === null && engine.chambers.some(({ delay }, i) => state.chambers[i]?.fired === true && cylinderAngle(state.angle, delay, engine.period) === 180);
  return isLitTooEarly ? null : restoreState(engine, state);
}

/** 書いた結果。`isShort` は、長いので、直前の記録を省いたか。impossible: 読んだときに断られる状態（時刻が大きすぎるときなど）、long: 直前の記録を省いても長すぎる */
export type Written = { readonly ok: true; readonly text: string; readonly isShort: boolean } | { readonly ok: false; readonly why: 'impossible' | 'long' };

/** `#` の後ろに書く文字を作る。2,000 文字を超えるときは、直前の記録が無いものとして書く（SHR-04・SHR-06）。 */
export function writeShare({ sample, settings, engine, opening: { state, before }, look, isOwn = false }: Shared): Written {
  if ([state, before].some((each) => each !== undefined && readable(engine, each, isOwn) === null)) return { ok: false, why: 'impossible' };
  const now = writeState(engine, state);
  /** 省けるものは空 */
  const textWith = (last: string): string => {
    const values: Readonly<Record<Key, string>> = {
      v: VERSION,
      e: sample,
      set: differing(settingsOf(sample), settings).map((key) => `${key}:${write(settings[key] ?? '')}`).join(),
      own: isOwn ? writeOwn(engine.definition) : '',
      now: last === '' && now === writeState(engine, initialState(engine)) ? '' : now,
      last,
      fig: look.figure === FIRST_LOOK.figure ? '' : look.figure,
      wave: look.wave === FIRST_LOOK.wave ? '' : look.wave,
      tab: look.tab === FIRST_LOOK.tab ? '' : look.tab,
      cyl: look.cylinder === FIRST_LOOK.cylinder ? '' : String(look.cylinder + 1),
    };
    return KEYS.flatMap((key) => (values[key] === '' ? [] : [`${key}=${values[key]}`])).join('&');
  };
  const text = textWith(before === undefined ? '' : writeState(engine, before));
  if (text.length <= MAX_LENGTH) return { ok: true, text, isShort: false };
  const short = textWith('');
  return short.length <= MAX_LENGTH ? { ok: true, text: short, isShort: before !== undefined } : { ok: false, why: 'long' };
}
/** `writeShare()` の文字だけ。作れなければ null */
export function encodeShare(shared: Shared): string | null {
  const written = writeShare(shared);
  return written.ok ? written.text : null;
}

/** 自分のエンジンを組み立てる。写した元も、エンジンの定義も、動かせるものだけを読む */
function* openOwn(own: string, sample: SampleId, settings: Settings): Generator<void, Engine | ShareProblem> {
  const definition = readOwn(own);
  if (definition === null) return 'unreadable';
  const [source, checked] = [checkBuild(sample, settings), checkDefinition(definition)];
  if (!source.ok || !checked.ok) return 'unfit';
  const { ok } = yield* source.rest;
  const result = yield* checked.rest;
  return ok && result.ok ? result.engine : 'unfit';
}

/**
 * `#` の後ろを読む（SHR-02）。例外は出さない。`last` が `now` につながるかどうかは、履歴を作るときに調べる。
 * 自分のエンジンの検査は、長いと 0.5 秒を超えるので、区切りごとに手を止める（AD-66）。公開済みの実験では、止めない。
 */
export function* readShare(text: string): Generator<void, ShareResult> {
  const no = (problem: ShareProblem): ShareResult => ({ ok: false, problem });

  if (text.length > MAX_LENGTH) return no('unreadable');
  const values = new Map<string, string>();
  for (const item of text.split('&')) {
    const at = item.indexOf('=');
    const key = item.slice(0, Math.max(at, 0));
    if (values.has(key)) return no('unreadable');
    values.set(key, item.slice(at + 1));
  }
  // 版が違えば、ほかの鍵の意味も分からないので、先に見る
  const version = values.get('v') ?? '';
  if (version !== VERSION) return no(/^[1-9]\d{0,3}$/.test(version) ? 'newer' : 'unreadable');

  if ([...values.keys()].some((key) => !(KEYS as readonly string[]).includes(key))) return no('unreadable');
  const sample = values.get('e');
  if (sample === undefined) return no('unreadable');
  if (!isSampleId(sample)) return no('unknown-sample');
  const set = values.get('set');
  const settings = set === undefined ? settingsOf(sample) : readSettings(set, sample);
  if (settings === null) return no('unreadable');

  const own = values.get('own');
  const isOwn = own !== undefined;
  let engine: Engine;
  if (isOwn) {
    const found = yield* openOwn(own, sample, settings);
    if (typeof found === 'string') return no(found);
    engine = found;
  } else {
    const built = buildEngine(sample, settings);
    if (!built.ok) return no('out-of-range');
    ({ engine } = built);
  }

  const [now, last] = [values.get('now'), values.get('last')];
  if (now === undefined && last !== undefined) return no('unreadable');
  // 初めの状態と同じ値の `now` は、省けるはずでも断らない。初めの状態の最後の桁は CPU で違い、書いた機械では省けなかったことがある（6.7）
  const given = now === undefined ? initialState(engine) : readState(now, engine);
  const givenBefore = last === undefined ? undefined : readState(last, engine);
  if (given === null || givenBefore === null) return no('unreadable');
  const state = readable(engine, given, isOwn);
  const before = givenBefore === undefined ? undefined : readable(engine, givenBefore, isOwn);
  if (state === null || before === null) return no('impossible');

  const [figure, wave, tab] = [readChoice(values.get('fig'), FIGURES), readChoice(values.get('wave'), WAVES), readChoice(values.get('tab'), TABS)];
  const cylinder = readChoice(values.get('cyl'), mapCylinders(engine.chambers, (_, i) => String(i + 1)));
  if (figure === null || wave === null || tab === null || cylinder === null || !figuresFor(engine.chambers.length).includes(figure)) return no('unreadable');
  return { ok: true, shared: { sample, settings, engine, opening: { state, before }, look: { figure, wave, tab, cylinder: Number(cylinder) - 1 }, ...(isOwn ? { isOwn } : {}) } };
}
/** `#` の後ろを、終わりまで続けて読む */
export const decodeShare = (text: string): ShareResult => finish(readShare(text));
