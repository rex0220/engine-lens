import { type ChamberState, type ControlKey, controlOf, type Controls, CYCLE, type Engine, type EngineEvent, type EventKind, type Halt, type HistoryRecord, inspect, isDiesel, isIgnitionOn, sparkAngle, type State, strokeAt, strokeBetween } from '../engine';
import { angleIn, gasWorkOf, othersWorkOf } from './cylinder';
import { accountsOf, cycleOf, endsOf, isWhole, type Passed, type StrokeAccount } from './strokes';
import type { Change, Headline, Milestone, Passing, Relation, Remaining, Seat, Story, Topic, Works } from './topics';
import { wayOf } from './way';

// 解説に書く話題と数値を選ぶ（docs/architecture.md 5.9・6.6）。`cylinder` は、見ている気筒の番号（0 から数える）。

/** 解説に使う 1 区間。`highestPressure` と `burn` は、見ている気筒のもの。 */
export interface Passage extends Passed {
  readonly events: readonly EngineEvent[];
  /** 区間の最高圧力 */
  readonly highestPressure: number;
  /** この区間に、点火から燃え終わりまでの間が入っていたか。`duration` は燃える時間（秒）。`isReal` は、燃える燃料があるか */
  readonly burn: { readonly duration: number; readonly isReal: boolean } | null;
}

/** 解説する記録。 */
export interface Told {
  readonly record: HistoryRecord;
  /** 直前の記録の操作の値。残っていなければ null */
  readonly before: Controls | null;
  /** この記録までの、続いた区間。古い順 */
  readonly sections: readonly Passage[];
  /** 最後の操作で進めなかった理由 */
  readonly halt: Halt | null;
}

/** 本文に書く話題の数の上限 */
const TOPICS = 3;
/** 勢いを失った行程を比べる範囲 */
const COMPARED = 4;
/** ガスのトルクが、摩擦と負荷の何倍以上なら「大きく上回る」とするか */
const FAR = 5;
/** ほぼ 0 とみなすトルク（N·m）。画面では 0.0 になる */
const FAINT_TORQUE = 0.05;
/** 逆向きのとき、境目の角度を、進む側の行程に入れるためにずらす量（度） */
const A_LITTLE = 1e-9;

const MILESTONES: ReadonlySet<EventKind> = new Set<Milestone>(['spark', 'reversed', 'stopped']);
type Of<K extends EventKind> = Remaining & { readonly kind: K };
const isMilestone = (event: Remaining): event is Of<Milestone> => MILESTONES.has(event.kind);
/** 燃え始めと燃え終わり。噴射・自然着火・ノッキングの文は、まだ無い（7.10 の 3） */
const BURNS: ReadonlySet<EventKind> = new Set<EventKind>(['burn-end', 'injection', 'ignition', 'knock']);
const isPassing = (event: Remaining): event is Of<Passing> => !isMilestone(event) && !BURNS.has(event.kind);
const isCenter = ({ kind }: Remaining): boolean => kind === 'top-dead-center' || kind === 'bottom-dead-center';

const seatOf = ({ chambers: { length: count } }: Engine, cylinder: number): Seat | null => (count === 1 ? null : { number: cylinder + 1, count });

/**
 * 見ている気筒の角度で書いた、できごと。ほかの気筒のものは入れない。
 * 速さが 0 になるのは、いつも区間の終わりで、どの気筒のものでもない。正転で着く 0° は、見出しと同じく 720° と書く。
 */
function eventsIn(engine: Engine, section: Passage, cylinder: number): readonly Remaining[] {
  const [, end] = endsOf(engine, section, cylinder);
  return section.events
    .filter((event) => event.cylinder === null || event.cylinder === cylinder)
    .map(({ kind, angle, cylinder: owner }) => ({ kind, angle: owner === null || angle === 0 ? end : angle, cylinder: null }));
}
/** ほかの気筒の点火。弁などは、多すぎるので書かない。 */
const othersSparks = ({ events }: Passage, cylinder: number): readonly Remaining[] =>
  events.flatMap(({ kind, angle, cylinder: owner }) => (kind === 'spark' && owner !== null && owner !== cylinder ? [{ kind, angle, cylinder: owner + 1 }] : []));

const isStroke = ({ start, end }: Pick<StrokeAccount, 'start' | 'end'>): boolean => start !== end && end % 180 === 0;

/** 行程の収支と、初めの記録が欠けていれば、その断り。 */
function accountTopics(account: StrokeAccount, isPrevious = false): readonly Topic[] {
  if (!isWhole(account)) {
    const why = account.isFirst ? 'first' : account.count === 1 ? 'only' : 'lost';
    return [{ kind: 'account', account, extent: 'part', isPrevious }, { kind: 'partial', why }];
  }
  return [{ kind: 'account', account, extent: isStroke(account) || account.after === 0 ? 'whole' : 'so-far', isPrevious }];
}

/** 速さが 0 になったところが、点火の前か後か。`missed` は、点火しないまま、いまの点火の角度を過ぎている */
export type Ignition = 'off' | 'before' | 'missed' | 'after';
/** 点火の前か後か（5.9）。止まったわけに関わる、正転の圧縮だけ。ほかの行程では null */
export function ignitionOf(engine: Engine, section: Pick<Passage, 'from' | 'next'>, cylinder: number): Ignition | null {
  const { controls, chambers } = section.next;
  const { fired } = chambers[cylinder] as ChamberState;
  const [start, end] = endsOf(engine, section, cylinder);
  if (end < start || strokeBetween(start, end) !== 'compression') return null;
  if (fired) return 'after';
  if (!isIgnitionOn(controls)) return 'off';
  // 進角を途中で大きくすると、点火の角度を通り過ぎていることがある。ちょうどその角度から出る区間も、点火しない（1C-06）
  return end >= sparkAngle(controls) ? 'missed' : 'before';
}
function ignitionTopics(engine: Engine, account: StrokeAccount, sections: readonly Passage[], cylinder: number): readonly Topic[] {
  const section = sections.at(-1) as Passage;
  const phase = ignitionOf(engine, section, cylinder);
  if (phase === null) return [];
  if (phase === 'missed') return [{ kind: 'ignition', phase, angle: sparkAngle(section.next.controls) }];
  if (phase !== 'after') return [{ kind: 'ignition', phase }];
  const parts = sections.slice(-account.count);
  return [{
    kind: 'ignition',
    phase,
    angle: parts.flatMap(({ events }) => events).find((event) => event.kind === 'spark' && event.cylinder === cylinder)?.angle ?? null,
    // 正転の圧縮では、点火の前より後のほうが高い。行程の全体から選んでも、点火してからの最高圧力になる
    highest: Math.max(...parts.map(({ highestPressure }) => highestPressure)),
  }];
}

/** 直近の行程のうち、いちばん勢いを失ったもの。いまの行程なら、書かない。 */
function worstTopics(accounts: readonly StrokeAccount[]): readonly Topic[] {
  const compared = accounts.slice(-COMPARED).filter(isWhole);
  const lost = ({ before, after }: StrokeAccount): number => before - after;
  const [worst] = [...compared].sort((a, b) => lost(b) - lost(a));
  if (worst === undefined || worst === accounts.at(-1)) return [];
  return [{ kind: 'worst', account: worst, ago: accounts.length - 1 - accounts.indexOf(worst), among: compared.length }];
}

function pressureTopic(engine: Engine, section: Passage, cylinder: number): Topic {
  const [from, to] = [section.from, section.next].map((state) => inspect(engine, state, cylinder).pressure) as [number, number];
  return { kind: 'pressure', from, to, way: wayOf(engine, section, cylinder), isBurning: section.burn?.isReal === true };
}
/** 全気筒の合計のトルク。摩擦と負荷に比べるため。 */
function torqueTopic(engine: Engine, next: State): Topic {
  const { gas, resistance, net } = inspect(engine, next).torque;
  const [helping, needed] = [Math.sign(next.omega) * gas, Math.abs(resistance)];
  const relationOf = (): Relation => {
    if (Math.abs(gas) < FAINT_TORQUE) return 'none';
    if (helping < 0) return 'against';
    if (Math.abs(helping - needed) < FAINT_TORQUE) return 'even';
    if (helping < needed) return 'below';
    return helping >= FAR * needed ? 'far-above' : 'above';
  };
  return { kind: 'torque', isBackward: next.omega < 0, gas: Math.abs(gas), resistance: needed, net, relation: relationOf() };
}
/** 勢いはエンジン全体に 1 つなので、2 気筒以上では、見ている気筒とほかの気筒の仕事を分けて添える（2aB-01）。 */
function energyTopic(engine: Engine, section: Passage, cylinder: number): Topic {
  const { balance } = section;
  const [start, end] = endsOf(engine, section, cylinder);
  const [before, after] = [section.from, section.next].map((state) => inspect(engine, state).kineticEnergy) as [number, number];
  const others = othersWorkOf(balance, cylinder);
  const works: Works | null = others === null ? null : { own: gasWorkOf(balance, cylinder), others, resistance: balance.resistanceWork };
  return { kind: 'energy', degrees: Math.abs(end - start), change: after - before, after, works };
}

/** 点火と燃え終わり。`events` には、燃える燃料が無いときの燃え終わりは入っていない。 */
function burnTopics({ burn }: Passage, events: readonly Remaining[]): readonly Topic[] {
  if (burn === null) return [];
  const { duration, isReal } = burn;
  return events.flatMap(({ kind, angle }): readonly Topic[] => {
    if (kind === 'spark') return [{ kind, angle, duration: isReal ? duration : null }];
    return kind === 'burn-end' ? [{ kind: 'burnt', angle, duration }] : [];
  });
}

/** 進んだ 1 区間の解説。 */
function tellSection(engine: Engine, sections: readonly Passage[], urgent: readonly Topic[], cylinder: number): Story {
  const section = sections.at(-1) as Passage;
  const { next } = section;
  const [start, end] = endsOf(engine, section, cylinder);
  const all = eventsIn(engine, section, cylinder);
  // 燃える燃料が無ければ、燃え終わりも無い
  const events = section.burn?.isReal === false ? all.filter(({ kind }) => kind !== 'burn-end') : all;
  const accounts = accountsOf(engine, sections, cylinder);
  const account = accounts.at(-1) as StrokeAccount;
  const ending = next.omega === 0 ? (events.some(({ kind }) => kind === 'reversed') ? 'reversed' : 'stopped') : null;
  const headline: Headline = {
    kind: 'section',
    cycle: cycleOf(section),
    stroke: strokeBetween(start, end),
    start,
    end,
    isBackward: end < start,
    isBurning: inspect(engine, next, cylinder).burning,
    ending,
  };

  const choose = (): readonly Topic[] => {
    if (ending !== null) return [...accountTopics(account), ...ignitionTopics(engine, account, sections, cylinder), ...worstTopics(accounts)];
    const usual = [pressureTopic(engine, section, cylinder), energyTopic(engine, section, cylinder)];
    const burning = burnTopics(section, events);
    if (burning.length > 0) return [...burning, ...usual];
    const passings = events.filter(isPassing);
    const passed = passings.find(isCenter) ?? passings[0];
    if (passed !== undefined) return [{ kind: 'passed', event: passed.kind, angle: passed.angle }, ...accountTopics(account), ...usual];
    return [usual[0] as Topic, torqueTopic(engine, next), usual[1] as Topic];
  };
  const topics = [...urgent, ...choose()].slice(0, TOPICS);
  return { seat: seatOf(engine, cylinder), headline, topics, events: [...events.filter((event) => !isTold(event, topics)), ...othersSparks(section, cylinder)] };
}

/** 見出しか話題に、もう書いてあるか。 */
function isTold({ kind, angle }: Remaining, topics: readonly Topic[]): boolean {
  if (kind === 'reversed' || kind === 'stopped') return true;
  return topics.some((topic) => {
    if (topic.kind === 'passed') return topic.event === kind;
    if (kind === 'spark') return topic.kind === 'spark' || (topic.kind === 'ignition' && topic.phase === 'after' && topic.angle === angle);
    return kind === 'burn-end' && topic.kind === 'burnt';
  });
}

const changeOf = (key: ControlKey, before: Controls | null, { controls }: State): Change => ({ key, from: (before && controlOf(before, key)) ?? null, to: controlOf(controls, key) }) as Change;

/** 記録の解説。`sections` も、見ている気筒で読んだもの。 */
export function explain(engine: Engine, { record: { cause, state }, before, sections, halt }: Told, cylinder: number): Story {
  const { torque, rpm, kineticEnergy, stopped } = inspect(engine, state);
  const { cycle, controls } = state;
  const angle = angleIn(engine, state, cylinder);
  const seat = seatOf(engine, cylinder);
  const urgent: Topic[] = [];
  if (halt !== null && halt !== 'stopped') urgent.push({ kind: 'failed', reason: halt });
  else if (stopped) urgent.push({ kind: 'held', gas: Math.abs(torque.gas), limit: engine.friction + controls.load });

  if (cause.type === 'section' && sections.length > 0) return tellSection(engine, sections, urgent, cylinder);
  if (cause.type === 'control') {
    const changes = (Object.keys(cause.changes) as ControlKey[]).map((key) => changeOf(key, before, state));
    return { seat, headline: { kind: 'control', cycle, angle }, topics: [...urgent, { kind: 'changed', changes, isDiesel: isDiesel(engine) }], events: [] };
  }
  const kind = ({ initial: 'start', opened: 'opened', section: 'oldest' } as const)[cause.type];
  const provisional: readonly Topic[] = seat === null ? [] : [{ kind: 'provisional' }];
  const guide: readonly Topic[] = kind === 'start' ? [...provisional, { kind: 'guide' }] : [];
  return { seat, headline: { kind, angle }, topics: [...urgent, { kind: 'standing', rpm, energy: kineticEnergy } as const, ...guide].slice(0, TOPICS), events: [] };
}

/** `Run` の間の解説。`sections` は、図が見せ終えた区間。まだ無ければ null。 */
export function explainRun(engine: Engine, sections: readonly Passage[], cylinder: number): Story | null {
  const last = sections.at(-1);
  if (last === undefined) return null;
  const { next } = last;
  // 境目に着いたところでは、次に進む行程を書く。速さが 0 なら、ガスの押す向きへ回り出す
  const isBack = (next.omega === 0 ? inspect(engine, next).torque.gas : next.omega) < 0;
  const at = angleIn(engine, next, cylinder);
  const angle = isBack ? (at === 0 ? CYCLE : at) - A_LITTLE : at;

  const accounts = accountsOf(engine, sections, cylinder);
  const isOver = next.omega === 0 || at % 180 === 0;
  const finished = accounts.at(isOver ? -1 : -2);
  const [latest] = [...sections].reverse().flatMap((section) => eventsIn(engine, section, cylinder).filter(isMilestone).slice(-1).map((event) => ({ event: event.kind, angle: event.angle, cycle: cycleOf(section) })));
  const topics: Topic[] = finished === undefined ? [{ kind: 'first-stroke' }] : accountTopics(finished, true).slice(0, 1) as Topic[];
  if (latest !== undefined) topics.push({ kind: 'latest', ...latest });
  // サイクルの番号は、クランクで数える
  const cycle = next.cycle - (isBack && next.angle === 0 ? 1 : 0);
  return { seat: seatOf(engine, cylinder), headline: { kind: 'stroke', cycle, stroke: strokeAt(angle), isBackward: isBack }, topics, events: [] };
}
