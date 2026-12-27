// 値を広く振ったとき、計算が続くか。種を決めたでたらめな値で、始めから 144 区間。使い方: … check-range.mjs <種>
import { advance, count, initialState } from './model.mjs';
import { KELVIN, make } from './engines.mjs';
let seed = Number(process.argv[2] ?? 1) * 7919;
const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const between = (a, b) => a + (b - a) * random();
const sum = { 回した: 0, 止まった: 0, 失敗: [], 収支の最大: 0, 区間の火の最大: 0, 組の最大: 0, 火: 0, 直噴の火: 0, 最高圧力: 0, 最高温度: 0 };
for (let n = 0; n < 60; n += 1) {
  const supply = random() < 0.5 ? 'port' : 'direct';
  const options = { supply, spot: between(200, 900) + KELVIN, inertia: 10 ** between(-2, -0.3), ratio: between(4, 25), friction: between(0.2, 3) };
  const start = { rpm: 10 ** between(2, 3.9), throttle: random() < 0.2 ? 1 : random(), load: random() < 0.5 ? 0 : between(0, 30), advance: between(-20, 60), spark: random() < 0.7, from: random() < 0.3 ? 'kick' : 'running' };
  const engine = make(options);
  let state = initialState(engine, start);
  sum.回した += 1;
  for (let i = 0; i < 144; i += 1) {
    const pairs = count.pairs;
    const result = advance(engine, state, ({ pressure, temperature }) => { sum.最高圧力 = Math.max(sum.最高圧力, pressure / 1e6); sum.最高温度 = Math.max(sum.最高温度, temperature); });
    sum.組の最大 = Math.max(sum.組の最大, count.pairs - pairs);
    if (result.type === 'stopped') { sum.止まった += 1; break; }
    if (result.type === 'failed') { sum.失敗.push([result.reason, options, start]); break; }
    const fires = result.events.filter(({ kind }) => kind === 'backfire').length;
    sum.火 += fires; if (supply === 'direct') sum.直噴の火 += fires;
    sum.区間の火の最大 = Math.max(sum.区間の火の最大, fires);
    if (Math.abs(state.omega) > 1) sum.収支の最大 = Math.max(sum.収支の最大, Math.abs(result.residual.gas), Math.abs(result.residual.mechanical));
    if (result.next.fuel < 0 || result.next.burned < 0 || 35.3 * result.next.fuel + result.next.burned > result.next.mass * (1 + 1e-9)) { sum.失敗.push(['成分が合わない', result.next]); break; }
    state = result.next;
  }
}
console.log(JSON.stringify(sum));
