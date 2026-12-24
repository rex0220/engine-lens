// 見本の結末。摩擦（2 つの項を同じ割合で）と発熱を ±10% 動かしても、同じ種類の結末になるか。収支の残差も見る
import { single, build, section, idling, kicked, balance, RPM } from './model.mjs';
const S = { 'アイドル': [{}, e => idling(e, 1000)], '軽いはずみ車': [{ inertia: 0.005 }, e => idling(e, 1000)], 'キック': [{ throttle: 5e-5 }, e => kicked(e, 700)], '早すぎる点火': [{ throttle: 5e-5, advance: 40 }, e => kicked(e, 700)] };
for (const [name, [c, start]] of Object.entries(S)) {
  const kinds = new Set(), turnAt = [], restAt = [], back = []; let mech = 0, gas = 0, joule = 0;
  for (const k of [1, 0.9, 1.1]) for (const q of [1, 0.9, 1.1]) {
    const e = build({ ...single, ...c, fric0: single.fric0 * k, fric1: single.fric1 * k, heat: single.heat * q });
    let s = start(e), turn = null, fired = false, end = '30 サイクル運転', low = 0; const goal = s.deg + 720 * 30;
    while (s.deg < goal) {
      const r = section(e, s); if (!r) { end = '静止'; restAt.push(s.deg); break; }
      const b = balance(e, s, r.next); mech = Math.max(mech, b.mech / b.mechScale); gas = Math.max(gas, b.gas / b.gasScale); joule = Math.max(joule, b.mech, b.gas);
      s = r.next; low = Math.min(low, s.w / RPM); if (r.events.some(v => v[0] === '点火') && turn === null) fired = true;
      if (s.w === 0 && turn === null) turn = s.deg;
    }
    if (turn !== null) { turnAt.push(turn); back.push(-low); }
    kinds.add((turn === null ? '' : `${fired ? '点火の後' : '点火の前'}に反転 → `) + end);
  }
  const span = a => a.length ? `${Math.min(...a).toFixed(1)}〜${Math.max(...a).toFixed(1)}` : '—';
  console.log(name, [...kinds].join(' / '), '反転', span(turnAt), '静止', span(restAt), '逆向き最大 rpm', span(back), '標準の静止', restAt[0]?.toFixed(2) ?? '—');
  console.log('   残差の比 機械', mech.toExponential(1), '作動室', gas.toExponential(1), '最大', joule.toExponential(1), 'J');
}
