// 摩擦と発熱を ±10% した 9 通りで、実験の案（5 コマ遅れ）と、ほかのずれの結末（TST-07）。100 サイクル。「停止」はその場で止まったもの、「逆転」は押し返されたもので、続く数は、止まるまでの区間の数。使い方: … check-endings.mjs <摩擦>
import { play, settle } from './check-story.mjs';
import { make, RPM } from './model.mjs';
const friction = Number(process.argv[2]);
for (const heat of [0.9, 1, 1.1]) console.log(`摩擦 ${friction} 発熱 ${heat}`.padEnd(18), [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map((slip) => {
  const engine = make({ slip, inertia: 0.2, friction, heat, start: { rpm: 1500, throttle: 1, load: 15 } });
  const { end, state, speeds } = play(engine, 100);
  const after = end === 'reversed' ? settle(engine, state) : null;
  return `${slip}: ${end === 'hit' ? `${state.angle.toFixed(3)}° ${(state.omega / RPM).toFixed(0)} rpm` : end === '回り続ける' ? speeds.at(-1).toFixed(0) : after === null ? `停止 ${state.cycle + 1}` : `逆転 ${state.cycle + 1}→${after.end === 'stopped' ? `停止 +${after.sections}` : after.end}`}`;
}).join(' | '));
