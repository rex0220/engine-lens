// 解説の文の例に使う数。実験の案を、2 サイクル目の終わりまで進め、15° ごとの質量の増減と、排気弁の開いた瞬間の圧力を出す。使い方: … check-words.mjs <コマ>
import { advance } from '../../src/engine/section.ts';
import { pressureOf, valveAreaAt } from '../../src/engine/gas.ts';
import { foldAngle } from '../../src/engine/units.ts';
import { begin } from './check-story.mjs';
import { clearanceOf, make, RPM } from './model.mjs';
const slip = Number(process.argv[2]);
const engine = make({ slip, inertia: 0.2, start: { rpm: 1500, throttle: 1, load: 15 } });
const [chamber] = engine.chambers;
const c = clearanceOf(engine);
let state = begin(engine);
const rows = [];
while (!(state.cycle === 2 && state.angle === 0)) {
  let open = null;
  const before = state;
  const result = advance(engine, state, undefined, ({ state: s }) => { if (Math.abs(s.angle - foldAngle(chamber.exhaust.open)) < 1e-9) open = pressureOf(engine.gas, s.chambers[0].energy, chamber.shapeAt(s.angle).volume); });
  state = result.next;
  const [a, b] = [before.angle, state.angle === 0 ? 720 : state.angle];
  const isOpen = (valve) => valveAreaAt(valve, (a + b) / 2) > 0;
  const change = (state.chambers[0].mass - before.chambers[0].mass) * 1e6;
  if (state.cycle + (state.angle === 0 ? -1 : 0) === 1) {
    if (isOpen(chamber.intake) !== isOpen(chamber.exhaust)) rows.push(`${a}→${b} ${isOpen(chamber.intake) ? '吸気弁だけ' : '排気弁だけ'} ${change.toFixed(1)} mg`);
    if (open !== null) console.log(`コマ ${slip} 排気弁が ${foldAngle(chamber.exhaust.open)}° で開いたときの圧力 ${(open / 1e6).toFixed(3)} MPa`);
  }
}
console.log(`コマ ${slip}`, rows.filter((row) => (/吸気弁だけ -/.test(row) || /^\d+→\d+ 排気弁だけ [^-]/.test(row)) && !/ -?0\.0 mg/.test(row)).join(' / '));
for (const [valve, angle] of [['exhaust', 704.980639], ['intake', 716.903]]) if (Math.abs(slip) === 5) console.log(valve, angle, '揚程', (9 * valveAreaAt(chamber[valve], angle) / chamber[valve].area).toFixed(2), 'ピストンは上死点の', (engine.reciprocating.pistonAt(angle).travel * 1000).toFixed(2), 'mm 下', 'すき間', c[valve](angle).toFixed(3));
