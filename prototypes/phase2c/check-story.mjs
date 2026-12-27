// 2 つの実験で、画面に出る数（設計書 8.4・8.6）。使い方: … check-story.mjs <backfire|idle>
import { airOf, volumeShareOf } from './model.mjs';
import { BACKFIRE, firesOf, IDLE, KELVIN, make, runWith } from './engines.mjs';
const which = process.argv[2];
const mg = (kg) => (kg * 1e6).toFixed(1);
const tell = (name, spec, changes, cycles, starts) => {
  const engine = make({ ...spec.engine, ...changes });
  const { rows, halt, state } = runWith(spec, changes, cycles, starts);
  console.log(`== ${name}: ${rows.length} サイクル ${halt ?? '回り続ける'} rpm ${rows.filter((_, i) => i < 3 || (i + 1) % 20 === 0).map(({ rpm }) => rpm?.toFixed(0)).join(' ')}`);
  for (const at of [0, 1, rows.length - 2]) {
    const row = rows[at]; if (row === undefined) continue;
    const spark = row.events.find(({ kind }) => kind === 'spark'); const injection = row.events.find(({ kind }) => kind === 'injection');
    console.log(`  ${at + 1} 回目:`, firesOf(row).map((e) => `${e.angle.toFixed(1)}° 水素 ${(volumeShareOf(engine, e) * 100).toFixed(1)}% ${(e.pressure / 1e5).toFixed(2)} bar`).join(' / '), '吸気中の最高', (row.spanPeak / 1e6).toFixed(3), 'MPa 戻る', mg(row.returned), 'mg',
      spark === undefined ? '' : `点火: 空気 ${mg(airOf(engine, spark))} mg 水素 ${mg(spark.fuel)} mg 体積 ${(volumeShareOf(engine, spark) * 100).toFixed(1)}%`, injection === undefined ? '' : `噴射 ${mg(injection.injected)} mg 圧力 ${(injection.before / 1e6).toFixed(3)} → ${(injection.pressure / 1e6).toFixed(3)} MPa`, '仕事', row.work.toFixed(1), '熱', row.heat.toFixed(1), '最高', (row.peak / 1e6).toFixed(2), 'MPa');
  }
  return state;
};
if (which === 'backfire') { tell('バックファイア', BACKFIRE, {}, 40); tell('直噴', BACKFIRE, { supply: 'direct' }, 60); tell('400 ℃', BACKFIRE, { spot: 400 + KELVIN }, 60); }
else if (which === 'idle') { tell('アイドル', IDLE, {}, 100); tell('アイドル 直噴', IDLE, { supply: 'direct' }, 100); }
else { tell('アイドル 進角 10', IDLE, {}, 80, { advance: 10 }); tell('アイドル 進角 0', IDLE, {}, 80, { advance: 0 }); tell('ガソリン 進角 5', IDLE, { supply: 'gasoline', spot: null }, 80); tell('700 ℃', BACKFIRE, { spot: 700 + KELVIN }, 40); }
