// ノッキングの実験で、始めのサイクルからの強さ（付録 E.2）。使い方: check-start.mjs <始めの回転数> <進角> <負荷>
import { KNOCK, make, rpmOf } from './engines.mjs';
import { advance, initialState } from './model.mjs';
const [rpm, early, load] = process.argv.slice(2).map(Number);
for (const [name, engine, start] of [['実験のまま', {}, {}], ['オクタン価 100', { octane: 100 }, {}], ['進角 0°', {}, { advance: 0 }], ['圧縮比 10', { ratio: 10 }, {}]]) {
  const built = make({ ...KNOCK.engine, ...engine }); let state = initialState(built, { ...KNOCK.start, rpm, advance: early, load, ...start }); const left = [];
  for (let i = 0; i < 60 * 48; i += 1) { const result = advance(built, state); if (state.angle === 0) left.push('-'); const knock = result.events.find((event) => event.kind === 'knock'); if (knock) left[left.length - 1] = (knock.left * 100).toFixed(1); state = result.next; }
  console.log(`始め ${rpm} 進角 ${early} 負荷 ${load} ${name}: ${[...left.slice(0, 6), '…', left[19], left[39], left[59]].join(' ')} → ${rpmOf(state).toFixed(0)} rpm`);
}
