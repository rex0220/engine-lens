import { type Engine, type EventKind, isDiesel, isHydrogen, type Session } from '../../engine';
import { canAutoignite } from '../../explain';

/** 「できごとの直前へ」で選ぶできごと（UI-06・STP-13・STP-14）。`knock` は、火花より前の自然着火も探す（2bB-09）。`backfire` は、ガスが戻らなかった吸気中の着火も探す */
export type Landmark = Extract<EventKind, 'stopped' | 'reversed' | 'spark' | 'knock' | 'ignition'> | 'backfire';
/** その実験で選べるもの（7.5・8.5） */
export function landmarksOf(engine: Engine): readonly Landmark[] {
  if (isDiesel(engine)) return ['stopped', 'reversed', 'ignition'];
  if (isHydrogen(engine)) return ['stopped', 'reversed', 'spark', 'backfire'];
  return ['stopped', 'reversed', 'spark', ...(canAutoignite(engine) ? (['knock'] as const) : [])];
}
type Zero = 'stopped' | 'reversed';

/** できごとのあった記録の番号の控え。履歴は 10 万件になりうるので、描くたびに全部は調べない。 */
export interface Landmarks {
  /** いまの位置から過去へ向かって、いちばん近いもの。止まったと逆転のほかは、気筒 `cylinder`（0 から数える）のもの（STP-11）。直前の記録が残っていなければ null */
  nearest(kind: Landmark, cylinder: number): number | null;
  /** 残っている記録のうち、いちばん古いもの。無ければ null */
  first(kind: Zero): number | null;
  /** いまの位置より後の控えを捨てる。後の記録が捨てられる前と、履歴を初めに戻した後に呼ぶ */
  forgetLater(): void;
}

export function createLandmarks(session: Session): Landmarks {
  /** 逆転と停止は、エンジン全体のもの。点火と自然着火は、気筒ごと。`fires` は、ノッキングと自然着火と、水素の吸気中の着火を合わせたもの */
  let zeros: Readonly<Record<Zero, number[]>> = { stopped: [], reversed: [] };
  let sparks: readonly number[][] = session.engine.chambers.map(() => []);
  let fires: readonly number[][] = session.engine.chambers.map(() => []);
  /** ここまでの記録を調べた */
  let seen = session.oldest;

  const trim = (isKept: (position: number) => boolean): void => {
    zeros = { stopped: zeros.stopped.filter(isKept), reversed: zeros.reversed.filter(isKept) };
    [sparks, fires] = [sparks, fires].map((each) => each.map((positions) => positions.filter(isKept))) as [number[][], number[][]];
  };
  const catchUp = (): void => {
    const { oldest, latest } = session;
    if (seen === latest) return;
    // いちばん古い記録は、直前の記録が無いので数えない
    for (let position = Math.max(seen, oldest) + 1; position <= latest; position += 1) {
      for (const { kind, cylinder } of session.record(position).events) {
        if (kind === 'stopped' || kind === 'reversed') zeros[kind].push(position);
        else if (cylinder === null) continue;
        else if (kind === 'spark') sparks[cylinder]?.push(position);
        else if (kind === 'knock' || kind === 'ignition' || kind === 'intake-ignition') fires[cylinder]?.push(position);
      }
    }
    seen = latest;
    trim((position) => position > oldest);
  };

  return {
    nearest(kind, cylinder) {
      catchUp();
      const { position } = session.current;
      const positions = kind === 'stopped' || kind === 'reversed' ? zeros[kind] : ((kind === 'spark' ? sparks : fires)[cylinder] ?? []);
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
