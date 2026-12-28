import type { Engine } from './definition/compile';
import { openingAt, type Valve } from './gas';
import type { State } from './state';
import { CYCLE, foldAngle } from './units';

// 弁とピストンのすき間と、当たる角度（docs/architecture.md 9.3）。すき間はクランクの角度だけで決まるので、
// 当たる範囲は、エンジンを組み立てるときに 1 度だけ求める。`belt` の無い定義では、どれも計算しない（SHR-05）。

export type ValveName = 'exhaust' | 'intake';
/** 両方の弁を並べるときの順 */
export const VALVE_NAMES: readonly ValveName[] = ['exhaust', 'intake'];

/** 当たる範囲の端と、そこで当たる弁。角度は、0 以上 720 未満で、できごとの角度の格子（AD-14）に乗る */
export interface ContactEnd {
  readonly angle: number;
  readonly valves: readonly ValveName[];
}
/** 弁とピストンが触れるか重なる範囲（AD-48）。正転なら `from` で、逆転なら `to` で当たる。0° をまたげば、`from` のほうが大きい */
export interface Contact {
  readonly from: ContactEnd;
  readonly to: ContactEnd;
}
/** まわりより、すき間の狭い角度。角度は、格子にそろえない */
interface Valley {
  readonly angle: number;
  readonly clearance: number;
}
/** 弁とピストンの位置（PHY-17）。長さは m */
export interface ValveTrain {
  readonly liftAt: (valve: ValveName, angle: number) => number;
  /** 弁の下の面と、ピストンの上の面の間。重なれば負 */
  readonly clearanceAt: (valve: ValveName, angle: number) => number;
  readonly valleys: Readonly<Record<ValveName, readonly Valley[]>>;
  /** 2 つの弁の、当たる範囲をまとめたもの。どうやっても当たらなければ空 */
  readonly contacts: readonly Contact[];
}

/** すき間（m）がこれ以下なら、触れているとみなす。0 を境目にすると、1 点だけで触れるものが、丸めで当たったり当たらなかったりする（2dR-01） */
const TOUCH = 1e-12;
/** 1 サイクルの、できごとの角度の格子（10^-6°）の目盛りの数 */
const WHOLE = CYCLE * 1e6;
/** 角度の目盛りの番号。0 以上 720,000,000 未満の整数 */
export const tickOf = (angle: number): number => Math.round(foldAngle(angle) * 1e6) % WHOLE;

/** 1° ごとに見て、両隣より狭い角度を探し、まわりを 3 つに分けて狭めることを繰り返して詰める。 */
function valleysOf(clearanceAt: (angle: number) => number): readonly Valley[] {
  const clearances = Array.from({ length: CYCLE }, (_, angle) => clearanceAt(angle));
  return clearances.flatMap((clearance, angle) => {
    const [before, after] = [clearances.at(angle - 1)!, clearances[(angle + 1) % CYCLE]!];
    if (clearance > before || clearance >= after) return [];
    let [low, high] = [angle - 1, angle + 1];
    for (let i = 0; i < 80; i += 1) {
      const third = (high - low) / 3;
      if (clearanceAt(low + third) <= clearanceAt(high - third)) high -= third;
      else low += third;
    }
    const deepest = foldAngle((low + high) / 2);
    return [{ angle: deepest, clearance: clearanceAt(deepest) }];
  });
}

/** 触れている角度 `valley` から、`step` の向きに離れていって、触れなくなる角度を二分法で求める。触れていない側の値を採る。 */
function edgeFrom(clearanceAt: (angle: number) => number, valley: number, step: 1 | -1): number {
  let touching = valley;
  let clear = valley + step;
  while (clearanceAt(clear) <= TOUCH) [touching, clear] = [clear, clear + step];
  for (;;) {
    const middle = clear + (touching - clear) / 2;
    if (middle === clear || middle === touching) return clear;
    if (clearanceAt(middle) > TOUCH) clear = middle;
    else touching = middle;
  }
}

/** 範囲の端を、目盛りの番号で持ったもの */
interface TickEnd {
  readonly tick: number;
  readonly valves: readonly ValveName[];
}
export interface TickZone {
  readonly from: TickEnd;
  readonly to: TickEnd;
}
/** `from` から、正転の向きに、いくつ先か */
const between = (from: TickEnd, to: TickEnd): number => (to.tick - from.tick + WHOLE) % WHOLE;
const isAt = (a: TickEnd, b: TickEnd): boolean => a.tick === b.tick;
/** 同じ角度の端なら、両方の弁を持つ */
const bothAt = (a: TickEnd, b: TickEnd): TickEnd => (isAt(a, b) ? { tick: a.tick, valves: VALVE_NAMES.filter((name) => a.valves.includes(name) || b.valves.includes(name)) } : a);

/** 2 つの範囲が重なるか、端が接していれば、1 つにする。離れていれば null。 */
function joined(a: TickZone, b: TickZone): TickZone | null {
  const reaches = (one: TickZone, other: TickZone): boolean => between(one.from, other.from) <= between(one.from, one.to);
  if (!reaches(a, b) && !reaches(b, a)) return null;
  const [first, second] = reaches(a, b) ? [a, b] : [b, a];
  const isLonger = between(first.from, second.from) + between(second.from, second.to) > between(first.from, first.to);
  return { from: bothAt(first.from, second.from), to: isLonger ? second.to : bothAt(first.to, second.to) };
}
/** 重なる範囲をまとめる。長さも、端が同じかどうかも、目盛りの番号のまま比べる。度のまま足し引きすると、同じ端が違う数になる（2dR-02） */
export function mergeZones(zones: readonly TickZone[]): readonly TickZone[] {
  return zones.reduce<readonly TickZone[]>((apart, zone) => {
    const others: TickZone[] = [];
    let whole = zone;
    for (const each of apart) {
      const both = joined(each, whole);
      if (both === null) others.push(each);
      else whole = both;
    }
    return [...others, whole];
  }, []);
}

/** 弁とピストンの形。長さは m で、弁の角度は、ずらした後のもの */
export interface ValveTrainShape {
  readonly valves: Readonly<Record<ValveName, Valve>>;
  /** 揚程のいちばん大きい値 */
  readonly lift: number;
  /** 上死点での、燃焼室の天井とピストンの間 */
  readonly gap: number;
  /** ピストンが、上死点から下がった長さ */
  readonly travelAt: (angle: number) => number;
  /** 弁の開閉の角度。当たる範囲の端が同じ目盛りなら、同じ数にする。0° より前の角度を折り返すと、最後の桁が、格子の数と違うことがある */
  readonly stops: readonly number[];
}
export function createValveTrain({ valves, lift, gap, travelAt, stops }: ValveTrainShape): ValveTrain {
  const liftAt = (valve: ValveName, angle: number): number => lift * openingAt(valves[valve], angle);
  const clearanceAt = (valve: ValveName, angle: number): number => gap + travelAt(angle) - liftAt(valve, angle);
  const folded = (valve: ValveName) => (angle: number): number => clearanceAt(valve, foldAngle(angle));
  const valleys = { exhaust: valleysOf(folded('exhaust')), intake: valleysOf(folded('intake')) };
  const zones = VALVE_NAMES.flatMap((valve) =>
    valleys[valve].filter(({ clearance }) => clearance <= TOUCH).map(({ angle }): TickZone => {
      const endOf = (step: 1 | -1): TickEnd => ({ tick: tickOf(edgeFrom(folded(valve), angle, step)), valves: [valve] });
      return { from: endOf(-1), to: endOf(1) };
    }));
  const endOf = ({ tick, valves: names }: TickEnd): ContactEnd => ({ angle: stops.find((stop) => tickOf(stop) === tick) ?? tick / 1e6, valves: names });
  return { liftAt, clearanceAt, valleys, contacts: mergeZones(zones).map(({ from, to }) => ({ from: endOf(from), to: endOf(to) })) };
}

/** 当たる範囲の、すべての端の角度 */
export const contactAngles = ({ valveTrain }: Engine): readonly number[] => (valveTrain?.contacts ?? []).flatMap(({ from, to }) => [from.angle, to.angle]);

/** 弁がピストンに当たっていること。`isBackward` は、逆転で当たったか */
export interface Hit {
  readonly valves: readonly ValveName[];
  readonly isBackward: boolean;
}
/**
 * その角度で、弁がピストンに当たっているか（STP-15）。当たっていなければ null。
 * 外から範囲の端に着いたら、そこで終わるので、端にいるのは、当たったときだけ。速さも、ガスの押す向きも見ない（AD-49）。
 */
export function hitAt({ valveTrain }: Engine, angle: number, omega: number): Hit | null {
  for (const { from, to } of valveTrain?.contacts ?? []) {
    // 2 つの端が同じ角度なら、速さの向きで決める
    if (angle === to.angle && (angle !== from.angle || omega < 0)) return { valves: to.valves, isBackward: true };
    if (angle === from.angle) return { valves: from.valves, isBackward: false };
  }
  return null;
}
export const hitOf = (engine: Engine, { angle, omega }: State): Hit | null => hitAt(engine, angle, omega);

/** 外から来た状態が、その角度に、その速さでいられるか（SHR-02）。範囲の中へは、どちら向きにも着けない。端へは、外から着く向きだけ。 */
export function isReachable({ valveTrain }: Engine, { angle, omega }: State): boolean {
  return (valveTrain?.contacts ?? []).every(({ from: { angle: from }, to: { angle: to } }) => {
    if (from === to) return true;
    if (angle === from) return omega >= 0;
    if (angle === to) return omega <= 0;
    return from < to ? angle < from || angle > to : angle < from && angle > to;
  });
}

/** 区間の中で、弁とピストンのすき間がいちばん狭くなったところ。 */
export interface Narrowest {
  readonly valve: ValveName;
  /** 0 以上 720 以下 */
  readonly angle: number;
  /** すき間（m）。当たって終わった区間では、ちょうど 0 */
  readonly clearance: number;
}
/** `start`・`end` は、区間の両端の角度（0 以上 720 以下）。計算の途中の点からは取らないので、刻みによらない。 */
export function narrowestBetween({ clearanceAt, valleys }: ValveTrain, start: number, end: number): Narrowest {
  const [low, high] = [Math.min(start, end), Math.max(start, end)];
  return VALVE_NAMES.flatMap((valve): readonly Narrowest[] => [
    ...[start, end].map((angle) => ({ valve, angle, clearance: clearanceAt(valve, foldAngle(angle)) })),
    ...valleys[valve].filter(({ angle }) => angle > low && angle < high).map((valley) => ({ valve, ...valley })),
  ]).reduce((best, each) => (each.clearance < best.clearance ? each : best));
}
