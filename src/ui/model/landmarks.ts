import type { EventKind, Session } from '../../engine';

/** 「できごとの直前へ」で選ぶできごと（UI-06） */
export const LANDMARKS = ['stopped', 'reversed', 'spark'] as const satisfies readonly EventKind[];
export type Landmark = (typeof LANDMARKS)[number];

/** できごとのあった記録の番号の控え。履歴は 10 万件になりうるので、描くたびに全部は調べない。 */
export interface Landmarks {
  /** いまの位置から過去へ向かって、いちばん近いもの。点火は、気筒 `cylinder`（0 から数える）のもの（STP-11）。直前の記録が残っていなければ null */
  nearest(kind: Landmark, cylinder: number): number | null;
  /** 残っている記録のうち、いちばん古いもの。無ければ null */
  first(kind: Exclude<Landmark, 'spark'>): number | null;
  /** いまの位置より後の控えを捨てる。後の記録が捨てられる前と、履歴を初めに戻した後に呼ぶ */
  forgetLater(): void;
}

export function createLandmarks(session: Session): Landmarks {
  /** 逆転と停止は、エンジン全体のもの。点火は、気筒ごと */
  let zeros: Readonly<Record<Exclude<Landmark, 'spark'>, number[]>> = { stopped: [], reversed: [] };
  let sparks: readonly number[][] = session.engine.chambers.map(() => []);
  /** ここまでの記録を調べた */
  let seen = session.oldest;

  const trim = (isKept: (position: number) => boolean): void => {
    zeros = { stopped: zeros.stopped.filter(isKept), reversed: zeros.reversed.filter(isKept) };
    sparks = sparks.map((positions) => positions.filter(isKept));
  };
  const catchUp = (): void => {
    const { oldest, latest } = session;
    if (seen === latest) return;
    // いちばん古い記録は、直前の記録が無いので数えない
    for (let position = Math.max(seen, oldest) + 1; position <= latest; position += 1) {
      for (const { kind, cylinder } of session.record(position).events) {
        if (kind === 'stopped' || kind === 'reversed') zeros[kind].push(position);
        else if (kind === 'spark' && cylinder !== null) sparks[cylinder]?.push(position);
      }
    }
    seen = latest;
    trim((position) => position > oldest);
  };

  return {
    nearest(kind, cylinder) {
      catchUp();
      const { position } = session.current;
      const positions = kind === 'spark' ? (sparks[cylinder] ?? []) : zeros[kind];
      return positions.filter((each) => each <= position).at(-1) ?? null;
    },
    first(kind) {
      catchUp();
      return zeros[kind][0] ?? null;
    },
    forgetLater() {
      const { position } = session.current;
      seen = Math.min(seen, position);
      trim((each) => each <= position);
    },
  };
}
