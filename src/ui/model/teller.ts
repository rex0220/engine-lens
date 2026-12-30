import { explain, explainRun, hasEnded, type Story } from '../../explain';
import type { Player } from './player';
import type { Recent, Section } from './recent';

// 解説を、いつ書き換えるか（docs/architecture.md 5.9）。何を書くかは src/explain/ が決める。
//
// 止まっている間は、いまの記録の解説を出す。`Run` の間は、図が見せ終えた区間までの解説を、間を空けて書き換える。

/** `Run` の間に、書いた解説を残しておく秒数 */
export const KEEP_SECONDS = 1;

export interface Teller {
  /** いま出す解説。まとめて進めている間と、直近の区間を求めている間は null */
  readonly story: Story | null;
  /** 見る気筒（0 から数える）を替える。解説も、1 秒を待たずに、その気筒のものに書き直す（2aB-04） */
  see(cylinder: number): void;
  /** 過ぎた秒数を受け取る。再生（player.ts）を進めた後に呼ぶ。操作した後も、0 秒で呼ぶ */
  advance(seconds: number): void;
}

export function createTeller(player: Player, recent: Recent, first = 0): Teller {
  let cylinder = first;
  /** 記録 1 件の解説の控え。見る気筒を替えたら捨てる */
  let kept: { readonly record: Player['record']; readonly halt: Player['halt']; readonly story: Story } | null = null;
  /** `Run` の間に書いた解説。書いてあることが変わったかどうかを、`key` で比べる。`zero` は、逆転か停止か衝突の解説なら、その記録の番号 */
  let written: { readonly story: Story; readonly key: string; readonly zero: number | null } | null = null;
  /** `written` を書いてからの秒数 */
  let age = 0;
  /** `Run` の間に、ここまでの記録を見た。`Run` でなければ null */
  let seen: number | null = null;

  /** 記録 `position` までの区間。`at` は、直近の区間を読む位置 */
  const sectionsTo = (position: number, at: number): readonly Section[] => {
    const { near, far } = recent.at(at, cylinder);
    return [...far, ...near].filter((section) => section.position <= position);
  };
  const tell = (position: number, at: number): Story => {
    const record = player.recordAt(position);
    const { halt } = player;
    if (kept?.record !== record || kept.halt !== halt) {
      const before = position > player.oldest ? player.recordAt(position - 1).state.controls : null;
      kept = { record, halt, story: explain(player.engine, { record, before, sections: sectionsTo(position, at), halt }, cylinder) };
    }
    return kept.story;
  };

  /** `Run` の間の、記録 `position` までの解説。まだ書くことが無ければ null */
  const tellRun = (position: number, at: number): Pick<NonNullable<typeof written>, 'story' | 'key'> | null => {
    const story = explainRun(player.engine, sectionsTo(position, at), cylinder);
    return story === null ? null : { story, key: JSON.stringify([story.headline, story.topics.at(-1)]) };
  };

  return {
    get story() {
      const { motion, record, shown } = player;
      if (motion === 'skip') return null;
      if (recent.isFilling) return written?.story ?? null; // 途中までの区間で書くと、まだ求めていないだけの所を「記録が無い」と書いてしまう
      if (motion === 'run') return written?.story ?? tell(player.finished, shown.position);
      return tell(record.position, record.position);
    },
    see(next) {
      if (next === cylinder) return;
      cylinder = next;
      kept = null;
      if (written === null) return;
      if (recent.isFilling) {
        written = null; // そろってから書く
        return;
      }
      const { zero } = written;
      const { shown, finished, oldest } = player;
      if (zero !== null && zero > oldest) {
        // 逆転の解説は、同じ逆転を、この気筒から書き直す。残しておく秒数は、数え直さない
        written = { ...written, story: tell(zero, shown.position) };
        return;
      }
      const run = tellRun(seen ?? finished, shown.position);
      written = run === null ? null : { ...run, zero: null };
      age = 0;
    },
    advance(seconds) {
      if (player.motion !== 'run') {
        written = null;
        seen = null;
        return;
      }
      const { shown, finished: position } = player;
      const before = seen ?? position;
      age += seconds;
      if (recent.isFilling) return; // そろってから、`before` の後の区間をまとめて見る
      // 「視差効果を減らす」を切り替えると、図は、区間の終わりから途中へ戻ることがある。追いつくまで、書き換えない（1S-02）
      if (position < before) return;
      seen = position;
      // 逆転と衝突は、前の解説を出したばかりでも、すぐ書く
      const zero = sectionsTo(position, shown.position).filter((section) => section.position > before && hasEnded(player.engine, section.next)).at(-1);
      if (zero !== undefined) {
        written = { story: tell(zero.position, shown.position), key: `zero ${zero.position}`, zero: zero.position };
        age = 0;
        return;
      }
      if (written !== null && age < KEEP_SECONDS) return;
      const run = tellRun(position, shown.position);
      if (run === null || run.key === written?.key) return;
      written = { ...run, zero: null };
      age = 0;
    },
  };
}
