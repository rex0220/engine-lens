// 刻みの細かさと答え、エネルギーの収支、断熱の式との比較
import { single, run, idling, kinetic, build, section, RPM, setLinear, gasOf, fold } from './model.mjs';
const f = (x, n = 4) => x.toFixed(n);
const r0 = build(single);
const levels = [[1, 2e-4], [0.5, 1e-4], [0.25, 5e-5], [0.125, 2.5e-5], [0.03125, 6.25e-6]];
for (const [name, c, rpm, cycles] of [['アイドル', single, 1000, 30], ['高い回転', { ...single, throttle: 5e-5 }, 4500, 60]]) {
  for (const lin of [0, 0.002]) { setLinear(lin); const rows = [];
    for (const [deg, sec] of levels) { let worst = 0; const t = performance.now();
      const r = run(c, e => idling(e, rpm), cycles, { limit: { deg, sec }, onSection: (s, { next: n }) => { const e = r0; worst = Math.max(worst, Math.abs(n.Wgas - n.Wres - (kinetic(e, n) - kinetic(e, s)))); } });
      rows.push([deg, r.s.w / RPM, worst, performance.now() - t, r.s.t, r.evals / r.sections, r.end]); }
    const ref = rows.at(-1)[1];
    for (const [deg, w, worst, ms, sim, ev, end] of rows) console.log(name, '直線の幅', lin, `刻み ${deg}°`, end, f(w), 'rpm', '差', ((w / ref - 1) * 100).toExponential(1) + '%', '収支の残差 J', worst.toExponential(1), `計算 ${f(ms, 0)} ms / 運転 ${f(sim, 2)} 秒`, `1 区間 ${f(ev, 0)} 回`); } }
