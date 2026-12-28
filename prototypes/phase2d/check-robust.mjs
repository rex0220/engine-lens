// 摩擦と発熱を ±10% した 9 通りで、コマの数ごとの結末（TST-07）。衝突は見ない。使い方: … check-robust.mjs <負荷> <摩擦>
import { make, run } from './model.mjs';
const [, , load, friction] = process.argv;
for (const heat of [0.9, 1, 1.1]) {
  const cells = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((slip) => {
    const { rows, halt } = run(make({ slip, inertia: 0.2, friction: Number(friction), heat, start: { rpm: 1500, throttle: 1, load: Number(load) } }), 100);
    return (halt === null ? rows.at(-1).rpm.toFixed(0) : `×${rows.length}`).padStart(6);
  });
  console.log(`負荷 ${load} 摩擦 ${friction} 発熱 ${heat}`.padEnd(26), cells.join(''));
}
