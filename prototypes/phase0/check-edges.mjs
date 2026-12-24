// レビュー 0A・0B・0R の再現例が、直した決まりで 1 通りに決まるか
import { single, build, section, idling, kicked, stopped, staticTorque, fold, balance, lift, rk4 } from './model.mjs';
const ok = (name, pass, detail) => { console.log(pass ? '合格' : '不合格', name, detail); if (!pass) process.exitCode = 1; };
const open = { ...single, throttle: 5e-5 };
{ // 0A-01: 反転した直後に釣り合いを切る
  const e = build(open); let s = kicked(e, 500); while (s.w > 0) s = section(e, s).next;
  const f = build({ ...open, load: Math.abs(staticTorque(e, s)) - open.fric0 - 1e-4 });
  const us = [5e-5, 1e-5, 1e-7].map(sec => { const n = section(f, s, { limit: { deg: 0.25, sec } }).next; return [(n.t - s.t) * 1e6, n.w, stopped(f, n)]; });
  ok('0A-01', us.every(([t, w, rest]) => Math.abs(t - 0.7802) < 1e-3 && w === 0 && rest), us.map(([t]) => t.toFixed(4) + ' µs').join('、'));
}
for (const advance of [15, 15.000000000000057, 14.999999999999943, 15.0000001]) { // 0A-02
  const e = build({ ...open, advance }); let s = kicked(e, 700); const ev = []; while (s.deg < 360 && s.w > 0) { const r = section(e, s); ev.push(...r.events); s = r.next; }
  const fire = ev.filter(v => v[0] === '点火'); ok('0A-02', fire.length === 1 && fire[0][1] === 345, `進角 ${advance} 点火 ${JSON.stringify(fire)}`);
}
{ // 0A-02: 弁の角度が目盛り・ほかの弁と重なる。正転でも逆転でも、1 回ずつ
  const e = build({ ...open, ivo: 0, evc: 720, ivc: 225 }), count = (from, w) => { let s = { ...idling(e, 1000), deg: from }; if (w < 0) s.w = -s.w; const ev = []; for (let i = 0; i < 48; i++) { const r = section(e, s); ev.push(...r.events); s = r.next; } return ev.filter(v => v[0].includes('弁')).map(v => v[0]).sort().join(' '); };
  const all = ['吸気弁が閉じる', '吸気弁が開く', '排気弁が閉じる', '排気弁が開く'].sort().join(' '); ok('0A-02 弁', count(0, 1) === all && count(720, -1) === all, `正転 ${count(0, 1)} ／ 逆転 ${count(720, -1)}`);
}
{ // 0B-01: 止まった後に負荷を減らす
  const e = build({ ...single, load: 50 }); let s = idling(e, 1000); while (!stopped(e, s)) s = section(e, s).next; const f = build(single);
  ok('0B-01', section(e, s) === null && !stopped(f, s) && section(f, s).next.deg === 300, `${s.deg.toFixed(3)}° で静止、負荷 0 で ${section(f, s).next.deg}° へ`);
}
{ // 0B-02: 進角を途中で変える。[変える角度, 新しい進角] の列
  const fires = (first, changes) => { let e = build({ ...single, advance: first }), s = idling(e, 1000); const at = []; while (s.deg < 1440) { const c = changes.find(([d]) => d === s.deg); if (c) e = build({ ...single, advance: c[1] }); const r = section(e, s); at.push(...r.events.filter(v => v[0] === '点火').map(v => v[1])); s = r.next; } return at.join('、'); };
  const a = fires(60, [[345, -20]]); ok('0B-02 点火の後に遅らせる', a === '300、1100', a);
  const b = fires(10, [[330, 40], [345, -20]]); ok('0B-02 飛び越してから遅らせる', b === '380、1100', b);
  const c = fires(10, [[330, 40]]); ok('0B-02 飛び越したまま', c === '1040', c);
}
// ここから 0R。キック 500 rpm の最初の反転で、ガスのトルクが抵抗を less だけ上回る負荷に替える
const turn = (advance, rpm) => { const e = build({ ...open, advance }); let s = kicked(e, rpm), last = []; while (s.w > 0) { const r = section(e, s); s = r.next; last = r.events; } return { e, s, last }; };
for (const [id, advance, less, want] of [['0R-01', 18.509, 1e-5, 7.234954], ['0R-02', 18.49, 10 ** -3.5, 53.883776], ['0R-08', 10, 1e-7, 0.001]]) {
  const { e, s } = turn(advance, 500), f = build({ ...open, advance, load: Math.abs(staticTorque(e, s)) - open.fric0 - less });
  const all = [5e-5, 1e-5, 1e-6, 1e-7].map(sec => { const n = section(f, s, { limit: { deg: 0.25, sec } }).next, b = balance(f, s, n); return { us: (n.t - s.t) * 1e6, ok: n.w === 0 && stopped(f, n), ratio: b.mech / b.mechScale }; });
  ok(id, all.every(v => v.ok && Math.abs(v.us - want) < 1e-5 && v.ratio < 1e-6), all.map(v => `${v.us.toFixed(6)} µs（${v.ratio.toExponential(1)}）`).join('、'));
}
{ // 0R-03: 点火の角度の直前・ちょうど・直後で速さが 0 になる。点火の無い計算で止まる角度を先に求め、回転数を 1 桁ずつ動かして探す
  const at = 341.905991, rest = rpm => turn(10, rpm).s.deg, seen = {}; let lo = 500, hi = 500.00001; const buf = new DataView(new ArrayBuffer(8)), near = (v, k) => { buf.setFloat64(0, v); buf.setBigInt64(0, buf.getBigInt64(0) + BigInt(k)); return buf.getFloat64(0); };
  for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (m === lo || m === hi) break; rest(m) < at ? lo = m : hi = m; }
  for (let k = -40; k <= 40; k++) { const rpm = near(hi, k), d = rest(rpm); seen[d < at ? '直前' : d === at ? 'ちょうど' : '直後'] ??= [rpm, d]; }
  for (const [name, [rpm, d]] of Object.entries(seen)) { const { s, last } = turn(360 - at, rpm); ok('0R-03 ' + name, s.fired === (d >= at) && s.w === 0, `止まる角度との差 ${(d - at).toExponential(1)}°、${last.map(v => v[0]).join(' → ')}`); }
  const { s, last } = turn(18.094009, 500.000001107); ok('0R-03 報告の例', !s.fired, last.map(v => v[0]).join(' → '));
}
{ // 0R-04: 容積一定で出入りの無い燃焼の、残りの燃料。解析解は exp(−5(t/D)³)
  const e = build({ ...single, inertia: 1e30, throttle: 0, hWall: 0 }), D = 0.009, out = [];
  for (const part of [0.5, 1]) { let s = { ...kicked(e, 100), deg: 300, w: 0, burn: { age: 0, duration: D } }; for (const k of ['Wgas', 'Wres', 'Qburn', 'Qwall', 'H']) s[k] = 0; const f0 = s.fuel, N = Math.round(D * part / 5e-5); for (let i = 0; i < N; i++) s = rk4(e, s, D * part / N, 1).n; out.push([s.fuel / f0, Math.exp(-5 * part ** 3)]); }
  ok('0R-04', out.every(([a, b]) => Math.abs(a / b - 1) < 1e-6), out.map(([a, b]) => `${a.toFixed(6)}（解析解との比のずれ ${(a / b - 1).toExponential(1)}）`).join('、'));
}
{ // 0R-07: 弁の流れと停留点が、同じ角度を使う
  const e = build({ ...open, ivo: 0.0000004, ivc: 220.0000004, evo: 499.9999996, evc: 719.9999996 }), ev = []; let s = idling(e, 1000); while (s.deg < 1440) { const r = section(e, s); ev.push(...r.events); s = r.next; }
  const want = { '吸気弁が開く': e.ivo, '吸気弁が閉じる': e.ivc, '排気弁が開く': e.evo, '排気弁が閉じる': e.evc }, hits = ev.filter(v => v[0].includes('弁'));
  ok('0R-07', hits.length === 8 && hits.every(([name, d]) => fold(d) === fold(want[name])) && lift(e.ivo, e.ivo, e.ivc) === 0 && lift(e.ivc, e.ivo, e.ivc) === 0 && lift(e.ivo + 1e-6, e.ivo, e.ivc) > 0, `吸気 ${e.ivo}–${e.ivc}、排気 ${e.evo}–${e.evc}`);
}
