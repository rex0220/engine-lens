// 端に着いたとき、速さがちょうど 0 になる例（2dR-05）。初めの回転数のほかは、実験の案と同じ
import { advance } from '../../src/engine/section.ts';
import { begin } from './check-story.mjs';
import { guard, make } from './model.mjs';
/** 初めて当たるか、速さが 0 になるところ */
function endOf(slip, rpm) {
  const engine = guard(make({ slip, inertia: 0.2, start: { rpm, throttle: 1, load: 15 } }));
  let state = begin(engine);
  for (let i = 0; i < 48; i += 1) {
    let hit = null;
    const result = advance(engine, state, undefined, ({ state: now }, news) => { if (hit === null && news.some(({ kind }) => kind === 'hit')) hit = now; });
    if (hit !== null) return { end: '当たる', angle: hit.angle, omega: hit.omega };
    if (result.type !== 'moved' || result.next.omega === 0) return { end: result.events?.at(-1).kind ?? result.type, angle: (result.next ?? state).angle, omega: 0 };
    state = result.next;
  }
  return { end: '続く' };
}
for (const [slip, rpm] of [[5, 203.85109740621274], [-5, 214.62989306804872]]) {
  const { end, angle, omega } = endOf(slip, rpm);
  let width = 0;
  for (let k = -200; k <= 200; k += 1) { const near = endOf(slip, rpm + k * 2 ** -45); if (near.end === '当たる' && near.omega === 0) width += 1; }
  const written = Array.from({ length: 41 }, (_, i) => endOf(slip, Number((rpm + (i - 20) * 1e-8).toFixed(8))));
  console.log(`コマ ${slip} 初め ${rpm} rpm: ${end} ${angle}° 速さ ${omega}。速さ 0 で当たる幅 ${(width * 2 ** -45).toExponential(0)} rpm。12 文字で書ける回転数 41 個のうち、速さ 0 で当たるもの ${written.filter((each) => each.end === '当たる' && each.omega === 0).length}`);
}
