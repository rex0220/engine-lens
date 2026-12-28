// 当たる範囲: コマの数と圧縮比ごと。吸気の上死点（0°）が、範囲の中に入るか
import { foldAngle } from '../../src/engine/units.ts';
import { clearanceOf, make, zonesOf } from './model.mjs';
const inside = ({ from, to }, angle) => foldAngle(angle - from) < foldAngle(to - from);
for (const ratio of [8, 9, 10, 11, 12, 14, 16, 20, 25]) {
  for (const slip of [-8, -7, -6, -5, -4, -3, -2, 2, 3, 4, 5, 6, 7, 8]) {
    const engine = make({ ratio, slip });
    for (const zone of zonesOf(engine)) {
      const { valve, from, to, deepest } = zone;
      const top = inside(zone, 0) ? '0° は中' : '0° は外';
      if (ratio === 10 || Math.abs(slip) <= 5) console.log(ratio, String(slip).padStart(2), valve.padEnd(7), '正転', foldAngle(from).toFixed(3), '逆転', foldAngle(to).toFixed(3), 'いちばん深い', deepest.angle.toFixed(2), deepest.gap.toFixed(3), top, '下死点', [180, 540].some((a) => inside(zone, a)) ? '中' : '外');
    }
  }
}
