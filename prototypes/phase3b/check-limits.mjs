// 画面に出す範囲の端の数を、そのまま入れると、検査を通るか（3bA-04、設計書 11.3・11.9、付録 I.7）。もとの値を長い小数にして、最後の桁の丸めが効くようにする。
// 使い方: node --import ./hooks.mjs check-limits.mjs 秒
import { parseEngine } from '../../src/engine/index.ts';
import { MM2, rotarySizeOf } from '../../src/engine/definition/compile.ts';
import { compressionLimits, mouthAreaOf, wallFaceOf } from '../../src/engine/rotary.ts';
import { definitionOf, KINDS, randomOf } from './random.mjs';

const down = (value, digits) => Math.floor(value * 10 ** digits) / 10 ** digits;
const up = (value, digits) => Math.ceil(value * 10 ** digits) / 10 ** digits;
const put = (json, path, value) => { const next = structuredClone(json); const [group, key] = path; if (group === 'cylinders') for (const each of next.cylinders) each[key] = value; else next[group][key] = value; return next; };
/** その値にしたときに、その項目が断られるか。ほかの項目の誤りは見ない */
// 名前を空にして、わざと誤りを 1 つ入れておく。範囲だけを調べ、初めの状態は作らないので、速い
const refuses = (json, path, value) => { const result = parseEngine({ ...put(json, path, value), name: '' }); return !result.ok && result.diagnostics.some(({ where }) => where.replace(/\[\d\]/, '') === path.join('.')); };
/** 出す数の案。検査に通し、断られたら、最小の桁だけ内側へ */
const inside = (json, path, value, digits, way) => (refuses(json, path, value) ? Number((value + way * 10 ** -digits).toFixed(digits)) : value);

function limitsOf(json) {
  if ('rotor' in json) {
    const { eccentricity: e, radius, width } = json.rotor; const size = rotarySizeOf({ eccentricity: e, radius, width });
    const [ratio, face, mouth] = [compressionLimits(size), wallFaceOf(size) / MM2, mouthAreaOf(size, json.exhaust.open, json.exhaust.close) / MM2];
    return [[['rotor', 'radius'], Math.max(5 * e, 20), Math.min(11 * e, 250), 1], [['rotor', 'compressionRatio'], Math.max(ratio.flat, 4), Math.min(ratio.touching, 25), 2], [['intake', 'area'], face * 0.005, face * 0.15, 1], [['intake', 'throttleArea'], face * 0.00005, face * 0.15, 1], [['exhaust', 'area'], face * 0.005, Math.min(mouth, face * 0.15), 1]];
  }
  const { bore, stroke } = json.cylinders[0]; const piston = (Math.PI * bore ** 2) / 4;
  return [[['cylinders', 'rod'], stroke, 5 * stroke, 1], [['intake', 'area'], piston * 0.01, piston * 0.3, 1], [['exhaust', 'area'], piston * 0.01, piston * 0.3, 1], ...(json.fuel === 'diesel' ? [] : [[['intake', 'throttleArea'], piston * 0.0001, piston * 0.3, 1]])];
}
/** 圧縮比の下限が、ちょうど小数第 2 位の数になる形にする。3bA-04 の例は、この形 */
function aim(rotor) {
  const limit = (radius) => compressionLimits(rotarySizeOf({ ...rotor, radius })).flat;
  let [low, high] = [5 * rotor.eccentricity, 11 * rotor.eccentricity]; const target = up(limit(low + (high - low) * random()), 2); const rises = limit(high) > limit(low);
  if ((limit(low) - target) * (limit(high) - target) > 0) return;
  for (;;) { const middle = low + (high - low) / 2; if (middle <= low || middle >= high) break; if (limit(middle) < target === rises) low = middle; else high = middle; }
  rotor.radius = random() < 0.5 ? low : high;
}
const end = performance.now() + Number(process.argv[2] ?? 30) * 1000; const tools = randomOf(4242); const { random } = tools;
let [definitions, ends] = [0, 0]; const [before, after] = [{}, {}];
for (let i = 0; performance.now() < end; i += 1) {
  const kind = i % 2 === 0 ? 'rotary' : KINDS[(i >> 1) % 5]; const { json } = definitionOf(kind, tools);
  // 最後の桁まである数にする
  if ('rotor' in json) { json.rotor.radius *= 1 + random() * 1e-9; if (i % 4 === 0) aim(json.rotor); } else json.cylinders[0].bore *= 1 + random() * 1e-9;
  definitions += 1;
  for (const [path, least, most, digits] of limitsOf(json)) for (const [value, way] of [[least === null ? null : up(least, digits), 1], [down(most, digits), -1]]) {
    if (value === null) continue;
    ends += 1; const name = path.join('.');
    if (refuses(json, path, value)) before[name] = (before[name] ?? 0) + 1;
    if (refuses(json, path, inside(json, path, value, digits, way))) after[name] = (after[name] ?? 0) + 1;
  }
}
console.log(`定義 ${definitions} 個、端 ${ends} 個: 丸めただけで断られる ${JSON.stringify(before)}、検査に通して直した後 ${JSON.stringify(after)}`);
// 3bA-04 の例
const rotary = definitionOf('rotary', randomOf(1)).json; Object.assign(rotary.rotor, { eccentricity: 8.6, radius: 53.11116703222552, width: 46.5 });
const least = up(compressionLimits(rotarySizeOf(rotary.rotor)).flat, 2); console.log(`3bA-04 の例: 丸めただけの下限 ${least} は${refuses(rotary, ['rotor', 'compressionRatio'], least) ? '断られる' : '通る'}。出す数 ${inside(rotary, ['rotor', 'compressionRatio'], least, 2, 1)}`);
