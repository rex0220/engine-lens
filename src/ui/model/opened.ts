import { finish } from '../../engine';
import { readShare, type ShareProblem, type Shared, writeShare, type Written } from '../../share';
import { build, type Origin, type Settings, settingsFrom } from '../../share/experiment';
import { FIRST_LOOK, type Look } from '../../share/look';
import type { SampleId } from '../../samples';
import { createPlayer, type Player } from './player';

// 共有 URL と画面の間（docs/architecture.md 5.12・11.7）。アドレスを読み書きするのは hooks/use-address.ts。

/** 題名の行の下に出す知らせ。言語を替えられるように、文ではなく種類で持つ */
export type Notice =
  /** 開けなかった。`isStart` は、代わりに標準のアイドルを出したか。偽なら、画面はそのまま */
  | { readonly kind: 'problem'; readonly problem: ShareProblem; readonly isStart: boolean }
  /** 自分のエンジンの共有 URL を、検査している */
  | { readonly kind: 'checking' }
  /** 直前の記録を使えなかった */
  | { readonly kind: 'dropped' }
  /** いまの状態を URL にできなかった */
  | { readonly kind: 'too-far' }
  /** 自分のエンジンの URL が、長すぎて作れない */
  | { readonly kind: 'too-long' }
  /** コピーした URL から、直前の記録を省いた */
  | { readonly kind: 'short' }
  /** 自動でコピーできなかった。`isShort` は、直前の記録を省いたか */
  | { readonly kind: 'manual'; readonly address: string; readonly isShort: boolean };

/** 開いた実験と見え方。 */
export interface Opened {
  readonly sample: SampleId;
  /** エンジンを組み立てた値 */
  readonly settings: Settings;
  /** 自分のエンジンなら、その写した元。実験なら null */
  readonly origin: Origin | null;
  readonly player: Player;
  readonly look: Look;
  readonly notice: Notice | null;
}

/** 何も書かれていない URL で開く画面。標準のアイドルの初め。 */
export function openStart(notice: Notice | null = null): Opened {
  const { sample, settings, engine } = build('idle-1');
  return { sample, settings, origin: null, player: createPlayer(engine), look: FIRST_LOOK, notice };
}

function openedFrom({ sample, settings, engine, opening, look, isOwn = false }: Shared): Opened {
  const player = createPlayer(engine, { opening });
  const own = isOwn ? { settings: settingsFrom(engine.definition), origin: { sample, settings } } : { settings, origin: null };
  return { sample, ...own, player, look, notice: player.droppedBefore ? { kind: 'dropped' } : null };
}
/** `#` の後ろの文字を開く。だめなら、その理由。自分のエンジンのときだけ、検査の区切りで手を止める（AD-66） */
export function* openSteps(text: string): Generator<void, Opened | ShareProblem> {
  const result = yield* readShare(text);
  return result.ok ? openedFrom(result.shared) : result.problem;
}
/** 終わりまで続けて開く */
export const openText = (text: string): Opened | ShareProblem => finish(openSteps(text));

/** 書くもの。`origin` が無ければ、実験 */
type Seen = Omit<Opened, 'notice' | 'origin'> & Partial<Pick<Opened, 'origin'>>;
/** いまの記録と見え方を、`#` の後ろに書く文字にする。 */
export function writtenOf({ sample, settings, origin = null, player, look }: Seen): Written {
  const { engine, record, oldest } = player;
  const before = record.position > oldest ? player.recordAt(record.position - 1).state : undefined;
  return writeShare({ ...(origin ?? { sample, settings }), engine, opening: { state: record.state, before }, look, isOwn: origin !== null });
}
/** その文字だけ。できなければ null。 */
export function textOf(seen: Seen): string | null {
  const written = writtenOf(seen);
  return written.ok ? written.text : null;
}
