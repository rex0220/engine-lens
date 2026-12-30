// エンジンが、「気筒の 180° ちょうどで点火済み」の状態を作ることがあるか（3bA-03、設計書 11.7、付録 I.1）。逆転しやすいように、軽いはずみ車と早い点火も混ぜる。
// 使い方: node --import ./hooks.mjs check-lit.mjs 種 秒
import { advance, cylinderAngle, initialState, parseEngine } from '../../src/engine/index.ts';
import { definitionOf, randomOf } from './random.mjs';

const [first, seconds] = [Number(process.argv[2] ?? 1), Number(process.argv[3] ?? 40)];
let [definitions, seen, back, lit] = [0, 0, 0, 0]; const end = performance.now() + seconds * 1000;
for (let i = 0; performance.now() < end; i += 1) for (const kind of ['gasoline', 'gasoline', 'belt', 'twin-360', 'twin-180', 'four', 'six']) {
  const { json } = definitionOf(kind, randomOf(first * 1000003 + i * 8 + definitions));
  if (i % 2 === 1) { json.crankshaft.inertia = 0.001 + 0.004 * (i % 7); json.start.advance = 60; json.start.spark = true; }
  const result = parseEngine(json); if (!result.ok) continue;
  const { engine } = result; let state = initialState(engine); definitions += 1;
  for (let n = 0; n < 200; n += 1) {
    const next = advance(engine, state); if (next.type !== 'moved') break;
    state = next.next;
    engine.chambers.forEach(({ delay }, k) => { if (cylinderAngle(state.angle, delay, engine.period) !== 180) return; seen += 1; if (state.omega < 0) back += 1; if (state.chambers[k].fired) lit += 1; });
  }
}
console.log(`種 ${first}: 定義 ${definitions} 個。気筒が 180° にいる状態 ${seen}（逆転中 ${back}）のうち、点火済み ${lit}`);
