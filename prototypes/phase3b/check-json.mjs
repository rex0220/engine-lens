// JSON の大きさと読む速さ、名前がいちばん長いときの URL（設計書 11.4・11.7、付録 I.5）。
// 使い方: node --import ./hooks.mjs check-json.mjs ［位置を求める読み取りのファイル。Watch Lens の src/ui/model/json-text.ts など］
import { parseEngine } from '../../src/engine/index.ts';
import { writeOwn } from './own.mjs';
import { rows } from './rows.mjs';
import { definitionOf, KINDS, randomOf } from './random.mjs';

const bytes = (text) => new TextEncoder().encode(text).length;
/** 名前 100 文字と、互いに違う ID 20 文字を、どれも `letter` にする */
const widest = (json, letter = 'あ', last = 'かきくけこさ') => ({ ...json, name: letter.repeat(100), ...(json.cylinders === undefined ? {} : { cylinders: json.cylinders.map((each, i) => ({ ...each, id: letter.repeat(19) + [...last][i] })) }) });
const texts = KINDS.flatMap((kind, k) => Array.from({ length: 100 }, (_, i) => widest(definitionOf(kind, randomOf(7000 + 100 * k + i)).json, ...(i % 2 === 0 ? [] : ['😀', '😁😂😃😄😅😆']))));
console.log('通るか', texts.every((json) => parseEngine({ format: 'engine-lens-engine', version: 1, ...json }).ok));
const pretty = texts.map((json) => JSON.stringify({ format: 'engine-lens-engine', version: 1, ...json }, null, 2));
console.log(`字下げした JSON の最大 ${Math.max(...pretty.map(bytes))} バイト、1 行にした JSON の最大 ${Math.max(...texts.map((json) => bytes(JSON.stringify(json))))} バイト`);

// 公開した URL の一覧の 1 行ずつで、名前と ID をいちばん長くしたとき、2,000 文字に収まるか（SHR-06・SHR-07）
for (const [name, letter, last] of [['3 バイトの文字', 'あ', 'かきくけこさ'], ['4 バイトの文字（絵文字）', '😀', '😁😂😃😄😅😆']]) {
  const sizes = rows.map(({ row, bare, definition }) => { const own = 5 + writeOwn(widest(definition, letter, last)).length; return [row.length + own, bare.length + own]; });
  const [fits, cut, never] = [sizes.filter(([all]) => all <= 2000), sizes.filter(([all, bare]) => all > 2000 && bare <= 2000), sizes.filter(([, bare]) => bare > 2000)].map((each) => each.length);
  console.log(`${name}: そのまま収まる ${fits}、直前の記録を省けば収まる ${cut}、省いても超える ${never} / ${rows.length} 行。最大 ${Math.max(...sizes.map(([all]) => all))} 文字、省いて最大 ${Math.max(...sizes.map(([, bare]) => bare))} 文字`);
}

if (process.argv[2]) {
  const { readJson } = await import(process.argv[2]);
  for (const size of [2, 4, 8, 16, 32, 64]) {
    const text = `{"a":[${Array.from({ length: Math.floor((size * 1024 - 10) / 8) }, (_, i) => `[${i % 10},{}]`).join()}]}`.slice(0); const times = [];
    for (let i = 0; i < 30; i++) { const from = performance.now(); readJson(text); times.push(performance.now() - from); }
    times.sort((a, b) => a - b); console.log(`${(bytes(text) / 1024).toFixed(1)} KB: 読み取り 中央 ${times[15].toFixed(2)} ms、最大 ${times[29].toFixed(2)} ms`);
  }
  // 検査の知らせが、いちばん多くなるもの
  for (const n of [6, 100, 1000]) { const bad = { format: 'engine-lens-engine', version: 1, cylinders: Array.from({ length: n }, () => ({ x: 1 })) }; const from = performance.now(); const result = parseEngine(bad); console.log(`気筒 ${n} 個の誤り: 知らせ ${result.diagnostics.length} 件、${(performance.now() - from).toFixed(2)} ms、${bytes(JSON.stringify(bad))} バイト`); }
}
