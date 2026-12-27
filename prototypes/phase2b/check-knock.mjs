// ノッキング（付録 E.2）。使い方: check-knock.mjs map | spark | fixes <0・1> | rise | split | tuned <0〜2>
import { cases, eventOf, KNOCK, make, rpmOf, runWith, SCALE } from './engines.mjs';
import { advance, initialState, settle } from './model.mjs';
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
// 火花より前に、自然に火が付くか
if (mode === 'spark') {
  const lit = (result) => { const event = result.events.find(({ kind }) => kind === 'knock' || kind === 'ignition'); return event === undefined ? '-' : `${event.angle.toFixed(1)}°${event.kind === 'ignition' ? '（火花より前）' : ''}`; };
  for (const [octane, ratio] of [[90, 13], [80, 14]]) console.log('火花を切る。オクタン価', octane, '圧縮比', ratio, lit(settle(make({ ...KNOCK.engine, octane, ratio }), { ...KNOCK.start, spark: false }, 3)));
  for (const ratio of [14, 18, 22, 25]) console.log('オクタン価 80、進角 0°、圧縮比', ratio, [100, 200, 300, 600, 1000].map((rpm) => `${rpm} rpm: ${lit(settle(make({ octane: 80, ratio, hold: true, scale: SCALE }), { throttle: 1, rpm, advance: 0 }, 2))}`).join('  '));
}
/** 1 サイクルごとの、残りの割合（%）と最高圧力。起きなければ 0 */
function strengths({ engine, start }, cycles) {
  const built = make(engine); let state = initialState(built, start); const [left, peaks] = [[], []];
  for (let i = 0; i < cycles * 48; i += 1) {
    if (state.angle === 0) { left.push(0); peaks.push(0); }
    const result = advance(built, state, (now) => { peaks[peaks.length - 1] = Math.max(peaks.at(-1), now.pressure); });
    const knock = eventOf(result, 'knock'); if (knock) left[left.length - 1] = knock.left * 100;
    state = result.next;
  }
  return { left, peaks, state };
}
// 1 つだけ変える。始めの回転数も変えない
if (mode === 'fixes') for (const [name, engine, start] of [
  [['実験のまま', {}, {}], ['オクタン価 95', { octane: 95 }, {}], ['オクタン価 100', { octane: 100 }, {}], ['進角 10°', {}, { advance: 10 }], ['進角 5°', {}, { advance: 5 }], ['進角 0°', {}, { advance: 0 }]],
  [['圧縮比 11', { ratio: 11 }, {}], ['圧縮比 10', { ratio: 10 }, {}], ['負荷 12', {}, { load: 12 }], ['負荷 8', {}, { load: 8 }], ['負荷 17', {}, { load: 17 }]],
][Number(part)]) {
  const { left, peaks, state } = strengths({ engine: { ...KNOCK.engine, ...engine }, start: { ...KNOCK.start, ...start } }, 120);
  const last = left.findLastIndex((each) => each > 0) + 1;
  console.log(name, '1〜3 サイクル目', left.slice(0, 3).map((each) => each.toFixed(1)).join('・'), ' 120 サイクル目', `${left[119].toFixed(1)}%`, `最高 ${(peaks[119] / 1e6).toFixed(2)} MPa`, `${rpmOf(state).toFixed(0)} rpm`, last === 0 ? '1 回も起きない' : `最後は ${last} サイクル目`);
}
// ノッキングの後に、圧力が上がるか
if (mode === 'rise') {
  const all = [];
  for (const octane of [85, 90, 95]) for (const load of [12, 16]) {
    const built = make({ ...KNOCK.engine, octane }); let state = initialState(built, { ...KNOCK.start, load });
    for (let i = 0; i < 20 * 48; i += 1) { const points = []; const result = advance(built, state, (now) => points.push(now)); const knock = eventOf(result, 'knock'); if (knock) all.push({ octane, load, cycle: state.cycle + 1, left: knock.left * 100, angle: knock.angle, before: knock.pressure / 1e6, top: Math.max(...points.filter((point) => point.angle > knock.angle).map((point) => point.pressure)) / 1e6 }); state = result.next; }
  }
  const [up, down] = [all.filter(({ before, top }) => top > before).sort((a, b) => a.left - b.left), all.filter(({ before, top }) => top <= before).sort((a, b) => b.left - a.left)];
  const say = ({ octane, load, cycle, left, angle, before, top }) => `オクタン価 ${octane} 負荷 ${load} の ${cycle} サイクル目 ${angle.toFixed(1)}° 残り ${left.toFixed(2)}% ${before.toFixed(3)} → ${top.toFixed(3)} MPa`;
  console.log('上がった', up.length, '回。いちばん残りの少ないもの:', say(up[0]), '\n上がらなかった', down.length, '回。いちばん残りの多いもの:', say(down[0]), '\n例:', say(all.find(({ octane, load, cycle }) => octane === 95 && load === 16 && cycle === 1)));
}
// 一気に燃え終わる前に、区間が終わるとき
if (mode === 'split') for (const early of [11, 14, 17, 30]) {
  const built = make(KNOCK.engine); let state = initialState(built, { ...KNOCK.start, advance: early });
  for (;;) {
    const points = []; const result = advance(built, state, (now) => points.push(now)); const knock = eventOf(result, 'knock');
    if (knock) {
      const later = []; const after = advance(built, result.next, (now) => later.push(now)); const highest = (list) => (Math.max(...list.map(({ pressure }) => pressure)) / 1e6).toFixed(3);
      console.log('進角', early, `${knock.angle.toFixed(1)}° 残り ${(knock.left * 100).toFixed(1)}%`, `${(knock.pressure / 1e6).toFixed(3)} MPa → その区間の最高 ${highest(points.filter(({ angle }) => angle > knock.angle))}`, eventOf(result, 'burn-end') ? '同じ区間で燃え終わる' : `${eventOf(after, 'burn-end').angle.toFixed(1)}° で燃え終わる。次の区間の最高 ${highest(later)}`);
      break;
    }
    state = result.next;
  }
}
if (mode === 'tuned') for (const change of cases(Number(part))) { const result = runWith(KNOCK, change, 60); console.log(Object.values(change).join('/'), result.halt ?? `${rpmOf(result.state).toFixed(0)} rpm ${percent(result)}`); }
