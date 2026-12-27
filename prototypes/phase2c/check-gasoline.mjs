// 試作のガソリンが、製品と同じになるか。idle-1 を 480 区間。
import { readFileSync } from 'node:fs';
import { compileEngine } from '../../src/engine/definition/compile.ts';
import * as product from '../../src/engine/index.ts';
import { advance, engineOf, initialState } from './model.mjs';
const json = JSON.parse(readFileSync(new URL('../../src/samples/idle-1.json', import.meta.url), 'utf8'));
const engine = compileEngine(json);
let a = product.initialState(engine);
let b = initialState(engineOf(json), { rpm: 1000, throttle: 0.124, advance: 10 });
let worst = 0;
for (let i = 0; i < 480; i += 1) {
  const result = product.advance(engine, a);
  a = result.section?.to ?? result.next ?? result.state ?? result.to; b = advance(engineOf(json), b).next;
  const [chamber] = a.chambers;
  worst = Math.max(worst, Math.abs(a.omega / b.omega - 1), Math.abs(chamber.energy / b.energy - 1), Math.abs(chamber.mass / b.mass - 1));
}
console.log('480 区間の、いちばん大きな違い（割合）', worst.toExponential(1), 'rpm', (b.omega * 30 / Math.PI).toFixed(1));
