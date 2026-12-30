import { compressionLimits, flankFault, mouthAreaOf, type RotarySize, wallFaceOf } from '../rotary';
import { snapAngle } from '../units';
import { MM2, rotarySizeOf } from './compile';
import { type Fields, isFields } from './path';
import { ANY, between, DIESEL_CONTROLS, GASOLINE_CONTROLS, type Range, type Span } from './ranges';
import type { BalancerDefinition, BeltDefinition, CrankshaftDefinition, CylinderDefinition, FuelName, RotorDefinition, StartDefinition, SupplyName, ValveDefinition } from './types';

// 定義の項目ごとの範囲（docs/architecture.md 3.2・7.3・8.3・9.3・10.3・11.3）。検査（parse.ts）と、「作る」の欄に書く範囲で、同じものを使う。
// 公開した後は、どの範囲も狭めない。共有 URL に、検査を通るどの定義も書けるため（AD-65）。

/** 選べる値 */
export const FUELS = ['gasoline', 'diesel', 'hydrogen'] as const satisfies readonly FuelName[];
export const SUPPLIES = ['port', 'direct'] as const satisfies readonly SupplyName[];
export const STARTS = ['running', 'kick'] as const satisfies readonly StartDefinition['from'][];
export const MAX_CYLINDERS = 6;
/** 名前と、気筒の ID の、いちばん多い文字の数 */
export const MAX_LETTERS = { name: 100, id: 20 } as const;
/** 動かせる並び。気筒ごとの遅れを、1 番から順に書いたもの（DEF-09） */
export const DELAYS: readonly (readonly number[])[] = [[0], [0, 360], [0, 180], [0, 540, 180, 360], [0, 480, 240, 600, 120, 360]];

/** ほかの値との比で、別に調べるもの */
export const POSITIVE: Range = { min: 0, max: null, excluded: 'min', isWhole: false, accepts: (value) => value > 0 };

export const CRANKSHAFT: Readonly<Record<keyof CrankshaftDefinition, Span>> = {
  inertia: between(0.001, 10),
  friction: between(0.1, 100),
  frictionPerSpeed: between(0.0001, 0.1),
};
export const BALANCER: Readonly<Record<keyof BalancerDefinition, Span>> = {
  counterweight: between(0, 1),
  shaft: between(0, 1),
};
export const CYLINDER = {
  bore: between(20, 200),
  stroke: between(20, 200),
  rod: POSITIVE, // stroke との比は、rodBounds で調べる
  compressionRatio: between(4, 25),
  reciprocatingMass: between(0.001, 5), // 合計 0.01 kg を、6 気筒に分けられるように（6.3）
  delay: { min: 0, max: 720, excluded: 'max', isWhole: false, accepts: (value: number) => value >= 0 && value < 720 },
} satisfies Readonly<Record<Exclude<keyof CylinderDefinition, 'id'>, Range>>;
type ValveRanges = Readonly<Record<keyof ValveDefinition, Range>>;
type ValvesRanges = Readonly<Record<'intake' | 'exhaust', ValveRanges>>;
/** 弁とポートの時期。面積は、ピストンの面積か、部屋の壁との比で、別に調べる */
export const PISTON_VALVES: ValvesRanges = {
  intake: { open: between(-60, 40), close: between(150, 280), area: POSITIVE },
  exhaust: { open: between(440, 570), close: between(680, 780), area: POSITIVE },
};
/** 排気の close は、exhaustBounds で open と比べる */
export const ROTARY_PORTS: ValvesRanges = {
  intake: { open: between(-60, 80), close: between(250, 380), area: POSITIVE },
  exhaust: { open: between(640, 800), close: ANY, area: POSITIVE },
};
/** 形が決まらなければ、時期の範囲も決まらない */
const ANY_VALVE: ValveRanges = { open: ANY, close: ANY, area: POSITIVE };
export const ANY_VALVES: ValvesRanges = { intake: ANY_VALVE, exhaust: ANY_VALVE };
/** ロータリーの形（10.3） */
export const ROTOR = {
  eccentricity: between(3, 25),
  radius: between(20, 250), // eccentricity との比は、radiusBounds で調べる
  width: between(15, 200),
  compressionRatio: between(4, 25), // 形で決まる上限と下限は、flankBounds で調べる
  mass: between(0.01, 5),
} satisfies Readonly<Record<keyof RotorDefinition, Span>>;
export const START_RPM = between(100, 6000);
/** 着火の遅れの式が使える範囲（AD-31） */
export const OCTANE = between(80, 100);
/** 壁の温度（℃） */
export const WALL = between(0, 250);
/** 熱い所の温度（℃）（AD-42） */
export const HOT_SPOT = between(200, 900);
/** ベルトのずれの、いちばん大きいもの（コマ）。早まる向きも、遅れる向きも同じ */
export const MOST_SLIP = 8;
/** ベルトのずれと、弁の揚程（9.3） */
export const BELT: Readonly<Record<keyof BeltDefinition, Span>> = {
  slip: { min: -MOST_SLIP, max: MOST_SLIP, excluded: null, isWhole: true, accepts: (value) => Number.isInteger(value) && Math.abs(value) <= MOST_SLIP },
  lift: between(1, 15),
};
/** 画面で組み替えられる数の範囲（設計書 5.11）。往復する部品の質量は、全気筒の合計（6.4）。 */
export const RANGES = Object.freeze({
  inertia: CRANKSHAFT.inertia,
  counterweight: BALANCER.counterweight,
  shaft: BALANCER.shaft,
  compressionRatio: CYLINDER.compressionRatio,
  reciprocatingMass: between(0.01, 5),
  rpm: START_RPM,
  octane: OCTANE,
  wallTemperature: WALL,
  hotSpot: HOT_SPOT,
});

/** もとの値に対する、下限と上限の割合 */
interface Share {
  readonly min: number;
  readonly max: number;
}
export const ROD_PER_STROKE: Share = { min: 1, max: 5 };
/** ピストンの面積に対する、弁と絞りの面積の割合 */
const VALVE_SHARE: Share = { min: 0.01, max: 0.3 };
const THROTTLE_SHARE: Share = { min: 0.0001, max: 0.3 };
/** ロータリーの頂点までの長さの、偏心量に対する割合 */
export const RADIUS_PER_ECCENTRICITY: Share = { min: 5, max: 11 };
/** ロータリーの排気口が、開いてから閉じるまで（度） */
export const EXHAUST_SPAN = between(365, 450);
/** 1 室の壁の弦 × 幅に対する、ポートと絞りの面積の割合 */
const PORT_SHARE: Share = { min: 0.005, max: 0.15 };
const PORT_THROTTLE_SHARE: Share = { min: 0.00005, max: 0.15 };
/** 面積の項目。調べる順 */
export const AREAS = ['intake.area', 'intake.throttleArea', 'exhaust.area'] as const;
export type AreaPlace = (typeof AREAS)[number];
export const PISTON_SHARES: Readonly<Record<AreaPlace, Share>> = { 'intake.area': VALVE_SHARE, 'intake.throttleArea': THROTTLE_SHARE, 'exhaust.area': VALVE_SHARE };
export const PORT_SHARES: Readonly<Record<AreaPlace, Share>> = { 'intake.area': PORT_SHARE, 'intake.throttleArea': PORT_THROTTLE_SHARE, 'exhaust.area': PORT_SHARE };

/** 十進でちょうど境目の値が、2 進の丸め誤差で外れないように広げる割合 */
const ROUNDING = 1e-12;
/** ほかの値 `base` の min〜max 倍に入っているか。 */
const isWithin = (value: number, base: number, { min, max }: Share): boolean => value >= base * min * (1 - ROUNDING) && value <= base * max * (1 + ROUNDING);

/** ほかの値で決まる範囲。`least`・`most` は式の端で、桁が長い。画面と知らせには、`edgesOf()` の数を書く。`accepts` は、検査と同じ式 */
export interface Bounds {
  readonly least: number;
  /** 決まらなければ Infinity */
  readonly most: number;
  readonly accepts: (value: number) => boolean;
  /** 書く数の、小数点の後の桁 */
  readonly digits: 1 | 2;
}
/** コンロッドの長さ。`stroke` は行程（mm） */
export const rodBounds = (stroke: number): Bounds => ({ least: stroke * ROD_PER_STROKE.min, most: stroke * ROD_PER_STROKE.max, accepts: (rod) => isWithin(rod, stroke, ROD_PER_STROKE), digits: 1 });
/** ピストンの面積（mm²） */
export const pistonAreaOf = (bore: number): number => (Math.PI * bore ** 2) / 4;
/** 弁と絞りの面積。`piston` は、ピストンの面積（mm²） */
export const valveBounds = (piston: number, place: AreaPlace): Bounds => {
  const share = PISTON_SHARES[place];
  return { least: piston * share.min, most: piston * share.max, accepts: (area) => isWithin(area, piston, share), digits: 1 };
};
/** ローターの、頂点までの長さ。偏心量との比で */
export const radiusBounds = (eccentricity: number): Bounds => ({
  least: Math.max(eccentricity * RADIUS_PER_ECCENTRICITY.min, ROTOR.radius.min),
  most: Math.min(eccentricity * RADIUS_PER_ECCENTRICITY.max, ROTOR.radius.max),
  accepts: (radius) => ROTOR.radius.accepts(radius) && isWithin(radius, eccentricity, RADIUS_PER_ECCENTRICITY),
  digits: 1,
});
/** ロータリーの圧縮比。高すぎると、ローターの横腹がハウジングに当たる。低すぎると、横腹がへこむ（AD-54） */
export function flankBounds(size: RotarySize): Bounds {
  const { flat, touching } = compressionLimits(size);
  const { min, max, accepts } = ROTOR.compressionRatio;
  return { least: Math.max(flat, min), most: Math.min(touching, max), accepts: (ratio) => accepts(ratio) && flankFault(size, ratio) === null, digits: 2 };
}
/** ロータリーの排気口が閉じる角度。`open` は、格子にそろえた、開く角度 */
export const exhaustBounds = (open: number): Bounds => ({
  least: open + EXHAUST_SPAN.min,
  most: open + EXHAUST_SPAN.max,
  // 組み立てるときと同じ格子にそろえてから調べる。差を取ってから丸めると、組み立てた後に範囲を外れることがある（3aC-02）
  accepts: (close) => EXHAUST_SPAN.accepts(snapAngle(snapAngle(close) - open)),
  digits: 1,
});
/** ロータリーの、ポートと絞りの面積。`faultOf` は、下限より狭いか、上限より広いか、その時期の口より広いか */
export interface PortBounds extends Bounds {
  readonly faultOf: (area: number) => 'least' | 'most' | 'mouth' | null;
}
/** `mouth` は、時期で決まる排気口の広さ（m²）。時期が誤っていれば null で、排気の上限が決まらないので、上限を調べない（AD-55、3aR-04） */
export function portBounds(size: RotarySize, place: AreaPlace, mouth: number | null): PortBounds {
  const face = wallFaceOf(size) / MM2;
  const isExhaust = place === 'exhaust.area';
  const share = PORT_SHARES[place];
  const widest = isExhaust && mouth !== null ? mouth : Infinity;
  const most = widest / MM2;
  const [lowest, highest] = [face * share.min, isExhaust && mouth === null ? Infinity : face * share.max];
  const faultOf: PortBounds['faultOf'] = (area) => {
    if (area < lowest * (1 - ROUNDING)) return 'least';
    // 組み立てと同じ単位で比べる。mm² に割り戻すと、最後の桁だけ口を越えるものが通る（3aS-03）
    if (area * MM2 > widest && most < highest) return 'mouth';
    return area > highest * (1 + ROUNDING) ? 'most' : null;
  };
  return { least: lowest, most: Math.min(most, highest), accepts: (area) => faultOf(area) === null, faultOf, digits: 1 };
}

/** 書く端の数。上限が決まらなければ、`most` は Infinity のまま */
export interface Edges {
  readonly least: number;
  readonly most: number;
}
/**
 * 画面と知らせに書く、端の数。その数は必ず通り、いちばん下の桁を 1 つ外へずらすと断られる（3bA-04・3bR-03）。
 * 式の端を内側に丸めた数から始め、断られたら内へ、一つ外の数も通るなら外へ、1 つずらす。丸めただけでは、端そのものを含まない範囲で、断られる数を書くことがある。
 */
export function edgesOf({ least, most, accepts, digits }: Bounds): Edges {
  const unit = 10 ** digits;
  /** `way` は、内側の向き */
  const settled = (rounded: number, way: 1 | -1): number => {
    const beside = (step: number): number => Number((rounded + step / unit).toFixed(digits));
    if (!accepts(rounded)) return beside(way);
    return accepts(beside(-way)) ? beside(-way) : rounded;
  };
  return { least: settled(Math.ceil(least * unit) / unit, 1), most: most === Infinity ? most : settled(Math.floor(most * unit) / unit, -1) };
}

/** もとになる値。行程、偏心量、ピストンの面積、1 室の壁の弦 × 幅、排気口が開く角度 */
export type LimitBase = 'stroke' | 'eccentricity' | 'piston' | 'face' | 'opening';
/** 数の欄に書く範囲（11.3） */
export type Limit =
  /** 書いた数を入れれば、必ず通る。上限が決まらなければ、`most` は Infinity で、下限だけを書く */
  | ({ readonly kind: 'numbers'; readonly isWhole: boolean } & Edges)
  /** もとになる値が誤っているので、数では書けない。その min〜max 倍（`opening` なら、min〜max 度後） */
  | { readonly kind: 'relative'; readonly base: LimitBase; readonly min: number; readonly max: number }
  /** 気筒で内径か行程が違い、範囲も気筒ごとに違う。先にそれをそろえる（3bR-04） */
  | { readonly kind: 'uneven'; readonly base: 'bore' | 'stroke' };

/**
 * 数の欄に書く範囲。鍵は、JSON の場所（`crankshaft.inertia`・`cylinders.rod` など）。`json` は作りかけで、壊れていてもよい。
 * その形と燃料に無い項目と、形が決まらないので範囲も決まらない項目は、入らない。
 */
export function limitsOf(json: Fields): ReadonlyMap<string, Limit> {
  const limits = new Map<string, Limit>();
  const relative = (base: LimitBase, { min, max }: Share): Limit => ({ kind: 'relative', base, min, max });
  const addBounds = (place: string, bounds: Bounds): void => void limits.set(place, { kind: 'numbers', isWhole: false, ...edgesOf(bounds) });
  /** 決まった範囲。ほかの値で決まるものは後で足す。気筒の `delay` は、並びで選ぶので、欄が無い */
  const addRanges = (section: string, ranges: Readonly<Record<string, Range>>): void => {
    for (const [key, { min, max, excluded, isWhole }] of Object.entries(ranges)) if (min !== null && max !== null && excluded === null) limits.set(`${section}${key}`, { kind: 'numbers', least: min, most: max, isWhole });
  };
  /** 検査を通る数だけを読む */
  const numberIn = (fields: unknown, key: string, range: Range): number | undefined => {
    const value = isFields(fields) ? fields[key] : undefined;
    return typeof value === 'number' && Number.isFinite(value) && range.accepts(value) ? value : undefined;
  };

  const { fuel } = json;
  const isDiesel = fuel === 'diesel';
  const areas = AREAS.filter((place) => !(isDiesel && place === 'intake.throttleArea'));
  addRanges('crankshaft.', CRANKSHAFT);
  addRanges('balancer.', BALANCER);
  addRanges('start.', { rpm: START_RPM, ...(isDiesel ? DIESEL_CONTROLS : GASOLINE_CONTROLS).ranges });
  if (isDiesel) addRanges('', { wallTemperature: WALL });
  else if (fuel === 'hydrogen') addRanges('', { hotSpot: HOT_SPOT });
  else {
    addRanges('', { octane: OCTANE });
    addRanges('belt.', BELT);
  }

  const [hasCylinders, hasRotor] = [Object.hasOwn(json, 'cylinders'), Object.hasOwn(json, 'rotor')];
  if (hasCylinders === hasRotor) return limits;
  const { intake, exhaust } = hasRotor ? ROTARY_PORTS : PISTON_VALVES;
  addRanges('intake.', intake);
  addRanges('exhaust.', exhaust);

  if (!hasRotor) {
    addRanges('cylinders.', CYLINDER);
    const list: readonly unknown[] = Array.isArray(json.cylinders) ? json.cylinders : [];
    const [first] = list;
    const isUneven = (key: string): boolean => list.some((each) => !isFields(each) || !isFields(first) || each[key] !== first[key]);
    const [bore, stroke] = [numberIn(first, 'bore', CYLINDER.bore), numberIn(first, 'stroke', CYLINDER.stroke)];
    if (isUneven('stroke')) limits.set('cylinders.rod', { kind: 'uneven', base: 'stroke' });
    else if (stroke === undefined) limits.set('cylinders.rod', relative('stroke', ROD_PER_STROKE));
    else addBounds('cylinders.rod', rodBounds(stroke));
    for (const place of areas) {
      if (isUneven('bore')) limits.set(place, { kind: 'uneven', base: 'bore' });
      else if (bore === undefined) limits.set(place, relative('piston', PISTON_SHARES[place]));
      else addBounds(place, valveBounds(pistonAreaOf(bore), place));
    }
    return limits;
  }

  addRanges('rotor.', ROTOR);
  const { rotor } = json;
  const [eccentricity, radius, width] = [numberIn(rotor, 'eccentricity', ROTOR.eccentricity), numberIn(rotor, 'radius', ROTOR.radius), numberIn(rotor, 'width', ROTOR.width)];
  if (eccentricity === undefined) limits.set('rotor.radius', relative('eccentricity', RADIUS_PER_ECCENTRICITY));
  else addBounds('rotor.radius', radiusBounds(eccentricity));
  const [open, close] = [numberIn(json.exhaust, 'open', exhaust.open), numberIn(json.exhaust, 'close', exhaust.close)].map((angle) => (angle === undefined ? undefined : snapAngle(angle)));
  if (open === undefined) limits.set('exhaust.close', relative('opening', EXHAUST_SPAN));
  else addBounds('exhaust.close', exhaustBounds(open));
  if (eccentricity === undefined || radius === undefined || width === undefined || !radiusBounds(eccentricity).accepts(radius)) {
    for (const place of areas) limits.set(place, relative('face', PORT_SHARES[place]));
    return limits;
  }
  const size = rotarySizeOf({ eccentricity, radius, width });
  addBounds('rotor.compressionRatio', flankBounds(size));
  const mouth = open !== undefined && close !== undefined && exhaustBounds(open).accepts(close) ? mouthAreaOf(size, open, close) : null;
  for (const place of areas) addBounds(place, portBounds(size, place, mouth));
  return limits;
}
