// 摩擦と発熱を ±10% した 9 通りで、実験の案（5 コマ遅れ）と、ほかのずれの結末（TST-07）。100 サイクル。使い方: … check-endings.mjs <摩擦>
import { play } from './check-story.mjs';
import { make, RPM } from './model.mjs';
const friction = Number(process.argv[2]);
for (const heat of [0.9, 1, 1.1]) console.log(`摩擦 ${friction} 発熱 ${heat}`.padEnd(18), [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map((slip) => {
  const { end, state, speeds } = play(make({ slip, inertia: 0.2, friction, heat, start: { rpm: 1500, throttle: 1, load: 15 } }), 100);
  return `${slip}: ${end === 'hit' ? `${state.angle.toFixed(3)}° ${(state.omega / RPM).toFixed(0)} rpm` : end === '回り続ける' ? speeds.at(-1).toFixed(0) : `×${state.cycle + 1}`}`;
}).join(' | '));
