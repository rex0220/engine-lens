// Phase 0 の設計を確かめるための使い捨ての試作。製品の src/ とは別に書いたもの。
// 0° = 吸気の上死点。吸気 0–180、圧縮 180–360、膨張 360–540、排気 540–720。単位は SI、角度だけ度。
export const RAD = Math.PI / 180;
export const R = 287, P0 = 101325, T0 = 300;
export const RPM = Math.PI / 30;

/** 仮の値。実機の測定値ではない。 */
export const single = {
  bore: 0.070, stroke: 0.065, rod: 0.120, cr: 10, mRec: 0.25,
  inertia: 0.05, fric0: 1.2, fric1: 0.006,
  ivo: -10, ivc: 220, evo: 500, evc: 730, valveArea: 4e-4,
  gamma: 1.35, hWall: 300, tWall: 420,
  heat: 44e6 * 0.8, fuelFraction: 1 / 15.7, burnAngle: 50, burnRpm: 3000, burnPower: 0.26,
  throttle: 6.2e-6, load: 0, advance: 10, spark: true,
};
/** 刻み: 1 回に進む角度（度）と時間（秒）の上限 */
export const FINE = { deg: 0.25, sec: 5e-5 };

export function build(c) {
  const r = c.stroke / 2, A = Math.PI * c.bore ** 2 / 4, Vd = A * c.stroke;
  const valves = Object.fromEntries(['ivo', 'ivc', 'evo', 'evc'].map(k => [k, snap(c[k])])); // 流れの計算と停留点で、同じ値を使う
  return { ...c, ...valves, r, A, Vd, Vc: Vd / (c.cr - 1), cv: R / (c.gamma - 1) };
}
/** できごとの角度の格子（1e-6°） */
const snap = a => Math.round(a * 1e6) / 1e6;
/** 0 以上 n 未満に直す。初めから範囲の中にある値は、最後の桁まで変えない */
export const fold = (a, n = 720) => { const x = a % n, y = x < 0 ? x + n : x; return y === n || y === 0 ? 0 : y; };
/** 上死点からの距離と、角度（ラジアン）での 1・2 階微分 */
export function piston(e, deg) {
  const th = fold(deg) * RAD, s = Math.sin(th), k = Math.cos(th), { r, rod: l } = e, q = Math.sqrt(l * l - r * r * s * s);
  return { x: r + l - r * k - q, x1: r * s + r * r * s * k / q, x2: r * k + r * r * ((k * k - s * s) / q + r * r * s * s * k * k / q ** 3) };
}
export function lift(deg, open, close) {
  const d = fold(deg - open), w = close - open;
  return d < w ? Math.sin(Math.PI * d / w) ** 2 : 0;
}
let NEWTON = true; export const setNewton = v => { NEWTON = v; };
let FLOW = 0.5; export const setFlow = v => { FLOW = v; };
let LINEAR = 0; // 圧力差が小さいところを直線にする幅（圧力の比）
export const setLinear = v => { LINEAR = v; };
function flowOf(area, pu, tu, pd, y) {
  if (area <= 0 || pu <= pd) return 0;
  const crit = (2 / (y + 1)) ** (y / (y - 1)), f = pr => Math.sqrt(2 * y / (y - 1) * (pr ** (2 / y) - pr ** ((y + 1) / y)));
  const pr = Math.max(pd / pu, crit), g = area * pu / Math.sqrt(R * tu);
  return LINEAR > 0 && 1 - pr < LINEAR ? g * f(1 - LINEAR) * (1 - pr) / LINEAR : g * f(pr);
}
export function gasOf(e, s) {
  const p = piston(e, s.deg), V = e.Vc + e.A * p.x, P = (e.gamma - 1) * s.U / V;
  return { p, V, P, T: s.U / (s.m * e.cv) };
}
const KEYS = ['deg', 'w', 'm', 'U', 'fuel', 'Wgas', 'Wres', 'Qburn', 'Qwall', 'H'];
function rates(e, s, sign) {
  const { p, V, P, T } = gasOf(e, s), cp = e.cv + R;
  const iv = e.valveArea * lift(s.deg, e.ivo, e.ivc), ev = e.valveArea * lift(s.deg, e.evo, e.evc);
  const ia = iv > 0 && e.throttle > 0 ? iv * e.throttle / Math.hypot(iv, e.throttle) : 0;
  let dm = 0, H = 0, df = 0;
  for (const [a, fresh] of [[ia, e.fuelFraction], [ev, 0]]) {
    if (P < P0) { const q = flowOf(a, P0, T0, P, e.gamma); dm += q; H += q * cp * T0; df += q * fresh; }
    else { const q = flowOf(a, P, T, P0, e.gamma); dm -= q; H -= q * cp * T; df -= q * s.fuel / s.m; }
  }
  let Qburn = 0;
  if (s.burn) { const z = s.burn.age / s.burn.duration, b = s.fuel * 15 * z * z / s.burn.duration; df -= b; Qburn = b * e.heat; }
  const Qwall = e.hWall * (2 * e.A + Math.PI * e.bore * p.x) * (T - e.tWall);
  const Tgas = (P - P0) * e.A * p.x1, res = e.fric0 + e.load + e.fric1 * sign * s.w; // 向きを固定し、速さ 0 の先までなめらかに延ばす
  const dw = (Tgas - sign * res - e.mRec * p.x1 * p.x2 * s.w * s.w) / (e.inertia + e.mRec * p.x1 * p.x1);
  return { deg: s.w / RAD, w: dw, m: dm, U: H + Qburn - Qwall - P * e.A * p.x1 * s.w, fuel: df, Wgas: Tgas * s.w, Wres: res * sign * s.w, Qburn, Qwall, H, Tgas, net: Tgas - sign * res };
}
const move = (s, d, h) => {
  const n = { ...s, t: s.t + h }; for (const k of KEYS) n[k] = s[k] + d[k] * h;
  if (s.burn) n.burn = { duration: s.burn.duration, age: s.burn.age + h };
  return n;
};
/** 1 刻み。calm は、その間に速さがいまの半分を超えて変わらないか、加速度が初めの半分を超えて変わらないこと。
 * 前者なら速さは 0 にならず、後者なら速さは一方へ変わり続けるので、終わりの符号だけで途中の停止が分かる */
export function rk4(e, s, h, sign) {
  const a = rates(e, s, sign), b = rates(e, move(s, a, h / 2), sign), c = rates(e, move(s, b, h / 2), sign), d = rates(e, move(s, c, h), sign), k = {};
  for (const i of KEYS) k[i] = (a[i] + 2 * b[i] + 2 * c[i] + d[i]) / 6;
  const n = move(s, k, h), dw = [a.w, b.w, c.w, d.w];
  return { n, calm: h * Math.max(...dw.map(Math.abs)) <= Math.abs(s.w) / 2 || dw.every(x => Math.abs(x - a.w) <= Math.abs(a.w) / 2) };
}
export const kinetic = (e, s) => (e.inertia + e.mRec * piston(e, s.deg).x1 ** 2) * s.w * s.w / 2;
export function staticTorque(e, s) { const g = gasOf(e, s); return (g.P - P0) * e.A * g.p.x1; }
/** 止まっているか。ガスのトルクが、止まっているときの摩擦と負荷を越えない */
export const stopped = (e, s) => s.w === 0 && Math.abs(staticTorque(e, s)) <= e.fric0 + e.load;

/** できごとの角度。1e-6° の格子に丸めるので、2 つの角度は同じか、1e-6° 以上離れているかのどちらかになる */
const grid = a => fold(snap(fold(a)));
const MIN_STEP = 1e-9, MAX_STEPS = 50000, MAX_SPEED = 20000 * RPM;
/** 進む向きの、次の目盛りまでにある停留点。角度と、そこで起きるできごとの組 */
function stopsOf(e, from, sign) {
  const end = sign > 0 ? (Math.floor(from / 15) + 1) * 15 : (Math.ceil(from / 15) - 1) * 15, at = new Map([[end, []]]);
  if (fold(end, 360) === 0) at.get(end).push('上死点'); else if (fold(end, 180) === 0) at.get(end).push('下死点');
  const add = (angle, name) => {
    const a = grid(angle); let k = sign > 0 ? Math.floor((from - a) / 720) : Math.ceil((from - a) / 720), x;
    do { k += sign; x = a + 720 * k; } while (sign * (x - from) <= 0); // 始点は含めない
    if (sign * (end - x) >= 0) at.set(x, [...(at.get(x) ?? []), name]);
  };
  add(e.ivo, sign > 0 ? '吸気弁が開く' : '吸気弁が閉じる'); add(e.ivc, sign > 0 ? '吸気弁が閉じる' : '吸気弁が開く');
  add(e.evo, sign > 0 ? '排気弁が開く' : '排気弁が閉じる'); add(e.evc, sign > 0 ? '排気弁が閉じる' : '排気弁が開く');
  if (sign > 0) add(360 - e.advance, '点火');
  return [...at].map(([deg, names]) => ({ deg, names })).sort((p, q) => sign * (p.deg - q.deg));
}
const sound = s => [s.t, s.w, s.deg, s.m, s.U, s.fuel, ...(s.burn ? [s.burn.age, s.burn.duration] : [])].every(Number.isFinite) && s.m > 0 && s.U > 0 && Math.abs(s.w) <= MAX_SPEED;

/** 次の 15° の目盛りか、速さが 0 になる瞬間まで進む。止まっていれば null、計算できなければ例外 */
export function section(e, s0, { limit = FINE, onStep } = {}) {
  if (stopped(e, s0)) return null;
  const sign = s0.w !== 0 ? Math.sign(s0.w) : Math.sign(staticTorque(e, s0));
  let s = { ...s0, Wgas: 0, Wres: 0, Qburn: 0, Qwall: 0, H: 0 }, evals = 0, steps = 0;
  const events = [];
  for (const stop of stopsOf(e, s0.deg, sign)) {
    while (s.deg !== stop.deg) {
      if (++steps > MAX_STEPS) throw new Error('計算できない: 刻みの上限');
      let h = Math.min(limit.sec, limit.deg * RAD / Math.max(Math.abs(s.w), 1e-9));
      if (FLOW > 0) { // 弁の開きが大きく部屋が小さいほど、中身は速く入れ替わる
        const g = gasOf(e, s), a = e.valveArea * (lift(s.deg, e.ivo, e.ivc) + lift(s.deg, e.evo, e.evc));
        if (a > 0) h = Math.min(h, FLOW * g.V / (a * Math.sqrt(e.gamma * R * Math.max(g.T, T0))));
      }
      if (s.burn) h = Math.min(h, s.burn.duration - s.burn.age);
      const over = x => sign * (x.deg - stop.deg) >= 0, back = x => sign * x.w <= 0;
      let { n, calm } = rk4(e, s, h, sign); evals++;
      while (!calm && h > MIN_STEP) { h = Math.max(h / 2, MIN_STEP); ({ n, calm } = rk4(e, s, h, sign)); evals++; }
      if (back(n)) { // 速さ 0 の瞬間を二分法で探す。下限の刻みでも落ち着かないときは、その終わりを速さ 0 とする
        if (calm) { let lo = 0; for (;;) { const mid = lo + (h - lo) / 2; if (mid <= lo || mid >= h) break; const x = rk4(e, s, mid, sign).n; evals++; if (back(x)) { h = mid; n = x; } else lo = mid; } }
        n.w = 0;
      }
      if (over(n) && n.deg !== stop.deg) { // 停留点に着く瞬間を探す。ニュートン法で、範囲を外れたら二分法に戻す
        let lo = 0, hi = h, x = n, last = h;
        for (let i = 0; i < 60 && Math.abs(x.deg - stop.deg) >= 1e-11; i++) {
          const mid = lo + (hi - lo) / 2, aim = NEWTON && !back(x) ? last + (stop.deg - x.deg) * RAD / x.w : mid;
          const at = aim > lo && aim < hi ? aim : mid; if (at === lo || at === hi) break;
          last = at; x = rk4(e, s, at, sign).n; evals++;
          if (over(x)) hi = at; else lo = at;
        }
        n = x; n.deg = stop.deg; if (back(n)) n.w = 0;
      }
      if (!sound(n)) throw new Error(`計算できない: 範囲 ${JSON.stringify(n)}`);
      if (onStep) onStep(s, rates(e, s, sign), n);
      if (n.burn && n.burn.age >= n.burn.duration) { n.burn = null; events.push(['燃え終わり', n.deg]); }
      s = n;
      if (s.w === 0) break;
    }
    if (s.deg !== stop.deg) break;
    for (const name of stop.names) {
      if (name !== '点火') { events.push([name, stop.deg]); continue; }
      if (!e.spark || s.fired || s.burn) continue;
      const rpm = Math.max(50, s.w / RPM);
      s = { ...s, fired: true, burn: { age: 0, duration: e.burnAngle * (rpm / e.burnRpm) ** e.burnPower / (6 * rpm) } }; events.push([name, stop.deg]);
    }
    if (fold(stop.deg) === 180) s = { ...s, fired: false };
    if (fold(stop.deg) === 0 && s.w > 0) s = { ...s, cycleEnergy: kinetic(e, s) };
    if (s.w === 0) break;
  }
  if (s.w === 0) events.push(['速さが 0', s.deg]);
  return { next: s, events, evals };
}
/** 収支の残差（J）と、それを比べる大きさ。機械の側と、作動室の側 */
export function balance(e, s, n) {
  const mech = n.Wgas - n.Wres - (kinetic(e, n) - kinetic(e, s)), dV = gasOf(e, n).V - gasOf(e, s).V;
  const gas = n.H + n.Qburn - n.Qwall - n.Wgas - P0 * dV - (n.U - s.U);
  return { mech: Math.abs(mech), mechScale: kinetic(e, s) + Math.abs(n.Wgas) + Math.abs(n.Wres), gas: Math.abs(gas), gasScale: s.U };
}
const state = (e, deg, rpm, T, fuel) => { const V = e.Vc + e.A * piston(e, deg).x, m = P0 * V / (R * T), s = { t: 0, deg, w: rpm * RPM, m, U: m * e.cv * T, fuel: m * fuel, burn: null, fired: false }; return { ...s, cycleEnergy: kinetic(e, s) }; };
/** 吸気の上死点。燃え残りのガスが入っている */
export const idling = (e, rpm) => state(e, 0, rpm, 800, 0);
/** 下死点で混合気が満ちたところから、キックで回し始める */
export const kicked = (e, rpm) => state(e, 180, rpm, T0, e.fuelFraction);

export function run(c, start, cycles, opt = {}) {
  const e = build(c); let s = start(e); const s0 = s; let sections = 0, evals = 0;
  while (s.deg < s0.deg + 720 * cycles && s.t < (opt.tmax ?? 60)) {
    const r = section(e, s, opt); if (!r) return { e, s, sections, evals, end: '止まった' };
    sections++; evals += r.evals; if (opt.onSection) opt.onSection(s, r);
    s = r.next;
    if (s.w <= 0 && !opt.keep) return { e, s, sections, evals, end: s.w === 0 ? '速さが 0' : '逆転' };
  }
  return { e, s, sections, evals, end: '運転' };
}
