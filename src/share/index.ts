import { type ChamberState, controlOf, type Engine, type GasolineControls, initialState, mapCylinders, type Opening, type PerCylinder, restoreState, type State } from '../engine';
import { isSampleId, type SampleId } from '../samples';
import { type Build, buildEngine, canDivide, controlKeysOf, differing, type SettingKey, type Settings, settingsOf } from './experiment';
import { isLayoutId } from './layout';
import { FIGURES, figuresFor, FIRST_LOOK, type Look, TABS, WAVES } from './look';

// 共有 URL の `#` の後ろ（docs/architecture.md 5.12・6.7、SHR-01〜06）。
//
// 同じ記録と見え方からは、いつも同じ文字ができる。読むときは、他人が作ったものとして検査する。

/** URL で開くもの。 */
export interface Shared extends Build {
  /** いまの状態と、直前の記録の状態 */
  readonly opening: Opening;
  readonly look: Look;
}

/**
 * 開けない理由。unreadable: 書き方が違う、newer: 知らない版、unknown-sample: 知らない見本、
 * out-of-range: 組み替えの値が範囲の外、impossible: そのエンジンではありえない状態。
 */
export type ShareProblem = 'unreadable' | 'newer' | 'unknown-sample' | 'out-of-range' | 'impossible';
export type ShareResult = { readonly ok: true; readonly shared: Shared } | { readonly ok: false; readonly problem: ShareProblem };

const VERSION = '1';
/** 自然着火を計算する実験は、まだ URL にできない（7.10 の 4） */
const isUnsupported = (sample: SampleId): boolean => {
  const { octane, wall } = settingsOf(sample);
  return octane !== undefined || wall !== undefined;
};
/** これより長い文字は読まず、書かない（SHR-06） */
export const MAX_LENGTH = 2000;
/** 書く順 */
const KEYS = ['v', 'e', 'set', 'now', 'last', 'fig', 'wave', 'tab', 'cyl'] as const;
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

/** 状態を `,` でつなぐ。燃えていなければ、`age` と `duration` は空。`String()` は、読み戻すとビットまで同じになる、いちばん短い十進で書く。 */
function writeState(state: State): string {
  const contents = state.chambers.flatMap(({ mass, energy, fuel, fired, burn }) => {
    const values = { mass, energy, fuel, fired, age: burn?.age ?? '', duration: burn?.duration ?? '' };
    return CONTENT_KEYS.map((key) => values[key]);
  });
  return [...WHOLE_KEYS.map((key) => state[key]), ...contents, ...controlKeysOf(state.controls).map((key) => controlOf(state.controls, key) ?? '')].map(write).join();
}

/** 読んだ値。書き方の違うものは null */
type Read<T> = { readonly [K in keyof T]: T[K] | null };
const isRead = <T extends object>(values: Read<T>): values is T & Read<T> => !Object.values(values).includes(null);

function readContent([mass, energy, fuel, fired, age, duration]: readonly string[]): ChamberState | null {
  const content: Read<Pick<ChamberState, 'mass' | 'energy' | 'fuel' | 'fired'>> = { mass: readNumber(mass), energy: readNumber(energy), fuel: readNumber(fuel), fired: readBoolean(fired) };
  const burn: Read<NonNullable<ChamberState['burn']>> | null = age === '' && duration === '' ? null : { age: readNumber(age), duration: readNumber(duration) };
  return isRead(content) && (burn === null || isRead(burn)) ? { ...content, burn, autoignition: null } : null;
}
/** `writeState()` の書いたものを読む。値の数が合わなければ null。ありうる状態かどうかは調べない。 */
function readState(text: string, { chambers, definition: { start } }: Engine): State | null {
  const parts = text.split(',');
  const end = WHOLE_KEYS.length + CONTENT_KEYS.length * chambers.length;
  if (parts.length !== end + controlKeysOf(start).length) return null;

  const [cycle, angle, omega, time, cycleEnergy] = parts;
  const whole: Read<Pick<State, (typeof WHOLE_KEYS)[number]>> = { cycle: readNumber(cycle), angle: readNumber(angle), omega: readNumber(omega), time: readNumber(time), cycleEnergy: readNumber(cycleEnergy) };
  const [throttle, load, advance, spark] = parts.slice(end);
  const controls: Read<GasolineControls> = { throttle: readNumber(throttle), load: readNumber(load), advance: readNumber(advance), spark: readBoolean(spark) };
  const contents = mapCylinders(chambers, (_, i) => {
    const from = WHOLE_KEYS.length + CONTENT_KEYS.length * i;
    return readContent(parts.slice(from, from + CONTENT_KEYS.length));
  });
  const areRead = (list: PerCylinder<ChamberState | null>): list is PerCylinder<ChamberState> => !list.includes(null);
  return isRead(whole) && areRead(contents) && isRead(controls) ? { ...whole, chambers: contents, controls } : null;
}

function readSetting(key: SettingKey, text: string): Settings[SettingKey] | null {
  if (key === 'from') return text === 'running' || text === 'kick' ? text : null;
  if (key === 'layout') return isLayoutId(text) ? text : null;
  return key === 'spark' ? readBoolean(text) : readNumber(text);
}
/** `set` を読む。その実験に無い名前、重なった名前、見本と同じ値、並びを組み替えられない実験の `layout` は断る。 */
function readSettings(text: string, sample: SampleId): Settings | null {
  const usual = settingsOf(sample);
  const isSettingKey = (name: string): name is SettingKey => Object.hasOwn(usual, name);
  const changes = new Map<SettingKey, Settings[SettingKey]>();
  for (const item of text.split(',')) {
    const [name = '', written = '', ...rest] = item.split(':');
    if (!isSettingKey(name) || changes.has(name) || rest.length > 0 || (name === 'layout' && !canDivide(sample))) return null;
    const value = readSetting(name, written);
    if (value === null || value === usual[name]) return null;
    changes.set(name, value);
  }
  return { ...usual, ...Object.fromEntries(changes) };
}

/** 見え方の値を読む。書いてなければ、初めの見え方。初めの見え方と同じものは、書かないので断る。 */
function readChoice<T extends string>(text: string | undefined, choices: readonly [T, ...T[]]): T | null {
  const [first, ...others] = choices;
  return text === undefined ? first : (others.find((each) => each === text) ?? null);
}

/**
 * `#` の後ろに書く文字を作る。読んだときに断られる状態（時刻が大きすぎるときなど）なら null。
 * 2,000 文字を超えるときは、直前の記録が無いものとして書く（SHR-04・SHR-06）。
 */
export function encodeShare({ sample, settings, engine, opening: { state, before }, look }: Shared): string | null {
  if (isUnsupported(sample)) return null;
  if ([state, before].some((each) => each !== undefined && restoreState(engine, each) === null)) return null;
  const now = writeState(state);
  /** 省けるものは空 */
  const textWith = (last: string): string => {
    const values: Readonly<Record<Key, string>> = {
      v: VERSION,
      e: sample,
      set: differing(settingsOf(sample), settings).map((key) => `${key}:${write(settings[key] ?? '')}`).join(),
      now: last === '' && now === writeState(initialState(engine)) ? '' : now,
      last,
      fig: look.figure === FIRST_LOOK.figure ? '' : look.figure,
      wave: look.wave === FIRST_LOOK.wave ? '' : look.wave,
      tab: look.tab === FIRST_LOOK.tab ? '' : look.tab,
      cyl: look.cylinder === FIRST_LOOK.cylinder ? '' : String(look.cylinder + 1),
    };
    return KEYS.flatMap((key) => (values[key] === '' ? [] : [`${key}=${values[key]}`])).join('&');
  };
  const text = textWith(before === undefined ? '' : writeState(before));
  return text.length > MAX_LENGTH ? textWith('') : text;
}

/** `#` の後ろを読む（SHR-02）。例外は出さない。`last` が `now` につながるかどうかは、履歴を作るときに調べる。 */
export function decodeShare(text: string): ShareResult {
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
  if (!isSampleId(sample) || isUnsupported(sample)) return no('unknown-sample');
  const set = values.get('set');
  const settings = set === undefined ? settingsOf(sample) : readSettings(set, sample);
  if (settings === null) return no('unreadable');

  const built = buildEngine(sample, settings);
  if (!built.ok) return no('out-of-range');
  const { engine } = built;

  const [now, last] = [values.get('now'), values.get('last')];
  if (now === undefined && last !== undefined) return no('unreadable');
  // 初めの状態と同じ値の `now` は、省けるはずでも断らない。初めの状態の最後の桁は CPU で違い、書いた機械では省けなかったことがある（6.7）
  const given = now === undefined ? initialState(engine) : readState(now, engine);
  const givenBefore = last === undefined ? undefined : readState(last, engine);
  if (given === null || givenBefore === null) return no('unreadable');
  const state = restoreState(engine, given);
  const before = givenBefore === undefined ? undefined : restoreState(engine, givenBefore);
  if (state === null || before === null) return no('impossible');

  const [figure, wave, tab] = [readChoice(values.get('fig'), FIGURES), readChoice(values.get('wave'), WAVES), readChoice(values.get('tab'), TABS)];
  const cylinder = readChoice(values.get('cyl'), mapCylinders(engine.chambers, (_, i) => String(i + 1)));
  if (figure === null || wave === null || tab === null || cylinder === null || !figuresFor(engine.chambers.length).includes(figure)) return no('unreadable');
  return { ok: true, shared: { sample, settings, engine, opening: { state, before }, look: { figure, wave, tab, cylinder: Number(cylinder) - 1 } } };
}
