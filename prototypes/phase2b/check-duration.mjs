// ノッキングの残りが燃え切るまでの時間を変えて、圧力の線を比べる（付録 E.2）。使い方: check-duration.mjs <ミリ秒> [オクタン価] [負荷]
import { KNOCK, make, rpmOf } from './engines.mjs';
import { advance, count, initialState, knocking } from './model.mjs';
const [ms, octane = 90, load = 16] = process.argv.slice(2).map(Number);
knocking.duration = ms / 1e3;
const built = make({ ...KNOCK.engine, octane }); let state = initialState(built, { ...KNOCK.start, load }); let points = []; let knock = null;
for (let i = 0; i < 60 * 48; i += 1) { if (state.angle === 0) [points, knock] = [[], null]; count.pairs = 0; const result = advance(built, state, (now) => points.push(now)); knock ??= result.events.find((event) => event.kind === 'knock') ?? null; state = result.next; }
const flame = Math.max(...points.filter((point) => knock === null || point.angle <= knock.angle).map((point) => point.pressure));
const after = knock && points.filter((point) => point.angle > knock.angle); const top = after && after.reduce((a, b) => (b.pressure > a.pressure ? b : a));
console.log(`${ms} ms オクタン価 ${octane} 負荷 ${load}: ${rpmOf(state).toFixed(0)} rpm 炎だけの最高 ${(flame / 1e6).toFixed(2)} MPa`, knock ? `ノッキング ${knock.angle.toFixed(1)}° 残り ${(knock.left * 100).toFixed(1)}% ${(knock.pressure / 1e6).toFixed(2)} → ${(top.pressure / 1e6).toFixed(2)} MPa（${top.angle.toFixed(1)}°）` : 'なし');
console.log('  ', [364, 368, 372, 374, 376, 377, 378, 379, 380, 381, 382, 384, 388].map((angle) => { const at = points.find((point) => point.angle >= angle); return `${angle}:${(at.pressure / 1e6).toFixed(2)}`; }).join(' '));
