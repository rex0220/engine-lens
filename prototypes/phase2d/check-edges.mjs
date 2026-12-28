// 当たる範囲の端: 1 点だけで触れるとき、0° のそば、2 つの弁の範囲が重なるとき、ずれ 0 で当たるとき、格子にそろえた端でのすき間（9.3、G.3）
import { foldAngle, snapAngle } from '../../src/engine/units.ts';
import { clearanceOf, contactsOf, make, onGrid, zonesOf } from './model.mjs';
const write = (contacts) => (contacts.length === 0 ? '当たらない' : contacts.map(({ from, to }) => `正転 ${from.angle}°（${from.valves}） 逆転 ${to.angle}°（${to.valves}）`).join(' / '));
console.log('1 点だけで触れる: 圧縮比 10・7 コマ遅れ・揚程 65/9 mm');
for (const more of [-1e-9, -1e-12, 0, 1e-12, 1e-9]) {
  const engine = make({ slip: 7 });
  console.log(`  揚程 ${more >= 0 ? '+' : ''}${more} mm`.padEnd(20), write(contactsOf(engine, 65 / 9 + more)), zonesOf(engine, 65 / 9 + more).map(({ from, to }) => `そろえる前の幅 ${(to - from).toExponential(2)}°`).join(''));
}
const [near] = zonesOf(make({ slip: -5 }), 8.584837000210458);
console.log('0° のそば: 5 コマ早い・揚程 8.584837000210458 mm。求めた角度', near.from, '折り返して丸める', snapAngle(foldAngle(near.from)), '丸めて折り返す', foldAngle(snapAngle(near.from)), '採る順', onGrid(near.from));
console.log('格子から外れる例: 723.097411 を折り返すだけだと', foldAngle(723.097411), '採る順', onGrid(723.097411));
const wide = make({ ratio: 25, intake: { open: -60, close: 150 }, exhaust: { open: 570, close: 780 } });
console.log('ずれ 0 で当たり、2 つの弁が重なる: 圧縮比 25・吸気 -60〜150°・排気 570〜780°・揚程 15 mm。弁ごと', zonesOf(wide, 15).map(({ valve, from, to }) => `${valve} ${onGrid(from)}〜${onGrid(to)}`).join('、'), '→ まとめて', write(contactsOf(wide, 15)));
console.log('そろえた端でのすき間（mm）:', [5, -5, 6, -6, 7, 8].map((slip) => { const engine = make({ slip }); const clear = clearanceOf(engine); return `${slip}: ${contactsOf(engine).map(({ from, to }) => [from, to].map(({ angle, valves: [valve] }) => clear[valve](angle).toExponential(1)).join('・'))}`; }).join('  '));
let mildest = { slope: Infinity };
for (let ratio = 40; ratio <= 250; ratio += 1) for (let slip = -8; slip <= 8; slip += 1) {
  const engine = make({ ratio: ratio / 10, slip });
  const clear = clearanceOf(engine);
  for (const { valve, from, to } of zonesOf(engine)) for (const at of [from, to]) {
    const slope = Math.abs(clear[valve](foldAngle(at + 1e-4)) - clear[valve](foldAngle(at - 1e-4))) / 2e-4;
    if (slope < mildest.slope) mildest = { slope, ratio: ratio / 10, slip, valve, at: foldAngle(at) };
  }
}
console.log('画面で作れる定義の端で、すき間の傾きがいちばん緩いところ（mm/度）', mildest);
