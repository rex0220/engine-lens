import { AMBIENT, type Chamber, type ChamberState, type ControlKey, controlOf, type Controls, type Engine, type EngineEvent, type EventKind, type Halt, type HistoryRecord, inspect, isDiesel, isHydrogen, isIgnitionOn, sparkAngle, type State, strokeAt, strokeBetween, type Surge, valveAreaAt } from '../engine';
import { collisionOf, hasEnded } from './belt';
import { angleIn, gasWorkOf, nextRoomOf, othersWorkOf } from './cylinder';
import { type HydrogenNews, isBackfire } from './hydrogen';
import { canAutoignite, delayOf, eventOf, phaseOf, unlitIn } from './ignition';
import { accountsOf, cycleOf, endsOf, isWhole, type Passed, type StrokeAccount } from './strokes';
import type { Change, Headline, JustLit, Milestone, Passing, Relation, Remaining, Seat, Story, Topic, Works } from './topics';
import { beltTopic, hitTopic, type ValveNews, valveTopics } from './valves';
import { wayOf } from './way';

// 解説に書く話題と数値を選ぶ（docs/architecture.md 5.9・6.6・7.6・8.6・9.6・10.6）。`cylinder` は、見ている気筒の番号（0 から数える）。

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
  /** 水素のこと。水素でなければ null */
  readonly hydrogen: HydrogenNews | null;
  /** 弁とピストンのこと。計算しない実験なら null */
  readonly valves: ValveNews | null;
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

/** 本文に書く話題の数の上限。弁がピストンに当たっていて進めないわけは、数えない */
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
 * 速さが 0 になるのは、いつも区間の終わりで、どの気筒のものでもない。正転で着く 0° は、見出しと同じく、サイクルの終わりの角度（ピストンなら 720°）で書く。
 */
function ownEvents(engine: Engine, section: Passage, cylinder: number): readonly EngineEvent[] {
  const [, end] = endsOf(engine, section, cylinder);
  return section.events
    .filter((event) => event.cylinder === null || event.cylinder === cylinder)
    .map((event) => (event.cylinder === null || event.angle === 0 ? { ...event, angle: end } : event));
}
/** `fired` の次に点火する部屋の番号（1 から数える）。見ている部屋でなく、いま点火した部屋から決める。逆転したら、次は分からないので null（3aB-10） */
function nextSparkOf(engine: Engine, { next }: Passage, fired: number): number | null {
  const room = nextRoomOf(engine, fired);
  return room === null || next.omega <= 0 ? null : room + 1;
}
/** ほかの気筒の点火。弁などは、多すぎるので書かない。 */
const othersSparks = (engine: Engine, section: Passage, cylinder: number): readonly Remaining[] =>
  section.events.flatMap(({ kind, angle, cylinder: owner }) => (kind === 'spark' && owner !== null && owner !== cylinder ? [{ kind, angle, cylinder: owner + 1, nextRoom: nextSparkOf(engine, section, owner) }] : []));

const isStroke = ({ start, end }: Pick<StrokeAccount, 'start' | 'end'>, { period }: Engine): boolean => start !== end && end % (period / 4) === 0;

/** 行程の収支と、初めの記録が欠けていれば、その断り。 */
function accountTopics(engine: Engine, account: StrokeAccount, isPrevious = false): readonly Topic[] {
  if (!isWhole(account, engine)) {
    const why = account.isFirst ? 'first' : account.count === 1 ? 'only' : 'lost';
    return [{ kind: 'account', account, extent: 'part', isPrevious }, { kind: 'partial', why }];
  }
  return [{ kind: 'account', account, extent: isStroke(account, engine) || account.after === 0 ? 'whole' : 'so-far', isPrevious }];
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
  if (end < start || strokeBetween(start, end, engine.period) !== 'compression') return null;
  // 進角を途中で大きくすると、点火の角度を通り過ぎていることがある。ちょうどその角度から出る区間も、点火しない（1C-06）
  const isPast = end >= sparkAngle(controls, engine.period);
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
const isBeforeSpark = ({ period }: Engine, { controls }: State, angle: number): boolean => isIgnitionOn(controls) && angle < sparkAngle(controls, period);
/** この区間で火が付いたなら、そのこと（2bD-02） */
function litIn(engine: Engine, { next, burn, events }: Passage, cylinder: number): JustLit | null {
  const knock = eventOf(events, 'knock', cylinder);
  if (knock !== null) return { kind: 'knock', angle: knock.angle, left: knock.left };
  const lit = eventOf(events, 'ignition', cylinder);
  if (lit === null) return null;
  const delay = delayOf(engine, next, lit, cylinder);
  if (lit.waited === null || delay === null) return { kind: 'early', isBeforeSpark: isBeforeSpark(engine, next, lit.angle) };
  return { kind: 'lit', injected: lit.waited.angle, delay, hasFuel: burn?.isReal === true };
}
function ignitionTopics(engine: Engine, account: StrokeAccount, sections: readonly Passage[], cylinder: number): readonly Topic[] {
  const { next } = sections.at(-1) as Passage;
  const phase = ignitionOf(engine, sections.at(-1) as Passage, cylinder);
  if (phase === null) return [];
  if (phase === 'missed' || phase === 'injection-missed') return [{ kind: 'ignition', phase, angle: sparkAngle(next.controls, engine.period) }];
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
function worstTopics(engine: Engine, accounts: readonly StrokeAccount[]): readonly Topic[] {
  const compared = accounts.slice(-COMPARED).filter((account) => isWhole(account, engine));
  const lost = ({ before, after }: StrokeAccount): number => before - after;
  const [worst] = [...compared].sort((a, b) => lost(b) - lost(a));
  if (worst === undefined || worst === accounts.at(-1)) return [];
  return [{ kind: 'worst', account: worst, ago: accounts.length - 1 - accounts.indexOf(worst), among: compared.length }];
}

function pressureTopic(engine: Engine, section: Passage, cylinder: number): Topic {
  const [from, to] = [section.from, section.next].map((state) => inspect(engine, state, cylinder).pressure) as [number, number];
  const way = wayOf(engine, section, cylinder);
  // 水素では、吸気の間にも燃える。燃えているのは作動室の中のガスで、吸い込むガスではない
  const isDrawn = isHydrogen(engine) && way === 'draw-in';
  return { kind: 'pressure', from, to, way, isBurning: section.burn?.isReal === true && !isDrawn };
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

/** 点火・噴射・着火・ノッキングと、燃え終わり（5.9 の 4、7.6）。水素は、下の `hydrogenTopics`。`events` には、燃える燃料が無いときの燃え終わりは入っていない。 */
function burnTopics(engine: Engine, section: Passage, events: readonly EngineEvent[], cylinder: number): readonly Topic[] {
  const { from, next, burn, surge, air } = section;
  const hasFuel = burn?.isReal === true;
  const fast = events.some(({ kind }) => kind === 'knock' || kind === 'ignition');
  return events.flatMap((event): readonly Topic[] => {
    const { kind, angle } = event;
    switch (kind) {
      case 'spark':
        return [{ kind, angle, duration: hasFuel ? burn.duration : null, mayKnock: canAutoignite(engine), nextRoom: nextSparkOf(engine, section, cylinder) }];
      case 'knock':
        return [{ kind, angle, left: event.left, ...(surge as Surge), isOver: next.chambers[cylinder]?.burn === null }];
      case 'injection': {
        const lit = eventOf(events, 'ignition', cylinder);
        const delay = lit && delayOf(engine, next, lit, cylinder);
        return [{ kind: 'injected', angle, mass: event.injected, air: air as number, lit: lit && delay && { angle: lit.angle, delay }, hasFuel: lit === null || hasFuel }];
      }
      case 'ignition': {
        if (event.waited === null) return [{ kind: 'early', angle, isBeforeSpark: isBeforeSpark(engine, next, angle) }];
        // 同じ区間で噴いたなら、噴射の話題に書いてある
        if (eventOf(events, 'injection', cylinder) !== null) return [];
        const [start, end] = endsOf(engine, { from, next }, cylinder);
        return [{ kind: 'lit', angle, injected: event.waited.angle, delay: delayOf(engine, next, event, cylinder) as NonNullable<ReturnType<typeof delayOf>>, isBackward: end < start, hasFuel }];
      }
      case 'burn-end': {
        if (isDiesel(engine)) return burn === null ? [] : [{ kind: 'burnt', angle, duration: burn.duration, since: 'ignition', returned: null }];
        // 一気に燃え切ったことは、ノッキングの話題に書く。前の区間から続いていれば、角度だけを書く（2bR-05）
        if (fast || burn === null) return [];
        const isRapid = phaseOf(from.chambers[cylinder] as ChamberState) === 'lit';
        return [{ kind: 'burnt', angle, duration: isRapid ? null : burn.duration, since: 'spark', returned: null }];
      }
      default:
        return [];
    }
  });
}

/** 吸気中に付いた火のこと（8.6）。付いていなければ null */
function intakeLitTopic(engine: Engine, section: Passage, events: readonly EngineEvent[], cylinder: number): Topic | null {
  const { from, next, hydrogen } = section;
  const lit = events.filter(({ kind }) => kind === 'intake-ignition');
  const last = lit.at(-1);
  if (last === undefined || hydrogen === null || hydrogen.fire === null) return null;
  const [start, end] = endsOf(engine, section, cylinder);
  const isClosing = events.some(({ kind }) => kind === 'intake-close');
  return {
    kind: 'intake-lit',
    angle: last.angle,
    count: lit.length,
    valve: isClosing ? 'closing' : end < start ? 'back' : 'open',
    ...hydrogen.fire,
    isLow: hydrogen.fire.highest <= AMBIENT.pressure,
    isOver: next.chambers[cylinder]?.burn === null,
    isOnly: lit.length === 1 && from.chambers[cylinder]?.burn === null,
    returned: hydrogen.returned,
  };
}

/** 水素の、点火・吸気中の着火・直噴・燃え終わりと、吸気弁が閉じたこと、吸気側へ戻ったガス（8.6）。起きた順。 */
function hydrogenTopics(engine: Engine, section: Passage, events: readonly EngineEvent[], cylinder: number): readonly Topic[] {
  const { next, burn, hydrogen } = section;
  if (hydrogen === null) return [];
  const { charge, spark } = hydrogen;
  const { intake } = engine.chambers[cylinder] as Chamber;
  const { fired, hydrogen: gas } = next.chambers[cylinder] as ChamberState;
  const lit = intakeLitTopic(engine, section, events, cylinder);
  const back = isBackfire(hydrogen.returned) ? hydrogen.returned : null;
  const [firstLit, sparked] = [events.findIndex(({ kind }) => kind === 'intake-ignition'), events.findIndex(({ kind }) => kind === 'spark')];
  const topics = events.flatMap(({ kind, angle }, i): readonly Topic[] => {
    switch (kind) {
      case 'spark':
        return spark?.isReal === true ? [{ kind, angle, duration: spark.duration, mayKnock: false, nextRoom: null }] : [{ kind: 'spent', angle, isSpent: gas?.lit !== 'none' }];
      case 'intake-ignition':
        return i === firstLit && lit !== null ? [lit] : [];
      case 'intake-close':
        return charge === null ? [] : [{ kind: 'charged', angle, isPort: engine.definition.fuel === 'hydrogen' && engine.definition.supply === 'port', charge }];
      case 'burn-end': {
        // この区間で付いた火の燃え終わりは、できごとの行に書く
        if (burn === null || (firstLit >= 0 && i > firstLit)) return [];
        // 「点火から」と書けるのは、この圧縮で火花を出した後の火だけ。180° より前は、前の回の火花（8.6）
        const isSpark = fired && !(sparked > i) && angle >= 180 && valveAreaAt(intake, angle, engine.period) === 0;
        return [{ kind: 'burnt', angle, duration: burn.duration, since: isSpark ? 'spark' : 'ignition', returned: lit === null ? back : null }];
      }
      default:
        return [];
    }
  });
  const isTold = lit !== null || topics.some((topic) => topic.kind === 'burnt');
  return back === null || isTold ? topics : [...topics, { kind: 'returned', mass: back }];
}

/** 進んだ 1 区間の解説。 */
function tellSection(engine: Engine, sections: readonly Passage[], urgent: readonly Topic[], cylinder: number): Story {
  const section = sections.at(-1) as Passage;
  const { next } = section;
  const [start, end] = endsOf(engine, section, cylinder);
  const all = ownEvents(engine, section, cylinder);
  // 燃える燃料が無ければ、燃え終わりも無い
  const own = section.burn?.isReal === false ? all.filter(({ kind }) => kind !== 'burn-end') : all;
  const events: readonly Remaining[] = own.map(({ kind, angle }) => ({ kind: kind === 'injection' && isHydrogen(engine) ? 'hydrogen-injection' : kind, angle, cylinder: null, nextRoom: null }));
  const accounts = accountsOf(engine, sections, cylinder);
  const account = accounts.at(-1) as StrokeAccount;
  const hit = hitTopic(engine, next);
  const endingOf = (): Extract<Headline, { kind: 'section' }>['ending'] => {
    // 当たるのと同時に速さが 0 になっても、その後は計算していないので、逆転とも停止とも書かない（9.3）
    if (hit !== null) return 'collided';
    if (next.omega !== 0) return null;
    return events.some(({ kind }) => kind === 'reversed') ? 'reversed' : 'stopped';
  };
  const ending = endingOf();
  const headline: Headline = {
    kind: 'section',
    cycle: cycleOf(section),
    stroke: strokeBetween(start, end, engine.period),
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
    const told = accountTopics(engine, account);
    if (hit !== null) return [hit, ...told];
    if (ending !== null) {
      const fire = endingFire(engine, section, own, cylinder);
      // 入りきらなければ、収支の断りより、火が付いたことを残す（8.6）
      const kept = fire.length > 0 && urgent.length + told.length + fire.length > TOPICS ? told.slice(0, 1) : told;
      return [...kept, ...unlit, ...fire, ...ignitionTopics(engine, account, sections, cylinder), ...worstTopics(engine, accounts)];
    }
    const usual = [pressureTopic(engine, section, cylinder), energyTopic(engine, section, cylinder)];
    const burning = isHydrogen(engine) ? hydrogenTopics(engine, section, own, cylinder) : burnTopics(engine, section, own, cylinder);
    // 圧力は、もう書いてある。火で上がったのに、ピストンのせいのように書くのも防ぐ（8.6）
    if (burning.some(({ kind }) => kind === 'intake-lit')) usual[0] = torqueTopic(engine, next);
    const charged = burning.find((topic) => topic.kind === 'charged');
    // 噴射で上がった圧力を、ピストンが押し縮めたように書かない
    if (charged !== undefined) return [...burning, ...told, ...(charged.charge.injection === null ? usual : usual.slice(1))];
    const passings = events.filter(isPassing);
    const passed = passings.find(isCenter) ?? passings[0];
    const isAlone = burning.every(({ kind }) => kind === 'returned');
    if (!isAlone || (burning.length > 0 && passed === undefined)) return [...unlit, ...burning, ...usual];
    if (passed !== undefined) {
      // 早く開いた排気弁のことは、もう書いてある
      const isWritten = passed.kind === 'exhaust-open' && valves.some(({ kind }) => kind === 'opened-early');
      return [...unlit, ...burning, ...(isWritten ? [] : [{ kind: 'passed', event: passed.kind, angle: passed.angle } as const]), ...told, ...usual];
    }
    return [usual[0] as Topic, torqueTopic(engine, next), usual[1] as Topic];
  };
  const valves = hit === null && ending === null ? valveTopics(engine, section) : [];
  // 着いたときに書いたことを、後から付いたわけのために、省かない（9.5）
  const limit = urgent.some(({ kind }) => kind === 'blocked') ? TOPICS + 1 : TOPICS;
  const topics = [...urgent, ...valves, ...choose()].slice(0, limit);
  return { seat: seatOf(engine, cylinder), headline, topics, events: [...events.filter((event) => !isTold(event, topics)), ...othersSparks(engine, section, cylinder)] };
}

/** 速さが 0 になった区間の、吸気中に付いた火か、戻ったガスのこと。1 つだけ */
function endingFire(engine: Engine, section: Passage, events: readonly EngineEvent[], cylinder: number): readonly Topic[] {
  const lit = intakeLitTopic(engine, section, events, cylinder);
  if (lit !== null) return [lit];
  const returned = section.hydrogen?.returned ?? null;
  return isBackfire(returned) ? [{ kind: 'returned', mass: returned }] : [];
}

/** 速さが 0 になったのと同じ区間で火が付いたときに、足した文に書いてあるできごと */
const TOLD = { knock: ['knock'], early: ['ignition'], lit: ['injection', 'ignition'] } as const satisfies Record<JustLit['kind'], readonly EventKind[]>;
/** 見出しか話題に、もう書いてあるか。 */
function isTold({ kind, angle }: Remaining, topics: readonly Topic[]): boolean {
  if (kind === 'reversed' || kind === 'stopped' || kind === 'collision') return true;
  return topics.some((topic) => {
    switch (topic.kind) {
      case 'passed':
        return topic.event === kind;
      case 'opened-early':
        return kind === 'exhaust-open';
      case 'spark':
      case 'knock':
        return topic.kind === kind;
      case 'burnt':
        return kind === 'burn-end' && topic.angle === angle;
      case 'intake-lit':
        return kind === 'intake-ignition';
      case 'charged':
        return kind === 'intake-close' || kind === 'hydrogen-injection';
      case 'spent':
        return kind === 'spark';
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
  const isSection = cause.type === 'section' && sections.length > 0;
  if (halt !== null && halt !== 'stopped' && halt !== 'collided') urgent.push({ kind: 'failed', reason: halt });
  else if (stopped) urgent.push({ kind: 'held', gas: Math.abs(torque.gas), limit: engine.friction + controls.load });
  // 当たった区間に着いたところでは、当たったことだけを書く。進めないわけは、次に進もうとしたときに書く（9.5）
  else if (collisionOf(engine, state) !== null && (halt !== null || !isSection)) urgent.push({ kind: 'blocked', canGoBack: before !== null });

  if (isSection) return tellSection(engine, sections, urgent, cylinder);
  if (cause.type === 'control') {
    const changes = (Object.keys(cause.changes) as ControlKey[]).map((key) => changeOf(key, before, state));
    return { seat, headline: { kind: 'control', cycle, angle }, topics: [...urgent, { kind: 'changed', changes, isDiesel: isDiesel(engine) }], events: [] };
  }
  const kind = ({ initial: 'start', opened: 'opened', section: 'oldest' } as const)[cause.type];
  const about = (): readonly Topic[] => {
    if (seat !== null) return [{ kind: 'provisional' }];
    if (isHydrogen(engine)) return [{ kind: 'assumed' }];
    if (engine.valveTrain !== null) return [beltTopic(engine)];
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
    if (kind === 'injection' && isHydrogen(engine)) return [{ event: 'hydrogen-injection', angle }];
    if (kind === 'spark' || kind === 'injection' || kind === 'intake-ignition' || kind === 'knock' || kind === 'reversed' || kind === 'stopped' || kind === 'collision') return [{ event: kind, angle }];
    // 火を待つのが終わるのは、排気弁が開いたところか、逆転して圧縮の始まりに着いたところ
    return unlit !== null && (kind === 'exhaust-open' || kind === 'bottom-dead-center') ? [{ event: 'unlit', angle: unlit.injected }] : [];
  });
}

/** `Run` の間の解説。`sections` は、図が見せ終えた区間。まだ無ければ null。 */
export function explainRun(engine: Engine, sections: readonly Passage[], cylinder: number): Story | null {
  const last = sections.at(-1);
  if (last === undefined) return null;
  const { next } = last;
  // 当たったところでは、着いた行程を書く（9.2）
  const collision = collisionOf(engine, next);
  // 境目に着いたところでは、次に進む行程を書く。速さが 0 なら、ガスの押す向きへ回り出す
  const isBack = collision?.isBackward ?? (next.omega === 0 ? inspect(engine, next).torque.gas : next.omega) < 0;
  const at = angleIn(engine, next, cylinder);
  const angle = isBack ? (at === 0 ? engine.period : at) - A_LITTLE : at;

  const accounts = accountsOf(engine, sections, cylinder);
  const isOver = hasEnded(engine, next) || at % (engine.period / 4) === 0;
  const finished = accounts.at(isOver ? -1 : -2);
  const [latest] = [...sections].reverse().flatMap((section) => milestonesIn(engine, section, cylinder).slice(-1).map((event) => ({ ...event, cycle: cycleOf(section) })));
  const topics: Topic[] = finished === undefined ? [{ kind: 'first-stroke' }] : accountTopics(engine, finished, collision === null).slice(0, 1) as Topic[];
  if (latest !== undefined) topics.push({ kind: 'latest', ...latest });
  // サイクルの番号は、クランクで数える
  const cycle = collision?.cycle ?? next.cycle - (isBack && next.angle === 0 ? 1 : 0);
  return { seat: seatOf(engine, cylinder), headline: { kind: 'stroke', cycle, stroke: collision?.stroke ?? strokeAt(angle, engine.period), isBackward: isBack }, topics, events: [] };
}
