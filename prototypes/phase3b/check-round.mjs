// 気筒の数を替えて「合計の排気量をそろえる」ときの丸め（設計書 11.3、付録 I.4）。使い方: node --import ./hooks.mjs check-round.mjs
// 丸めは「割合で 10 万分の 1 以内にある、いちばん桁の少ない数。同じ桁なら、いちばん近い数」。行って戻ると元の数に戻るか、排気量の合計がどれだけずれるかを見る。
import { parseEngine } from '../../src/engine/index.ts';
import { divide, LAYOUTS } from '../../src/share/layout.ts';
import { SAMPLES } from '../../src/samples/index.ts';
import { buildEngine, settingsOf } from '../../src/share/experiment.ts';
import { randomOf } from './random.mjs';

// 丸め方の案。`short`: 10 万分の 1 以内で、いちばん桁の少ない数。`near`: ふだんは LONG 桁。割合で WITHIN 以内に SHORT 桁までの数があれば、その数
const [KIND, LONG, SHORT, WITHIN] = [process.argv[2] ?? 'near', Number(process.argv[3] ?? 7), Number(process.argv[4] ?? 4), Number(process.argv[5] ?? 3e-6)];
export const short = (value) => {
  const last = KIND === 'short' ? 16 : SHORT; const within = KIND === 'short' ? 1e-5 : WITHIN;
  for (let digits = 1; digits <= last; digits++) { const each = Number(value.toPrecision(digits)); if (Math.abs(each - value) <= Math.abs(value) * within) return each; }
  return Number(value.toPrecision(LONG));
};
const NAMES = Object.keys(LAYOUTS);
/** 並びを替える。いまの 1 気筒を、合計が変わらないように、いまの数 → 1 → 次の数 と変える */
const change = (definition, from, to) => {
  const [a, b] = [LAYOUTS[from], LAYOUTS[to]]; const [scale, count] = [b.scale / a.scale, a.delays.length / b.delays.length];
  const [first] = definition.cylinders;
  return { ...definition,
    cylinders: b.delays.map((delay, i) => ({ ...first, id: String(i + 1), delay, bore: short(first.bore * scale), stroke: short(first.stroke * scale), rod: short(first.rod * scale), reciprocatingMass: short(first.reciprocatingMass * count) })),
    intake: { ...definition.intake, area: short(definition.intake.area * scale * scale), ...(definition.intake.throttleArea === undefined ? {} : { throttleArea: short(definition.intake.throttleArea * count) }) },
    exhaust: { ...definition.exhaust, area: short(definition.exhaust.area * scale * scale) } };
};
const numbers = (d) => [d.cylinders[0].bore, d.cylinders[0].stroke, d.cylinders[0].rod, d.cylinders[0].reciprocatingMass, d.intake.area, d.intake.throttleArea ?? 0, d.exhaust.area];
/** `look()` は 1 気筒の値だけを渡すことがあるので、合計は、並びの数から求める */
const total = (d, layout) => d.cylinders[0].bore ** 2 * d.cylinders[0].stroke * LAYOUTS[layout].delays.length;
let [ways, back, chains, chainBack, worst, longest] = [0, 0, 0, 0, 0, 0]; const failed = [];
const { random } = randomOf(31);
const look = (definition, name, digits, starts = NAMES) => {
  for (const from of starts) for (const to of NAMES) if (from !== to) {
    const there = change(definition, from, to); const again = change(there, to, from);
    ways++; const same = numbers(again).every((value, i) => value === numbers(definition)[i]); if (same) back++; else if (failed.length < 6) failed.push([name, digits, from, to, numbers(definition).join(' '), numbers(again).join(' ')].join(' | '));
    worst = Math.max(worst, Math.abs(total(there, to) / total(definition, from) - 1));
    longest = Math.max(longest, ...numbers(there).map((value) => String(value).length));
  }
};
for (const [id, sample] of Object.entries(SAMPLES)) { const json = sample.definition ?? sample; if (!('cylinders' in json)) continue; const layout = { 1: '1', 2: '2-360', 4: '4', 6: '6' }[json.cylinders.length]; const one = layout === '1' ? json : change(json, layout, '1'); look({ ...one, cylinders: [one.cylinders[0]] }, id, ''); }
console.log(`見本: ${ways} 通りのうち、行って戻ると元の数になる ${back}`);
// 「組み替え」で分けた定義（丸めていない数）を写したもの。近い数へ寄せるので、もとの長い数には戻らない（3bA-05）
{ const [before, was] = [ways, back]; let apart = 0;
  for (const id of ['idle-1', 'twin-1', 'four-1', 'six-1']) for (const layout of NAMES.filter((each) => each !== '1')) {
    const from = buildEngine(id, { ...settingsOf(id), layout, from: 'running', shaft: 0 }).engine.definition; look(from, id, '', [layout]);
    for (const to of NAMES) if (to !== layout) { const again = numbers(change(change(from, layout, to), to, layout)); apart = Math.max(apart, ...numbers(from).map((value, i) => (value === 0 ? 0 : Math.abs(again[i] / value - 1)))); }
  }
  console.log(`組み替えで分けた定義: ${ways - before} 通りのうち、元の数になる ${back - was}。違いの最大 ${(apart * 1e6).toFixed(2)} ppm`); }
for (const digits of [3, 4, 5, 6]) {
  const [before, was] = [ways, back];
  for (let i = 0; i < 2000; i++) { const pick = (low, high) => Number((low + (high - low) * random()).toPrecision(digits)); const bore = pick(30, 150);
    look({ cylinders: [{ bore, stroke: pick(30, 150), rod: pick(150, 400), reciprocatingMass: pick(0.05, 2) }], intake: { area: pick(100, 900), throttleArea: pick(50, 600) }, exhaust: { area: pick(100, 900) } }, 'でたらめ', digits); }
  console.log(`${digits} 桁の数: ${ways - before} 通りのうち、元の数になる ${back - was}`);
}
for (let i = 0; i < 2000; i++) { const pick = (low, high) => Number((low + (high - low) * random()).toPrecision(3)); let each = { cylinders: [{ bore: pick(30, 150), stroke: pick(30, 150), rod: pick(150, 400), reciprocatingMass: pick(0.05, 2) }], intake: { area: pick(100, 900), throttleArea: pick(50, 600) }, exhaust: { area: pick(100, 900) } };
  const start = numbers(each); const path = ['1', '2-180', '4', '6', '1']; for (let k = 1; k < path.length; k++) each = change(each, path[k - 1], path[k]); chains++; if (numbers(each).every((value, k) => value === start[k])) chainBack++; }
console.log(`1 → 2 → 4 → 6 → 1（3 桁）: ${chains} のうち、元の数になる ${chainBack}`);
console.log(`合計の排気量のずれの最大 ${(worst * 1e6).toFixed(1)} ppm、数の長さの最大 ${longest} 文字`);
if (process.argv[6]) console.log(failed.join('\n'));
const idle = SAMPLES['idle-1'].definition ?? SAMPLES['idle-1'];
for (const to of ['2-180', '4', '6']) { const each = change(idle, '1', to); const cylinder = each.cylinders[0]; const parsed = parseEngine({ format: 'engine-lens-engine', version: 1, ...each }); console.log(to, JSON.stringify(cylinder), JSON.stringify(each.intake), parsed.ok ? '検査を通る' : parsed.diagnostics.map(({ message }) => message).join('／')); }
void divide;
