// 落ち着いたアイドルの、1 サイクルのエネルギーの内訳
import { single, build, run, idling, kinetic, section, RPM } from './model.mjs';
const e = build(single); const s0 = run(single, x => idling(x, 1000), 150).s; let s = s0; const sum = { Qburn: 0, Qwall: 0, H: 0, Wgas: 0, Wres: 0 }; let worst = 0;
for (let i = 0; i < 48; i++) { const n = section(e, s).next; for (const k in sum) sum[k] += n[k]; worst = Math.max(worst, Math.abs(n.Wgas - n.Wres - kinetic(e, n) + kinetic(e, s))); s = n; }
console.log((s.w / RPM).toFixed(1), 'rpm', Object.entries(sum).map(([k, v]) => `${k} ${v.toFixed(2)} J`).join(' '), '運動エネルギー', kinetic(e, s).toFixed(1), 'J 残差', worst.toExponential(1), 'J 発熱に対して', (worst / sum.Qburn).toExponential(1), '中の増減', (s.U - s0.U).toFixed(3), 'J');
