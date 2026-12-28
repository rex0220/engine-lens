// 新しい混合気が減るわけ。1,500 rpm・全開で、排気弁から戻るガスと、吸気弁から押し戻すガスを分ける
import { advance } from '../../src/engine/section.ts';
import { initialState } from '../../src/engine/start.ts';
import { AMBIENT, GASOLINE, inSeries, massFlow, pressureOf, temperatureOf, valveAreaAt } from '../../src/engine/gas.ts';
import { make } from './model.mjs';
console.log('コマ | 吸気弁から 入る・戻る mg | 排気弁から 出る・戻る mg | 火花のときの 混合気・全体 mg | 燃えたガスの割合 % | 吸気弁の開閉 | 排気弁の開閉');
for (const slip of [-4, -3, -2, -1, 0, 1, 2, 3, 4]) {
  const engine = make({ slip, inertia: 10, start: { rpm: 1500, throttle: 1, load: 0 } });
  const [chamber] = engine.chambers;
  let state = initialState(engine);
  let sum, spark, last;
  // 吸排気の 1 回ぶん。排気弁が開く前（圧縮の上死点）から、次の圧縮の上死点まで
  for (let i = 0; i < 48 * 8 + 24; i += 1) {
    if (state.angle === 360) sum = { in: 0, back: 0, out: 0, return: 0 };
    last = null;
    const result = advance(engine, state, undefined, (point) => {
      const { state: s, elapsed } = point;
      const p = pressureOf(engine.gas, s.chambers[0].energy, chamber.shapeAt(s.angle).volume);
      const t = temperatureOf(engine.gas, s.chambers[0]);
      const areas = [inSeries(valveAreaAt(chamber.intake, s.angle), chamber.throttleArea), valveAreaAt(chamber.exhaust, s.angle)];
      const flows = areas.map((area) => massFlow(engine.gas, area, AMBIENT.pressure, AMBIENT.temperature, p) - massFlow(engine.gas, area, p, t, AMBIENT.pressure));
      if (Math.abs(s.angle - 350) < 1e-9) spark = s.chambers[0];
      if (last !== null && sum !== undefined) {
        const step = (elapsed - last.elapsed) / 2;
        const [intake, exhaust] = flows.map((flow, k) => (flow + last.flows[k]) * step);
        if (intake > 0) sum.in += intake; else sum.back -= intake;
        if (exhaust > 0) sum.return += exhaust; else sum.out -= exhaust;
      }
      last = { elapsed, flows };
    });
    state = result.next;
  }
  const mg = (kg) => (kg * 1e6).toFixed(0).padStart(4);
  const fresh = spark.fuel / GASOLINE.share;
  const by = slip * 15;
  console.log(String(slip).padStart(2), '|', mg(sum.in), mg(sum.back), '|', mg(sum.out), mg(sum.return), '|', mg(fresh), mg(spark.mass), '|', ((1 - fresh / spark.mass) * 100).toFixed(0).padStart(3), '|', -10 + by, 220 + by, '|', 500 + by, 730 + by);
}
