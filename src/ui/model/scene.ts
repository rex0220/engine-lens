import { type Engine, initialState, isHydrogen, sparkAngle } from '../../engine';
import type { PartKey } from '../../share/fields';
import { type Shown } from './reel';

// 「作る」の図に見せる、止まった瞬間（docs/architecture.md 11.5）。角度は、選んだ部品が見やすいところに決める。

/** 弁か口が開いている間の、真ん中 */
const middle = ({ open, close }: { readonly open: number; readonly close: number }): number => (open + close) / 2;
/** 弁とピストンの、すき間のいちばん狭い角度。当たるなら、当たる角度 */
function nearest({ valveTrain }: Engine): number | null {
  if (valveTrain === null) return null;
  const [contact] = valveTrain.contacts;
  if (contact !== undefined) return contact.from.angle;
  const [first, ...rest] = Object.values(valveTrain.valleys).flat();
  return first === undefined ? null : rest.reduce((least, each) => (each.clearance < least.clearance ? each : least), first).angle;
}
/** 1 番の気筒か、A 室の角度 */
function angleFor(engine: Engine, part: PartKey): number {
  const { chambers: [{ intake, exhaust }], period, definition: { start } } = engine;
  /** 1 行程の 3 分の 1 進んだところ。気筒なら 60°、ロータリーなら 90° */
  const usual = period / 12;
  if (part === 'intake') return middle(intake);
  if (part === 'exhaust') return middle(exhaust);
  if (part === 'start') return sparkAngle(start, period);
  if (part !== 'extra') return usual;
  // 熱い所は、排気弁に付いている
  return isHydrogen(engine) ? middle(exhaust) : (nearest(engine) ?? usual);
}
/** 1 サイクルの中の角度に直す */
export const sceneAngle = (engine: Engine, part: PartKey): number => ((angleFor(engine, part) % engine.period) + engine.period) % engine.period;

/** 記録ではないので、できごとは無く、番号も使わない */
export const sceneOf = (engine: Engine, part: PartKey): Shown => ({ position: 0, state: { ...initialState(engine), angle: sceneAngle(engine, part) }, elapsed: null, events: [] });
