// エンジンの公開 API（docs/architecture.md 3.7・5.3・6.3・7.3・8.3・9.3・10.3・11.4）。
//
// 純粋な TypeScript だけを置く。React・DOM・ブラウザーの API・時計・乱数を使わない（要件 ENG-01・ENG-02）。
export type * from './definition/types';
export { checkDefinition, type Checked, FORMAT, parseEngine, type ParseResult, VERSION } from './definition/parse';
export { FUELS, type Limit, type LimitBase, limitsOf, MAX_CYLINDERS, MAX_LETTERS, MOST_SLIP, RANGES, STARTS, SUPPLIES } from './definition/limits';
export { type Fields, isFields, type Path, writePath } from './definition/path';
export { between, type Span } from './definition/ranges';
export { type Chamber, type Engine, isDiesel, isHydrogen, TOOTH } from './definition/compile';
export { crankAngle, cylinderAngle, mapCylinders, type PerCylinder } from './cylinders';
export { AMBIENT, valveAreaAt } from './gas';
export { type Autoignition, type ChamberState, type ControlChanges, type ControlKey, controlOf, type Hydrogen, type Injected, isIgnitionOn, type Lit, type State, withControls } from './state';
export { finish, initialState } from './start';
export { advance, type Advance, type Balance, type ChamberBalance, type EngineEvent, type EventKind, type FailureReason, type Point, type Residual, sparkAngle } from './section';
export { type Collision, inspect, type Reading, type Stroke, strokeAt, strokeBetween, type ValveReading } from './inspect';
export { type Surge, trace, type Trace } from './trace';
export { RADIANS_PER_SECOND_PER_RPM } from './units';
export { eccentricAt, flankAt, housingAt, middleOf, mouthOf, type PlanePoint, type Rotor, rotorCenterAt } from './rotary';
export { shake, type Shake, shakeOrders, type ShakeOrders, type Sway } from './vibration';
export { type Contact, type Narrowest, type ValveName, type ValveTrain } from './valves';
export { restoreState } from './restore';
export { type Cause, createSession, DEFAULT_HISTORY_LIMIT, type Halt, type HistoryRecord, type Opening, type Session, type SessionOptions } from './session';
