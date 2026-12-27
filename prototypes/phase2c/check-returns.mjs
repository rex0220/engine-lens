// 火が付いた後に、ガスが吸気側へ戻るか。火ごとに、次の火か吸気弁が閉じるまでの、最高圧力と戻った量を見る。使い方: … check-returns.mjs <℃> <rpm> <絞り>
import { advance, initialState } from './model.mjs';
import { BACKFIRE, KELVIN, make } from './engines.mjs';
const [spot, rpm, throttle] = process.argv.slice(2).map(Number);
const engine = make({ ...BACKFIRE.engine, spot: spot + KELVIN, hold: true });
let state = initialState(engine, { ...BACKFIRE.start, rpm, throttle });
const fires = [];
let told = 0; // バックファイアと書く区間（0.1 mg 以上。AD-45）
for (let i = 0; i < 48 * 4; i += 1) {
  // 戻った量は区間の中で足されるので、途中の値の差を取る
  let last = 0;
  const seen = [];
  const { next, events, returned } = advance(engine, state, (each) => seen.push({ ...each, step: each.back - last, ...(last = each.back, {}) }));
  if (state.cycle > 0 && returned >= 1e-7) told += 1;
  let queue = events.filter(({ kind }) => kind === 'backfire');
  for (const each of seen) {
    if (queue.length > 0 && each.time >= queue[0].time) fires.push({ cycle: state.cycle, angle: queue[0].angle, peak: 0, back: 0, open: true, first: queue.shift().pressure });
    const fire = fires.at(-1);
    if (fire !== undefined && fire.open && each.angle <= 220) { fire.peak = Math.max(fire.peak, each.pressure); fire.back += each.step; } else if (fire !== undefined && each.angle > 220 && each.angle < 340) fire.open = false;
  }
  state = next;
}
const steady = fires.filter(({ cycle }) => cycle > 0);
console.log(`${spot} ℃ ${rpm} rpm 絞り ${throttle}: 火 ${steady.length}、大気圧を超えない ${steady.filter(({ peak }) => peak <= 101325).length}、戻りが 0.1 mg 未満 ${steady.filter(({ back }) => back < 1e-7).length}、バックファイアと書く区間 ${told} |`, steady.filter(({ cycle }) => cycle === 3).map(({ angle, first, peak, back }) => `${angle.toFixed(0)}° ${(first / 1e6).toFixed(3)}→${(peak / 1e6).toFixed(3)} ${(back * 1e6).toFixed(1)}mg`).join(' / '));
