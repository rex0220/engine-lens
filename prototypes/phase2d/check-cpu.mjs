// 当たる範囲の端。別の CPU の Node.js でも動かし、出したものを比べる。使い方: … check-cpu.mjs [fine] > <ファイル>
// 何も付けなければ、圧縮比 4〜25 を 0.1 ごと、±8 コマ。fine なら、欄に書ける 12 文字の圧縮比で、でたらめな 4,000 と、当たる・当たらないの境目のまわりの 41 個ずつ
// 列: 圧縮比 コマ ｜ 弁、格子にそろえた端 2 つ、そろえる前の端 2 つ ｜ いちばん狭いすき間（mm）
import { clearanceOf, make, minimaOf, onGrid, zonesOf } from './model.mjs';
function write(ratio, slip) {
  const engine = make({ ratio, slip });
  const clear = clearanceOf(engine);
  console.log(ratio, slip, '|', ...zonesOf(engine).flatMap(({ valve, from, to }) => [valve, onGrid(from), onGrid(to), from, to]), '|', Math.min(...['intake', 'exhaust'].flatMap((valve) => minimaOf(clear[valve]).map(({ gap }) => gap))));
}
if (process.argv[2] !== 'fine') {
  for (let ratio = 40; ratio <= 250; ratio += 1) for (let slip = -8; slip <= 8; slip += 1) write(ratio / 10, slip);
} else {
  let seed = 7;
  const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < 4000; i += 1) write(Number((4 + 21 * random()).toFixed(9)), Math.floor(random() * 17) - 8);
  for (let slip = -8; slip <= 8; slip += 1) {
    const hits = (ratio) => zonesOf(make({ ratio, slip })).length > 0;
    let [clear, touching] = [4, 25];
    if (!hits(touching)) continue;
    for (let i = 0; i < 60; i += 1) { const middle = (clear + touching) / 2; if (hits(middle)) touching = middle; else clear = middle; }
    const digits = touching >= 10 ? 9 : 10;
    for (let k = -20; k <= 20; k += 1) write(Number((touching + k * 10 ** -digits).toFixed(digits)), slip);
  }
}
