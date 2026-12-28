// なぜ力が落ちるか。1,500 rpm・全開で、ほとんど同じ速さで回したときの、行程ごとの仕事と、火花のときの燃料。使い方: … check-why.mjs <回転数> <絞り>
import { advance } from '../../src/engine/section.ts';
import { initialState } from '../../src/engine/start.ts';
import { pressureOf } from '../../src/engine/gas.ts';
import { foldAngle } from '../../src/engine/units.ts';
import { make } from './model.mjs';
const [, , rpm = '1500', throttle = '1'] = process.argv;
console.log(`${rpm} rpm 絞り ${throttle}: コマ | 吸気 圧縮 膨張 排気 合計(J) | 火花のときの燃料 mg・全体 mg | 180°の全体 mg | 最高 MPa | 排気弁の開くとき MPa`);
for (const slip of [-4, -3, -2, -1, 0, 1, 2, 3, 4]) {
  const engine = make({ slip, inertia: 10, start: { rpm: Number(rpm), throttle: Number(throttle), load: 0 } });
  let state = initialState(engine);
  let works, spark, half, peak, open;
  for (let cycle = 0; cycle < 8; cycle += 1) {
    works = [0, 0, 0, 0]; peak = 0;
    for (let i = 0; i < 48; i += 1) {
      const stroke = Math.floor(state.angle / 180);
      const result = advance(engine, state, undefined, ({ state: s }, news) => {
        const p = pressureOf(engine.gas, s.chambers[0].energy, engine.chambers[0].shapeAt(s.angle).volume);
        peak = Math.max(peak, p);
        if (Math.abs(s.angle - 350) < 1e-9) spark = s.chambers[0];
        if (s.angle === 180) half = s.chambers[0];
        if (Math.abs(s.angle - foldAngle(engine.chambers[0].exhaust.open)) < 1e-9) open = p;
      });
      if (result.type !== 'moved') throw new Error(result.type);
      works[stroke] += result.balance.gasWork;
      state = result.next;
    }
  }
  console.log(String(slip).padStart(2), '|', works.map((w) => w.toFixed(1).padStart(7)).join(''), works.reduce((a, b) => a + b).toFixed(1).padStart(8), '|', (spark.fuel * 1e6).toFixed(2), (spark.mass * 1e6).toFixed(0), '|', (half.mass * 1e6).toFixed(0), '|', (peak / 1e6).toFixed(2), '|', (open / 1e6).toFixed(3));
}
