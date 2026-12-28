// 画面で作れる定義（圧縮比 4〜25 を 0.1 ごと、±8 コマ）の、当たる範囲の端。別の CPU の Node.js でも動かし、出したものを比べる。使い方: … check-cpu.mjs > <ファイル>
// 列: 圧縮比 コマ ｜ 弁、格子にそろえた端 2 つ、そろえる前の端 2 つ ｜ いちばん狭いすき間（mm）
import { clearanceOf, make, minimaOf, onGrid, zonesOf } from './model.mjs';
for (let ratio = 40; ratio <= 250; ratio += 1) for (let slip = -8; slip <= 8; slip += 1) {
  const engine = make({ ratio: ratio / 10, slip });
  const clear = clearanceOf(engine);
  console.log(ratio / 10, slip, '|', ...zonesOf(engine).flatMap(({ valve, from, to }) => [valve, onGrid(from), onGrid(to), from, to]), '|', Math.min(...['intake', 'exhaust'].flatMap((valve) => minimaOf(clear[valve]).map(({ gap }) => gap))));
}
