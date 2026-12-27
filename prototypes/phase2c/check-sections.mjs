// 解説の文に使う、1 サイクル目の区間ごとの数（設計書 8.6）。使い方: … check-sections.mjs <port|direct>
import { airOf, advance, initialState, rpmOf, volumeShareOf } from './model.mjs';
import { BACKFIRE, make } from './engines.mjs';
const engine = make({ ...BACKFIRE.engine, supply: process.argv[2] });
let state = initialState(engine, BACKFIRE.start);
for (let i = 0; i < 26; i += 1) {
  let peak = 0;
  const { next, events, returned, gasWork } = advance(engine, state, ({ pressure }) => { peak = Math.max(peak, pressure); });
  const shape = engine.chamber.shapeAt(next.angle);
  console.log(`${state.angle}→${next.angle.toFixed(0)}°`, 'p', ((0.35 * next.energy) / shape.volume / 1e6).toFixed(3), '最高', (peak / 1e6).toFixed(3), '戻る', (returned * 1e6).toFixed(2), 'mg 仕事', gasWork.toFixed(2), 'rpm', rpmOf(next).toFixed(0), '水素', (volumeShareOf(engine, next) * 100).toFixed(1), '% 空気', (airOf(engine, next) * 1e6).toFixed(1), 'mg', events.filter(({ kind }) => ['backfire', 'burn-end', 'injection', 'spark', 'intake-close'].includes(kind)).map((e) => `${e.kind}@${e.angle.toFixed(1)}${e.pressure ? `(${(e.pressure / 1e6).toFixed(3)})` : ''}`).join(' '));
  state = next;
}
