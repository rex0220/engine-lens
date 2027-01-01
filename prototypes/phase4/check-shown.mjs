// 特長の文に書く、画面に出る値（前と後、値の欄）を、画面と同じ部品で求める。使い方: node --import ../phase3b/hooks.mjs check-shown.mjs
import { f, play, work } from './engine.mjs';
import { build, settingsOf } from '../../src/share/experiment.ts';
import { createPlayer } from '../../src/ui/model/player.ts';
import { createComparer } from '../../src/ui/model/compare.ts';

function outcome(id, changes, cycles) {
  const settings = { ...settingsOf(id), ...changes }; const player = createPlayer(build(id, settings).engine); player.setAnimated(false); const comparer = createComparer(player, settings);
  player.skip(cycles); while (player.isBusy) player.advance(1, () => true); return comparer.finish();
}
for (const [id, changes] of [['idle-1', {}], ['idle-1', { layout: '2-360' }], ['idle-1', { layout: '2-180' }], ['idle-1', { layout: '4' }], ['idle-1', { layout: '6' }], ['rotary-1', {}], ['rotary-1', { layout: '2-360' }]]) {
  const now = outcome(id, changes, 10); console.log(id, JSON.stringify(changes), `10 サイクル: 壁 ${f(100 * now.heat.wall, 1)}%、仕事 ${f(100 * now.heat.work, 1)}%、回転の揺れ ${f(100 * now.swing, 2)}%、回転数 ${f(now.average.rpm, 0)}`);
}
for (const id of ['idle-1', 'diesel-idle-1', 'hydrogen-idle-1']) console.log(id, `1 サイクル目の吸気でガスがした仕事 ${f(work(play(id), 0, 180), 2)} J`);
// 圧縮比を上げると力が出るか（ノッキングの実験を、オクタン価 100 で、負荷のまま 30 サイクル）
for (const ratio of [8, 10, 12, 13]) { const now = outcome('knock-1', { ratio, octane: 100 }, 30); console.log(`圧縮比 ${ratio}（オクタン価 100）30 サイクル: 回転数 ${f(now.average.rpm, 0)}、仕事 ${f(100 * now.heat.work, 1)}%、ノッキング ${now.knock.kind}`); }
for (const rpm of [700, 1000, 1500]) { const run = play('early-spark-1', { rpm }); console.log(`進角 40°、初め ${rpm} rpm: 燃え切り ${f(run.events.find(({ kind }) => kind === 'burn-end')?.angle, 1)}°、${run.events.some(({ kind }) => kind === 'reversed') ? '逆転' : '越える'}`); }
