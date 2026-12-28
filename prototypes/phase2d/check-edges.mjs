// 当たる範囲の端: 1 点だけで触れるとき、0° のそばとちょうど 0°、2 つの弁の範囲が重なるとき・同じ角度で終わるとき、ずれ 0 で当たるとき、格子にそろえた端でのすき間（9.3、G.3）
import { readFileSync } from 'node:fs';
import { parseEngine } from '../../src/engine/definition/parse.ts';
import { foldAngle, snapAngle } from '../../src/engine/units.ts';
import { clearanceOf, contactsOf, make, minimaOf, onGrid, shifted, TOUCH, zonesOf } from './model.mjs';
const write = (contacts) => (contacts.length === 0 ? '当たらない' : contacts.map(({ from, to }) => `正転 ${from.angle}°（${from.valves}） 逆転 ${to.angle}°（${to.valves}）`).join(' / '));
/** 行程・コンロッド・圧縮比を替えた、ずれのあるエンジン */
function sized(stroke, rod, compressionRatio, slip) {
  const definition = JSON.parse(readFileSync(new URL('../../src/samples/idle-1.json', import.meta.url), 'utf8'));
  Object.assign(definition.cylinders[0], { stroke, rod, compressionRatio });
  const parsed = parseEngine(definition);
  return parsed.ok ? shifted(parsed.engine, slip) : null;
}
for (const [name, engine, lift] of [['圧縮比 10・7 コマ遅れ・揚程 65/9 mm', make({ slip: 7 }), 65 / 9], ['行程 21 mm・コンロッド 42 mm・圧縮比 4・7 コマ遅れ・揚程 7 mm', sized(21, 42, 4, 7), 7]]) {
  console.log('1 点だけで触れる:', name, '0° のすき間', clearanceOf(engine, lift).exhaust(0));
  for (const more of [-1e-8, -1e-12, 0, 1e-12, 1e-8]) console.log(`  揚程 ${more >= 0 ? '+' : ''}${more} mm`.padEnd(20), write(contactsOf(engine, lift + more)));
}
// 0° で弁がいっぱいに開き、すき間がちょうど 0 になる定義。0 を境目にしたときと比べる
let [touching, atZero, atTouch] = [0, 0, 0];
for (let stroke = 20; stroke <= 80; stroke += 1) for (const ratio of [4, 5, 6, 9, 11, 13, 16, 21]) for (const slip of [7, -7]) {
  const lift = stroke / (ratio - 1);
  const engine = lift < 1 || lift > 15 ? null : sized(stroke, 2 * stroke, ratio, slip);
  if (engine === null) continue;
  const gap = Math.min(...minimaOf(clearanceOf(engine, lift)[slip > 0 ? 'exhaust' : 'intake']).map((valley) => valley.gap));
  touching += 1;
  if (gap <= 0) atZero += 1;
  if (gap <= TOUCH) atTouch += 1;
}
console.log(`0° でちょうど触れる定義 ${touching}: 0 を境目にすると当たるもの ${atZero}、${TOUCH} mm を境目にすると ${atTouch}`);
const [near] = zonesOf(make({ slip: -5 }), 8.584837000210458);
console.log('0° のそば: 5 コマ早い・揚程 8.584837000210458 mm。求めた角度', near.from, '折り返して丸める', snapAngle(foldAngle(near.from)), '丸めて折り返す', foldAngle(snapAngle(near.from)), '採る順', onGrid(near.from));
console.log('格子から外れる例: 723.097411 を折り返すだけだと', foldAngle(723.097411), '採る順', onGrid(723.097411));
const wide = make({ ratio: 25, intake: { open: -60, close: 150 }, exhaust: { open: 570, close: 780 } });
console.log('ずれ 0 で当たり、2 つの弁が重なる: 圧縮比 25・吸気 -60〜150°・排気 570〜780°・揚程 15 mm。弁ごと', zonesOf(wide, 15).map(({ valve, from, to }) => `${valve} ${onGrid(from)}〜${onGrid(to)}`).join('、'), '→ まとめて', write(contactsOf(wide, 15)));
for (const [slip, lift] of [[1, 6.725317815201886], [2, 13.362321640962792]]) {
  const engine = make({ slip, ratio: 25, intake: { open: -60, close: 150 }, exhaust: { open: 570, close: 780 } });
  console.log(`2 つの弁が同じ角度で終わる: 上と同じ弁・${slip} コマ遅れ・揚程 ${lift} mm。弁ごと`, zonesOf(engine, lift).map(({ valve, from, to }) => `${valve} ${onGrid(from)}〜${onGrid(to)}`).join('、'), '→ まとめて', write(contactsOf(engine, lift)));
}
console.log('ちょうど 0° で当たる: 圧縮比 9.58483698・5 コマ早い', write(contactsOf(make({ slip: -5, ratio: 9.58483698 }))));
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
console.log('圧縮比を 0.1 ごとに替えた定義の端で、すき間の傾きがいちばん緩いところ（mm/度）', mildest);
