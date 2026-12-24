// 釣り合いの近く: 速さが 0 になったところで、ガスのトルクが抵抗をわずかに上回る（下回る）負荷に替える。
// 次に止まる瞬間が刻みの上限によらないか、収支が合うか。引数 = 乱数の種、件数、spark（反転の直前に点火させる。燃え始めは、壁に逃げる熱と燃焼の熱が入れ替わり、止まってまた動くことがある）
import { single, build, section, idling, kicked, stopped, staticTorque, balance, rk4 } from './model.mjs';
let x = Number(process.argv[2]) * 7919 + 1; const N = Number(process.argv[3] ?? 300), SPARK = process.argv[4] === 'spark', rnd = () => (x = (x * 48271) % 2147483647) / 2147483647;
let phy = 0, small = 0, joule = 0, done = 0, mech = 0, gas = 0, evals = 0, hump = 0, rest = 0, worst = ''; const bad = [], fail = {}; let long = 0;
while (done < N) {
  const c = { ...single, throttle: rnd() < 0.7 ? 5e-5 : 6.2e-6, advance: -5 + 50 * rnd(), inertia: 10 ** (rnd() * 3.3 - 3), fric0: 10 ** (rnd() * 3 - 1) };
  const kick = SPARK || rnd() < 0.8, rpm = 200 + (kick ? 500 : 800) * rnd(), slow = e => { let s = kick ? kicked(e, rpm) : idling(e, rpm), k = 0; while (s.w > 0 && k++ < 150) s = section(e, s).next; return s; };
  if (SPARK) { const at = slow(build({ ...c, spark: false })); if (at.w !== 0 || at.deg < 300.5 || at.deg > 379) continue;
    // 反転した瞬間に、ガスのトルクが増えも減りもしない点火の角度を二分法で探し、そのごく近くを選ぶ
    const rise = d => { const e = build({ ...c, advance: 360 - at.deg + d }), s = slow(e), n = rk4(build({ ...c, inertia: 1e30 }), s, 1e-8, 1).n; return Math.abs(staticTorque(e, n)) - Math.abs(staticTorque(e, s)); };
    let lo = 0, hi = 0.5; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; rise(m) < 0 ? lo = m : hi = m; } c.advance = 360 - at.deg + lo * (1 - (rnd() < 0.2 ? -1 : 1) * 10 ** (rnd() * 4 - 5)); }
  const e = build(c), s = slow(e); if (SPARK && !s.burn) continue;
  const extra = Math.abs(staticTorque(e, s)) - e.fric0, eps = 10 ** (SPARK ? rnd() * 7 - 9 : rnd() * 12 - 11) * (rnd() < 0.1 ? -1 : 1);
  if (s.w !== 0 || extra - eps <= 0) continue;
  done++; const f = build({ ...c, load: extra - eps }), go = sec => { const out = []; let n = s; for (let i = 0; i < 4; i++) { let r; try { r = section(f, n, { limit: { deg: 0.25, sec } }); } catch (err) { out.error = err.message.slice(0, 14); break; } if (!r) break; const b = balance(f, n, r.next); out.push({ t: r.next.t - s.t, deg: r.next.deg, w: r.next.w, mech: b.mech / b.mechScale, gas: b.gas / b.gasScale, joule: b.mech, over: b.mech > Math.max(1e-6 * b.mechScale, 1e-18) || b.gas > 1e-6 * b.gasScale, evals: r.evals }); n = r.next; } return out; };
  const a = go(5e-5), ref = go(2e-6);
  if (eps < 0) { rest++; if (a.length) bad.push('止まっているはず'); continue; }
  if (a[0]?.w === 0) hump++;
  for (const v of a) { if (v.over) phy++; if (v.mech > 1e-6) { small++; joule = Math.max(joule, v.joule); } if (v.mech > mech) { mech = v.mech; worst = `差 ${eps.toExponential(1)} 進み ${(v.t * 1e6).toFixed(3)} µs`; } gas = Math.max(gas, v.gas); evals = Math.max(evals, v.evals); }
  if (a.error) { fail[a.error] = (fail[a.error] ?? 0) + 1; }
  if (ref.error) long++; // 細かい刻みのほうだけ、上限の回数に届いた。そこまでを比べる
  const same = (a.length === ref.length || ref.error || a.error) && a.slice(0, Math.min(a.length, ref.length)).every((v, i) => (v.w === 0) === (ref[i].w === 0) && Math.abs(v.t - ref[i].t) <= 1e-6 * ref[i].t + 2e-9 && Math.abs(v.deg - ref[i].deg) < 1e-5);
  if (!same) bad.push(JSON.stringify({ eps, inertia: e.inertia, deg: s.deg, burn: s.burn && s.burn.age / s.burn.duration, a: a.map(v => [v.t * 1e6, v.deg, v.w]), ref: ref.map(v => [v.t * 1e6, v.deg, v.w]) }));
}
console.log('種', process.argv[2], '件数', done, '止まったまま', rest, 'すぐまた止まる', hump, '食い違い', bad.length, '計算できない', JSON.stringify(fail), '比べる側が途中まで', long, 'PHY-07 の不合格', phy, `（比だけなら ${small} 件、その残差は最大 ${joule.toExponential(1)} J）`, '残差の比の最大 機械', mech.toExponential(1), `（${worst}）`, '作動室', gas.toExponential(1), '1 区間の計算 最大', evals); bad.slice(0, 4).forEach(b => console.log('  ', b));
