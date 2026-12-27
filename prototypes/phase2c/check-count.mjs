// 戻ったガスの数え方を比べる（設計書 AD-45、2cA-03）。どれも、吸気弁を通って吸気側へ出たガス。
// 印: この回の吸気で火が付いた後の全部（`returned`）。燃焼: 燃えている間に始まった逆流を、向きが変わるまで。区間: 区間の初めに燃えているか、区間の中で付いた後だけ（設計 0.49）。
// 使い方: … check-count.mjs table か、… check-count.mjs <種>（でたらめな 110 条件を 3 サイクルずつ）
import { advance, initialState } from './model.mjs';
import { BACKFIRE, KELVIN, make } from './engines.mjs';
const mg = (kg) => (kg * 1e6).toFixed(1);
/** 吸気ごとの、3 通りの数え方と、付いた回数 */
function breathsOf(changes, start, cycles) {
  const engine = make({ ...BACKFIRE.engine, ...changes, hold: true });
  let state = initialState(engine, { ...BACKFIRE.start, ...start });
  const breaths = [];
  let now = null;
  for (let i = 0; i < 48 * cycles; i += 1) {
    let [last, going] = [0, now?.going ?? false];
    let isOn = state.burn !== null && state.lit;
    const result = advance(engine, state, ({ angle, back, burn }) => {
      const step = back - last; last = back;
      if (burn?.age === 0 && (angle < 220 || angle > 710)) { now ??= { fires: 0, mark: 0, burning: 0, section: 0 }; now.fires += 1; isOn = true; return; }
      if (now === null) return;
      if (step > 0 && burn !== null) going = true;
      if (step === 0) going = false;
      now.mark += step; if (going) now.burning += step; if (isOn) now.section += step;
    });
    if (result.type !== 'moved') break;
    if (now !== null) now.going = going;
    if (result.events.some(({ kind }) => kind === 'intake-close') && now !== null) { breaths.push({ ...now, cycle: state.cycle }); now = null; }
    state = result.next;
  }
  return breaths;
}
if (process.argv[2] === 'table') {
  for (const [spot, rpm, throttle] of [[500, 1000, 1], [540, 1500, 1], [600, 1500, 1], [600, 3000, 1], [600, 1000, 1], [900, 1000, 1], [700, 1000, 0.3], [600, 1000, 0.124]]) {
    const { fires, mark, burning, section } = breathsOf({ spot: spot + KELVIN }, { rpm, throttle }, 4).at(-1);
    console.log(`${spot} ℃ ${rpm} rpm 絞り ${throttle}: 火 ${fires} 回、印 ${mg(mark)} mg、燃焼 ${mg(burning)} mg、区間 ${mg(section)} mg`);
  }
  process.exit();
}
let seed = Number(process.argv[2] ?? 1) * 7907;
const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const between = (a, b) => a + (b - a) * random();
const sum = { 吸気: 0, 量が違う: 0, 答えが違う: 0, 量の差の最大: 0, 区間で答えが違う: 0 };
for (let n = 0; n < 110; n += 1) {
  const supply = random() < 0.85 ? 'port' : 'direct';
  for (const { mark, burning, section } of breathsOf({ supply, spot: between(450, 900) + KELVIN, ratio: between(4, 25) }, { rpm: 10 ** between(2.3, 3.78), throttle: random() < 0.4 ? 1 : random() ** 2, spark: random() < 0.7 }, 3)) {
    sum.吸気 += 1; if (mark - burning > 1e-7) sum.量が違う += 1; if (mark >= 1e-7 !== burning >= 1e-7) sum.答えが違う += 1; if (mark >= 1e-7 !== section >= 1e-7) sum.区間で答えが違う += 1;
    sum.量の差の最大 = Math.max(sum.量の差の最大, (mark - burning) * 1e6);
  }
}
console.log(`種 ${process.argv[2] ?? 1}:`, JSON.stringify(sum));
