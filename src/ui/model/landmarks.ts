import { type Engine, type EventKind, isDiesel, isHydrogen, type Session } from '../../engine';
import { canAutoignite } from '../../explain';

/** 「できごとの直前へ」で選ぶできごと（UI-06・STP-13・STP-14・STP-15）。`knock` は、火花より前の自然着火も探す（2bB-09）。`backfire` は、ガスが戻らなかった吸気中の着火も探す */
export type Landmark = Extract<EventKind, 'stopped' | 'reversed' | 'spark' | 'knock' | 'ignition' | 'collision'> | 'backfire';
/** その実験で選べるもの（7.5・8.5・9.5） */
export function landmarksOf(engine: Engine): readonly Landmark[] {
  if (isDiesel(engine)) return ['stopped', 'reversed', 'ignition'];
  if (isHydrogen(engine)) return ['stopped', 'reversed', 'spark', 'backfire'];
  if (engine.valveTrain !== null) return ['stopped', 'reversed', 'spark', 'collision'];
  return ['stopped', 'reversed', 'spark', ...(canAutoignite(engine) ? (['knock'] as const) : [])];
}
/** エンジン全体のできごと。ほかは、気筒ごと */
type Whole = Extract<Landmark, 'stopped' | 'reversed' | 'collision'>;
const isWhole = (kind: EventKind | Landmark): kind is Whole => kind === 'stopped' || kind === 'reversed' || kind === 'collision';

/** できごとのあった記録の番号の控え。履歴は 10 万件になりうるので、描くたびに全部は調べない。 */
export interface Landmarks {
  /** いまの位置から過去へ向かって、いちばん近いもの。止まった・逆転・衝突のほかは、気筒 `cylinder`（0 から数える）のもの（STP-11）。直前の記録が残っていなければ null */
  nearest(kind: Landmark, cylinder: number): number | null;
  /** 残っている記録のうち、初めて速さが 0 になったもの。当たるのと同時に 0 になったもの（9.3）も入れる。無ければ null */
  firstZero(): number | null;
  /** いまの位置より後の控えを捨てる。後の記録が捨てられる前と、履歴を初めに戻した後に呼ぶ */
  forgetLater(): void;
}

export function createLandmarks(session: Session): Landmarks {
  /** 逆転・停止・衝突は、エンジン全体のもの。点火と自然着火は、気筒ごと。`fires` は、ノッキングと自然着火と、水素の吸気中の着火を合わせたもの */
  let wholes: Readonly<Record<Whole, number[]>> = { stopped: [], reversed: [], collision: [] };
  /** 速さが 0 になった記録 */
  let zeros: number[] = [];
  let sparks: readonly number[][] = session.engine.chambers.map(() => []);
  let fires: readonly number[][] = session.engine.chambers.map(() => []);
  /** ここまでの記録を調べた */
  let seen = session.oldest;

  const trim = (isKept: (position: number) => boolean): void => {
    wholes = { stopped: wholes.stopped.filter(isKept), reversed: wholes.reversed.filter(isKept), collision: wholes.collision.filter(isKept) };
    zeros = zeros.filter(isKept);
    [sparks, fires] = [sparks, fires].map((each) => each.map((positions) => positions.filter(isKept))) as [number[][], number[][]];
  };
  const catchUp = (): void => {
    const { oldest, latest } = session;
    if (seen === latest) return;
    // いちばん古い記録は、直前の記録が無いので数えない
    for (let position = Math.max(seen, oldest) + 1; position <= latest; position += 1) {
      const { events, state } = session.record(position);
      if (state.omega === 0 && events.some(({ kind }) => isWhole(kind))) zeros.push(position);
      for (const { kind, cylinder } of events) {
        if (isWhole(kind)) wholes[kind].push(position);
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
      const positions = isWhole(kind) ? wholes[kind] : ((kind === 'spark' ? sparks : fires)[cylinder] ?? []);
      return positions.filter((each) => each <= position).at(-1) ?? null;
    },
    firstZero() {
      catchUp();
      return zeros[0] ?? null;
    },
    forgetLater() {
      const { position } = session.current;
      seen = Math.min(seen, position);
      trim((each) => each <= position);
    },
  };
}
