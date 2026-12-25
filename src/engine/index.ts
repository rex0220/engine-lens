// エンジンの公開 API（docs/architecture.md 3.7・5.3）。
//
// 純粋な TypeScript だけを置く。React・DOM・ブラウザーの API・時計・乱数を使わない（要件 ENG-01・ENG-02）。
export type * from './definition/types';
export { FORMAT, parseEngine, type ParseResult, RANGES, type Span, VERSION } from './definition/parse';
export type { Engine } from './definition/compile';
export { AMBIENT, valveAreaAt } from './gas';
export { type ChamberState, initialState, type State, withControls } from './state';
export { advance, type Advance, type Balance, type EngineEvent, type EventKind, type FailureReason, type Point, type Residual, sparkAngle } from './section';
export { inspect, type Reading, type Stroke, strokeAt } from './inspect';
export { trace, type Trace } from './trace';
export { CYCLE } from './units';
export { shake, type Shake, shakeOrders, type ShakeOrders } from './vibration';
export { restoreState } from './restore';
export { type Cause, createSession, DEFAULT_HISTORY_LIMIT, type Halt, type HistoryRecord, type Opening, type Session, type SessionOptions } from './session';
