// 熱の出入りを止めた圧縮を、断熱の式と比べる。弁の出入りの向きが細かく入れ替わらないかも見る
import { single, build, section, setLinear, kicked, gasOf, run, idling, R } from './model.mjs';
const c = { ...single, hWall: 0, spark: false, ivo: -10, ivc: 180, fric0: 0, fric1: 0 };
for (const [deg, sec] of [[1, 2e-4], [0.25, 5e-5]]) { const e = build(c); let s = kicked(e, 1500); const a = gasOf(e, s); let worst = 0;
  while (s.deg < 480) { s = section(e, s, { limit: { deg, sec } }).next; const b = gasOf(e, s); worst = Math.max(worst, Math.abs(b.P * b.V ** e.gamma / (a.P * a.V ** e.gamma) - 1)); }
  console.log(`刻み ${deg}°: PV^γ のずれ ${worst.toExponential(1)}`); }
for (const lin of [0, 0.002]) { setLinear(lin); let flips = 0, last = 0;
  run(single, e => idling(e, 1000), 5, { onSection: (s, r) => { const d = Math.sign(r.next.m - s.m); if (d && last && d !== last) flips++; if (d) last = d; } });
  let fine = 0, prev = 0; run(single, e => idling(e, 1000), 5, { onSection: () => {}, onStep: (s, k) => { const d = Math.sign(k.m); if (d && prev && d !== prev) fine++; if (d) prev = d; } });
  console.log('直線の幅', lin, '5 サイクルで流れの向きが変わった回数 区間ごと', flips, '刻みごと', fine); }
