import { type ChamberState, type ControlKey, controlOf, type Controls, CYCLE, type Engine, type EngineEvent, type EventKind, type Halt, type HistoryRecord, inspect, isDiesel, isHydrogen, isIgnitionOn, sparkAngle, type State, strokeAt, strokeBetween, type Surge } from '../engine';
import { angleIn, gasWorkOf, othersWorkOf } from './cylinder';
import { canAutoignite, delayOf, eventOf, phaseOf, unlitIn } from './ignition';
import { accountsOf, cycleOf, endsOf, isWhole, type Passed, type StrokeAccount } from './strokes';
import type { Change, Headline, JustLit, Milestone, Passing, Relation, Remaining, Seat, Story, Topic, Works } from './topics';
import { wayOf } from './way';

// 解説に書く話題と数値を選ぶ（docs/architecture.md 5.9・6.6）。`cylinder` は、見ている気筒の番号（0 から数える）。

/** 解説に使う 1 区間。`highestPressure` から後は、見ている気筒のもの。 */
export interface Passage extends Passed {
  readonly events: readonly EngineEvent[];
  /** 区間の最高圧力 */
  readonly highestPressure: number;
  /** この区間に、点火から燃え終わりまでの間が入っていたか。`duration` は燃える時間（秒）。`isReal` は、燃える燃料があるか */
  readonly burn: { readonly duration: number; readonly isReal: boolean } | null;
  /** 混合気に自然に火が付いて、一気に燃えたときの圧力。起きていなければ null */
  readonly surge: Surge | null;
  /** 軽油を噴いた瞬間の、空気の温度（K）。噴いていなければ null */
  readonly air: number | null;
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

const PASSINGS: ReadonlySet<Remaining['kind']> = new Set<Passing>(['top-dead-center', 'bottom-dead-center', 'intake-open', 'intake-close', 'exhaust-open', 'exhaust-close']);
const isPassing = (event: Remaining): event is Remaining & { readonly kind: Passing } => PASSINGS.has(event.kind);
const isCenter = ({ kind }: Remaining): boolean => kind === 'top-dead-center' || kind === 'bottom-dead-center';

const seatOf = ({ chambers: { length: count } }: Engine, cylinder: number): Seat | null => (count === 1 ? null : { number: cylinder + 1, count });

/**
 * 見ている気筒の角度で書いた、できごと。ほかの気筒のものは入れない。
 * 速さが 0 になるのは、いつも区間の終わりで、どの気筒のものでもない。正転で着く 0° は、見出しと同じく 720° と書く。
 */
function ownEvents(engine: Engine, section: Passage, cylinder: number): readonly EngineEvent[] {
  const [, end] = endsOf(engine, section, cylinder);
  return section.events
    .filter((event) => event.cylinder === null || event.cylinder === cylinder)
    .map((event) => (event.cylinder === null || event.angle === 0 ? { ...event, angle: end } : event));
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

/**
 * 速さが 0 になったところが、点火の前か後か。`missed` は、点火しないまま、いまの点火の角度を過ぎている。
 * 軽油では、噴射の前か後か、着火の前か後か（7.6）。`injection-none` は、噴く量が 0。`unlit` は、付かずに終わった。
 * `lit` は、ガソリンでも、自然に火が付いた後なら使う。
 */
export type Ignition = 'off' | 'before' | 'missed' | 'after' | 'injection-off' | 'injection-none' | 'injection-before' | 'injection-missed' | 'waiting' | 'unlit' | 'lit';
/** 点火の前か後か（5.9）。止まったわけに関わる、正転の圧縮だけ。ほかの行程では null */
export function ignitionOf(engine: Engine, section: Pick<Passage, 'from' | 'next'>, cylinder: number): Ignition | null {
  const { controls, chambers } = section.next;
  const content = chambers[cylinder] as ChamberState;
  const [start, end] = endsOf(engine, section, cylinder);
  if (end < start || strokeBetween(start, end) !== 'compression') return null;
  // 進角を途中で大きくすると、点火の角度を通り過ぎていることがある。ちょうどその角度から出る区間も、点火しない（1C-06）
  const isPast = end >= sparkAngle(controls);
  if (content.fired) return phaseOf(content) ?? (isDiesel(engine) ? 'unlit' : 'after');
  if ('injection' in controls) {
    if (!controls.injection) return 'injection-off';
    if (controls.amount === 0) return 'injection-none';
    return isPast ? 'injection-missed' : 'injection-before';
  }
  if (!controls.spark) return 'off';
  return isPast ? 'missed' : 'before';
}
/** 点火の角度が来るはずだったのに、その前に火が付いたか */
const isBeforeSpark = ({ controls }: State, angle: number): boolean => isIgnitionOn(controls) && angle < sparkAngle(controls);
/** この区間で火が付いたなら、そのこと（2bD-02） */
function litIn(engine: Engine, { next, burn, events }: Passage, cylinder: number): JustLit | null {
  const knock = eventOf(events, 'knock', cylinder);
  if (knock !== null) return { kind: 'knock', angle: knock.angle, left: knock.left };
  const lit = eventOf(events, 'ignition', cylinder);
  if (lit === null) return null;
  const delay = delayOf(engine, next, lit, cylinder);
  if (lit.waited === null || delay === null) return { kind: 'early', isBeforeSpark: isBeforeSpark(next, lit.angle) };
  return { kind: 'lit', injected: lit.waited.angle, delay, hasFuel: burn?.isReal === true };
}
function ignitionTopics(engine: Engine, account: StrokeAccount, sections: readonly Passage[], cylinder: number): readonly Topic[] {
  const { next } = sections.at(-1) as Passage;
  const phase = ignitionOf(engine, sections.at(-1) as Passage, cylinder);
  if (phase === null) return [];
  if (phase === 'missed' || phase === 'injection-missed') return [{ kind: 'ignition', phase, angle: sparkAngle(next.controls) }];
  if (phase === 'waiting') return [{ kind: 'ignition', phase, angle: (next.chambers[cylinder] as ChamberState).autoignition?.injected?.angle as number }];
  if (phase !== 'after' && phase !== 'lit') return [{ kind: 'ignition', phase }];
  const parts = sections.slice(-account.count);
  const events = parts.flatMap((part) => part.events);
  // ノッキングした後でも、点火していれば、点火の角度を書く
  const spark = eventOf(events, 'spark', cylinder);
  const lately = litIn(engine, sections.at(-1) as Passage, cylinder);
  return [{
    kind: 'ignition',
    // 共有 URL を開いた直後は、点火した区間が無い。それでも、ノッキングしたなら、点火している
    phase: spark === null && lately?.kind !== 'knock' ? phase : 'after',
    angle: (spark ?? eventOf(events, 'ignition', cylinder))?.angle ?? null,
    // 正転の圧縮では、点火の前より後のほうが高い。行程の全体から選んでも、点火してからの最高圧力になる
    highest: Math.max(...parts.map(({ highestPressure }) => highestPressure)),
    lately,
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

/** 点火・噴射・着火・ノッキングと、燃え終わり（5.9 の 4、7.6）。`events` には、燃える燃料が無いときの燃え終わりは入っていない。 */
function burnTopics(engine: Engine, { from, next, burn, surge, air }: Passage, events: readonly EngineEvent[], cylinder: number): readonly Topic[] {
  const hasFuel = burn?.isReal === true;
  const fast = events.some(({ kind }) => kind === 'knock' || kind === 'ignition');
  return events.flatMap((event): readonly Topic[] => {
    const { kind, angle } = event;
    switch (kind) {
      case 'spark':
        return [{ kind, angle, duration: hasFuel ? burn.duration : null, mayKnock: canAutoignite(engine) }];
      case 'knock':
        return [{ kind, angle, left: event.left, ...(surge as Surge), isOver: next.chambers[cylinder]?.burn === null }];
      case 'injection': {
        if (isHydrogen(engine)) return []; // 直噴の文は、まだ無い。できごとの行にだけ書く（8.10 の 3）
        const lit = eventOf(events, 'ignition', cylinder);
        const delay = lit && delayOf(engine, next, lit, cylinder);
        return [{ kind: 'injected', angle, mass: event.injected, air: air as number, lit: lit && delay && { angle: lit.angle, delay }, hasFuel: lit === null || hasFuel }];
      }
      case 'ignition': {
        if (event.waited === null) return [{ kind: 'early', angle, isBeforeSpark: isBeforeSpark(next, angle) }];
        // 同じ区間で噴いたなら、噴射の話題に書いてある
        if (eventOf(events, 'injection', cylinder) !== null) return [];
        const [start, end] = endsOf(engine, { from, next }, cylinder);
        return [{ kind: 'lit', angle, injected: event.waited.angle, delay: delayOf(engine, next, event, cylinder) as NonNullable<ReturnType<typeof delayOf>>, isBackward: end < start, hasFuel }];
      }
      case 'burn-end': {
        if (isDiesel(engine)) return burn === null ? [] : [{ kind: 'burnt', angle, duration: burn.duration, isDiesel: true }];
        // 一気に燃え切ったことは、ノッキングの話題に書く。前の区間から続いていれば、角度だけを書く（2bR-05）
        if (fast || burn === null) return [];
        // 吸気中に付いた火かもしれないので、「点火から」とは書かない（8.10 の 3）
        if (isHydrogen(engine)) return [{ kind: 'burnt', angle, duration: null, isDiesel: false }];
        const isRapid = phaseOf(from.chambers[cylinder] as ChamberState) === 'lit';
        return [{ kind: 'burnt', angle, duration: isRapid ? null : burn.duration, isDiesel: false }];
      }
      default:
        return [];
    }
  });
}

/** 進んだ 1 区間の解説。 */
function tellSection(engine: Engine, sections: readonly Passage[], urgent: readonly Topic[], cylinder: number): Story {
  const section = sections.at(-1) as Passage;
  const { next } = section;
  const [start, end] = endsOf(engine, section, cylinder);
  const all = ownEvents(engine, section, cylinder);
  // 燃える燃料が無ければ、燃え終わりも無い
  const own = section.burn?.isReal === false ? all.filter(({ kind }) => kind !== 'burn-end') : all;
  const events: readonly Remaining[] = own.map(({ kind, angle }) => ({ kind: kind === 'injection' && isHydrogen(engine) ? 'hydrogen-injection' : kind, angle, cylinder: null }));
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
    isWaiting: phaseOf(next.chambers[cylinder] as ChamberState) === 'waiting',
    ending,
  };
  const over = unlitIn(engine, section, cylinder);
  const unlit: readonly Topic[] = over === null ? [] : [{ kind: 'unlit', unlit: over }];

  const choose = (): readonly Topic[] => {
    if (ending !== null) return [...accountTopics(account), ...unlit, ...ignitionTopics(engine, account, sections, cylinder), ...worstTopics(accounts)];
    const usual = [pressureTopic(engine, section, cylinder), energyTopic(engine, section, cylinder)];
    const burning = burnTopics(engine, section, own, cylinder);
    if (burning.length > 0) return [...unlit, ...burning, ...usual];
    const passings = events.filter(isPassing);
    const passed = passings.find(isCenter) ?? passings[0];
    if (passed !== undefined) return [...unlit, { kind: 'passed', event: passed.kind, angle: passed.angle }, ...accountTopics(account), ...usual];
    return [usual[0] as Topic, torqueTopic(engine, next), usual[1] as Topic];
  };
  const topics = [...urgent, ...choose()].slice(0, TOPICS);
  return { seat: seatOf(engine, cylinder), headline, topics, events: [...events.filter((event) => !isTold(event, topics)), ...othersSparks(section, cylinder)] };
}

/** 速さが 0 になったのと同じ区間で火が付いたときに、足した文に書いてあるできごと */
const TOLD = { knock: ['knock'], early: ['ignition'], lit: ['injection', 'ignition'] } as const satisfies Record<JustLit['kind'], readonly EventKind[]>;
/** 見出しか話題に、もう書いてあるか。 */
function isTold({ kind, angle }: Remaining, topics: readonly Topic[]): boolean {
  if (kind === 'reversed' || kind === 'stopped') return true;
  return topics.some((topic) => {
    switch (topic.kind) {
      case 'passed':
        return topic.event === kind;
      case 'spark':
      case 'knock':
        return topic.kind === kind;
      case 'burnt':
        return kind === 'burn-end';
      case 'injected':
        return kind === 'injection' || (kind === 'ignition' && topic.lit !== null);
      case 'early':
      case 'lit':
        return kind === 'ignition';
      case 'ignition':
        if ('lately' in topic && topic.lately !== null && TOLD[topic.lately.kind].some((told) => told === kind)) return true;
        return (topic.phase === 'after' && kind === 'spark' || topic.phase === 'lit' && kind === 'ignition' || topic.phase === 'waiting' && kind === 'injection') && topic.angle === angle;
      default:
        return false;
    }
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
  const about = (): readonly Topic[] => {
    if (seat !== null) return [{ kind: 'provisional' }];
    if (!canAutoignite(engine)) return [];
    return [{ kind: isDiesel(engine) ? 'governor' : 'knocking' }];
  };
  const guide: readonly Topic[] = kind === 'start' ? [...about(), { kind: 'guide' }] : [];
  return { seat, headline: { kind, angle }, topics: [...urgent, { kind: 'standing', rpm, energy: kineticEnergy } as const, ...guide].slice(0, TOPICS), events: [] };
}

/** 区間の中の、大きなできごと。古い順 */
function milestonesIn(engine: Engine, section: Passage, cylinder: number): readonly { readonly event: Milestone; readonly angle: number }[] {
  const unlit = unlitIn(engine, section, cylinder);
  return ownEvents(engine, section, cylinder).flatMap((event): readonly { readonly event: Milestone; readonly angle: number }[] => {
    const { kind, angle } = event;
    if (kind === 'ignition') return [{ event: event.waited === null ? 'early' : kind, angle }];
    if (kind === 'spark' || kind === 'injection' || kind === 'knock' || kind === 'reversed' || kind === 'stopped') return [{ event: kind, angle }];
    // 火を待つのが終わるのは、排気弁が開いたところか、逆転して圧縮の始まりに着いたところ
    return unlit !== null && (kind === 'exhaust-open' || kind === 'bottom-dead-center') ? [{ event: 'unlit', angle: unlit.injected }] : [];
  });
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
  const [latest] = [...sections].reverse().flatMap((section) => milestonesIn(engine, section, cylinder).slice(-1).map((event) => ({ ...event, cycle: cycleOf(section) })));
  const topics: Topic[] = finished === undefined ? [{ kind: 'first-stroke' }] : accountTopics(finished, true).slice(0, 1) as Topic[];
  if (latest !== undefined) topics.push({ kind: 'latest', ...latest });
  // サイクルの番号は、クランクで数える
  const cycle = next.cycle - (isBack && next.angle === 0 ? 1 : 0);
  return { seat: seatOf(engine, cylinder), headline: { kind: 'stroke', cycle, stroke: strokeAt(angle), isBackward: isBack }, topics, events: [] };
}
