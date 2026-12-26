// 並びごとの、落ち着くまで・揺れ・収支・時間。使い方: node --import ./hooks.mjs check-layouts.mjs <並び>
import { readFileSync } from 'node:fs';
import { advance, count, engineOf, initialState, isStopped, kinetic, pressureOf, localOf } from './model.mjs';

const json = JSON.parse(readFileSync(new URL('../../src/samples/idle-1.json', import.meta.url), 'utf8'));
const layout = process.argv[2];
const rpmOf = (w) => (w * 30) / Math.PI;
/** 1 サイクルずつ進め、平均の回転数・揺れ・最高圧力を返す */
function* cycles(engine, state, limits) {
  for (;;) {
    let [max, min, seconds, top, error, chamberError] = [0, Infinity, state.time, 0, 0, 0];
    for (let i = 0; i < 48; i += 1) {
      const result = advance(engine, state, limits);
      if (result.type !== 'moved') return;
      state = result.next;
      const { mechanical: m, chambers } = result.balance;
      error = Math.max(error, Math.abs(m.error) / m.scale);
      for (const c of chambers) chamberError = Math.max(chamberError, Math.abs(c.error) / c.scale);
      max = Math.max(max, state.omega); min = Math.min(min, state.omega);
      state.chambers.forEach((c, j) => { top = Math.max(top, pressureOf(engine.gas, c.energy, engine.chambers[j].shapeAt(localOf(state.angle, engine.chambers[j].delay)).volume)); });
      if (state.omega === 0) { yield { state, zero: true }; return; }
    }
    seconds = state.time - seconds;
    yield { state, rpm: 120 / seconds, ripple: (100 * (max - min)) / ((4 * Math.PI) / seconds), top, error, chamberError };
  }
}
const engine = engineOf(json, layout);
let began = performance.now();
const first = initialState(engine);
console.log(`== ${layout}　初めの状態を作る ${(performance.now() - began).toFixed(1)} ms`);
console.log('  初めの各気筒の圧力（MPa）', first.chambers.map((c, j) => (pressureOf(engine.gas, c.energy, engine.chambers[j].shapeAt(localOf(0, engine.chambers[j].delay)).volume) / 1e6).toFixed(3)).join(' '), '燃えている', first.chambers.map((c) => (c.burn ? 1 : 0)).join(''));
const run = []; let last;
for (const cycle of cycles(engine, first)) { run.push(cycle); last = cycle; if (run.length === 60) break; }
const final = last.rpm;
console.log('  回転数', run.slice(0, 6).map(({ rpm }) => rpm?.toFixed(0)).join(' '), '… 60 サイクル目', final?.toFixed(2), `1% 以内に落ち着くのは ${run.findIndex((_, i) => run.slice(i).every(({ rpm }) => Math.abs(rpm / final - 1) < 0.01)) + 1} サイクル目`);
console.log(`  揺れ ${last.ripple.toFixed(2)}%（15° ごとの値から）、最高圧力 ${(last.top / 1e6).toFixed(2)} MPa、収支の残り 機械 ${Math.max(...run.map((r) => r.error)).toExponential(1)}・作動室 ${Math.max(...run.map((r) => r.chamberError)).toExponential(1)}`);
let state = last.state; count.pairs = 0; began = performance.now();
for (let i = 0; i < 2400; i += 1) state = advance(engine, state).next;
const each = (performance.now() - began) / 2400;
console.log(`  1 区間 ${(each * 1000).toFixed(0)} µs（組 ${(count.pairs / 2400).toFixed(1)}）、100 サイクル ${((each * 4800) / 1000).toFixed(2)} 秒`);
// 8 分の 1 の刻みとの差（ENG-05）
const rpmAfter = (limits) => { let r; let k = 0; for (const c of cycles(engine, first, limits)) { r = c.rpm; if ((k += 1) === 30) break; } return r; };
const [usual, fine] = [rpmAfter(), rpmAfter({ angle: 0.25 / 8, time: 5e-5 / 8 })];
console.log(`  30 サイクル後の回転数の、8 分の 1 の刻みとの差 ${((100 * Math.abs(usual - fine)) / fine).toExponential(1)}%`);
// 摩擦と発熱の 9 通り（TST-03）
const outcomes = [];
for (const f of [0.9, 1, 1.1]) for (const h of [0.9, 1, 1.1]) {
  const varied = { ...engine, friction: engine.friction * f, frictionPerSpeed: engine.frictionPerSpeed * f, fuel: { ...engine.fuel, heat: engine.fuel.heat * h } };
  let k = 0; let r; for (const c of cycles(varied, initialState(varied))) { r = c; if ((k += 1) === 30) break; }
  outcomes.push(r.zero ? '止' : r.rpm.toFixed(0));
}
console.log('  摩擦と発熱の 9 通り', outcomes.join(' '));
