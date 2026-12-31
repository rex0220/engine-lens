import { useEffect, useState } from 'react';
import type { PartKey } from '../../share/fields';
import { beginDrafts, changeDraft, type Deed, type Draft, type Drafts, isSame, leaveField, readSaved, redoDraft, savedText, turnOf, undoDraft } from '../model/draft';
import { onWritten, recall, remember } from './settings';

// 作りかけのエンジン（model/draft.ts）を、画面と、ブラウザーの保存につなぐ（BLD-07・BLD-08、docs/architecture.md 11.4）。Watch Lens のものを写して直した。
// 画面を切り替えても残るように、App が 1 つだけ持つ。

const KEY = 'draft';

/** 保存のようす。failed: 書けなかった、unreadable: 前に保存したものを読めないので、上書きを待っている、elsewhere: ほかのタブが書いたので、どちらを残すかを待っている */
export type Stored = 'ok' | 'failed' | 'unreadable' | 'elsewhere';
/** 「中身」の、いま開いている欄 */
export type Contents = 'parts' | 'json';

export interface Bench {
  readonly drafts: Drafts;
  readonly stored: Stored;
  readonly contents: Contents;
  /** 選んだ部品 */
  readonly chosen: PartKey;
  /** 次に並びを替えるとき、1 気筒の大きさをそのままにするか（AD-62） */
  readonly isEach: boolean;
}
/** 選んだファイルを読む間に起きたこと。current: 入れてよい、changed: 作りかけが、選んだときと違う、replaced: ほかのファイルを選んだ。読み終わる順は、選んだ順とは限らない */
export type Picked = 'current' | 'changed' | 'replaced';
export interface DraftBox {
  readonly read: () => Bench;
  /** いまの作りかけ。このページで、まだ「作る」に入っていなければ null */
  readonly peek: () => Draft | null;
  readonly subscribe: (listener: () => void) => () => void;
  /** 「作る」に入る。このページで変えたものが無ければ、保存してあるものか、`copy()` で、動いているエンジンを写したものから始める（3bR-02） */
  readonly enter: (copy: () => Draft) => void;
  /** 作りかけを変える。`typing` は、続けて打っている欄（model/draft.ts） */
  readonly change: (next: Draft, deed: Deed, typing?: string | null) => void;
  readonly leave: () => void;
  readonly undo: () => void;
  readonly redo: () => void;
  /** ファイルを選んだ。戻り値は、読み終わったときに、それを入れてよいかを調べる関数 */
  readonly pick: () => () => Picked;
  /** ほかのタブが保存した作りかけを読み込む。「元に戻す」で戻せる。読めたか */
  readonly adopt: () => boolean;
  /** このタブの作りかけで、保存したものを置き換える */
  readonly keep: () => void;
  readonly show: (shown: Partial<Pick<Bench, 'contents' | 'chosen' | 'isEach'>>) => void;
  /** ほかのタブが書いたことを聞く。戻り値は、やめる関数 */
  readonly listen: () => () => void;
}

/** `check` は、作りかけが替わるたびに、その文字を渡して呼ぶ */
export function createDraftBox(check: (text: string) => void): DraftBox {
  const listeners = new Set<() => void>();
  /** 作りかけがあるか。自動で写しただけで、まだ何も変えていないものは数えない */
  let begun = false;
  let bench: Bench | null = null;
  const now = (): Bench => {
    if (bench === null) throw new Error('「作る」に、まだ入っていません');
    return bench;
  };
  const put = (next: Partial<Bench>): void => {
    bench = { ...now(), ...next };
    for (const tell of listeners) tell();
  };
  /** このタブが最後に読んだか書いた、保存の中身。これと違うものが保存されていれば、ほかのタブが書いている */
  let known: string | null = null;
  /** 知らせで届いた、ほかのタブの書いたもの。このタブが上書きした後に届くこともあるので、値も持つ */
  let told: string | null = null;
  /** このタブが取り込んだか、承知で置き換えた、ほかのタブの書いたものの番号。これまでの番号の知らせは、遅れて届いただけのもの */
  let taken = 0;
  /** 選んだファイルの数 */
  let picks = 0;
  const newest = (): number => Math.max(...[known, told, recall(KEY)].map(turnOf));
  /** 保存してある、ほかのタブの書いたもの。無ければ null */
  const others = (): string | null => {
    const saved = recall(KEY);
    return saved === known ? null : saved;
  };
  /** 保存してあるものを取り込んだ */
  const take = (text: string | null): void => {
    [known, told, taken] = [text, null, turnOf(text)];
  };
  const write = (draft: Draft): Stored => {
    const text = savedText({ draft, turn: newest() + 1 });
    if (!remember(KEY, text)) return 'failed';
    [known, told] = [text, null];
    return 'ok';
  };
  /** 保存してあるものを、承知で置き換える */
  const replace = (draft: Draft): Stored => {
    taken = Math.max(taken, turnOf(told), turnOf(others()));
    return write(draft);
  };
  /** 保存する。ほかのタブの知らせがまだ届いていないこともあるので、書く直前に、保存の中身を確かめる */
  const save = (draft: Draft): Stored => (others() === null ? write(draft) : 'elsewhere');
  /** 履歴を動かす。中身が変わったら、調べ直して、保存する */
  const move = (drafts: Drafts): void => {
    const { drafts: before } = now();
    if (drafts === before) return;
    if (drafts.now === before.now) return put({ drafts });
    check(drafts.now.text);
    put({ drafts, stored: started(drafts.now) });
  };
  /** 作りかけを、あるものとして保存する。選ぶのを待っている間は、保存しない */
  const started = (draft: Draft): Stored => {
    const { stored } = now();
    begun = true;
    return stored === 'elsewhere' || stored === 'unreadable' ? stored : save(draft);
  };
  const begin = (draft: Draft, stored: Stored): void => {
    check(draft.text);
    const { contents, chosen, isEach } = bench ?? { contents: 'parts', chosen: 'whole', isEach: true };
    bench = { drafts: beginDrafts(draft), stored, contents, chosen, isEach };
    for (const tell of listeners) tell();
  };
  return {
    read: now,
    peek: () => bench?.drafts.now ?? null,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    enter(copy) {
      if (begun) return;
      const written = recall(KEY);
      take(written);
      const saved = written === null ? null : readSaved(written);
      begun = saved !== null;
      begin(saved?.draft ?? copy(), written !== null && saved === null ? 'unreadable' : 'ok');
    },
    change(next, deed, typing = null) {
      move(changeDraft(now().drafts, next, deed, typing));
      // 自分で写したものは、入ったときに自動で写したものと同じでも、作りかけに数える。後で、ほかのエンジンで上書きしない
      if (!begun && (deed.kind === 'copy' || deed.kind === 'file')) put({ stored: started(next) });
    },
    leave: () => move(leaveField(now().drafts)),
    undo: () => move(undoDraft(now().drafts)),
    redo: () => move(redoDraft(now().drafts)),
    pick() {
      const [mine, before] = [(picks += 1), now().drafts.now];
      // 変えた数でなく、中身で比べる。入り直して、保存してあるものが出ることもある（3bS-01・3bS-02）。自動で写しただけのものは、替わっていても、失うものが無い
      return () => (mine !== picks ? 'replaced' : begun && !isSame(before, now().drafts.now) ? 'changed' : 'current');
    },
    adopt() {
      // 保存してあるものが、いちばん新しい。このタブが上書きしてしまった後なら、知らせで届いたもの
      const theirs = others();
      const saved = readSaved(theirs ?? told ?? '');
      if (saved === null) {
        take(recall(KEY));
        put({ stored: 'unreadable' });
        return false;
      }
      begun = true;
      const drafts = changeDraft(now().drafts, saved.draft, { kind: 'adopt' });
      check(saved.draft.text);
      if (theirs === null) put({ drafts, stored: replace(saved.draft) });
      else {
        take(theirs); // もう保存してあるので、書かない。書くと、ほかのタブに知らせが行く
        put({ drafts, stored: 'ok' });
      }
      return true;
    },
    keep() {
      begun = true;
      put({ stored: replace(now().drafts.now) });
    },
    show: put,
    listen: () =>
      onWritten(KEY, (value) => {
        if (bench === null || (others() === null && turnOf(value) <= taken)) return; // まだ「作る」に入っていなければ、入ったときに読む
        told = value;
        put({ stored: 'elsewhere' });
      }),
  };
}

/** 画面で 1 つだけ使う、作りかけの入れ物 */
export function useDraft(check: (text: string) => void): DraftBox {
  const [box] = useState(() => createDraftBox(check));
  useEffect(() => box.listen(), [box]);
  return box;
}
