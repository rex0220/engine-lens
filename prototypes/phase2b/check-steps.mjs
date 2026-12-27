// 刻みと時間（付録 E.4）。使い方: check-steps.mjs same | fine | cost
import { readFileSync } from 'node:fs';
import { initialState as begin, parseEngine, advance as step } from '../../src/engine/index.ts';
import { COLD_START, DIESEL_IDLE, KNOCK, make } from './engines.mjs';
import { advance, count, engineOf, initialState, settle, tolerance } from './model.mjs';
const [, , mode] = process.argv;
if (mode === 'same') for (const id of ['idle-1', 'light-flywheel-1', 'kick-start-1', 'early-spark-1']) {
  const json = JSON.parse(readFileSync(new URL(`../../src/samples/${id}.json`, import.meta.url), 'utf8')); const { engine } = parseEngine(json); const mine = engineOf(json);
  let [a, b, worst, n] = [begin(engine), initialState(mine, json.start), 0, 0];
  for (; n < 480; n += 1) { const [x, y] = [step(engine, a), advance(mine, b)]; if (x.type !== 'moved' || y.type !== 'moved') { if (x.type !== y.type) worst = Infinity; break; } [a, b] = [x.next, y.next]; const gas = a.chambers[0]; worst = Math.max(worst, Math.abs(a.omega - b.omega) / Math.max(1, Math.abs(a.omega)), Math.abs(gas.energy - b.energy) / b.energy, Math.abs(gas.mass - b.mass) / b.mass); }
  console.log(id, n, '区間、違いの最大（割合）', worst.toExponential(1));
}
const all = [['ノッキング', KNOCK], ['ディーゼルのアイドル', DIESEL_IDLE], ['始動、圧縮比 18', { ...COLD_START, engine: { ...COLD_START.engine, ratio: 18 } }]];
if (mode === 'fine') for (const [name, { engine, start }] of all) {
  const [rough, fine] = [1e-10, 1e-13].map((value) => { tolerance.value = value; let state = initialState(make(engine), start); const lit = []; let worst = 0; const built = make(engine); for (let i = 0; i < 480; i += 1) { const result = advance(built, state); for (const event of result.events) if (['knock', 'ignition'].includes(event.kind)) lit.push(event.angle); worst = Math.max(worst, Math.abs(result.residual.gas), Math.abs(result.residual.mechanical)); state = result.next; } return { state, lit, worst }; });
  console.log(name, '着火', rough.lit.length, fine.lit.length, '回、角度の差の最大', Math.max(...rough.lit.map((angle, i) => Math.abs(angle - fine.lit[i]))).toExponential(1), '° 速さの差', (Math.abs(rough.state.omega - fine.state.omega) / fine.state.omega).toExponential(1), '収支', rough.worst.toExponential(1));
}
if (mode === 'cost') for (const [name, { engine, start }] of [['ノッキングを計算しない', { ...KNOCK, engine: { ...KNOCK.engine, octane: undefined } }], ...all]) { const built = make(engine); settle(built, start, 10); count.pairs = 0; const from = performance.now(); settle(built, start, 60); console.log(name, ((performance.now() - from) / 60 / 48).toFixed(3), 'ミリ秒/区間', (count.pairs / 60 / 48).toFixed(0), '組/区間'); }
