// すき間の表: 圧縮比とコマの数ごとの、いちばん狭いすき間（mm）と、その角度
import { clearanceOf, make, tightest } from './model.mjs';
for (const lift of [8, 9, 10, 11]) {
  console.log('揚程', lift, 'mm。行 = 圧縮比、列 = 遅れるコマ 0〜8（排気弁のいちばん狭いすき間）');
  for (const ratio of [6, 8, 9, 10, 11, 12, 13, 14, 16, 18, 20, 25]) {
    const cells = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((slip) => tightest(clearanceOf(make({ ratio, slip }), lift).exhaust).gap.toFixed(2).padStart(6));
    console.log(String(ratio).padStart(3), cells.join(' '));
  }
}
const both = (slip) => { const c = clearanceOf(make({ slip })); const [i, e] = [tightest(c.intake), tightest(c.exhaust)]; return `${slip}: 吸気 ${i.gap.toFixed(3)}（${i.angle}°） 排気 ${e.gap.toFixed(3)}（${e.angle}°）`; };
console.log([-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6].map(both).join('\n'));
