import type { Field, Form } from '../../share/fields';
import { checkBuild, differing, isLayoutFor, type Origin, type Settings, settingsOf } from '../../share/experiment';
import { isSampleId } from '../../samples';
import { checkDefinition, type Engine } from '../../engine';
import { writeOwn } from '../../share/own';
import { readJson } from './json-text';

// 作りかけのエンジンと、その履歴（BLD-07・BLD-08、docs/architecture.md 11.4）。動いているエンジンとは別に持つ。Watch Lens のものを写して直した。

/** 「元に戻す」で戻れる数 */
export const KEPT = 200;

export interface Draft {
  /** 定義の JSON の文字。読めないものも、そのまま持つ */
  readonly text: string;
  /** 写した元。貼り付けとファイルでは替わらない */
  readonly origin: Origin;
}

/** 1 回の変更の中身。「元に戻す」で、何を戻したかを読み上げる（11.5） */
export type Deed =
  /** 欄を変えた。`form` は名前を決めるもの、`cylinder` は、気筒の ID なら何番目か */
  | { readonly kind: 'field'; readonly field: Field; readonly form: Form; readonly cylinder: number | null }
  /** 欄の「戻す」を押した */
  | { readonly kind: 'restore'; readonly field: Field; readonly form: Form; readonly cylinder: number | null }
  /** JSON を打った。貼った。写した。ファイルを読んだ。ほかのタブのものを読んだ */
  | { readonly kind: 'json' | 'paste' | 'copy' | 'file' | 'adopt' };

/** 変更の前か後のものと、その間の変更 */
interface Step {
  readonly draft: Draft;
  readonly deed: Deed;
}
export interface Drafts {
  /** 前のものと、その後にした変更。古い順。打っている間だけは、打ち始める前に戻ったときのために、KEPT より 1 つ多く持つことがある */
  readonly past: readonly Step[];
  readonly now: Draft;
  /** 戻したものと、その前にした変更。近い順 */
  readonly future: readonly Step[];
  /** 続けて打っている欄。欄を離れるまでの変更を、1 回とする。打っていなければ null */
  readonly typing: string | null;
}

/** 貼り付けなど、それだけで 1 回と数える変更（`InputEvent` の inputType） */
const WHOLE_CHANGES: readonly string[] = ['insertFromPaste', 'insertFromDrop', 'insertReplacementText', 'deleteByCut', 'deleteByDrag'];
export const isWholeChange = (inputType: string): boolean => WHOLE_CHANGES.includes(inputType);

export const beginDrafts = (now: Draft): Drafts => ({ past: [], now, future: [], typing: null });
const kept = (past: readonly Step[]): readonly Step[] => past.slice(-KEPT);
export const isSameOrigin = (one: Origin, other: Origin): boolean => one.sample === other.sample && differing(one.settings, other.settings).length === 0;
/** 文字も、写した元も同じか */
export const isSame = (one: Draft | undefined, other: Draft): boolean => one?.text === other.text && isSameOrigin(one.origin, other.origin);

/** 変える。`typing` は、打っている欄の名前。貼り付け・写す・ファイル・ボタンなど、それだけで 1 回のものは省く */
export function changeDraft(drafts: Drafts, next: Draft, deed: Deed, typing: string | null = null): Drafts {
  const { past, now } = drafts;
  if (isSame(now, next)) return typing === null ? leaveField(drafts) : drafts;
  const step: Step = { draft: now, deed };
  if (typing === null || typing !== drafts.typing) return { past: typing === null ? kept([...past, step]) : [...kept(past), step], now: next, future: [], typing };
  // 打ち始める前と同じになったら、変えなかったことにする
  return isSame(past.at(-1)?.draft, next) ? { past: past.slice(0, -1), now: next, future: [], typing: null } : { past, now: next, future: [], typing };
}

/** 欄を離れた。この後に打つものは、別の 1 回になる */
export const leaveField = (drafts: Drafts): Drafts => (drafts.typing === null ? drafts : { ...drafts, past: kept(drafts.past), typing: null });

export function undoDraft(drafts: Drafts): Drafts {
  const { past, now, future } = drafts;
  const last = past.at(-1);
  return last === undefined ? leaveField(drafts) : { past: kept(past).slice(0, -1), now: last.draft, future: [{ draft: now, deed: last.deed }, ...future], typing: null };
}

export function redoDraft(drafts: Drafts): Drafts {
  const { past, now, future } = drafts;
  const [next, ...rest] = future;
  return next === undefined ? leaveField(drafts) : { past: kept([...past, { draft: now, deed: next.deed }]), now: next.draft, future: rest, typing: null };
}

/** 作りかけが、動いているエンジンと同じものか。定義は、書き方でなく、値で比べる。写した元も比べる */
export function isRunning({ text, origin }: Draft, engine: Engine, from: Origin): boolean {
  if (!isSameOrigin(origin, from)) return false;
  const read = readJson(text);
  const checked = read.ok ? checkDefinition(read.value) : null;
  return checked?.ok === true && writeOwn(checked.definition) === writeOwn(engine.definition);
}

/** ブラウザーに覚える形の版 */
const SAVED = 1;
export interface Saved {
  readonly draft: Draft;
  /** 書いた順の番号。どのタブも、保存してあるものより 1 つ大きい番号で書く */
  readonly turn: number;
}
/** 写した元の組み替えの値は、見本と違うものだけを書く */
export function savedText({ draft: { text, origin: { sample, settings } }, turn }: Saved): string {
  const set = Object.fromEntries(differing(settingsOf(sample), settings).map((key) => [key, settings[key]]));
  return JSON.stringify({ v: SAVED, turn, e: sample, set, text });
}
/** 覚えた、写した元。読めないか、組み立てられない値なら、標準のアイドル */
function readOrigin(sample: unknown, set: unknown): Origin {
  const usual: Origin = { sample: 'idle-1', settings: settingsOf('idle-1') };
  if (typeof sample !== 'string' || !isSampleId(sample) || typeof set !== 'object' || set === null) return usual;
  const own = settingsOf(sample);
  const changes = Object.entries(set);
  if (changes.some(([key, value]) => !Object.hasOwn(own, key) || typeof value !== typeof own[key as keyof Settings])) return usual;
  const settings = { ...own, ...Object.fromEntries(changes) } as Settings;
  return isUsable(sample, settings) ? { sample, settings } : usual;
}
/** 写した元にできる値か。初めの状態までは作らない。重いことがあり、組み替えの範囲には、ここを通って作れないものは無かった（3bC-01） */
function isUsable(sample: Origin['sample'], settings: Settings): boolean {
  try {
    return isLayoutFor(sample, settings.layout) && checkBuild(sample, settings).ok;
  } catch {
    return false; // 並びの名前が違うなど、画面の作らない値
  }
}
/** 覚えた形の、中を調べる前のもの */
interface Written {
  readonly text: string;
  readonly turn: number;
  readonly e: unknown;
  readonly set: unknown;
}
/** 読めないか、知らない版なら null */
function unpack(written: string): Written | null {
  let saved: unknown;
  try {
    saved = JSON.parse(written);
  } catch {
    return null;
  }
  if (typeof saved !== 'object' || saved === null) return null;
  const { v, turn, e, set, text } = saved as Readonly<Record<string, unknown>>;
  if (v !== SAVED || typeof text !== 'string') return null;
  return { text, turn: typeof turn === 'number' && Number.isSafeInteger(turn) && turn > 0 ? turn : 0, e, set };
}
/** 覚えた作りかけを読む。読めないか、知らない版なら null。中の定義は、読めないものも、そのまま返す */
export function readSaved(written: string): Saved | null {
  const saved = unpack(written);
  return saved === null ? null : { draft: { text: saved.text, origin: readOrigin(saved.e, saved.set) }, turn: saved.turn };
}
/** 覚えた作りかけの、番号だけ。読めなければ 0。書くたびに読むので、写した元は調べない（3bC-01） */
export const turnOf = (written: string | null): number => (written === null ? 0 : (unpack(written)?.turn ?? 0));
