// 戻ったガスの数え方を、吸気 1 回ごとと、15° の区間ごとに比べる（設計書 AD-45、2cA-03、2cR-02）。どれも、吸気弁を通って吸気側へ出たガス。
// 戻り: 印が returning の間（`returned`）。向き: 燃えている間に始まった逆流を、途中の値の増え方から、向きが変わるまで追ったもの。全部: 火が付いた後のすべて（設計 0.50）。燃焼: 燃えている間に始まった区間と、付いた区間だけ（設計 0.49）。
// 使い方: … check-count.mjs table か、… check-count.mjs user（使う人の操作だけで）か、… check-count.mjs <種>（でたらめな 110 条件を 3 サイクルずつ）
import { advance, initialState, rpmOf } from './model.mjs';
import { BACKFIRE, IDLE, KELVIN, make } from './engines.mjs';
const mg = (kg) => (kg * 1e6).toFixed(1);
const LEAST = 1e-7;
const KEYS = ['戻り', '向き', '全部', '燃焼'];
/** 区間ごとの、4 通りの数え方。`onSection` に、区間の初めの状態と、数えたものを渡す */
function follow(engine, first, cycles, onSection, change = (state) => state) {
  let [state, going] = [first, false];
  for (let i = 0; i < 48 * cycles; i += 1) {
    state = change(state);
    const isLit = state.lit !== 'none' && (state.angle < 220 || state.angle > 710); // 吸気弁の閉じた所から始まれば、次に開くときに消える
    let [last, at, lit, isOn] = [0, state.time, isLit, state.burn !== null && isLit];
    const sums = { 戻り: 0, 向き: 0, 全部: 0, 燃焼: 0 };
    const result = advance(engine, state, ({ angle, back, burn, time }) => {
      const step = back - last; last = back;
      if (burn?.age === 0 && (angle < 220 || angle > 710)) { lit = true; isOn = true; return; } // 着火の点。その直前の点と、同じ時刻
      if (step > 0 && burn !== null) going = lit;
      if (time > at && !(step > 0)) going = false; // 同じ時刻の 2 つ目の点では、変えない
      at = time;
      if (!lit) return;
      sums.全部 += step; if (going) sums.向き += step; if (isOn) sums.燃焼 += step;
    });
    if (result.type !== 'moved') break;
    sums.戻り = result.returned;
    onSection(state, sums, result);
    if (result.next.lit === 'none') going = false;
    state = result.next;
  }
  return state;
}
const firesOf = ({ events }) => events.filter(({ kind }) => kind === 'backfire').length;
if (process.argv[2] === 'table') {
  for (const [spot, rpm, throttle] of [[500, 1000, 1], [540, 1500, 1], [600, 1500, 1], [600, 3000, 1], [600, 1000, 1], [900, 1000, 1], [700, 1000, 0.3], [600, 1000, 0.124]]) {
    const engine = make({ ...BACKFIRE.engine, spot: spot + KELVIN, hold: true });
    let [sum, fires] = [{ 戻り: 0, 向き: 0, 全部: 0, 燃焼: 0 }, 0];
    follow(engine, initialState(engine, { ...BACKFIRE.start, rpm, throttle }), 4, ({ cycle, angle }, sums, result) => { if (cycle === 3 && angle < 225) { fires += firesOf(result); for (const key of KEYS) sum[key] += sums[key]; } });
    console.log(`${spot} ℃ ${rpm} rpm 絞り ${throttle}: 火 ${fires} 回、${KEYS.map((key) => `${key} ${mg(sum[key])}`).join('、')} mg`);
  }
  process.exit();
}
if (process.argv[2] === 'user') {
  const cut = (at) => (state) => (state.cycle === at && state.angle === 0 ? { ...state, controls: { ...state.controls, spark: false } } : state);
  for (const [name, spec, changes, starts, change] of [
    ['バックファイアのまま', BACKFIRE, {}, {}],
    ['直噴に替え、火花を切って始める', BACKFIRE, { supply: 'direct' }, { spark: false }],
    ['直噴・700 ℃ に替え、火花を切って始める', BACKFIRE, { supply: 'direct', spot: 700 + KELVIN }, { spark: false }],
    ['直噴に替え、6 サイクル目から火花を切る', BACKFIRE, { supply: 'direct' }, {}, cut(5)],
    ['アイドルを直噴・600 ℃ に替え、火花を切って始める', IDLE, { supply: 'direct', spot: 600 + KELVIN }, { spark: false }],
    ['500 ℃ に替える', BACKFIRE, { spot: 500 + KELVIN }, {}],
    ['500 ℃ に替え、火花を切って始める', BACKFIRE, { spot: 500 + KELVIN }, { spark: false }],
  ]) {
    const engine = make({ ...spec.engine, ...changes });
    let [fires, before, now, first] = [0, 0, 0, ''];
    const end = follow(engine, initialState(engine, { ...spec.start, ...starts }), 60, (state, sums, result) => {
      fires += firesOf(result); if (sums.全部 >= LEAST) before += 1; if (sums.戻り >= LEAST) now += 1;
      if (sums.全部 >= LEAST && sums.戻り < LEAST) first ||= `${state.cycle + 1} サイクル目の ${state.angle}°→${result.next.angle}°、${rpmOf(state).toFixed(0)} rpm、${(sums.全部 * 1e6).toFixed(2)} mg`;
    }, change);
    console.log(`${name}: 火 ${fires} 回、バックファイアと書く区間 ${now}（設計 0.50 の決まりでは ${before}）${first && `。押し戻しだけの、初めの区間は ${first}`}。${end.cycle + 1} サイクル目まで`);
  }
  process.exit();
}
let seed = Number(process.argv[2] ?? 1) * 7907;
const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const between = (a, b) => a + (b - a) * random();
const sum = { 区間: 0, 戻った区間: 0, '0.1 mg 未満': 0, 書く区間: 0, 向きと違う: 0, 量の差の最大: 0, 全部と違う: 0, 全部の余りの最大: 0, 吸気: 0, 吸気で向きと違う: 0 };
const isSaid = (kg) => kg >= LEAST;
for (let n = 0; n < 110; n += 1) {
  const supply = random() < 0.85 ? 'port' : 'direct';
  const engine = make({ ...BACKFIRE.engine, supply, spot: between(450, 900) + KELVIN, ratio: between(4, 25), hold: true });
  let [returned, pushed, lit] = [0, 0, false];
  follow(engine, initialState(engine, { ...BACKFIRE.start, rpm: 10 ** between(2.3, 3.78), throttle: random() < 0.4 ? 1 : random() ** 2, spark: random() < 0.7 }), 3, (_, { 戻り: back, 向き: push, 全部: all }, result) => {
    sum.区間 += 1; if (back > 0) sum.戻った区間 += 1; if (back > 0 && !isSaid(back)) sum['0.1 mg 未満'] += 1; if (isSaid(back)) sum.書く区間 += 1;
    if (isSaid(back) !== isSaid(push)) sum.向きと違う += 1; if (isSaid(back) !== isSaid(all)) { sum.全部と違う += 1; sum.全部の余りの最大 = Math.max(sum.全部の余りの最大, (all - back) * 1e6); }
    sum.量の差の最大 = Math.max(sum.量の差の最大, Math.abs(back - push) * 1e6);
    returned += back; pushed += push; lit ||= firesOf(result) > 0;
    if (result.events.some(({ kind }) => kind === 'intake-close')) { if (lit) { sum.吸気 += 1; if (isSaid(returned) !== isSaid(pushed)) sum.吸気で向きと違う += 1; } [returned, pushed, lit] = [0, 0, false]; }
  });
}
console.log(`種 ${process.argv[2] ?? 1}:`, JSON.stringify(sum));
