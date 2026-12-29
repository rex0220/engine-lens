// 10.4・10.6 の説明の根拠。使い方: node --import ./hooks.mjs check-why.mjs wall|settle|shake|inertia
import { shakeOrders } from '../../src/engine/vibration.ts';
import { CYCLE } from '../../src/engine/units.ts';
import { rotaryShape } from './shape.mjs';
import { advance, firstState, line, piston, ROTOR, rotary, rpmOf, run } from './model.mjs';

const what = process.argv[2];
const twin = piston({ layout: '2-360' });
const bore = twin.definition.cylinders[0].bore / 1e3; const area = (Math.PI * bore ** 2) / 4; const clearance = twin.chambers[0].shapeAt(0).volume;
/** 直列 2 気筒の 1 気筒が、同じ容積のときに持つ壁。製品の式と同じく、燃焼室の側面（すき間のぶん）は数えない */
const wallOf = (volume) => 2 * area + (Math.PI * bore * (volume - clearance)) / area;
/** 燃焼室の側面も数えたもの */
const fullWallOf = (volume) => 2 * area + (Math.PI * bore * volume) / area;
if (what === 'wall') {
  const shape = rotaryShape({ e: 8.6e-3, R: 60.2e-3, b: 46.5e-3, ratio: 10 });
  for (const theta of [0, 135, 270]) { const { volume, wallArea } = shape.shapeAt(theta); console.log(`容積 ${(volume * 1e6).toFixed(1)} cc: ロータリー ${(wallArea * 1e4).toFixed(1)} cm²、直列 2 の 1 気筒 ${(wallOf(volume) * 1e4).toFixed(1)} cm²（${(wallArea / wallOf(volume)).toFixed(2)} 倍）`); }
  const throttle = Number(process.argv[3] ?? 0.124); const load = Number(process.argv[4] ?? 0); const start = { throttle, load };
  console.log(line('直列 2（360°）', run(piston({ layout: '2-360', throttle, load }))));
  console.log(line('ロータリー', run(rotary({ start }))));
  console.log(line('ロータリー、壁だけ直列 2 と同じ', run(rotary({ start, wallOf }))));
  const pair = piston({ layout: '2-360', throttle, load });
  const full = { ...pair, chambers: pair.chambers.map((c) => ({ ...c, shapeAt: (angle) => { const s = c.shapeAt(angle); return { ...s, wallArea: fullWallOf(s.volume) }; } })) };
  console.log(line('直列 2（360°）、燃焼室の側面も数える', run(full)));
}
if (what === 'settle') for (const [name, engine] of [['ロータリー', rotary()], ['直列 2（360°）', twin]]) {
  let state = firstState(engine); const means = []; let time = state.time;
  while (means.length < 120) { const r = advance(engine, state); state = r.next; if (state.angle === 0) { means.push(((CYCLE / engine.k / 360) / (state.time - time)) * 60); time = state.time; } }
  const last = means.at(-1); const settled = means.findIndex((_, i) => means.slice(i).every((v) => Math.abs(v / last - 1) < 0.01));
  console.log(`${name}: 1・5・10・20・40・120 サイクル目の平均 ${[1, 5, 10, 20, 40, 120].map((n) => means[n - 1].toFixed(0)).join('・')} rpm、1% 以内に入るのは ${settled + 1} サイクル目`, rpmOf(engine, state).toFixed(1));
}
if (what === 'shake') for (const [name, rpm, engine] of [['直列 2（360°）', 860, twin], ['直列 2（360°）', 3000, twin], ['1 気筒', 939, piston()], ['1 気筒', 3000, piston()]]) {
  const { plain, balanced } = shakeOrders(engine, rpm); const size = ({ vertical, horizontal }) => `上下 ${vertical.toFixed(1)} 横 ${horizontal.toFixed(1)}`;
  console.log(`${name} ${rpm} rpm: 一次 おもり無し ${size(plain.first)} → ${size(balanced.first)}、二次 ${size(plain.second)} → ${size(balanced.second)} N`);
}
if (what === 'shake') for (const rpm of [664, 3000]) console.log(`ロータリー ${rpm} rpm: おもり無し ${(ROTOR.mass * ROTOR.eccentricity * 1e-3 * ((rpm * Math.PI) / 30) ** 2).toFixed(1)} N（どの向きにも同じ大きさ）、おもり 50% で半分、100% で 0`);
if (what === 'inertia') for (const mass of [0.01, 0.84, 5]) console.log(line(`ローター ${mass} kg`, run(rotary({ rotor: { mass } }))), `慣性 ${(mass * ((8.6e-3) ** 2 + 0.0602 ** 2 / 36)).toExponential(2)}`);
