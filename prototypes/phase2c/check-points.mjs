// 図に出す着火の進みと、本当の進みの差（2cR-03）。1° ごとに間引いた点（いまの `trace()`）と、進みが動き出す点・0 に戻る直前と直後の点も残したものを比べる。使い方: … check-points.mjs <rpm>
import { advance, initialState } from './model.mjs';
import { BACKFIRE, KELVIN, make } from './engines.mjs';
const rpm = Number(process.argv[2] ?? 1500);
/** 点の間を補う（`reel.ts` と同じ。減る所では、前の点の値のまま） */
function shownAt(points, time) {
  const k = points.findLastIndex((point) => point.time <= time);
  const [a, b] = [points[k], points[k + 1]];
  return b === undefined || b.ready < a.ready ? a.ready : a.ready + ((b.ready - a.ready) * (time - a.time)) / (b.time - a.time);
}
function thin(all, news, keepsTurns) {
  const kept = [];
  let last;
  for (const point of all) {
    if (keepsTurns && last !== undefined && kept.at(-1) !== last && ((last.ready === 0 && point.ready > 0) || point.ready < last.ready)) kept.push(last);
    if (kept.length === 0 || news.has(point) || Math.abs(point.angle - kept.at(-1).angle) >= 1 || (keepsTurns && point.ready < last.ready)) kept.push(point);
    last = point;
  }
  if (kept.at(-1) !== last) kept.push(last);
  return kept;
}
for (const spot of [500, 600, 700, 800, 900]) {
  const engine = make({ ...BACKFIRE.engine, spot: spot + KELVIN, hold: true });
  let state = initialState(engine, { ...BACKFIRE.start, rpm });
  const worst = [0, 0];
  let [places, fires, points] = ['', 0, [0, 0]];
  for (let i = 0; i < 96; i += 1) {
    const all = [{ ...state, back: 0 }];
    const { next, events } = advance(engine, state, (point) => all.push(point));
    fires += events.filter(({ kind }) => kind === 'backfire').length;
    const news = new Set(events.map(({ time, angle }) => all.findLast((point) => (time === undefined ? point.angle === angle : point.time === time)))); // できごとの点は、いまも残す
    // 点と、その間の真ん中で比べる。本当の進みは、付く前は時間に比例する
    [false, true].forEach((keepsTurns, which) => {
      const kept = thin(all, news, keepsTurns);
      points[which] += kept.length;
      all.forEach((point, k) => {
        const before = all[k - 1];
        if (before === undefined || point.time === before.time) return;
        const [time, real] = [(point.time + before.time) / 2, point.ready < before.ready ? before.ready : (point.ready + before.ready) / 2];
        const shown = shownAt(kept, time);
        if (Math.abs(shown - real) > worst[which]) { worst[which] = Math.abs(shown - real); if (which === 0) places = `${((point.angle + before.angle) / 2).toFixed(1)}° で、本当は ${(real * 100).toFixed(0)}%、表示は ${(shown * 100).toFixed(0)}%`; }
      });
    });
    state = next;
  }
  console.log(`${rpm} rpm ${spot} ℃: 火 ${fires} 回。いまの間引き方の差の最大 ${(worst[0] * 100).toFixed(1)}%（${places}）、直した後 ${(worst[1] * 100).toExponential(1)}%。2 サイクルの点の数 ${points.join(' → ')}`);
}
