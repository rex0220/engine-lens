// 絞りの分け方で、並びの比べがどう変わるか（2aA-02）。使い方: node --import ./hooks.mjs check-split.mjs <並び>
import { readFileSync } from 'node:fs';
import { advance, engineOf, initialState, LAYOUTS } from './model.mjs';

const json = JSON.parse(readFileSync(new URL('../../src/samples/idle-1.json', import.meta.url), 'utf8'));
const layout = process.argv[2];
const { delays: { length: n }, scale: k } = LAYOUTS[layout];
for (const [name, options] of [
  ['絞りも弁と同じ k² 倍（設計 0.25）', { throttle: k * k }],
  ['絞りの合計を同じにする（設計 0.26）', {}],
  ['さらに、壁の面積の合計も同じにする', { wall: k }], // 1 気筒の壁は k² 倍なので、合計は n·k² = 1/k 倍
]) {
  const engine = engineOf(json, layout, options);
  let state = initialState(engine);
  let [rpm, ripple] = [0, 0];
  for (let cycle = 0; cycle < 60; cycle += 1) {
    const { time } = state;
    let [max, min] = [0, Infinity];
    for (let i = 0; i < 48; i += 1) { state = advance(engine, state).next; max = Math.max(max, state.omega); min = Math.min(min, state.omega); }
    rpm = 120 / (state.time - time);
    ripple = (100 * (max - min)) / ((rpm * Math.PI) / 30);
  }
  console.log(`${layout.padEnd(6)} 絞りの合計 ${(json.intake.throttleArea * (options.throttle ?? 1 / n) * n).toFixed(1)} mm²  ${rpm.toFixed(0)} rpm  揺れ ${ripple.toFixed(2)}%  ${name}`);
}
