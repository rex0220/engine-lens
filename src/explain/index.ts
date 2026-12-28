// 解説と「値」の欄に書く値（docs/architecture.md 5.9・6.6）。文は src/text/ が作る。
export { collisionMarksIn, collisionOf, hasEnded, isNarrow, narrowerOf, type ValveGap } from './belt';
export { angleIn, cylinderCycle } from './cylinder';
export { explain, explainRun, type Ignition, ignitionOf, type Passage, type Told } from './explain';
export { type Backfire, backfireIn, type Charge, chargeIn, hydrogenMarksIn, type HydrogenNews, isBackfire, LEAST_BACKFIRE, newsIn, passedIn, returnedIn } from './hydrogen';
export { canAutoignite, type Delay, delayOf, eventOf, happenedIn, type IgnitionMark, type IgnitionPhase, type Knocking, knockingIn, type Lag, lagIn, marksIn, phaseOf, type Unlit, unlitIn, type Wait, waitsIn } from './ignition';
export { accountsOf, cycleOf, endsOf, type Passed, type StrokeAccount } from './strokes';
export type { Change, Extent, Headline, JustLit, Milestone, Passing, Relation, Remaining, Seat, Story, Topic, Works } from './topics';
export { type ValveNews, valveNewsIn } from './valves';
export type { Cost, Gain, Way } from './way';
