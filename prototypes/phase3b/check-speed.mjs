// 1 回の変更で、検査と図の用意に何ミリ秒かかるか（BLD-04・BLD-09、付録 I.1）。使い方: node --import ./hooks.mjs check-speed.mjs
import { parseEngine } from '../../src/engine/index.ts';
import { bodyOf } from '../../src/ui/model/cutaway.ts';
import { rotaryBodyOf } from '../../src/ui/model/rotary.ts';
import { definitionOf, KINDS, randomOf } from './random.mjs';

const at = (list, share) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * share))].toFixed(2);
for (const [k, kind] of KINDS.entries()) {
  const [checks, bodies] = [[], []];
  for (let i = 0; i < 100; i += 1) {
    const text = JSON.stringify(definitionOf(kind, randomOf(5000 * k + i + 1)).json);
    let from = performance.now();
    const { engine } = parseEngine(JSON.parse(text));
    checks.push(performance.now() - from);
    from = performance.now();
    if (engine.rotor === null) bodyOf(engine);
    else rotaryBodyOf(engine);
    bodies.push(performance.now() - from);
  }
  console.log(`${kind}\t検査 中央 ${at(checks, 0.5)} 99% ${at(checks, 0.99)} 最大 ${at(checks, 1)}\t図の形 中央 ${at(bodies, 0.5)} 最大 ${at(bodies, 1)} ミリ秒`);
}
