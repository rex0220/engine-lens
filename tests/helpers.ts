import { readFileSync } from 'node:fs';
import { type Engine, type Halt, initialState, parseEngine, type Session, type State } from '../src/engine';
import type { Moment, RateOf } from '../src/engine/motion';
import { rungeKutta } from '../src/engine/motion';
import { advance, type Balance, type EngineEvent, type StepLimits } from '../src/engine/section';
import { freezeState } from '../src/engine/state';

// oxlint-disable-next-line typescript/no-explicit-any -- テストで、JSON をわざと壊すため
export type Json = any;

export const SAMPLES = ['idle', 'light-flywheel', 'kick-start', 'early-spark'] as const;
/** 見本の定義 JSON を読む。呼ぶたびに新しい値なので、書き換えてよい。 */
export const sample = (name: (typeof SAMPLES)[number]): Json =>
  JSON.parse(readFileSync(new URL(`../src/samples/${name}.json`, import.meta.url), 'utf8'));

/** 見本を書き換えた JSON。 */
export const changed = (name: (typeof SAMPLES)[number], change: (json: Json) => void): Json => {
  const json = sample(name);
  change(json);
  return json;
};

export function engineOf(json: Json): Engine {
  const result = parseEngine(json);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.engine;
}

/** 検査で見つかったことを「種類 場所」にして返す。通れば空。 */
export function problems(json: unknown): string[] {
  const result = parseEngine(json);
  if (result.ok) return [];
  for (const { message } of result.diagnostics) if (message === '') throw new Error('理由がありません（DEF-03）');
  return result.diagnostics.map(({ kind, where }) => `${kind} ${where}`);
}

/** 進んだ結果だけを返す。進めなければ例外。 */
export function move(engine: Engine, state: State, limits?: StepLimits) {
  const result = advance(engine, state, limits);
  if (result.type !== 'moved') throw new Error(`進めません: ${JSON.stringify(result)}`);
  return result;
}

/** 収支の 2 つの残りが、PHY-07 の限りに収まるか。 */
export const isBalanced = ({ mechanical, chamber }: Balance): boolean =>
  [mechanical, chamber].every(({ error, scale }) => Math.abs(error) <= Math.max(1e-6 * scale, 1e-18));

export const totalAngle = ({ cycle, angle }: State): number => cycle * 720 + angle;
export const rpmOf = ({ omega }: State): number => (omega * 30) / Math.PI;

/** 1 つの試験で進める区間の上限。壊れた計算で、テストが終わらなくなるのを防ぐ */
export const ENOUGH = 20_000;

/** 条件を満たすか、進めなくなるまで進める。通った状態とできごと（角度は通算）を返す。 */
export function run(engine: Engine, from: State, until: (state: State) => boolean, limits?: StepLimits) {
  let state = from;
  const events: { kind: EngineEvent['kind']; angle: number }[] = [];
  let halt: string | null = null;
  for (let count = 0; !until(state); count += 1) {
    if (count > ENOUGH) throw new Error(`${ENOUGH} 区間進めても終わらない`);
    const result = advance(engine, state, limits);
    if (result.type !== 'moved') {
      halt = result.type === 'stopped' ? 'stopped' : result.reason;
      break;
    }
    const near = totalAngle(state);
    for (const { kind, angle } of result.events) events.push({ kind, angle: angle + 720 * Math.round((near - angle) / 720) });
    state = result.next;
  }
  return { state, events, halt };
}
/** 進めなくなるまで `step()` を繰り返し、その理由を返す。 */
export function untilHalt(session: Session): Halt {
  for (let count = 0; count < ENOUGH; count += 1) {
    const halt = session.step();
    if (halt !== null) return halt;
  }
  throw new Error(`${ENOUGH} 区間進めても終わらない`);
}
/** 速さが 0 になるまで進めた状態。 */
export const untilZero = (engine: Engine, from = initialState(engine)): State => run(engine, from, ({ omega }) => omega === 0).state;

/** 状態の一部を書き換える。 */
export const withState = (state: State, changes: Partial<Omit<State, 'chambers'>>, chamber: Partial<State['chambers'][0]> = {}): State =>
  freezeState({ ...state, ...changes, chambers: [{ ...state.chambers[0], ...chamber }] });

export const ZERO: Moment = {
  angle: 0, omega: 0, mass: 0, energy: 0, fuel: 0, gasWork: 0, resistanceWork: 0, burnHeat: 0, wallHeat: 0, enthalpy: 0,
};
/** 同じ長さの刻みで、時間 `duration` だけ積分する。 */
export function integrate(rate: RateOf, from: Moment, duration: number, steps: number): Moment {
  const h = duration / steps;
  let now = from;
  for (let i = 0; i < steps; i += 1) now = rungeKutta((moment, after) => rate(moment, i * h + after), now, h).next;
  return now;
}

/** 値の中まで凍結してあるか。関数は中を見ない。 */
export const isDeepFrozen = (value: unknown): boolean =>
  typeof value !== 'object' || value === null || (Object.isFrozen(value) && Object.values(value).every(isDeepFrozen));

/** 決まった順のでたらめな数（0 以上 1 未満）。 */
export function randomNumbers(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
