import { decodeShare, encodeShare, type ShareProblem } from '../../share';
import { build, type Build } from '../../share/experiment';
import { FIRST_LOOK, type Look } from '../../share/look';
import { createPlayer, type Player } from './player';

// 共有 URL と画面の間（docs/architecture.md 5.12）。アドレスを読み書きするのは hooks/use-address.ts。

/** 題名の行の下に出す知らせ。言語を替えられるように、文ではなく種類で持つ */
export type Notice =
  /** 開けなかった。`isStart` は、代わりに標準のアイドルを出したか。偽なら、画面はそのまま */
  | { readonly kind: 'problem'; readonly problem: ShareProblem; readonly isStart: boolean }
  /** 直前の記録を使えなかった */
  | { readonly kind: 'dropped' }
  /** いまの状態を URL にできなかった */
  | { readonly kind: 'too-far' }
  /** 自動でコピーできなかった */
  | { readonly kind: 'manual'; readonly address: string };

/** 開いた実験と見え方。 */
export interface Opened extends Omit<Build, 'engine'> {
  readonly player: Player;
  readonly look: Look;
  readonly notice: Notice | null;
}

/** 何も書かれていない URL で開く画面。標準のアイドルの初め。 */
export function openStart(notice: Notice | null = null): Opened {
  const { sample, settings, engine } = build('idle-1');
  return { sample, settings, player: createPlayer(engine), look: FIRST_LOOK, notice };
}

/** `#` の後ろの文字を開く。だめなら、その理由。 */
export function openText(text: string): Opened | ShareProblem {
  const result = decodeShare(text);
  if (!result.ok) return result.problem;
  const { sample, settings, engine, opening, look } = result.shared;
  const player = createPlayer(engine, { opening });
  return { sample, settings, player, look, notice: player.droppedBefore ? { kind: 'dropped' } : null };
}

/** いまの記録と見え方を、`#` の後ろに書く文字にする。できなければ null。 */
export function textOf({ sample, settings, player, look }: Omit<Opened, 'notice'>): string | null {
  const { engine, record, oldest } = player;
  const before = record.position > oldest ? player.recordAt(record.position - 1).state : undefined;
  return encodeShare({ sample, settings, engine, opening: { state: record.state, before }, look });
}
