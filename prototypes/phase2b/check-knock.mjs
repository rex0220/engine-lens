// ノッキング（付録 E.2）。使い方: check-knock.mjs map | fixes | tuned <0〜2>
import { cases, eventOf, KNOCK, make, rpmOf, runWith, SCALE } from './engines.mjs';
import { settle } from './model.mjs';
const [, , mode, part] = process.argv;
const percent = (result) => { const knock = eventOf(result, 'knock'); return knock ? `${(knock.left * 100).toFixed(1)}%` : '-'; };
if (mode === 'map') {
  const at = (engine, start) => percent(settle(make({ octane: 95, ratio: 10, hold: true, scale: SCALE, ...engine }), { throttle: 1, rpm: 1000, advance: 10, ...start }, 4));
  console.log('倍率 1 と 5（95、1,000 rpm、全開、進角 10°）');
  for (const scale of [1, SCALE]) console.log(' 倍率', scale, [8, 9, 10, 11, 12, 13, 14].map((ratio) => `${ratio}: ${at({ scale, ratio })}`).join('  '));
  console.log('回転数（圧縮比 13）', [600, 1000, 1500, 2000, 3000].map((rpm) => `${rpm}: ${at({ ratio: 13 }, { rpm })}`).join('  '));
  console.log('進角（圧縮比 13）', [0, 5, 10, 15, 20, 30].map((advance) => `${advance}: ${at({ ratio: 13 }, { advance })}`).join('  '));
  console.log('オクタン価（圧縮比 13）', [80, 85, 90, 95, 100].map((octane) => `${octane}: ${at({ ratio: 13, octane })}`).join('  '));
  console.log('絞り（圧縮比 13）', [0.124, 0.3, 0.5, 1].map((throttle) => `${throttle}: ${at({ ratio: 13 }, { throttle })}`).join('  '));
  console.log('比熱比 1.30 にしたとき（圧縮比 13）', [1, 2, 2.4, 3].map((scale) => `倍率 ${scale}: ${at({ ratio: 13, gamma: 1.3, scale })}`).join('  '), ' 比熱比 1.35・倍率 5:', at({ ratio: 13 }));
}
if (mode === 'fixes') {
  const show = (name, engine, start, rpm) => { const result = runWith({ engine: { ...KNOCK.engine, ...engine }, start: { ...KNOCK.start, ...start, ...(rpm && { rpm }) } }, {}, 80); const knock = eventOf(result, 'knock'); console.log(name, `${rpmOf(result.state).toFixed(0)} rpm`, percent(result), `最高 ${(result.peak / 1e6).toFixed(2)} MPa`, knock ? `${knock.angle.toFixed(1)}° 混合気 ${knock.temperature.toFixed(0)} K ${(knock.pressure / 1e6).toFixed(2)} MPa` : ''); };
  show('実験のまま', {}, {}); show('オクタン価 95', { octane: 95 }, {}); show('オクタン価 100', { octane: 100 }, {}); show('進角 10°', {}, { advance: 10 }); show('進角 5°', {}, { advance: 5 }); show('進角 0°', {}, { advance: 0 }, 1450); show('圧縮比 11', { ratio: 11 }, {}); show('圧縮比 10', { ratio: 10 }, {}, 1500); show('負荷 12', {}, { load: 12 }, 2000); show('負荷 8', {}, { load: 8 }, 2400); show('負荷 17', {}, { load: 17 }, 1500);
}
if (mode === 'tuned') for (const change of cases(Number(part))) { const result = runWith(KNOCK, change, 60); console.log(Object.values(change).join('/'), result.halt ?? `${rpmOf(result.state).toFixed(0)} rpm ${percent(result)}`); }
