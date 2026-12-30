// 「作る」の欄で、気筒の並びと燃料を替えたときの、定義の直し方の案（BLD-02、設計書 11.3、付録 I.4・I.7）。
// 作りかけは、手で書いた JSON のこともある。部品ごとに形を調べ、作り直す部品が壊れていれば、標準の値で作る。例外は出さない（3bR-01）。
import { divide, LAYOUTS } from '../../src/share/layout.ts';
import { SAMPLES } from '../../src/samples/index.ts';

/** 換算した数の丸め（AD-62）。7 桁。100 万分の 3 以内に 4 桁までの数があれば、その数 */
export function near(value) {
  for (let digits = 1; digits <= 4; digits += 1) { const each = Number(value.toPrecision(digits)); if (Math.abs(each - value) <= Math.abs(value) * 3e-6) return each; }
  return Number(value.toPrecision(7));
}
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
/** 数だけを換算する。文字や null、換算して無限大になるものは、書いてあるまま残す */
const by = (value, times) => (times === 1 || !isNumber(value) || !isNumber(near(value * times)) ? value : near(value * times));

const standard = (id) => structuredClone(SAMPLES[id].definition);
const IDLES = { gasoline: 'idle-1', diesel: 'diesel-idle-1', hydrogen: 'hydrogen-idle-1' };
/** 知らない燃料は、`parseEngine()` と同じく、ガソリンとして扱う */
const kindOf = ({ fuel }) => (Object.keys(IDLES).includes(fuel) ? fuel : 'gasoline');
const hasCylinders = (json) => Array.isArray(json.cylinders) && isObject(json.cylinders[0]);
/** 並びを替えるときに作り直す部品が、どれも壊れていないか。壊れていれば、欄は「選んでください」になり、同じ並びや燃料を選んでも、壊れた部品を作る */
export const isWhole = (json) => isObject(json) && ('rotor' in json ? isObject(json.rotor) && !('cylinders' in json) : hasCylinders(json)) && ['intake', 'exhaust', 'balancer', 'start'].every((name) => isObject(json[name]));
/** いまの並び。形が分からなければ `undefined` */
export function layoutOf(json) {
  if (!isObject(json) || ('rotor' in json && 'cylinders' in json)) return undefined;
  if ('rotor' in json) return isObject(json.rotor) ? 'rotary' : undefined;
  if (!hasCylinders(json)) return undefined;
  return Object.keys(LAYOUTS).find((id) => LAYOUTS[id].delays.length === json.cylinders.length && LAYOUTS[id].delays.every((delay, i) => delay === json.cylinders[i]?.delay));
}
/** ピストン（1 室の壁）の面積。寸法が数でなければ `NaN` */
const faceOf = (json) => (isObject(json.rotor) ? (isNumber(json.rotor.radius) && isNumber(json.rotor.width) ? Math.sqrt(3) * json.rotor.radius * json.rotor.width : NaN) : hasCylinders(json) && isNumber(json.cylinders[0].bore) ? (Math.PI * json.cylinders[0].bore ** 2) / 4 : NaN);
/** 面積は、ピストン（1 室の壁）に対する割合を、標準と同じにする。大きさが違っても、範囲の中に入る。大きさが分からなければ、標準の値 */
function sized(json, value) { const share = faceOf(json) / faceOf(usualOf(json)); return share > 0 ? by(value, share) : value; }
/** その形と燃料の、標準のアイドル */
const usualOf = (json) => standard(isObject(json.rotor) ? 'rotary-1' : IDLES[kindOf(json)]);
/** 吸気か排気が壊れていれば、標準のものを、大きさに合わせて作る */
function valveOf(json, name) {
  if (isObject(json[name])) return json[name];
  const { throttleArea, ...rest } = usualOf(json)[name];
  return { ...rest, area: sized(json, rest.area), ...(throttleArea === undefined ? {} : { throttleArea: sized(json, throttleArea) }) };
}

/** 残る気筒の ID はそのまま。増える気筒は、その番号。もう使われていれば、使われていない、いちばん小さい数 */
function idsFor(cylinders, count) {
  const ids = Array.from({ length: count }, (_, i) => (isObject(cylinders[i]) ? cylinders[i].id : undefined));
  for (let i = 0; i < count; i += 1) if (ids[i] === undefined) { let next = i + 1; for (let k = 1; ids.includes(String(next)); k += 1) next = k; ids[i] = String(next); }
  return ids;
}
/** 部品を、その並びにする。`isSame` なら 1 気筒の大きさをそのまま、でなければ、合計の排気量をそろえる */
function arrange(json, to, isSame) {
  const [first] = json.cylinders; const { delays, scale } = LAYOUTS[to];
  const was = LAYOUTS[layoutOf(json)] ?? { delays: json.cylinders, scale: json.cylinders.length ** (-1 / 3) };
  const size = isSame ? 1 : scale / was.scale; const share = isSame ? 1 : was.delays.length / delays.length;
  const ids = idsFor(json.cylinders, delays.length);
  // 書いていない項目は、足さない。検査が「項目がありません」と知らせる
  const scaled = (part, times) => ({ ...part, ...Object.fromEntries(Object.entries(times).filter(([key]) => part[key] !== undefined).map(([key, each]) => [key, by(part[key], each)])) });
  return {
    ...json,
    cylinders: delays.map((delay, i) => ({ ...scaled(first, { bore: size, stroke: size, rod: size, reciprocatingMass: share }), id: ids[i], delay })),
    ...(isObject(json.intake) ? { intake: scaled(json.intake, { area: size * size, throttleArea: share }) } : {}),
    ...(isObject(json.exhaust) ? { exhaust: scaled(json.exhaust, { area: size * size }) } : {}),
  };
}
/** いまの燃料で書けない項目を消し、足りない項目を足す。並びを替えた後にも、必ず通す（3bA-06）。`isNew` なら、燃料を替えたところなので、時期も標準にする */
function fit(json, isNew = false) {
  const kind = kindOf(json); const usual = standard(IDLES[kind]); const next = structuredClone(json);
  const drop = (holder, ...keys) => { for (const key of keys) delete holder[key]; };
  /** 書いていない項目だけを足す。`null` や文字が書いてあれば、触らない */
  const add = (holder, key, value) => { if (!(key in holder)) holder[key] = value; };
  next.intake = valveOf(next, 'intake');
  if (!isObject(next.start)) next.start = usual.start;
  if (kind !== 'gasoline' || layoutOf(json) !== '1') drop(next, 'octane', 'belt');
  if (kind !== 'diesel') drop(next, 'wallTemperature'); else add(next, 'wallTemperature', usual.wallTemperature);
  if (kind !== 'hydrogen') drop(next, 'supply', 'hotSpot'); else { add(next, 'supply', usual.supply); add(next, 'hotSpot', usual.hotSpot); }
  if (kind === 'diesel') { drop(next.intake, 'throttleArea'); drop(next.start, 'throttle', 'spark'); add(next.start, 'amount', usual.start.amount); add(next.start, 'injection', usual.start.injection); }
  else {
    drop(next.start, 'amount', 'injection'); add(next.start, 'throttle', usual.start.throttle); add(next.start, 'spark', usual.start.spark);
    add(next.intake, 'throttleArea', sized(next, usualOf(next).intake.throttleArea));
  }
  if (isNew) next.start.advance = usual.start.advance;
  return next;
}
/** 気筒の並びを替える。`json` の全体がオブジェクトでなければ、何もしない（欄は押せない。設計書 11.4） */
export function changeLayout(json, to, isSame) {
  if (!isObject(json) || (isWhole(json) && layoutOf(json) === to)) return json;
  const { cylinders, rotor, ...rest } = json; const isRotary = to === 'rotary'; const usual = standard(isRotary ? 'rotary-1' : 'idle-1');
  // 替えた先の部品がもうあれば（`rotor` と `cylinders` の両方を書いたとき）、それを残す。無いか壊れていれば、標準の値で作る
  const isKept = isRotary ? isObject(rotor) : hasCylinders(json);
  const balancer = isObject(json.balancer) ? json.balancer : usual.balancer;
  let next = isKept
    ? { ...rest, ...(isRotary ? { rotor } : { cylinders }), balancer }
    : { ...rest, ...(isRotary ? { rotor: usual.rotor } : { cylinders: usual.cylinders }), intake: usual.intake, exhaust: usual.exhaust, balancer: { ...balancer, counterweight: usual.balancer.counterweight } };
  // ロータリーから替えたときは、標準のアイドルを、合計の排気量をそろえて分ける。ロータリーの出力軸 2 回転ぶんと同じ 250 cc になる（DEF-17）
  if (!isRotary && layoutOf(next) !== to) next = arrange(next, to, isKept && isSame);
  next = { ...next, intake: valveOf(next, 'intake'), exhaust: valveOf(next, 'exhaust') };
  if (!isObject(next.start)) next.start = standard(IDLES[kindOf(next)]).start;
  if (to !== '1') next = { ...next, balancer: { ...next.balancer, shaft: 0 }, start: { ...next.start, from: 'running' } };
  return fit(next);
}
/** 燃料を替える */
export const changeFuel = (json, to) => (!isObject(json) || (isWhole(json) && json.fuel === to) ? json : fit({ ...json, fuel: to }, json.fuel !== to));
/** 替えた後に違う項目（知らせに書くもの）。経路: 前 → 後 */
export function differences(before, after, path = '') {
  if (typeof before !== 'object' || typeof after !== 'object' || before === null || after === null) return Object.is(before, after) ? [] : [[path, before, after]];
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((key) => differences(before[key], after[key], path === '' ? key : `${path}.${key}`));
}
export const divided = (to) => divide(standard('idle-1'), to);
