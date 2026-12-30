// 「作る」の欄で、気筒の並びと燃料を替えたときの、定義の直し方の案（BLD-02、設計書 11.3、付録 I.4・I.7）。
import { divide, LAYOUTS } from '../../src/share/layout.ts';
import { SAMPLES } from '../../src/samples/index.ts';

/** 換算した数の丸め（AD-62）。7 桁。100 万分の 3 以内に 4 桁までの数があれば、その数 */
export function near(value) {
  for (let digits = 1; digits <= 4; digits += 1) { const each = Number(value.toPrecision(digits)); if (Math.abs(each - value) <= Math.abs(value) * 3e-6) return each; }
  return Number(value.toPrecision(7));
}
const standard = (id) => structuredClone(SAMPLES[id].definition);
const IDLES = { gasoline: 'idle-1', diesel: 'diesel-idle-1', hydrogen: 'hydrogen-idle-1' };
export const layoutOf = (json) => ('rotor' in json ? 'rotary' : Object.keys(LAYOUTS).find((id) => LAYOUTS[id].delays.length === json.cylinders.length && LAYOUTS[id].delays.every((delay, i) => delay === json.cylinders[i].delay)));
const pistonAreaOf = ({ cylinders: [{ bore }] }) => (Math.PI * bore ** 2) / 4;
const faceOf = ({ rotor: { radius, width } }) => Math.sqrt(3) * radius * width;

/** 残る気筒の ID はそのまま。増える気筒は、その番号。もう使われていれば、使われていない、いちばん小さい数 */
function idsFor(cylinders, count) {
  const ids = cylinders.slice(0, count).map(({ id }) => id);
  for (let i = ids.length; i < count; i += 1) { let next = i + 1; for (let k = 1; ids.includes(String(next)); k += 1) next = k; ids.push(String(next)); }
  return ids;
}
/** 部品を、その並びにする。`isSame` なら 1 気筒の大きさをそのまま、でなければ、合計の排気量をそろえる */
function arrange(json, to, isSame) {
  const [first] = json.cylinders; const { delays, scale } = LAYOUTS[to];
  const was = LAYOUTS[layoutOf(json)] ?? { delays: json.cylinders, scale: json.cylinders.length ** (-1 / 3) };
  const size = isSame ? 1 : scale / was.scale; const share = isSame ? 1 : was.delays.length / delays.length;
  const by = (value, times) => (times === 1 ? value : near(value * times));
  const ids = idsFor(json.cylinders, delays.length); const { throttleArea } = json.intake;
  return {
    ...json,
    cylinders: delays.map((delay, i) => ({ ...first, id: ids[i], bore: by(first.bore, size), stroke: by(first.stroke, size), rod: by(first.rod, size), reciprocatingMass: by(first.reciprocatingMass, share), delay })),
    intake: { ...json.intake, area: by(json.intake.area, size * size), ...(throttleArea === undefined ? {} : { throttleArea: by(throttleArea, share) }) },
    exhaust: { ...json.exhaust, area: by(json.exhaust.area, size * size) },
  };
}
/** いまの燃料で書けない項目を消し、足りない項目を足す。並びを替えた後にも、必ず通す（3bA-06）。`isNew` なら、燃料を替えたところなので、時期も標準にする */
function fit(json, isNew = false) {
  const usual = standard(IDLES[json.fuel]); const next = structuredClone(json);
  const drop = (holder, ...keys) => { for (const key of keys) delete holder[key]; };
  if (json.fuel !== 'gasoline' || layoutOf(json) !== '1') drop(next, 'octane', 'belt');
  if (json.fuel !== 'diesel') drop(next, 'wallTemperature'); else next.wallTemperature ??= usual.wallTemperature;
  if (json.fuel !== 'hydrogen') drop(next, 'supply', 'hotSpot'); else { next.supply ??= usual.supply; next.hotSpot ??= usual.hotSpot; }
  if (json.fuel === 'diesel') { drop(next.intake, 'throttleArea'); drop(next.start, 'throttle', 'spark'); next.start.amount ??= usual.start.amount; next.start.injection ??= usual.start.injection; }
  else {
    drop(next.start, 'amount', 'injection'); next.start.throttle ??= usual.start.throttle; next.start.spark ??= usual.start.spark;
    // 面積は、ピストン（1 室の壁）に対する割合を、標準と同じにする。大きさが違っても、範囲の中に入る
    if (next.intake.throttleArea === undefined) {
      const [own, of] = 'rotor' in next ? [faceOf(next), faceOf(standard('rotary-1'))] : [pistonAreaOf(next), pistonAreaOf(usual)];
      const { throttleArea } = 'rotor' in next ? standard('rotary-1').intake : usual.intake;
      next.intake.throttleArea = near((throttleArea * own) / of);
    }
  }
  if (isNew) next.start.advance = usual.start.advance;
  return next;
}
/** 気筒の並びを替える */
export function changeLayout(json, to, isSame) {
  const from = layoutOf(json); if (from === to) return json;
  let next = json;
  if (to === 'rotary') {
    const { rotor, intake, exhaust, balancer } = standard('rotary-1'); const { cylinders, ...rest } = json;
    next = { ...rest, rotor, intake, exhaust, balancer: { ...json.balancer, counterweight: balancer.counterweight } };
  } else if (from === 'rotary') {
    // 標準のアイドルを、合計の排気量をそろえて分けたもの。ロータリーの出力軸 2 回転ぶんと同じ 250 cc になる（DEF-17）
    const { cylinders, intake, exhaust, balancer } = standard('idle-1'); const { rotor, ...rest } = json;
    next = arrange({ ...rest, cylinders, intake, exhaust, balancer: { ...json.balancer, counterweight: balancer.counterweight } }, to, false);
  } else next = arrange(json, to, isSame);
  if (to !== '1') next = { ...next, balancer: { ...next.balancer, shaft: 0 }, start: { ...next.start, from: 'running' } };
  return fit(next);
}
/** 燃料を替える */
export const changeFuel = (json, to) => (json.fuel === to ? json : fit({ ...json, fuel: to }, true));
/** 替えた後に違う項目（知らせに書くもの）。経路: 前 → 後 */
export function differences(before, after, path = '') {
  if (typeof before !== 'object' || typeof after !== 'object' || before === null || after === null) return Object.is(before, after) ? [] : [[path, before, after]];
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((key) => differences(before[key], after[key], path === '' ? key : `${path}.${key}`));
}
export const divided = (to) => divide(standard('idle-1'), to);
