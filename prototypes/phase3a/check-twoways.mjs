// 2 通りの計算を比べる（10.3）。それぞれが、出力軸 1,080° ごとの値を JSON で書く（書き出す先が無ければ、標準出力）。`node … check-twoways.mjs` を、CYCLE=1080 の有る・無しで 2 回動かし、diff.mjs で比べる
import { writeFileSync } from 'node:fs';
import { CYCLE } from '../../src/engine/units.ts';
import { advance, firstState, IS_LONG, rotary, rpmOf } from './model.mjs';

const out = process.argv[2];
const cases = { アイドル: {}, 全開: { start: { throttle: 1, load: 3 } }, 'ごく軽いはずみ車': { inertia: 0.004 }, 点火なし: { start: { spark: false } } };
const result = {};
for (const [name, options] of Object.entries(cases)) {
  const engine = rotary(options); let state = firstState(engine); const rows = [[...state.chambers.map((c) => [c.mass, c.energy, c.fuel]).flat(), rpmOf(engine, state)]]; let end = 'runs';
  while (rows.length <= 20) {
    const r = advance(engine, state); if (r.type !== 'moved') { end = r.type; break; }
    state = r.next;
    if (state.omega <= 0) { end = `${r.events.at(-1).kind} ${state.cycle} ${(state.angle / engine.k).toFixed(6)}`; break; }
    if (state.angle === 0) rows.push([...state.chambers.map((c) => [c.mass, c.energy, c.fuel]).flat(), rpmOf(engine, state), state.time]);
  }
  result[name] = { rows, end };
}
if (out === undefined) console.log(JSON.stringify(result)); else writeFileSync(out, JSON.stringify(result));
console.error(IS_LONG ? '1,080° のまま' : '720° に縮めて', CYCLE, Object.entries(result).map(([name, { rows, end }]) => `${name} ${rows.length - 1} サイクル ${end}`).join('、'));
