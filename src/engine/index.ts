// エンジンの公開 API（docs/architecture.md 3.7）。
//
// 純粋な TypeScript だけを置く。React・DOM・ブラウザーの API・時計・乱数を使わない（要件 ENG-01・ENG-02）。
export type * from './definition/types';
export { FORMAT, parseEngine, type ParseResult, VERSION } from './definition/parse';
export type { Engine } from './definition/compile';
export { type ChamberState, initialState, type State, withControls } from './state';
export { advance, type Advance, type Balance, type EngineEvent, type EventKind, type FailureReason, type Residual } from './section';
export { inspect, type Reading, type Stroke } from './inspect';
export { type Cause, createSession, DEFAULT_HISTORY_LIMIT, type Halt, type HistoryRecord, type Session } from './session';
