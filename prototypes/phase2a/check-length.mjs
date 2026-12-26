// 6 気筒の状態を URL に書いたときの長さ（2aA-01）。使い方: node --import ./hooks.mjs check-length.mjs
import { readFileSync } from 'node:fs';
import { restoreState } from '../../src/engine/index.ts';
import { advance, engineOf, initialState, LAYOUTS, localOf } from './model.mjs';

const json = JSON.parse(readFileSync(new URL('../../src/samples/idle-1.json', import.meta.url), 'utf8'));
const text = ({ cycle, angle, omega, time, cycleEnergy, chambers, controls: c }) => [cycle, angle, omega, time, cycleEnergy, ...chambers.flatMap((q) => [q.mass, q.energy, q.fuel, Number(q.fired), q.burn?.age ?? '', q.burn?.duration ?? '']), c.throttle, c.load, c.advance, Number(c.spark)].join();

// 検査を通る、いちばん長い書き方に近いもの。すべての気筒が燃えていて、どの数も桁が多い
const [tiny, some] = [1.2345678901234567e-100, 0.0000012345678901234567];
const content = { mass: some, energy: 0.12345678901234567, fuel: tiny, fired: true, burn: { age: tiny, duration: 0.00012345678901234567 } };
const extreme = { cycle: -1e9, angle: 345, omega: -tiny, time: tiny, cycleEnergy: some, chambers: Array(6).fill(content), controls: { throttle: tiny, load: tiny, advance: -tiny, spark: true } };
const engine = engineOf(json, '6');
// 製品の検査は 1 気筒ぶんなので、気筒ごとに、その気筒の角度で通す
const passes = LAYOUTS[6].delays.every((delay) => restoreState({ ...engine, chambers: [engine.chambers[0]] }, { ...extreme, angle: localOf(345, delay), chambers: [content] }) !== null);
console.log(`極端な値: 検査を${passes ? '通る' : '通らない'}、1 つの状態で ${text(extreme).length} 文字、2 つで ${2 * text(extreme).length} 文字`);

for (const [name, start] of [['標準', {}], ['全開・進角 60°・4,000 rpm から', { throttle: 1, advance: 60, rpm: 4000 }], ['絞り 2%・進角 -20°・3,000 rpm から', { throttle: 0.02, advance: -20, rpm: 3000 }]]) {
  const run = engineOf({ ...json, start: { ...json.start, ...start } }, '6');
  let state = initialState(run);
  let [before, longest, burning] = [text(state).length, 0, 0];
  for (let i = 0; i < 4000; i += 1) {
    const result = advance(run, state);
    if (result.type !== 'moved') break; // 止まった
    state = result.next;
    const now = text(state).length;
    longest = Math.max(longest, now + before);
    before = now;
    burning = Math.max(burning, state.chambers.filter(({ burn }) => burn !== null).length);
  }
  console.log(`${name}: 2 つの状態で最大 ${longest} 文字、同時に燃えている気筒は最大 ${burning}`);
}
