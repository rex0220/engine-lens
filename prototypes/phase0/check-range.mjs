// 定義の範囲の案: 範囲の中のでたらめな値（端を多めに）で、計算が続けられるか
import { setFlow, single, build, section, idling, kicked, stopped, RPM, gasOf } from './model.mjs';
const seed = Number(process.argv[2]), N = 260, [,, , flow = '0.5'] = process.argv; let x = seed * 7919 + 1; const rnd = () => (x = (x * 48271) % 2147483647) / 2147483647;
const pick = (lo, hi) => { const u = rnd(); return u < 0.15 ? lo : u > 0.85 ? hi : lo > 0 ? lo * (hi / lo) ** rnd() : lo + (hi - lo) * rnd(); };
setFlow(Number(flow)); const count = {}, bad = []; let most = 0, hot = 0, high = 0, slow = 0;
for (let i = 0; i < N; i++) {
  const stroke = pick(20, 200) / 1e3;
  const c = { ...single, bore: pick(20, 200) / 1e3, stroke, rod: stroke * pick(1, 5), cr: pick(4, 25), mRec: pick(0.01, 5), inertia: pick(1e-3, 10), fric0: pick(0.1, 100), fric1: pick(0.0001, 0.1), valveArea: 0, throttle: 0, load: pick(0, 1000), advance: pick(-20, 60), ivo: pick(-60, 40), ivc: pick(150, 280), evo: pick(440, 570), evc: pick(680, 780) };
  const pa = Math.PI * c.bore ** 2 / 4; c.valveArea = pa * pick(0.01, 0.3); c.throttle = rnd() < 0.1 ? 0 : pa * pick(0.0001, 0.3);
  const e = build(c); let s = rnd() < 0.5 ? idling(e, pick(100, 6000)) : kicked(e, pick(100, 6000)), end = '続く'; const t = performance.now();
  try { for (let k = 0; k < 110; k++) { let steps = 0; const r = section(e, s, { onStep: () => { if (++steps > 50000) throw new Error('刻みが多すぎる'); } }); if (!r) { end = '止まった'; break; } most = Math.max(most, steps); s = r.next; const g = gasOf(e, s); hot = Math.max(hot, g.T); high = Math.max(high, g.P); if (Math.abs(s.w) > 20000 * RPM) { end = '回転数が 20,000 を超えた'; break; } } }
  catch (err) { end = err.message.startsWith('計算') ? '計算できない' : err.message.slice(0, 40); if (bad.length < 3) bad.push(err.message.slice(0, 200) + JSON.stringify({ deg: s.deg.toFixed(1), rpm: (s.w / RPM).toFixed(0), m: s.m.toExponential(1), T: gasOf(e, s).T.toFixed(0), ...Object.fromEntries(Object.entries(c).filter(([k]) => ['bore', 'stroke', 'cr', 'inertia', 'mRec', 'valveArea', 'throttle', 'advance'].includes(k)).map(([k, v]) => [k, +v.toPrecision(3)])) })); }
  slow = Math.max(slow, performance.now() - t); count[end] = (count[end] ?? 0) + 1;
}
console.log(seed, JSON.stringify(count), '1 区間の刻み 最大', most, '最高', hot.toFixed(0), 'K', (high / 1e5).toFixed(0), 'bar', '1 件 最長', slow.toFixed(0), 'ms'); bad.forEach(b => console.log('  ', b));
