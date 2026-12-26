import { type Engine, initialState, type Opening, restoreState, type State } from '../engine';
import { isSampleId } from '../samples';
import { type Build, buildEngine, differing, SETTING_KEYS, type SettingKey, type Settings, settingsOf } from './experiment';
import { isLayoutId } from './layout';
import { FIGURES, figuresFor, FIRST_LOOK, type Look, TABS, WAVES } from './look';

// 共有 URL の `#` の後ろ（docs/architecture.md 5.12、SHR-01〜04）。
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
/** これより長い文字は読まない */
export const MAX_LENGTH = 2000;
/** 書く順 */
const KEYS = ['v', 'e', 'set', 'now', 'last', 'fig', 'wave', 'tab'] as const;
type Key = (typeof KEYS)[number];

const write = (value: number | boolean | string): string => String(typeof value === 'boolean' ? Number(value) : value);
const readBoolean = (text: string): boolean | null => (text === '1' ? true : text === '0' ? false : null);
/** 数を読む。同じ値の書き方を 1 通りにするため、書き戻して同じ文字になるものだけを読む。 */
function readNumber(text: string): number | null {
  const value = Number(text);
  return Number.isFinite(value) && String(value) === text ? value : null;
}

/** 状態の値と、書く順 */
const STATE_KEYS = [
  'cycle', 'angle', 'omega', 'time', 'cycleEnergy', 'mass', 'energy', 'fuel', 'fired', 'age', 'duration', 'throttle', 'load', 'advance', 'spark',
] as const;
type StateKey = (typeof STATE_KEYS)[number];

/** 状態を `,` でつなぐ。燃えていなければ、`age` と `duration` は空。`String()` は、読み戻すとビットまで同じになる、いちばん短い十進で書く。 */
function writeState({ cycle, angle, omega, time, cycleEnergy, chambers: [{ mass, energy, fuel, fired, burn }], controls }: State): string {
  const values: Readonly<Record<StateKey, number | boolean | string>> = {
    cycle, angle, omega, time, cycleEnergy, mass, energy, fuel, fired, age: burn?.age ?? '', duration: burn?.duration ?? '', ...controls,
  };
  return STATE_KEYS.map((key) => write(values[key])).join();
}
/** `writeState()` の書いたものを読む。ありうる状態かどうかは調べない。 */
function readState(text: string): State | null {
  const parts = text.split(',');
  const at = (key: StateKey): string => parts[STATE_KEYS.indexOf(key)] ?? '';
  const isBurning = at('age') !== '' || at('duration') !== '';
  const isReadable = (key: StateKey): boolean => {
    if (key === 'fired' || key === 'spark') return readBoolean(at(key)) !== null;
    return (!isBurning && (key === 'age' || key === 'duration')) || readNumber(at(key)) !== null;
  };
  if (parts.length !== STATE_KEYS.length || !STATE_KEYS.every(isReadable)) return null;

  const [number, boolean] = [(key: StateKey) => Number(at(key)), (key: StateKey) => at(key) === '1'];
  const burn = isBurning ? { age: number('age'), duration: number('duration') } : null;
  return {
    cycle: number('cycle'),
    angle: number('angle'),
    omega: number('omega'),
    time: number('time'),
    cycleEnergy: number('cycleEnergy'),
    chambers: [{ mass: number('mass'), energy: number('energy'), fuel: number('fuel'), fired: boolean('fired'), burn }],
    controls: { throttle: number('throttle'), load: number('load'), advance: number('advance'), spark: boolean('spark') },
  };
}

function readSetting(key: SettingKey, text: string): Settings[SettingKey] | null {
  if (key === 'from') return text === 'running' || text === 'kick' ? text : null;
  if (key === 'layout') return isLayoutId(text) ? text : null;
  return key === 'spark' ? readBoolean(text) : readNumber(text);
}
const isSettingKey = (name: string): name is SettingKey => (SETTING_KEYS as readonly string[]).includes(name);

/** `set` を読む。知らない名前、重なった名前、見本と同じ値は断る。 */
function readSettings(text: string, usual: Settings): Settings | null {
  const changes = new Map<SettingKey, Settings[SettingKey]>();
  for (const item of text.split(',')) {
    const [name = '', written = '', ...rest] = item.split(':');
    if (!isSettingKey(name) || changes.has(name) || rest.length > 0) return null;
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

/** まだ URL にできないエンジンか。2 気筒以上の書き方は、設計書 6.10 の 4 で足す */
const isUnready = ({ chambers }: Engine): boolean => chambers.length > 1;

/** `#` の後ろに書く文字を作る。読んだときに断られる状態（時刻が大きすぎるときなど）なら null。 */
export function encodeShare({ sample, settings, engine, opening: { state, before }, look }: Shared): string | null {
  if (isUnready(engine)) return null;
  if ([state, before].some((each) => each !== undefined && restoreState(engine, each) === null)) return null;
  const now = writeState(state);
  const isStart = before === undefined && now === writeState(initialState(engine));
  /** 省けるものは空 */
  const values: Readonly<Record<Key, string>> = {
    v: VERSION,
    e: sample,
    set: differing(settingsOf(sample), settings).map((key) => `${key}:${write(settings[key])}`).join(),
    now: isStart ? '' : now,
    last: before === undefined ? '' : writeState(before),
    fig: look.figure === FIRST_LOOK.figure ? '' : look.figure,
    wave: look.wave === FIRST_LOOK.wave ? '' : look.wave,
    tab: look.tab === FIRST_LOOK.tab ? '' : look.tab,
  };
  return KEYS.flatMap((key) => (values[key] === '' ? [] : [`${key}=${values[key]}`])).join('&');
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
  if (!isSampleId(sample)) return no('unknown-sample');
  const usual = settingsOf(sample);
  const set = values.get('set');
  const settings = set === undefined ? usual : readSettings(set, usual);
  if (settings === null) return no('unreadable');

  const built = buildEngine(sample, settings);
  if (!built.ok) return no('out-of-range');
  const { engine } = built;
  if (isUnready(engine)) return no('unknown-sample');

  const start = initialState(engine);
  const [now, last] = [values.get('now'), values.get('last')];
  if (now === undefined ? last !== undefined : last === undefined && now === writeState(start)) return no('unreadable');
  const given = now === undefined ? start : readState(now);
  const givenBefore = last === undefined ? undefined : readState(last);
  if (given === null || givenBefore === null) return no('unreadable');
  const state = restoreState(engine, given);
  const before = givenBefore === undefined ? undefined : restoreState(engine, givenBefore);
  if (state === null || before === null) return no('impossible');

  const [figure, wave, tab] = [readChoice(values.get('fig'), FIGURES), readChoice(values.get('wave'), WAVES), readChoice(values.get('tab'), TABS)];
  if (figure === null || wave === null || tab === null || !figuresFor(engine.chambers.length).includes(figure)) return no('unreadable');
  return { ok: true, shared: { sample, settings, engine, opening: { state, before }, look: { ...FIRST_LOOK, figure, wave, tab } } };
}
