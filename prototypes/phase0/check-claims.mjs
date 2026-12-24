// 企画書の主張: 赤字の区間、軽いはずみ車、点火時期、始動、止まり方
import { single, run, idling, kicked, RPM, RAD, fold, gasOf, setLinear, build, section, stopped } from './model.mjs';
setLinear(0.002);
const r0 = build(single);
const part = process.argv[2];
if (part === 'idle') {
  for (const throttle of [5e-6, 6.2e-6, 7e-6, 1e-5, 5e-5]) { const r = run({ ...single, throttle }, e => idling(e, 1000), 150); console.log('絞り', throttle, r.end, (r.s.w / RPM).toFixed(0), 'rpm'); }
  let neg = 0, tot = 0, lo = 1e9, hi = 0, P = 0, T = 0; const work = [0, 0, 0, 0];
  const r = run(single, e => idling(e, 1000), 60, { onStep: (s, k, n) => { if (s.deg < 59 * 720) return; const d = n.deg - s.deg; tot += d; if (k.net < 0) neg += d; work[Math.floor(fold(s.deg) / 180)] += k.net * d * RAD; lo = Math.min(lo, s.w / RPM); hi = Math.max(hi, s.w / RPM); } , onSection: (s, x) => { const g = gasOf(r0, x.next); if (s.deg > 59 * 720) { P = Math.max(P, g.P); T = Math.max(T, g.T); } } });
  console.log('正味トルクが負', neg.toFixed(0), '/', tot.toFixed(0), '行程ごとの仕事 J', work.map(x => x.toFixed(1)).join(' '), 'rpm', lo.toFixed(0), '–', hi.toFixed(0), '最高', (P / 1e5).toFixed(1), 'bar', (T - 273).toFixed(0), '℃');
}
if (part === 'fly') { for (const inertia of [0.05, 0.03, 0.02, 0.015, 0.01, 0.008, 0.007, 0.006, 0.004]) { const r = run({ ...single, inertia }, e => idling(e, 1000), 60); console.log('慣性', inertia, r.end, r.end === '運転' ? (r.s.w / RPM).toFixed(0) + ' rpm' : `${r.s.deg.toFixed(1)}°（${r.sections} 区間目）`); }
  for (const limit of [{ deg: 1, sec: 2e-4 }, { deg: 0.25, sec: 5e-5 }, { deg: 0.0625, sec: 1.25e-5 }]) { let lo = 0.003, hi = 0.02; for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; run({ ...single, inertia: m }, e => idling(e, 1000), 20, { limit }).end === '運転' ? hi = m : lo = m; } console.log('止まる境目の慣性 刻み', limit.deg, hi.toFixed(6)); } }
if (part === 'spark') {
  for (const advance of [0, 10, 20, 30, 40, 50, 60]) { const r = run({ ...single, advance }, e => idling(e, 1000), 60); console.log('アイドル 進角', advance, r.end, r.end === '運転' ? (r.s.w / RPM).toFixed(0) + ' rpm' : `${(r.s.deg / 720).toFixed(2)} サイクル、${fold(r.s.deg).toFixed(0)}°`); }
  let a = 30; while (run({ ...single, advance: a }, e => idling(e, 1000), 100).end === '運転') a++; console.log('100 サイクルのうちに速さが 0 になる最初の進角', a);
}
if (part === 'kick') { for (const rpm of [500, 700]) for (const advance of [10, 20, 30, 40]) { let top = 0, back = 0, fired = false; const r = run({ ...single, throttle: 5e-5, advance }, e => kicked(e, rpm), 0.5, { keep: true, tmax: 0.5, onSection: (s, x) => { top = Math.max(top, x.next.deg); back = Math.min(back, x.next.w / RPM); if (x.events.some(v => v[0] === '点火')) fired = true; } }); console.log('キック', rpm, '進角', advance, fired ? '点火した' : '点火せず', r.s.deg >= 540 ? `越えた ${(r.s.w / RPM).toFixed(0)} rpm` : `${top.toFixed(0)}° で逆転、逆向き最大 ${(-back).toFixed(0)} rpm`); } 
  for (const rpm of [500, 600, 700, 800]) { let a = 0; const over = a => { const e = build({ ...single, throttle: 5e-5, advance: a }); let s = kicked(e, rpm); while (s.deg < 540 && s.w > 0) s = section(e, s).next; return s.w > 0; }; while (a <= 60 && over(a)) a++; console.log('キック', rpm, '圧縮を越えられない最初の進角', a); } }
if (part === 'rest') { for (const limit of [{ deg: 1, sec: 2e-4 }, { deg: 0.25, sec: 5e-5 }, { deg: 0.0625, sec: 1.25e-5 }]) { const turns = []; const r = run({ ...single, inertia: 0.006 }, e => idling(e, 1000), 60, { keep: true, tmax: 20, limit, onSection: (s, x) => { if (x.next.w === 0) turns.push(x.next.deg.toFixed(2)); } }); console.log('刻み', limit.deg, r.end, r.s.deg.toFixed(3) + '°', r.s.t.toFixed(4), '秒', '折り返し', turns.join(' → '), '区間', r.sections); } }
