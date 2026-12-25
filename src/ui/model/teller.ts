import { explain, explainRun, type Story } from '../../explain';
import type { Player } from './player';
import type { Recent, Section } from './recent';

// 解説を、いつ書き換えるか（docs/architecture.md 5.9）。何を書くかは src/explain/ が決める。
//
// 止まっている間は、いまの記録の解説を出す。`Run` の間は、図が見せ終えた区間までの解説を、間を空けて書き換える。

/** `Run` の間に、書いた解説を残しておく秒数 */
export const KEEP_SECONDS = 1;

export interface Teller {
  /** いま出す解説。まとめて進めている間は null */
  readonly story: Story | null;
  /** 過ぎた秒数を受け取る。再生（player.ts）を進めた後に呼ぶ。操作した後も、0 秒で呼ぶ */
  advance(seconds: number): void;
}

export function createTeller(player: Player, recent: Recent): Teller {
  /** 記録 1 件の解説の控え */
  let kept: { readonly record: Player['record']; readonly halt: Player['halt']; readonly story: Story } | null = null;
  /** `Run` の間に書いた解説。書いてあることが変わったかどうかを、`key` で比べる */
  let written: { readonly story: Story; readonly key: string } | null = null;
  /** `written` を書いてからの秒数 */
  let age = 0;
  /** `Run` の間に、ここまでの記録を見た。`Run` でなければ null */
  let seen: number | null = null;

  /** 図が見せ終えた、いちばん新しい記録 */
  const finished = (): number => {
    const { elapsed, position } = player.shown;
    return elapsed === null ? position : Math.max(position - 1, player.oldest);
  };
  /** 記録 `position` までの区間。`at` は、直近の区間を読む位置 */
  const sectionsTo = (position: number, at: number): readonly Section[] => {
    const { near, far } = recent.at(at);
    return [...far, ...near].filter((section) => section.position <= position);
  };
  const tell = (position: number, at: number): Story => {
    const record = player.recordAt(position);
    const { halt } = player;
    if (kept?.record !== record || kept.halt !== halt) {
      const before = position > player.oldest ? player.recordAt(position - 1).state.controls : null;
      kept = { record, halt, story: explain(player.engine, { record, before, sections: sectionsTo(position, at), halt }) };
    }
    return kept.story;
  };

  return {
    get story() {
      const { motion, record, shown } = player;
      if (motion === 'skip') return null;
      if (motion === 'run') return written?.story ?? tell(finished(), shown.position);
      return tell(record.position, record.position);
    },
    advance(seconds) {
      if (player.motion !== 'run') {
        written = null;
        seen = null;
        return;
      }
      const { engine, shown } = player;
      const position = finished();
      const before = seen ?? position;
      seen = position;
      age += seconds;
      const write = (story: Story, key: string): void => {
        written = { story, key };
        age = 0;
      };
      const sections = sectionsTo(position, shown.position);
      // 逆転は、前の解説を出したばかりでも、すぐ書く
      const zero = sections.filter((section) => section.position > before && section.next.omega === 0).at(-1);
      if (zero !== undefined) {
        write(tell(zero.position, shown.position), `zero ${zero.position}`);
        return;
      }
      if (written !== null && age < KEEP_SECONDS) return;
      const story = explainRun(engine, sections);
      if (story === null) return;
      const key = JSON.stringify([story.headline, story.topics.at(-1)]);
      if (key !== written?.key) write(story, key);
    },
  };
}
