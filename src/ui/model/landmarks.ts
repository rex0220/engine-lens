import type { EventKind, Session } from '../../engine';

/** 「できごとの直前へ」で選ぶできごと（UI-06） */
export const LANDMARKS = ['stopped', 'reversed', 'spark'] as const satisfies readonly EventKind[];
export type Landmark = (typeof LANDMARKS)[number];
/** 控えておくもの。操作の記録も数える */
type Kept = Landmark | 'control';

/** できごとのあった記録の番号の控え。履歴は 10 万件になりうるので、描くたびに全部は調べない。 */
export interface Landmarks {
  /** いまの位置から過去へ向かって、いちばん近いもの。直前の記録が残っていなければ null */
  nearest(kind: Landmark): number | null;
  /** 残っている記録のうち、いちばん古いもの。無ければ null */
  first(kind: Kept): number | null;
  /** いまの位置より後の控えを捨てる。後の記録が捨てられる前と、履歴を初めに戻した後に呼ぶ */
  forgetLater(): void;
}

export function createLandmarks(session: Session): Landmarks {
  const found: Record<Kept, number[]> = { stopped: [], reversed: [], spark: [], control: [] };
  /** ここまでの記録を調べた */
  let seen = session.oldest;

  const trim = (isKept: (position: number) => boolean): void => {
    for (const kind of Object.keys(found) as Kept[]) found[kind] = found[kind].filter(isKept);
  };
  const catchUp = (): void => {
    const { oldest, latest } = session;
    if (seen === latest) return;
    // いちばん古い記録は、直前の記録が無いので数えない
    for (let position = Math.max(seen, oldest) + 1; position <= latest; position += 1) {
      const { cause, events } = session.record(position);
      if (cause.type === 'control') found.control.push(position);
      for (const kind of LANDMARKS) if (events.some((event) => event.kind === kind)) found[kind].push(position);
    }
    seen = latest;
    trim((position) => position > oldest);
  };

  return {
    nearest(kind) {
      catchUp();
      const { position } = session.current;
      return found[kind].filter((each) => each <= position).at(-1) ?? null;
    },
    first(kind) {
      catchUp();
      return found[kind][0] ?? null;
    },
    forgetLater() {
      const { position } = session.current;
      seen = Math.min(seen, position);
      trim((each) => each <= position);
    },
  };
}
