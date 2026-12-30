// ほかの値で決まる範囲の、画面に書く端の数が、検査を通り、一つ外が断られるか（3bA-04・3bR-03・3bR-04、設計書 11.3・11.9、付録 I.7）。
// 使い方: node --import ./hooks.mjs check-limits.mjs random 秒 種 ｜ rod ｜ area ｜ rotary ｜ empty
import { build } from '../../src/share/experiment.ts';
import { rotarySizeOf } from '../../src/engine/definition/compile.ts';
import { compressionLimits } from '../../src/engine/rotary.ts';
import { down, limitsOf, rawLimitsOf, refuses, step, up } from './limits.mjs';
import { definitionOf, KINDS, randomOf } from './random.mjs';

const [what = 'random', ...rest] = process.argv.slice(2);
const full = (id) => ({ format: 'engine-lens-engine', version: 1, ...JSON.parse(JSON.stringify(build(id).engine.definition)) });
const counts = { 端: 0, 丸めただけで断られる: {}, 丸めただけでは一つ外も通る: {}, 出した数が断られる: {}, 出した数の一つ外も通る: {}, 数を出さない: {} };
const add = (kind, path) => { const name = path.join('.'); counts[kind][name] = (counts[kind][name] ?? 0) + 1; };
/** 1 つの定義の、すべての端を調べる。`only` があれば、その項目だけ */
function look(json, only) {
  const raws = rawLimitsOf(json);
  for (const [i, { path, digits, least, most, first }] of limitsOf(json).entries()) {
    if (only !== undefined && !only.includes(path.join('.'))) continue;
    if (first !== undefined) add('数を出さない', path);
    for (const [value, raw, way] of [[least, raws[i].least, 1], [most, raws[i].most, -1]]) {
      if (value === undefined || value === null) continue;
      counts.端 += 1; const plain = way === 1 ? up(raw, digits) : down(raw, digits);
      if (refuses(json, path, plain)) add('丸めただけで断られる', path); else if (!refuses(json, path, step(plain, -way, digits))) add('丸めただけでは一つ外も通る', path);
      if (refuses(json, path, value)) add('出した数が断られる', path); else if (!refuses(json, path, step(value, -way, digits))) add('出した数の一つ外も通る', path);
    }
  }
}
/** 圧縮比の下限が、ちょうど小数第 2 位の数になる形にする。3bA-04 の例は、この形 */
function aim(rotor, random) {
  const limit = (radius) => compressionLimits(rotarySizeOf({ ...rotor, radius })).flat;
  let [low, high] = [5 * rotor.eccentricity, 11 * rotor.eccentricity]; const target = up(limit(low + (high - low) * random()), 2); const rises = limit(high) > limit(low);
  if ((limit(low) - target) * (limit(high) - target) > 0) return;
  for (;;) { const middle = low + (high - low) / 2; if (middle <= low || middle >= high) break; if (limit(middle) < target === rises) low = middle; else high = middle; }
  rotor.radius = random() < 0.5 ? low : high;
}
let definitions = 0;
if (what === 'random') {
  const end = performance.now() + Number(rest[0] ?? 30) * 1000; const tools = randomOf(Number(rest[1] ?? 4242)); const { random } = tools;
  for (let i = 0; performance.now() < end; i += 1) {
    const kind = i % 2 === 0 ? 'rotary' : KINDS[(i >> 1) % 9]; const { json } = definitionOf(kind, tools);
    // 半分は、最後の桁まである数にする
    if (i % 4 < 2) { if ('rotor' in json) { json.rotor.radius *= 1 + random() * 1e-9; if (i % 8 === 0) aim(json.rotor, random); } else for (const each of json.cylinders) { each.bore *= 1 + 1e-10; each.stroke *= 1 + 1e-10; } }
    // 動かした値そのものが範囲の外なら、それで決まる範囲は無い（数を書かない）
    if (['bore', 'stroke'].some((key) => 'cylinders' in json && refuses(json, ['cylinders', key], json.cylinders[0][key])) || ('rotor' in json && refuses(json, ['rotor', 'radius'], json.rotor.radius))) continue;
    definitions += 1; look(json);
  }
} else if (what === 'rod') { // 行程 0.01 mm おき
  const json = full('idle-1'); for (let k = 2000; k <= 20000; k += 1) { definitions += 1; json.cylinders[0].stroke = k / 100; look(json, ['cylinders.rod']); }
} else if (what === 'area') { // 内径 0.05 mm おき
  const json = full('idle-1'); for (let k = 400; k <= 4000; k += 1) { definitions += 1; json.cylinders[0].bore = k / 20; look(json, ['intake.area', 'exhaust.area', 'intake.throttleArea']); }
} else if (what === 'rotary') { // 偏心量 0.01 mm おきと、開く角度 0.1° おき
  const json = full('rotary-1'); for (let k = 300; k <= 2500; k += 1) { definitions += 1; json.rotor.eccentricity = k / 100; json.rotor.radius = Math.max(json.rotor.eccentricity * 7, 20); look(json, ['rotor.radius', 'rotor.compressionRatio', 'intake.area', 'intake.throttleArea', 'exhaust.area']); }
  const other = full('rotary-1'); for (let k = 6400; k <= 8000; k += 1) { definitions += 1; other.exhaust.open = k / 10; look(other, ['exhaust.close']); }
} else { // 通る範囲が無いか、決まらないもの（3bR-04）
  const twin = full('twin-1'); twin.cylinders[0].bore = 20; twin.cylinders[1].bore = 200; twin.cylinders[1].stroke = 80;
  const show = (json) => limitsOf(json).map(({ path, least, most, first }) => `${path.join('.')}: ${least === undefined ? '数なし' : `${least}〜${most ?? '（上限なし）'}`}${first === undefined ? '' : `、先に ${first.join('.')}`}`).join('／');
  console.log(`内径 20 と 200 mm、行程も違う 2 気筒: ${show(twin)}`);
  for (const open of [640, 650, 735, 800]) { const json = full('rotary-1'); json.exhaust.open = open; console.log(`排気口が開く角度 ${open}°: ${show(json).split('／').slice(-2).join('／')}`); }
  // ほかに、範囲が空になる形が無いか。ロータリーの形 × 時期の格子
  let [shapes, empty, narrow] = [0, 0, Infinity]; const json = full('rotary-1');
  for (const e of [3, 8.6, 15, 25]) for (const times of [5, 6, 7, 9, 11]) for (const width of [15, 46.5, 200]) for (const open of [640, 680, 720, 760, 800]) for (const span of [365, 366, 380, 420, 450]) {
    Object.assign(json.rotor, { eccentricity: e, radius: Math.max(e * times, 20), width }); Object.assign(json.exhaust, { open, close: open + span }); shapes += 1;
    for (const { least, most, digits } of rawLimitsOf(json)) if (up(least, digits) > down(most, digits)) empty += 1; else narrow = Math.min(narrow, most / least);
  }
  console.log(`ロータリー ${shapes} 通り: 空の範囲 ${empty}、上限 ÷ 下限のいちばん小さいもの ${narrow.toFixed(3)}`);
}
if (definitions > 0) console.log(`${what}: 定義 ${definitions} 個。${JSON.stringify(counts)}`);
