import { type Fields, type FuelName, isFields } from '../engine';
import { SAMPLES } from '../samples';
import { formOf } from './fields';
import { type LayoutId, layoutOf, LAYOUTS, type PistonLayout, ROTARY } from './layout';

// 「作る」の欄で、気筒の並びと燃料を替えたときの、定義の直し方（BLD-02、AD-62、docs/architecture.md 11.3）。
// 作りかけは、手で書いた JSON のこともある。部品ごとに形を調べ、作り直す部品が壊れていれば、標準の値で作る。例外は出さず、書いてある文字や null を数とみなさない（3bR-01）。

/** 換算した数の丸め（AD-62）。7 桁。100 万分の 3 以内に 4 桁までの数があれば、その数。並びを行って戻ると、4 桁までの数なら元に戻る */
export function near(value: number): number {
  for (let digits = 1; digits <= 4; digits += 1) {
    const short = Number(value.toPrecision(digits));
    if (Math.abs(short - value) <= Math.abs(value) * 3e-6) return short;
  }
  return Number(value.toPrecision(7));
}
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
/** 数だけを換算する。文字や null と、換算すると無限大になる数は、書いてあるまま残し、検査に任せる */
function converted(value: unknown, times: number): unknown {
  if (times === 1 || !isNumber(value)) return value;
  const next = near(value * times);
  return isNumber(next) ? next : value;
}
/** 部品の数を、項目ごとの倍率で換算する。書いていない項目は、足さない */
const scaled = (part: Fields, times: Readonly<Record<string, number>>): Fields => Object.fromEntries(Object.entries(part).map(([key, value]) => [key, Object.hasOwn(times, key) ? converted(value, times[key] as number) : value]));
/** 足りない項目を、後ろに足す。書いてあれば、null や文字でも触らない */
const added = (part: Fields, more: Fields): Fields => ({ ...part, ...Object.fromEntries(Object.entries(more).filter(([key]) => !Object.hasOwn(part, key))) });
const without = (part: Fields, keys: readonly string[]): Fields => Object.fromEntries(Object.entries(part).filter(([key]) => !keys.includes(key)));

/** 標準のアイドル。部品は、どれも書いてある */
interface Standard extends Fields {
  readonly intake: Fields;
  readonly exhaust: Fields;
  readonly balancer: Fields;
  readonly start: Fields;
}
const IDLES: Readonly<Record<FuelName, Standard>> = { gasoline: SAMPLES['idle-1'].definition, diesel: SAMPLES['diesel-idle-1'].definition, hydrogen: SAMPLES['hydrogen-idle-1'].definition };
const ROTARY_IDLE: Standard = SAMPLES['rotary-1'].definition;
/** その形と燃料の、標準のアイドル */
const standardOf = (json: Fields): Standard => (isFields(json.rotor) ? ROTARY_IDLE : IDLES[formOf(json).fuel]);

const firstOf = ({ cylinders }: Fields): Fields | undefined => (Array.isArray(cylinders) && isFields(cylinders[0]) ? cylinders[0] : undefined);
/** 並びを替えるときに作り直す部品が、どれも壊れていないか。壊れていれば、並びの欄は「選んでください」になる（11.4） */
export const isWhole = (json: Fields): boolean =>
  (json.rotor === undefined ? firstOf(json) !== undefined : isFields(json.rotor) && json.cylinders === undefined) && ['intake', 'exhaust', 'balancer', 'start'].every((name) => isFields(json[name]));
/** 燃料を替えるときに作り直す部品が、壊れていないか。燃料の欄は、選べば直るときだけ「選んでください」にする */
export const isFuelWhole = ({ intake, start }: Fields): boolean => isFields(intake) && isFields(start);

/** ピストン（1 室の壁）の広さに比例する数。寸法が数でなければ NaN */
function faceOf(json: Fields): number {
  const [part, keys] = isFields(json.rotor) ? [json.rotor, ['radius', 'width']] : [firstOf(json), ['bore', 'bore']];
  const [one, other] = keys.map((key) => part?.[key]);
  return isNumber(one) && isNumber(other) ? one * other : NaN;
}
/** 標準の面積を、いまの大きさに合わせる。ピストン（1 室の壁）に対する割合が標準と同じになるので、範囲に入る。大きさが分からなければ、標準のまま */
function fitted(json: Fields, area: unknown): unknown {
  const times = faceOf(json) / faceOf(standardOf(json));
  return times > 0 ? converted(area, times) : area;
}
/** 吸気か排気。壊れていれば、標準のものを、大きさに合わせて作る */
function valveOf(json: Fields, name: 'intake' | 'exhaust'): Fields {
  const valve = json[name];
  if (isFields(valve)) return valve;
  return Object.fromEntries(Object.entries(standardOf(json)[name]).map(([key, value]) => [key, key === 'area' || key === 'throttleArea' ? fitted(json, value) : value]));
}

/** 残る気筒の ID は、そのまま。増える気筒は、その番号。もう使われていれば、使われていない、いちばん小さい数 */
function idsFor(cylinders: readonly unknown[], count: number): readonly unknown[] {
  const ids: unknown[] = Array.from({ length: count }, (_, i) => (isFields(cylinders[i]) ? cylinders[i].id : undefined));
  for (const [i, id] of ids.entries()) {
    if (id !== undefined) continue;
    let next = i + 1;
    if (ids.includes(String(next))) for (next = 1; ids.includes(String(next)); ) next += 1;
    ids[i] = String(next);
  }
  return ids;
}
/** ピストンの気筒を並べ直す。気筒の値は、1 番のもの。`isEach` なら 1 気筒の大きさをそのまま、でなければ、合計の排気量をそろえる（6.4 と同じ割合） */
function arranged(json: Fields, cylinders: readonly unknown[], first: Fields, to: PistonLayout, isEach: boolean): Fields {
  const was = layoutOf(json);
  const { delays, scale } = LAYOUTS[to];
  const before = was === undefined || was === ROTARY ? { count: cylinders.length, scale: cylinders.length ** (-1 / 3) } : { count: LAYOUTS[was].delays.length, scale: LAYOUTS[was].scale };
  const size = isEach ? 1 : scale / before.scale;
  const share = isEach ? 1 : before.count / delays.length;
  const ids = idsFor(cylinders, delays.length);
  const cylinder = scaled(first, { bore: size, stroke: size, rod: size, reciprocatingMass: share });
  const valve = (name: 'intake' | 'exhaust'): Fields => {
    const part = json[name];
    return isFields(part) ? { [name]: scaled(part, { area: size * size, throttleArea: share }) } : {};
  };
  return { ...json, cylinders: delays.map((delay, i) => ({ ...cylinder, id: ids[i], delay })), ...valve('intake'), ...valve('exhaust') };
}

/** いまの燃料と並びで書けない項目を消し、足りない項目を、標準の値で足す（3bA-06） */
function completed(json: Fields): Fields {
  const { fuel, isSingle } = formOf(json);
  const usual = IDLES[fuel];
  const isDiesel = fuel === 'diesel';
  const intake = valveOf(json, 'intake');
  const start = isFields(json.start) ? json.start : usual.start;
  const next: Fields = {
    ...json,
    intake: isDiesel ? without(intake, ['throttleArea']) : added(intake, { throttleArea: fitted(json, standardOf(json).intake.throttleArea) }),
    start: isDiesel
      ? added(without(start, ['throttle', 'spark']), { amount: usual.start.amount, injection: usual.start.injection })
      : added(without(start, ['amount', 'injection']), { throttle: usual.start.throttle, spark: usual.start.spark }),
  };
  const own = isDiesel ? { wallTemperature: usual.wallTemperature } : fuel === 'hydrogen' ? { supply: usual.supply, hotSpot: usual.hotSpot } : {};
  const isOdd = (key: string): boolean => (key === 'octane' || key === 'belt' ? fuel !== 'gasoline' || !isSingle : ['wallTemperature', 'supply', 'hotSpot'].includes(key) && !Object.hasOwn(own, key));
  return added(without(next, Object.keys(next).filter(isOdd)), own);
}

/** 気筒の並びを替える。`isEach` なら「1 気筒の大きさをそのまま」、でなければ「合計の排気量をそろえる」。もうその並びなら、同じものを返す */
export function changeLayout(json: Fields, to: LayoutId, isEach: boolean): Fields {
  if (isWhole(json) && layoutOf(json) === to) return json;
  const isRotary = to === ROTARY;
  const usual = isRotary ? ROTARY_IDLE : IDLES.gasoline;
  const shape = isRotary ? 'rotor' : 'cylinders';
  // 替えた先の部品がもうあれば（`rotor` と `cylinders` の両方を書いたとき）、それを残す。無いか壊れていれば、標準の値で作る
  const isKept = isRotary ? isFields(json.rotor) : firstOf(json) !== undefined;
  const balancer = isFields(json.balancer) ? json.balancer : usual.balancer;
  let next: Fields = {
    ...without(json, ['rotor', 'cylinders']),
    ...(isKept ? { [shape]: json[shape], balancer } : { [shape]: usual[shape], intake: usual.intake, exhaust: usual.exhaust, balancer: { ...balancer, counterweight: usual.balancer.counterweight } }),
  };
  const first = firstOf(next);
  // ロータリーから替えたときは、標準のアイドルを、合計の排気量をそろえて分ける。ロータリーの出力軸 2 回転ぶんと同じ 250 cc になる（DEF-17）
  if (!isRotary && first !== undefined && layoutOf(next) !== to) next = arranged(next, next.cylinders as readonly unknown[], first, to, isKept && isEach);
  next = { ...next, intake: valveOf(next, 'intake'), exhaust: valveOf(next, 'exhaust'), start: isFields(next.start) ? next.start : IDLES[formOf(next).fuel].start };
  // 2 気筒以上とロータリーでは、バランサー軸もキックも、まだ計算しない（DEF-11）
  if (to !== '1') next = { ...next, balancer: { ...(next.balancer as Fields), shaft: 0 }, start: { ...(next.start as Fields), from: 'running' } };
  return completed(next);
}

/** 燃料を替える。圧縮比と寸法は変えない（P49）。点火の進角と噴射の時期は別のものなので、その燃料の標準の値にする。もうその燃料なら、同じものを返す */
export function changeFuel(json: Fields, to: FuelName): Fields {
  if (isWhole(json) && json.fuel === to) return json;
  const next = completed({ ...json, fuel: to });
  return json.fuel === to ? next : { ...next, start: { ...(next.start as Fields), advance: IDLES[to].start.advance } };
}
