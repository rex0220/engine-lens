import type { Engine, EngineEvent, State } from '../engine';
import { angleIn } from './cylinder';
import type { IgnitionMark } from './ignition';

// 水素の、吸気中の着火と、直噴と、バックファイアを、できごとから読む（docs/architecture.md 8.3・8.5、UI-18）。

/** これより少ししか戻らなかった区間は、「バックファイア」と呼ばない（kg）（AD-45） */
const LEAST_BACKFIRE = 1e-7;
/** 「バックファイア」と書く区間か。`returned` は、1 区間に、吸気中に付いた火のために吸気側へ戻ったガス（kg）。水素でなければ null */
export const isBackfire = (returned: number | null): returned is number => returned !== null && returned >= LEAST_BACKFIRE;

/** 図に見せている瞬間 */
interface Moment {
  readonly state: State;
  /** 見せている区間で起きたこと。角度は、気筒の角度 */
  readonly events: readonly EngineEvent[];
  /** 区間の初めからの時間（秒）。記録の角度で止まっていれば null */
  readonly elapsed: number | null;
}
/**
 * 見せている区間のできごとのうち、選んだ気筒に、もう起きたもの（2cB-07）。
 * 吸気中の着火は、1 区間に何度も起きるので、状態の印でなく、角度で決める。区間の中では、回る向きは変わらない。
 */
export function passedIn(engine: Engine, { state, events, elapsed }: Moment, cylinder: number): readonly EngineEvent[] {
  const own = events.filter((event) => event.cylinder === cylinder);
  if (elapsed === null) return own;
  // 速さが 0 なのは、区間の初めか終わりだけ
  if (state.omega === 0) return elapsed > 0 ? own : [];
  const angle = angleIn(engine, state, cylinder);
  return own.filter((event) => {
    const moved = (angle - event.angle) * Math.sign(state.omega);
    // 1 区間は 15° までなので、大きく離れていれば、0° をまたいでいる
    return moved >= 0 ? moved < 180 : moved < -180;
  });
}

/** 水素のできごとのうち、波形の上に印を付けるもの。 */
export const hydrogenMarksIn = (events: readonly EngineEvent[], cylinder: number): readonly IgnitionMark[] =>
  events.flatMap(({ kind, angle, cylinder: owner }): readonly IgnitionMark[] => {
    if (owner !== cylinder) return [];
    if (kind === 'intake-ignition') return [{ kind: 'intake', angle }];
    return kind === 'injection' ? [{ kind, angle }] : [];
  });
