// 弁とピストン、慣性トルク、振動、ロータリーの容積
import { single, build, piston, RAD, RPM } from './model.mjs';
const e = build(single);
const need = s => { let m = -1e9; for (let d = -140; d <= 240; d += 0.25) { const u = d + 10 + s; if (u >= 0 && u <= 230) m = Math.max(m, 9 * Math.sin(Math.PI * u / 230) ** 2 - piston(e, d).x * 1e3); } return m; };
console.log('要るすき間 mm', [0, 15, 30, 45].map(s => `${s}°: ${need(s).toFixed(2)}`).join('  '));
for (const rpm of [955, 3000, 6000]) { let m = 0; for (let d = 0; d < 360; d++) { const p = piston(e, d); m = Math.max(m, Math.abs(e.mRec * p.x1 * p.x2) * (rpm * RPM) ** 2); } console.log(rpm, 'rpm 慣性トルク最大', m.toFixed(1), 'N·m'); }
const off = { '1 気筒': [0], '2 気筒（360°）': [0, 360], '2 気筒（180°）': [0, 180], '4 気筒 1-3-4-2': [0, 540, 180, 360], '6 気筒 1-5-3-6-2-4': [0, 480, 240, 600, 120, 360] };
for (const [n, p] of Object.entries(off)) { const f = k => Math.hypot(p.reduce((a, x) => a + Math.cos(k * x * RAD), 0), p.reduce((a, x) => a + Math.sin(k * x * RAD), 0)), q = [...p].sort((a, b) => a - b), gap = q.map((x, i) => (q[i + 1] ?? q[0] + 720) - x); console.log(n, '一次', f(1).toFixed(2), '二次', f(2).toFixed(2), '爆発の間隔', gap.join('・'), 'ピン角', p.map(x => (720 - x) % 360).join('・')); }
{ const ec = 15, Rr = 105, b = 80; // 13B 相当の寸法。ローターの辺を直線とみなし、増減だけを比べる
  const pt = a => [ec * Math.cos(3 * a) + Rr * Math.cos(a), ec * Math.sin(3 * a) + Rr * Math.sin(a)];
  const area = a0 => { let s = 0; const N = 4000, P = []; for (let i = 0; i <= N; i++) P.push(pt(a0 + 2 * Math.PI / 3 * i / N)); for (let i = 0; i < P.length; i++) { const [x, y] = P[i], [u, v] = P[(i + 1) % P.length]; s += x * v - u * y; } return s / 2; };
  const as = Array.from({ length: 721 }, (_, i) => area(i * Math.PI / 720)), lo = Math.min(...as), hi = Math.max(...as); console.log('ロータリー 1 室の増減', ((hi - lo) * b / 1e3).toFixed(1), 'cc', '式 3√3·e·R·b', (3 * Math.sqrt(3) * ec * Rr * b / 1e3).toFixed(1));
  let w = 0; for (let i = 0; i <= 720; i++) { const a = i * Math.PI / 720, f = lo + (hi - lo) / 2 * (1 - Math.cos(2 * (a - as.indexOf(lo) * Math.PI / 720))); w = Math.max(w, Math.abs(f - as[i]) / (hi - lo)); } console.log('容積は出力軸の角度の 2/3 倍の正弦波か: ずれ', w.toExponential(1)); }
