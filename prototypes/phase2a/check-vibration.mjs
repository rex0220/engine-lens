// 並びごとの、台を揺らす力と偶力。3,000 rpm で一定、釣り合いおもりは、無しと 50%（標準）
import { pistonAt } from '../../src/engine/crank.ts';
import { LAYOUTS } from './model.mjs';

const W = 100 * Math.PI;
const SPACING = 8 / 7; // 気筒の間隔。内径に対する割合（仮の値）
for (const weight of [0, 0.5]) {
  console.log(`釣り合いおもり ${weight * 100}%　　力（上下・横）と偶力（上下・横）`);
  for (const [name, { delays, scale: k }] of Object.entries(LAYOUTS)) {
    const [r, rod, gap, mass] = [0.0325 * k, 0.12 * k, 0.07 * k * SPACING, 0.25 / delays.length];
    const at = (angle, i) => {
      const local = angle - delays[i];
      const t = (local * Math.PI) / 180;
      return [mass * W * W * (pistonAt(r, rod, local).curve - weight * r * Math.cos(t)), -weight * mass * r * W * W * Math.sin(t)];
    };
    const size = (order, side, arm) => {
      let [c, s] = [0, 0];
      for (let a = 0; a < 360; a += 1) {
        const value = delays.reduce((sum, _, i) => sum + at(a, i)[side] * (arm ? (i - (delays.length - 1) / 2) * gap : 1), 0);
        c += value * Math.cos((order * a * Math.PI) / 180);
        s += value * Math.sin((order * a * Math.PI) / 180);
      }
      return Math.hypot(c, s) / 180;
    };
    const show = (order, arm) => [0, 1].map((side) => size(order, side, arm).toFixed(arm ? 1 : 0)).join('・');
    console.log(`  ${name.padEnd(6)} 一次 ${show(1, false)} N　二次 ${show(2, false)} N　一次の偶力 ${show(1, true)} N·m　二次の偶力 ${show(2, true)} N·m`);
  }
}
