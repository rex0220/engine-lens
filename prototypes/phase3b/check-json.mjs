// JSON の大きさと読む速さ、名前がいちばん長いときの URL（設計書 11.4・11.7、付録 I.5）。
// 使い方: node --import ./hooks.mjs check-json.mjs ［位置を求める読み取りのファイル。Watch Lens の src/ui/model/json-text.ts など］
import { readdirSync, readFileSync } from 'node:fs';
import { decodeShare } from '../../src/share/index.ts';
import { parseEngine } from '../../src/engine/index.ts';
import { named } from './share.mjs';
import { definitionOf, KINDS, randomOf } from './random.mjs';

const bytes = (text) => new TextEncoder().encode(text).length;
/** 名前 100 文字と、ID 20 文字を、どれも 3 バイトの文字にする */
const widest = (json) => ({ ...json, name: 'あ'.repeat(100), ...(json.cylinders === undefined ? {} : { cylinders: json.cylinders.map((each, i) => ({ ...each, id: 'い'.repeat(19) + i })) }) });
const texts = KINDS.flatMap((kind, k) => Array.from({ length: 100 }, (_, i) => widest(definitionOf(kind, randomOf(7000 + 100 * k + i)).json)));
console.log('通るか', texts.every((json) => parseEngine({ format: 'engine-lens-engine', version: 1, ...json }).ok));
const pretty = texts.map((json) => JSON.stringify({ format: 'engine-lens-engine', version: 1, ...json }, null, 2));
console.log(`字下げした JSON の最大 ${Math.max(...pretty.map(bytes))} バイト、1 行にした JSON の最大 ${Math.max(...texts.map((json) => bytes(JSON.stringify(json))))} バイト`);

const folder = new URL('../../tests/urls/', import.meta.url);
const rows = new Set(readdirSync(folder).flatMap((file) => readFileSync(new URL(file, folder), 'utf8').split('\n').filter((line) => line.startsWith('v=1&')).map((line) => line.split('\t')[0])));
let [most, over, bare, count] = [0, 0, 0, 0];
for (const row of rows) {
  const result = decodeShare(row); if (!result.ok) throw new Error(row);
  const own = named(widest(result.shared.engine.definition)); const length = row.length + 5 + own.length;
  const without = row.split('&').filter((part) => !part.startsWith('last=')).join('&').length + 5 + own.length;
  count++; most = Math.max(most, length); if (length > 2000) over++; bare = Math.max(bare, without);
}
console.log(`名前と ID がいちばん長いときの URL: 最大 ${most} 文字、2,000 を超える ${over} / ${count} 行、直前の区間を省けば最大 ${bare} 文字`);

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
