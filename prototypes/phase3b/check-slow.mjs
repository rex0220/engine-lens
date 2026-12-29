// 検査（parseEngine）に、いちばん長くかかる定義を探す（BLD-09、付録 I.1）。使い方: node --import ./hooks.mjs check-slow.mjs 種類 種 個数
import { parseEngine } from '../../src/engine/index.ts';
import { definitionOf, randomOf } from './random.mjs';

const [kind, first, count] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
const tools = randomOf(first * 65537 + 7);
const times = [];
for (let i = 0; i < count; i += 1) {
  const { json } = definitionOf(kind, tools);
  const from = performance.now();
  parseEngine(json);
  times.push({ ms: performance.now() - from, json });
}
times.sort((a, b) => b.ms - a.ms);
console.log(`${kind} ${count} 個: 中央 ${times[count >> 1].ms.toFixed(1)}、99% ${times[Math.floor(count / 100)].ms.toFixed(0)}、最大 ${times.slice(0, 3).map(({ ms }) => ms.toFixed(0)).join('・')} ミリ秒`);
console.log('  ', JSON.stringify(times[0].json));
