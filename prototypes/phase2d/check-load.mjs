// 全開で負荷をかけたとき、コマの数ごとに、どこに落ち着くか（衝突は見ない）。使い方: … check-load.mjs <負荷> <初めの回転数> <はずみ車> [絞り] [始め方]
import { make, run } from './model.mjs';
const [, , load, rpm, inertia, throttle = '1', from = 'running'] = process.argv;
const cells = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map((slip) => {
  const { rows, halt } = run(make({ slip, inertia: Number(inertia), start: { from, rpm: Number(rpm), throttle: Number(throttle), load: Number(load) } }), 60);
  const last = rows.at(-1);
  return halt === null ? `${last.rpm.toFixed(0)}`.padStart(7) : `×${rows.length}`.padStart(7);
});
console.log(`負荷 ${load} 初め ${rpm} はずみ車 ${inertia} 絞り ${throttle}`.padEnd(40), cells.join(''));
