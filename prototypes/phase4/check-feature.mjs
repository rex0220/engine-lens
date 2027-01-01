// 5 つの種類の特長（HLP-09）と、燃料の比べ（HLP-08）を、計算で確かめる。使い方: node --import ../phase3b/hooks.mjs check-feature.mjs
import { f, inspect, play, work } from './engine.mjs';
import { shakeOrders } from './names.mjs';
import { build, settingsOf } from '../../src/share/experiment.ts';
import { AMBIENT, burnDuration, DIESEL_OIL, GASOLINE, HYDROGEN_PORT, WORKING_GAS } from '../../src/engine/gas.ts';
import { RADIANS_PER_SECOND_PER_RPM } from '../../src/engine/units.ts';

const size = ({ vertical, horizontal }) => Math.hypot(vertical, horizontal);
const last = (run, cycle) => run.sections.filter(({ from }) => from.cycle === cycle);
function facts(id, changes, cycles) {
  const run = play(id, changes, cycles); const { engine } = run; const near = last(run, cycles - 1); if (near.length === 0) return { id, halt: run.halt, at: run.state.cycle + 1 };
  const sum = (key) => near.reduce((all, { balance }) => all + engine.chambers.reduce((own, _, i) => own + balance.chambers[i][key], 0), 0);
  const speeds = near.flatMap(({ from, to }) => [from.omega, to.omega]); const time = near.reduce((all, { from, to }) => all + (to.time - from.time), 0); const rpm = engine.period / time / 6;
  const orders = shakeOrders(engine, rpm).balanced; const highest = Math.max(...near.flatMap(({ to }) => engine.chambers.map((_, i) => inspect(engine, to, i).pressure)));
  return { id, rpm: f(rpm, 0), swing: `${f((100 * (Math.max(...speeds) - Math.min(...speeds))) / (rpm * RADIANS_PER_SECOND_PER_RPM), 1)}%`, first: f(size(orders.first), 1), second: f(size(orders.second), 1), wall: `${f((100 * sum('wallHeat')) / sum('burnHeat'), 1)}%`, work: `${f((100 * sum('gasWork')) / sum('burnHeat'), 1)}%`, intake: `${f(work(run, 0, engine.period / 4, 0, cycles - 1), 1)} J`, MPa: f(highest / 1e6, 2) };
}
console.log('燃料（アイドル。20 サイクル目。速さは 15° ごと、圧力は目盛りだけで見る）'); for (const id of ['idle-1', 'diesel-idle-1', 'hydrogen-idle-1', 'rotary-1']) console.log(' ', JSON.stringify(facts(id, {}, 20)));
console.log('同じ 1,500 rpm・負荷をかけて'); for (const [id, changes] of [['knock-1', { ratio: 10, load: 12, rpm: 1500 }], ['diesel-idle-1', { rpm: 1500, load: 12, amount: 0.8 }], ['backfire-1', { supply: 'port', spot: 400 }], ['backfire-1', { supply: 'direct', spot: 400 }]]) console.log(' ', JSON.stringify({ changes, ...facts(id, changes, 20) }));
console.log('ロータリーの釣り合いおもり'); for (const weight of [0, 0.5, 1]) { const { engine } = build('rotary-1', { ...settingsOf('rotary-1'), weight }); const { first } = shakeOrders(engine, 1000).balanced; console.log(`  ${100 * weight}% → ${f(size(first), 2)} N`); }
console.log('燃料の比べ');
const perVolume = ({ heat, share, composition }) => (heat * share * AMBIENT.pressure) / ((composition?.intake.constant ?? WORKING_GAS.constant) * AMBIENT.temperature) / 1e6;
const [g, h] = [GASOLINE, HYDROGEN_PORT].map(perVolume); console.log(`  混合気 1 m³ の熱（0.8 を掛けた後）: ガソリン ${f(g, 2)}、水素 ${f(h, 2)} MJ。水素は ${f(100 * (1 - h / g), 1)}% 少ない`);
for (const [name, fuel] of Object.entries({ ガソリン: GASOLINE, 軽油: DIESEL_OIL, 水素: HYDROGEN_PORT })) console.log(`  ${name}: 熱 ${fuel.heat / 0.8 / 1e6} MJ/kg、燃える時間 3,000 rpm で ${f(1e3 * burnDuration(fuel, 3000 * RADIANS_PER_SECOND_PER_RPM), 2)} ms = ${f(18000 * burnDuration(fuel, 3000 * RADIANS_PER_SECOND_PER_RPM), 1)}°、1,000 rpm で ${f(6000 * burnDuration(fuel, 1000 * RADIANS_PER_SECOND_PER_RPM), 1)}°`);
