import type { Controls, Stroke } from '../engine';
import type { Change, Cost, Extent, Gain, Headline, Story, StrokeAccount, Topic } from '../explain';
import * as f from './format';
import type { Text } from './index';

// 解説の話題と数値（src/explain/）を、文にする（docs/architecture.md 5.9）。言い回しは、言語ごとの辞書が持つ。

/** 行程の名前に要ること */
export interface StrokeWords {
  readonly stroke: Stroke;
  readonly isBackward: boolean;
}
/** 1 区間の見出しに書くこと */
export interface SectionWords extends StrokeWords {
  readonly cycle: string;
  readonly start: string;
  readonly end: string;
  readonly isBurning: boolean;
  readonly ending: 'reversed' | 'stopped' | null;
}
/** 行程の収支に書くこと。勢いが 0 なら null */
export interface AccountWords extends StrokeWords {
  readonly extent: Extent;
  readonly isPrevious: boolean;
  readonly start: string;
  readonly end: string;
  readonly before: string | null;
  readonly after: string | null;
  readonly gas: ({ readonly type: 'gain'; readonly way: Gain } | { readonly type: 'cost'; readonly way: Cost }) & { readonly amount: string; readonly isNet: boolean };
  readonly resistance: string;
}

export interface ToldStory {
  readonly headline: string;
  readonly topics: readonly string[];
  /** 残りのできごと。無ければ null */
  readonly events: string | null;
}

const strokeWords = ({ stroke, start, end }: StrokeAccount): StrokeWords => ({ stroke, isBackward: end < start });

/** 何サイクル目か。始めたところを 1 サイクル目とし、それより前は、何サイクル前かを書く */
/** 何サイクル目か。始めた所より前へ逆転したときは、何サイクル前か（5.9） */
export const cycleName = (cycle: number, { story: { cycle: t } }: Text): string => (cycle >= 0 ? t.nth(f.fixed(cycle + 1, 0)) : t.before(f.fixed(-cycle, 0)));

function tellHeadline(headline: Headline, text: Text): string {
  const { story: t } = text;
  switch (headline.kind) {
    case 'control':
      return t.headline.control(cycleName(headline.cycle, text), f.degrees(headline.angle));
    case 'section':
      return t.headline.section({ ...headline, cycle: cycleName(headline.cycle, text), start: f.degrees(headline.start), end: f.degrees(headline.end) });
    case 'stroke':
      return t.headline.stroke(cycleName(headline.cycle, text), headline);
    default:
      return t.headline[headline.kind](f.degrees(headline.angle));
  }
}

const isGain = (way: Cost | Gain): way is Gain => way === 'expand' || way === 'atmosphere';

/** 変えた操作の、前と後 */
function changeText({ key, from, to }: Change, { story: { changed: t } }: Text): string {
  const write = (value: Controls[keyof Controls]): string => {
    if (typeof value === 'boolean') return value ? t.spark.on : t.spark.off;
    return { throttle: f.percent(value, 1), load: f.load(value), advance: f.degrees(value), spark: '' }[key];
  };
  return t.one(t.names[key], from === null ? null : write(from), write(to));
}

function tellTopic(topic: Topic, text: Text): string {
  const { story: t, gap } = text;
  const energy = (joules: number): string => {
    const amount = Math.abs(joules);
    return amount < f.LEAST_ENERGY / 2 ? t.less(f.energy(f.LEAST_ENERGY)) : f.energy(amount);
  };
  switch (topic.kind) {
    case 'failed':
      return t.failed[topic.reason];
    case 'held':
      return t.held(f.strength(topic.gas), f.strength(topic.limit));
    case 'account': {
      const { account, extent, isPrevious } = topic;
      const { start, end, before, after, gas, way, isNet, resistance } = account;
      const spent = { amount: energy(gas), isNet };
      return t.account({
        ...strokeWords(account),
        extent,
        isPrevious,
        start: f.degrees(start),
        end: f.degrees(end),
        before: before === 0 ? null : energy(before),
        after: after === 0 ? null : energy(after),
        gas: isGain(way) ? { type: 'gain', way, ...spent } : { type: 'cost', way, ...spent },
        resistance: energy(resistance),
      });
    }
    case 'partial':
      return topic.isOnly ? `${t.only}${gap}${t.partial}` : t.partial;
    case 'ignition':
      if (topic.phase === 'after') return t.ignition.after(topic.angle === null ? null : f.degrees(topic.angle), f.pressure(topic.highest));
      return topic.phase === 'missed' ? t.ignition.missed(f.degrees(topic.angle)) : t.ignition[topic.phase];
    case 'worst': {
      const { account, ago, among } = topic;
      return t.worst(strokeWords(account), f.fixed(ago, 0), f.fixed(among, 0), energy(account.before), account.after === 0 ? null : energy(account.before - account.after));
    }
    case 'changed':
      return t.changed.all(topic.changes.map((change) => changeText(change, text)));
    case 'spark':
      return t.spark(f.degrees(topic.angle), topic.duration === null ? null : f.milliseconds(topic.duration));
    case 'burnt':
      return t.burnt(f.degrees(topic.angle), f.milliseconds(topic.duration));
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
      return `${t.torque[topic.relation](f.strength(topic.gas), f.strength(topic.resistance))}${gap}${t.torque.net(f.torque(topic.net), topic.isBackward)}`;
    case 'energy':
      return t.energy[topic.change >= 0 ? 'gained' : 'paid'](f.degrees(topic.degrees), energy(topic.change), energy(topic.after));
    case 'standing':
      return t.standing(f.speed(topic.rpm), energy(topic.energy));
    case 'guide':
      return t.guide;
    case 'latest':
      return t.latest[topic.event](cycleName(topic.cycle, text), f.degrees(topic.angle));
    case 'first-stroke':
      return t.firstStroke;
  }
}

/** 解説を、文にする。 */
export function tellStory({ headline, topics, events }: Story, text: Text): ToldStory {
  const { story: t } = text;
  return {
    headline: tellHeadline(headline, text),
    topics: topics.map((topic) => tellTopic(topic, text)),
    events: events.length === 0 ? null : t.events(events.map(({ kind, angle }) => t.event(f.degrees(angle), t.eventNames[kind]))),
  };
}
