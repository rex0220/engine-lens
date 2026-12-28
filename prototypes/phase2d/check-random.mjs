// でたらめな定義とずれ（±8 コマ）で、計算が壊れないか。当たる範囲と、区間のいちばん狭いすき間を、総当たりと比べる。使い方: … check-random.mjs <種> <件数>
import { advance } from '../../src/engine/section.ts';
import { foldAngle } from '../../src/engine/units.ts';
import { begin } from './check-story.mjs';
import { clearanceOf, make, minimaOf, TOUCH, zonesOf } from './model.mjs';
let seed = Number(process.argv[2] ?? 1);
const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const between = (a, b) => a + (b - a) * random();
const count = Number(process.argv[3] ?? 60);
let [sections, failed, worst, zones, wrongZones, bottoms, twice, wrongGap, stops, top] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
for (let n = 0; n < count; n += 1) {
  const slip = Math.round(between(-8.5, 8.5));
  const lift = between(1, 15);
  const engine = make({ slip, ratio: between(4, 25), inertia: 10 ** between(-2.5, 0), intake: { open: between(-60, 40), close: between(150, 280) }, exhaust: { open: between(440, 570), close: between(680, 780) },
    start: { from: random() < 0.5 ? 'kick' : 'running', rpm: between(100, 6000), throttle: random(), load: between(0, 20), advance: between(-20, 60) } });
  // 当たる範囲を、0.05° ごとの総当たりと比べる
  const found = zonesOf(engine, lift);
  zones += found.length;
  const clear = clearanceOf(engine, lift);
  for (const valve of ['intake', 'exhaust']) {
    const mine = found.filter((zone) => zone.valve === valve);
    if (mine.length > 1) twice += 1;
    let wrong = 0;
    for (let i = 0; i < 14_400; i += 1) {
      const angle = i / 20;
      const inMine = mine.some(({ from, to }) => { const since = foldAngle(angle - from); const width = foldAngle(to - from); return since > 1e-9 && since < width - 1e-9; });
      if (inMine !== (clear[valve](angle) <= TOUCH)) wrong += 1;
    }
    if (wrong > 0) wrongZones += 1;
    if (mine.some(({ from, to }) => [180, 540].some((a) => foldAngle(a - from) < foldAngle(to - from)))) bottoms += 1;
    if (mine.some(({ from, to }) => foldAngle(360 - from) < foldAngle(to - from))) top += 1;
    // 区間のいちばん狭いすき間 = 両端と、間にある谷の中の最小
    const valleys = minimaOf(clear[valve]);
    for (let k = 0; k < 40; k += 1) {
      const start = Math.floor(between(0, 48)) * 15;
      const [a, b] = [start + (k % 2 ? between(0, 7) : 0), start + 15 - (k % 3 ? between(0, 7) : 0)];
      const quick = Math.min(clear[valve](a), clear[valve](b), ...valleys.filter(({ angle }) => angle > a && angle < b).map(({ gap }) => gap));
      let brute = Infinity;
      for (let i = 0; i <= 1500; i += 1) brute = Math.min(brute, clear[valve](a + ((b - a) * i) / 1500));
      if (quick > brute + 1e-12 || brute - quick > 1e-4) wrongGap += 1;
    }
  }
  // 動かす。当たる所では止めず、弁の時期のずれだけで、計算が続くか
  let state = begin(engine);
  for (let i = 0; i < 480; i += 1) {
    const result = advance(engine, state);
    if (result.type === 'stopped') { stops += 1; break; }
    if (result.type === 'failed') { failed += 1; break; }
    sections += 1;
    const { mechanical, chambers: [{ residual }] } = result.balance;
    worst = Math.max(worst, Math.abs(mechanical.error / mechanical.scale), Math.abs(residual.error / residual.scale));
    state = result.next;
  }
}
console.log(`種 ${process.argv[2]} 定義 ${count} 区間 ${sections} 停止 ${stops} 失敗 ${failed} 収支の残り ${worst.toExponential(1)} | 当たる範囲 ${zones}（1 つの弁に 2 つ ${twice}、360° を含む ${top}、下死点を含む ${bottoms}）総当たりと違う ${wrongZones} | すき間が違う ${wrongGap}`);
