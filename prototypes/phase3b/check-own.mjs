// `own` の読み書き（SHR-07・SHR-02、設計書 11.7、付録 I.5）。往復で同じ定義になるか、書き換えたものを断るか。使い方: node --import ./hooks.mjs check-own.mjs 種類ごとの個数
import { parseEngine } from '../../src/engine/index.ts';
import { build } from '../../src/share/experiment.ts';
import { SAMPLE_IDS } from '../../src/samples/index.ts';
import { pack, readOwn, unpack, writeOwn } from './own.mjs';
import { definitionOf, KINDS, randomOf } from './random.mjs';

const NAMES = ['a', 'é', 'あ', '😀', 'A,b:c.d&e=f%20', '名'.repeat(100), '😀'.repeat(100), ' ', '"\\'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const all = [...SAMPLE_IDS.map((id) => ({ format: 'engine-lens-engine', version: 1, ...build(id).engine.definition })), ...KINDS.flatMap((kind, k) => Array.from({ length: Number(process.argv[2] ?? 200) }, (_, i) => definitionOf(kind, randomOf(31000 + 1000 * k + i)).json))];
let [round, named, ordered] = [0, 0, 0];
const reversed = (value) => (Array.isArray(value) ? value.map(reversed) : typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value).reverse().map(([key, each]) => [key, reversed(each)])) : value);
for (const [i, json] of all.entries()) {
  const definition = parseEngine(JSON.parse(JSON.stringify(json))).engine.definition;
  const text = writeOwn(definition); if (same(readOwn(text)?.definition, definition)) round += 1;
  // 項目の順を逆にした JSON でも、検査を通せば、同じ文字になる
  if (writeOwn(parseEngine(reversed(json)).engine.definition) === text) ordered += 1;
  const other = { ...json, name: NAMES[i % NAMES.length], ...(json.cylinders === undefined ? {} : { cylinders: json.cylinders.map((each, at) => ({ ...each, id: `${['x', '気筒', '😀', '1'][(i + at) % 4]}${at}` })) }) };
  const result = parseEngine(JSON.parse(JSON.stringify(other))); if (same(readOwn(writeOwn(result.engine.definition))?.definition, result.engine.definition)) named += 1;
}
console.log(`定義 ${all.length} 個: 往復で同じ ${round}、項目の順を逆にしても同じ文字 ${ordered}、名前と ID を替えても往復で同じ ${named}`);
const text = writeOwn(build('idle-1').engine.definition); const parts = text.split(',');
const bad = {
  '順を替える': [parts[1], parts[0], ...parts.slice(2)], '1 つ足りない': parts.slice(0, -1), '1 つ重なる': [...parts, parts.at(-1)], '知らない鍵': [...parts, 'x:1'], '版を書く': ['version:1', ...parts],
  '0 で埋めた数': parts.map((each) => (each === 'bore:70' ? 'bore:070' : each)), '指数の数': parts.map((each) => (each === 'bore:70' ? 'bore:7e1' : each)), '-0': parts.map((each) => (each === 'shaft:0' ? 'shaft:-0' : each)), '空の数': parts.map((each) => (each === 'shaft:0' ? 'shaft:' : each)),
  '% の書き方': parts.map((each) => (each === 'bore:70' ? 'bore:%370' : each)), '余ったビット': [`name:${pack('a').slice(0, 1)}R`, ...parts.slice(1)], 'UTF-8 でない': ['name:_w', ...parts.slice(1)], '= で埋める': [`${parts[0]}=`, ...parts.slice(1)], 'いつもの ID を書く': parts.flatMap((each) => (each.startsWith('mass:') ? [each, `ids:${pack('1')}`] : [each])),
  '範囲の外': parts.map((each) => (each === 'bore:70' ? 'bore:700' : each)), 'ロータリーの鍵を混ぜる': [...parts, 'width:20'],
};
console.log('断る:', Object.entries(bad).map(([name, each]) => `${name} ${readOwn(each.join()) === null ? '断る' : '★通る'}`).join('、'));
let [equal, tried] = [0, 0]; const { random } = randomOf(5);
for (let i = 0; i < 20000; i += 1) { const word = String.fromCodePoint(...Array.from({ length: 1 + Math.floor(random() * 6) }, () => { const code = Math.floor(random() * 0x110000); return code >= 0xd800 && code < 0xe000 ? 65 : code; })); tried += 1; if (pack(word) === Buffer.from(word, 'utf8').toString('base64url') && unpack(pack(word)) === word) equal += 1; }
console.log(`base64url: でたらめな文字 ${tried} 個のうち、Node.js のものと同じで、読み戻せる ${equal}`);
