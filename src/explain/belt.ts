import { type Collision, type Engine, inspect, type State, type ValveName } from '../engine';
import { angleIn } from './cylinder';
import type { IgnitionMark } from './ignition';

// 弁とピストンのすき間と衝突を、状態から読む（docs/architecture.md 9.2・9.5、UI-19）。

/** 弁がピストンに当たっているか。角度・行程・サイクルは、着く手前のもの（9.3）。当たっていないか、計算しない実験なら null */
export const collisionOf = (engine: Engine, state: State): Collision | null => (engine.valveTrain === null ? null : (inspect(engine, state).valves?.collision ?? null));

/** 進めるのを、いったん終えるところか。衝突では、速さは 0 でない（9.2） */
export const hasEnded = (engine: Engine, state: State): boolean => state.omega === 0 || collisionOf(engine, state) !== null;

/** 1 つの弁の、揚程とすき間（m） */
export interface ValveGap {
  readonly valve: ValveName;
  readonly lift: number;
  readonly clearance: number;
  readonly isHit: boolean;
}
/**
 * すき間の狭いほうの弁（9.5）。当たっていれば、当たった弁で、両方なら吸気弁。
 * 同じ狭さなら、気筒の角度が 360° 未満は吸気弁、360° 以上は排気弁。計算しない実験なら null
 */
export function narrowerOf(engine: Engine, state: State): ValveGap | null {
  const valves = engine.valveTrain === null ? null : inspect(engine, state).valves;
  if (valves === null) return null;
  const { intake, exhaust, collision } = valves;
  const isIntake = collision?.valves.includes('intake') ?? (intake.clearance === exhaust.clearance ? angleIn(engine, state, 0) < 360 : intake.clearance < exhaust.clearance);
  const valve = isIntake ? 'intake' : 'exhaust';
  return { valve, ...valves[valve], isHit: collision !== null };
}

/** すき間（m）が狭いか。図では幅の広い帯にし、解説にも書く（9.5・9.6） */
export const isNarrow = (clearance: number): boolean => clearance * 1000 < 3;

/** 波形の上に付ける、衝突の印。できごとでなく、いまの状態から決める。衝突した区間の記録が無くても、同じに描ける（9.5） */
export function collisionMarksIn(engine: Engine, state: State): readonly IgnitionMark[] {
  const collision = collisionOf(engine, state);
  return collision === null ? [] : [{ kind: 'collision', angle: collision.angle }];
}
