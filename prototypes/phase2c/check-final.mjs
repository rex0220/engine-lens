// バックファイアの実験の、負荷と始めの回転数の選び方。27 通りの、止まるまでのようす。使い方: … check-final.mjs <負荷> <rpm> [慣性]
import { advance, initialState } from './model.mjs';
import { BACKFIRE, cases, make } from './engines.mjs';
const [load, rpm, inertia = 0.2] = process.argv.slice(2).map(Number);
const tally = {};
let [turns, widest, most] = [[], 0, 0];
for (const each of cases()) {
  const engine = make({ ...BACKFIRE.engine, inertia, ...each });
  let state = initialState(engine, { ...BACKFIRE.start, rpm, load });
  let [ends, back, reversedAt] = ['回り続ける', 0, null];
  for (let i = 0; i < 48 * 40; i += 1) {
    const result = advance(engine, state);
    if (result.type !== 'moved') { ends = result.reason ?? '止まる'; break; }
    most = Math.max(most, result.events.filter(({ kind }) => kind === 'backfire').length);
    if (result.events.at(-1)?.kind === 'reversed') { reversedAt ??= result.next.angle + result.next.cycle * 720; }
    state = result.next;
    if (reversedAt !== null) back = Math.max(back, reversedAt - state.angle - state.cycle * 720);
    if (result.events.at(-1)?.kind === 'stopped') { ends = '止まる'; break; }
  }
  const key = `${reversedAt === null ? '' : '逆転してから'}${ends}`;
  tally[key] = (tally[key] ?? 0) + 1; turns.push(state.cycle); widest = Math.max(widest, back);
}
console.log(`負荷 ${load} ${rpm} rpm 慣性 ${inertia}`, JSON.stringify(tally), 'サイクル', Math.min(...turns), '〜', Math.max(...turns), '戻った角度の最大', widest.toFixed(0), '1 区間の火の最大', most);
