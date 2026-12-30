// 手で書いた、壊れた JSON から並びと燃料を替えても、例外を出さないか（3bR-01、設計書 11.3・11.9、付録 I.7）。使い方: node --import ./hooks.mjs check-broken.mjs 番目 いくつに分けるか
import { parseEngine } from '../../src/engine/index.ts';
import { build } from '../../src/share/experiment.ts';
import { LAYOUT_IDS } from '../../src/share/layout.ts';
import { changeFuel, changeLayout, isWhole } from './change.mjs';

const FUELS = ['gasoline', 'diesel', 'hydrogen'];
const json = (id) => ({ format: 'engine-lens-engine', version: 1, ...JSON.parse(JSON.stringify(build(id).engine.definition)) });
/** 形と範囲だけを調べる。名前を空にして、わざと誤りを 1 つ入れ、時間のかかる初めの状態は作らない */
const errorsOf = (each) => { const result = parseEngine({ ...JSON.parse(JSON.stringify(each)), name: '' }); return result.ok ? [] : result.diagnostics.filter(({ kind, where }) => kind === 'error' && where !== 'name').map(({ where, message }) => `${where} ${message}`); };
const [turn, turns] = [Number(process.argv[2] ?? 0), Number(process.argv[3] ?? 1)];

const BROKEN = [null, [], {}, 3, '70', true, Infinity, undefined];
const PARTS = ['cylinders', 'rotor', 'intake', 'exhaust', 'balancer', 'start'];
const leavesOf = (value, path = []) => (typeof value === 'object' && value !== null ? [path, ...Object.entries(value).flatMap(([key, each]) => leavesOf(each, [...path, key]))] : [path]);
const put = (from, path, value) => { if (path.length === 0) return value; const next = structuredClone(from); let holder = next; for (const key of path.slice(0, -1)) holder = holder[key]; if (value === undefined) delete holder[path.at(-1)]; else holder[path.at(-1)] = value; return next; };
const at = (from, path) => path.reduce((each, key) => each?.[key], from);
const result = { 替えた数: 0, 例外: 0, 元が書き換わった: 0, 直らない部品: 0, 空の部品: 0, 両方を書いた形: 0, 数に変わった文字: 0 }; const samples = [];
const note = (kind, ...rest) => { result[kind] += 1; if (kind !== '空の部品' && kind !== '両方を書いた形' && samples.length < 12) samples.push([kind, ...rest].map((each) => (typeof each === 'string' ? each : JSON.stringify(each))).join(' ')); };
const FROMS = ['idle-1', 'kick-start-1', 'knock-1', 'belt-1', 'diesel-idle-1', 'hydrogen-idle-1', 'twin-1', 'rotary-1'].map(json);
const both = { ...FROMS[0], rotor: FROMS.at(-1).rotor };
for (const [i, from] of [...FROMS, both].entries()) if (i % turns === turn) for (const path of leavesOf(from)) for (const value of BROKEN) {
  const broken = put(from, path, value); const text = JSON.stringify(broken);
  for (const [name, to, change] of [...LAYOUT_IDS.flatMap((layout) => [true, false].map((isSame) => ['並び', layout, (each) => changeLayout(each, layout, isSame)])), ...[...FUELS, 'なし'].map((fuel) => ['燃料', fuel, (each) => changeFuel(each, fuel)])]) {
    result.替えた数 += 1; let next;
    try { next = change(broken); } catch (error) { note('例外', name, to, path, value ?? null, error.message); continue; }
    if (JSON.stringify(broken) !== text) note('元が書き換わった', path);
    if (next === broken) { if (name === '並び' && path.length === 1 && PARTS.includes(path[0]) && !isWhole(broken)) note('直らない部品', to, path, value ?? null, '何も変わらない'); continue; }
    // 部品のまるごとが壊れていて、並びを替えたなら、その部品の誤りは残らない。`{}` は、項目が足りないだけなので、別に数える。`rotor` と `cylinders` の両方を書いたときの吸気と排気は、どちらの形のものか分からないので、残して検査に出す
    if (name === '並び' && path.length === 1 && PARTS.includes(path[0])) { const errors = errorsOf(next); if (errors.length > 0) note(JSON.stringify(value) === '{}' && errors.every((each) => each.includes('項目がありません')) ? '空の部品' : from === both ? '両方を書いた形' : '直らない部品', to, path, value ?? null, errors.join('／')); }
    // 2 番から後の気筒は、1 番と同じ値にそろう（11.3）ので、見ない
    if (value === '70' && path.length > 1 && !(path[0] === 'cylinders' && path[1] !== '0') && typeof at(from, path) === 'number' && at(next, path) !== '70') {
      // 数の代わりに文字を書いた項目は、文字のまま残るか、標準の値になるか、消える。換算した数にはならない
      const usual = at(change(from), path); if (at(next, path) !== usual || (name === '並び' && to !== 'rotary' && from.rotor === undefined && path[0] !== 'start' && path.at(-1) !== 'delay' && path.at(-1) !== 'shaft' && at(next, path) !== undefined)) note('数に変わった文字', name, to, path, at(next, path) ?? null);
    }
  }
}
console.log(`壊れた JSON: ${JSON.stringify(result)}`); if (samples.length) console.log(samples.join('\n'));
const start = json('idle-1'); if (turn === 0) for (const [name, broken] of Object.entries({ 'cylinders:[null]': { ...start, cylinders: [null] }, 'intake が無い': put(start, ['intake'], undefined), 'bore:"70"': put(start, ['cylinders', '0', 'bore'], '70') })) { const next = changeLayout(broken, '4', false); console.log(`${name} → 直列 4 気筒: ${errorsOf(next).join('／') || 'エラーなし'}。内径 ${JSON.stringify(next.cylinders[0].bore)}、吸気の面積 ${next.intake.area}`); }
