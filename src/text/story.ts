import type { Stroke, ValveName } from '../engine';
import { type Change, type Cost, type Delay, type Extent, type Gain, type Headline, isBackfire, type JustLit, LEAST_BACKFIRE, type Remaining, type Seat, type Story, type StrokeAccount, type Topic, type ValveGap } from '../explain';
import * as f from './format';
import type { Text } from './index';

// 解説の話題と数値（src/explain/）を、文にする（docs/architecture.md 5.9・6.6・10.6）。言い回しは、言語ごとの辞書が持つ。

/** 行程の名前に要ること */
export interface StrokeWords {
  readonly stroke: Stroke;
  readonly isBackward: boolean;
}
/** 1 区間の見出しに書くこと */
export interface SectionWords extends StrokeWords {
  /** 何サイクル目の、どの気筒か。行程の名前へ続く形 */
  readonly place: string;
  readonly start: string;
  readonly end: string;
  readonly isBurning: boolean;
  readonly isWaiting: boolean;
  readonly ending: Extract<Headline, { kind: 'section' }>['ending'];
}
/** 弁がピストンに当たったことに書くこと（9.6） */
export interface HitWords {
  readonly angle: string;
  readonly valves: readonly ValveName[];
  readonly isBackward: boolean;
  readonly lift: string;
  /** ピストンの、上死点からの距離。書いた桁で 0 なら null */
  readonly depth: string | null;
  /** ピストンが、上死点ちょうどにあるか */
  readonly isTop: boolean;
  readonly isRising: boolean;
  readonly slip: number;
  readonly why: Extract<Topic, { kind: 'hit' }>['why'];
}
/** 着火の遅れに書くこと。`angle` は、噴いた所から先へ進んだ角度。逆向きに回って付いたか、噴いた所より手前で付いたら null（2bR-02） */
export interface DelayWords {
  readonly angle: string | null;
  readonly time: string;
}
/** 行程の収支に書くこと。勢いが 0 なら null。ガスの仕事がちょうど 0 なら、理由も「差し引き」も書かない（2aD-02） */
export interface AccountWords extends StrokeWords {
  readonly extent: Extent;
  readonly isPrevious: boolean;
  readonly start: string;
  readonly end: string;
  readonly before: string | null;
  readonly after: string | null;
  readonly gas:
    | (({ readonly type: 'gain'; readonly way: Gain } | { readonly type: 'cost'; readonly way: Cost }) & { readonly amount: string; readonly isNet: boolean })
    | { readonly type: 'none'; readonly amount: string };
  /** 2 気筒以上のときの、見ている気筒と、ほかの気筒の仕事。1 気筒なら null */
  readonly others: { readonly seat: Seat; readonly work: Work } | null;
  readonly resistance: string;
}
/** ガスの仕事 1 つ。勢いを足せば gain、使えば cost。ちょうど 0 なら none で、「足した」「使った」とは書かない（2aR-06） */
export interface Work {
  readonly type: 'gain' | 'cost' | 'none';
  readonly amount: string;
}
/** 1 区間の、気筒ごとの仕事に書くこと */
export interface WorksWords {
  readonly seat: Seat;
  readonly degrees: string;
  readonly own: Work;
  readonly others: Work;
  readonly resistance: string;
}

export interface ToldStory {
  readonly headline: string;
  readonly topics: readonly string[];
  /** 残りのできごと。無ければ null */
  readonly events: string | null;
}

const strokeWords = ({ stroke, start, end }: StrokeAccount): StrokeWords => ({ stroke, isBackward: end < start });

/** 何サイクル目か。始めた所より前へ逆転したときは、何サイクル前か（5.9） */
export const cycleName = (cycle: number, { story: { cycle: t } }: Text): string => (cycle >= 0 ? t.nth(f.fixed(cycle + 1, 0)) : t.before(f.fixed(-cycle, 0)));

/** 何サイクル目の、どの気筒か。1 気筒なら、気筒は書かない */
const placeName = (cycle: number, seat: Seat | null, text: Text): string => text.story.place(cycleName(cycle, text), seat?.number ?? null);

function tellHeadline(headline: Headline, seat: Seat | null, text: Text): string {
  const { story: t } = text;
  switch (headline.kind) {
    case 'control':
      return t.headline.control(placeName(headline.cycle, seat, text), f.degrees(headline.angle));
    case 'section':
      return t.headline.section({ ...headline, place: placeName(headline.cycle, seat, text), start: f.degrees(headline.start), end: f.degrees(headline.end) });
    case 'stroke':
      return t.headline.stroke(placeName(headline.cycle, seat, text), headline);
    case 'start':
    case 'opened':
    case 'oldest': {
      const angle = f.degrees(headline.angle);
      return t.headline[headline.kind](seat === null ? angle : t.angleOf(seat.number, angle));
    }
  }
}

/** 弁がピストンに当たったこと（9.6） */
function hitText({ angle, lift, depth, ...words }: Extract<Topic, { kind: 'hit' }>, { story: { belt: t }, gap }: Text): string {
  const written = f.millimeters(depth);
  return [t.hit({ ...words, angle: f.fineDegrees(angle), lift: f.millimeters(lift), depth: /[1-9]/.test(written) ? written : null, isTop: angle % 360 === 0 }), t.omitted.hit].join(gap);
}

export const delayWords = ({ angle, age }: Delay): DelayWords => ({ angle: angle === null || angle <= 0 ? null : f.degrees(angle), time: f.ignitionDelay(age) });

/** ノッキングの後の、圧力のこと（7.6）。上がったかどうかは、書いた桁で決める（2bB-02） */
function surgeText({ from, highest, isOver }: Extract<Topic, { kind: 'knock' }>, { story: { knock: t } }: Text): string {
  const [before, after] = [f.pressure(from), f.pressure(highest)];
  const hasRisen = highest > from && before !== after;
  if (isOver) return hasRisen ? t.jumped(before, after) : t.level;
  return hasRisen ? t.rising(before, after) : t.burning;
}

/** 速さが 0 になったのと同じ区間で、火が付いたこと（2bD-02）。無ければ空 */
function latelyText(lately: JustLit | null, { story: t, gap }: Text): string {
  switch (lately?.kind) {
    case undefined:
      return '';
    case 'knock':
      return t.knock.lit(f.degrees(lately.angle), f.percent(lately.left, 1));
    case 'early':
      return t.lately.early(lately.isBeforeSpark);
    case 'lit': {
      const told = t.lately.lit(f.degrees(lately.injected), delayWords(lately.delay));
      return lately.hasFuel ? told : `${told}${gap}${t.faint}`;
    }
  }
}

/** 吸気側へ戻ったガスの量。0 より大きく、「バックファイア」と書く量に届かなければ「0.1 mg 未満」（2cR-04） */
export function returnedText(kilograms: number, { story: t }: Text): string {
  if (kilograms === 0) return f.NO_MASS;
  return isBackfire(kilograms) ? f.mass(kilograms) : t.less(f.mass(LEAST_BACKFIRE));
}

/** 書ける、いちばん狭いすき間（m） */
const LEAST_CLEARANCE = 1e-5;
/** 弁とピストンのすき間（9.5）。0.00 mm と書くのは、当たっている弁だけ。当たっていなければ、計算の誤差で 0 以下になっていても「0.01 mm 未満」 */
export function clearanceText({ clearance, isHit }: Pick<ValveGap, 'clearance' | 'isHit'>, { valves: t }: Text): string {
  if (isHit) return f.millimeters(0);
  const written = f.millimeters(clearance);
  return clearance > 0 && /[1-9]/.test(written) ? written : t.under(f.millimeters(LEAST_CLEARANCE));
}

/** 吸気中に付いた火の、圧力と、戻ったガスのこと（8.6）。上がったかどうかは、書いた桁で決める */
function fireText({ from, highest, isLow, isOver, isOnly, returned }: Extract<Topic, { kind: 'intake-lit' }>, text: Text): readonly string[] {
  const { hydrogen: t, knock: { burning } } = text.story;
  const [before, after, gas] = [f.finePressure(from), f.finePressure(highest), returnedText(returned, text)];
  const hasRisen = highest > from && before !== after;
  if (isBackfire(returned)) {
    if (isOnly && hasRisen) return [t.backfire(before, after, gas)];
    return [...(hasRisen ? [t.jumped(before, after)] : []), t.returned(gas)];
  }
  const rise = !hasRisen ? [] : [isOver ? t.jumped(before, after) : t.rising(after)];
  if (returned > 0) return [...rise, t.faint(gas), ...(isOver ? [] : [burning])];
  // 付いたばかりで、まだ何も変わっていなければ、書かない。燃えていることは、見出しにある
  if (!isOver) return hasRisen ? [...rise, burning] : [];
  return isLow ? [t.low(after)] : [...rise, t.kept];
}

const isGain = (way: Cost | Gain): way is Gain => way === 'expand' || way === 'atmosphere';

/** 変えた操作の、前と後 */
function changeText({ key, from, to }: Change, isDiesel: boolean, { story: { changed: t } }: Text): string {
  const write = (value: number | boolean): string => {
    if (typeof value === 'boolean') return value ? t.spark.on : t.spark.off;
    if (key === 'load') return f.load(value);
    return key === 'advance' ? f.degrees(value) : f.percent(value, 1);
  };
  return t.one(key === 'advance' && isDiesel ? t.timing : t.names[key], from === null ? null : write(from), write(to));
}

function tellTopic(topic: Topic, seat: Seat | null, text: Text): string {
  const { story: t, gap } = text;
  /** 書くトルクが、全気筒の合計か */
  const isTotal = seat !== null;
  const energy = (joules: number): string => {
    const amount = Math.abs(joules);
    if (amount === 0) return f.NO_ENERGY;
    return amount < f.LEAST_ENERGY / 2 ? t.less(f.energy(f.LEAST_ENERGY)) : f.energy(amount);
  };
  const work = (joules: number): Work => ({ type: joules === 0 ? 'none' : joules > 0 ? 'gain' : 'cost', amount: energy(joules) });
  switch (topic.kind) {
    case 'failed':
      return t.failed[topic.reason];
    case 'held':
      return t.held(f.strength(topic.gas), f.strength(topic.limit), isTotal);
    case 'blocked':
      return t.belt.blocked(topic.canGoBack);
    case 'hit':
      return hitText(topic, text);
    case 'narrow':
      return t.belt.narrow(f.degrees(topic.angle), topic.valve, clearanceText({ clearance: topic.clearance, isHit: false }, text));
    case 'flow':
      return t.belt.flow[topic.way](f.mass(topic.mass));
    case 'opened-early':
      return t.belt.openedEarly(f.degrees(topic.angle), f.degrees(topic.lead), f.finePressure(topic.pressure));
    case 'account': {
      const { account, extent, isPrevious } = topic;
      const { start, end, before, after, gas, way, isNet, others, resistance } = account;
      const spent = { amount: energy(gas), isNet };
      return t.account({
        ...strokeWords(account),
        extent,
        isPrevious,
        start: f.degrees(start),
        end: f.degrees(end),
        before: before === 0 ? null : energy(before),
        after: after === 0 ? null : energy(after),
        gas: gas === 0 ? { type: 'none', amount: spent.amount } : isGain(way) ? { type: 'gain', way, ...spent } : { type: 'cost', way, ...spent },
        others: seat === null || others === null ? null : { seat, work: work(others) },
        resistance: energy(resistance),
      });
    }
    case 'partial':
      if (topic.why === 'first') return t.first;
      return topic.why === 'only' ? `${t.only}${gap}${t.partial}` : t.partial;
    case 'ignition':
      if (topic.phase === 'after' || topic.phase === 'lit') return t.ignition[topic.phase](topic.angle === null ? null : f.degrees(topic.angle), f.pressure(topic.highest), latelyText(topic.lately, text));
      if (topic.phase === 'missed' || topic.phase === 'injection-missed' || topic.phase === 'waiting') return t.ignition[topic.phase](f.degrees(topic.angle));
      return t.ignition[topic.phase];
    case 'worst': {
      const { account, ago, among } = topic;
      return t.worst(strokeWords(account), f.fixed(ago, 0), f.fixed(among, 0), energy(account.before), account.after === 0 ? null : energy(account.before - account.after));
    }
    case 'changed':
      return t.changed.all(topic.changes.map((change) => changeText(change, topic.isDiesel, text)));
    case 'spark': {
      const told = t.spark(f.degrees(topic.angle), topic.duration === null ? null : f.milliseconds(topic.duration), topic.mayKnock);
      return topic.nextRoom === null ? told : `${told}${gap}${t.nextSpark.after(text.cylinder.name(topic.nextRoom))}`;
    }
    case 'burnt': {
      const told = t.burnt(f.degrees(topic.angle), topic.duration === null ? null : f.milliseconds(topic.duration), topic.since === 'ignition');
      return topic.returned === null ? told : `${told}${gap}${t.hydrogen.returned(f.mass(topic.returned))}`;
    }
    case 'intake-lit':
      return [t.hydrogen.lit(f.degrees(topic.angle), topic.count === 1 ? null : f.fixed(topic.count, 0)), t.hydrogen.valve[topic.valve], ...fireText(topic, text)].join(gap);
    case 'returned':
      return t.hydrogen.returned(f.mass(topic.mass));
    case 'charged': {
      const { angle, isPort, charge: { air, share, isLit, injection } } = topic;
      const [at, gas, part] = [f.degrees(angle), f.mass(air), f.percent(share, 1)];
      if (injection !== null) return t.hydrogen.injected(at, f.mass(injection.mass), f.finePressure(injection.from), f.finePressure(injection.to), gas);
      // 0.0% と出るなら、空気が無いのは、水素が場所を取ったからではない（2cD-03）
      return t.hydrogen.closed[!isPort ? 'plain' : isLit ? 'lit' : part === f.percent(0, 1) ? 'plain' : 'port'](at, gas, part);
    }
    case 'spent':
      return `${t.hydrogen.empty(f.degrees(topic.angle))}${topic.isSpent ? `${gap}${t.hydrogen.spent}` : ''}`;
    case 'knock':
      return `${t.knock.lit(f.degrees(topic.angle), f.percent(topic.left, 1))}${gap}${surgeText(topic, text)}`;
    case 'early':
      return t.early(f.degrees(topic.angle), topic.isBeforeSpark);
    case 'injected': {
      const { angle, mass, air, lit, hasFuel } = topic;
      const told = t.injected(f.degrees(angle), f.mass(mass), f.temperature(air), lit === null ? null : { ...delayWords(lit.delay), at: f.degrees(lit.angle) });
      return hasFuel ? told : `${told}${gap}${t.faint}`;
    }
    case 'lit': {
      const told = t.lit(f.degrees(topic.angle), f.degrees(topic.injected), delayWords(topic.delay), topic.isBackward);
      return topic.hasFuel ? told : `${told}${gap}${t.faint}`;
    }
    case 'unlit':
      return topic.unlit.why === 'turned' ? t.unlit.turned : t.unlit.exhausted(f.progress(topic.unlit.progress));
    case 'passed':
      return t.passed[topic.event](f.degrees(topic.angle));
    case 'pressure': {
      const { from, to, way, isBurning } = topic;
      const doing = t.pressure.doing[way](isBurning ? t.pressure.burningGas : t.pressure.gas);
      const [before, after] = [f.barePressure(from), f.pressure(to)];
      if (before === f.barePressure(to)) return t.pressure.same(doing, after);
      return t.pressure[to > from ? 'up' : 'down'](doing, before, after);
    }
    case 'torque':
      return `${t.torque[topic.relation](f.strength(topic.gas), f.strength(topic.resistance), isTotal)}${gap}${t.torque.net(f.torque(topic.net), topic.isBackward)}`;
    case 'energy': {
      const { degrees: size, change, after, works } = topic;
      const [angle, amount, rest] = [f.degrees(size), energy(change), energy(after)];
      const which = change === 0 ? 'same' : change > 0 ? 'gained' : 'paid';
      if (seat === null || works === null) return t.energy.alone(angle, t.energy[which](amount, rest));
      const { own, others, resistance } = works;
      return `${t.energy.works({ seat, degrees: angle, own: work(own), others: work(others), resistance: energy(resistance) })}${gap}${t.energy.whole(t.energy[which](amount, rest))}`;
    }
    case 'standing':
      return t.standing(f.speed(topic.rpm), energy(topic.energy));
    case 'provisional':
      return t.provisional;
    case 'knocking':
      return `${t.knocking.real}${gap}${t.knocking.omitted}`;
    case 'governor':
      return t.governor;
    case 'assumed':
      return `${t.hydrogen.assumed}${gap}${t.hydrogen.omitted}`;
    case 'belt':
      return [t.belt.slip(topic.slip), t.belt.tooth(f.degrees(topic.tooth)), t.belt.assumed, t.belt.omitted.start].join(gap);
    case 'guide':
      return t.guide;
    case 'latest':
      return t.latest[topic.event](placeName(topic.cycle, seat, text), (topic.event === 'collision' ? f.fineDegrees : f.degrees)(topic.angle));
    case 'first-stroke':
      return t.firstStroke;
  }
}

/** 解説を、文にする。 */
export function tellStory({ seat, headline, topics, events }: Story, text: Text): ToldStory {
  const { story: t, cylinder: { name } } = text;
  const tellEvent = ({ kind, angle, cylinder, nextRoom }: Remaining): string => {
    if (cylinder === null) return t.event(f.degrees(angle), t.eventNames[kind]);
    return nextRoom === null ? t.otherSpark(cylinder) : t.nextSpark.beside(t.otherSpark(cylinder), name(nextRoom));
  };
  return {
    headline: tellHeadline(headline, seat, text),
    topics: topics.map((topic) => tellTopic(topic, seat, text)),
    events: events.length === 0 ? null : t.events(events.map(tellEvent)),
  };
}
