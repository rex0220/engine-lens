// 履歴のメモリと、同じ計算を 2 回したときの一致
import { single, run, idling } from './model.mjs';
const freeze = n => Object.freeze({ time: n.t, angle: n.deg, omega: n.w, chambers: Object.freeze([Object.freeze({ mass: n.m, energy: n.U, fuel: n.fuel, fired: n.fired, burn: n.burn && Object.freeze({ ...n.burn }) })]), cycleEnergy: n.cycleEnergy, controls });
const position0 = 1e-9, controls = Object.freeze({ throttle: 1, load: 0, advance: 10, spark: true });
global.gc(); const m0 = process.memoryUsage().heapUsed, list = []; let seed; run(single, e => idling(e, 1000), 20, { onSection: (s, r) => { list.push(Object.freeze({ position: list.length, cause: 'section', state: freeze(r.next), events: Object.freeze(r.events) })); } });
const n0 = list.length; while (list.length < 100000) { const a = list[list.length % n0]; list.push(Object.freeze({ position: list.length, cause: 'section', state: freeze({ t: a.state.time + list.length, deg: a.state.angle + 15, w: a.state.omega + 1e-9, m: a.state.chambers[0].mass * 1.0001, U: a.state.chambers[0].energy * 1.0001, fuel: a.state.chambers[0].fuel, burn: a.state.chambers[0].burn, fired: a.state.chambers[0].fired, cycleEnergy: a.state.cycleEnergy + position0 }), events: Object.freeze([]) })); }
global.gc(); console.log('10 万件', ((process.memoryUsage().heapUsed - m0) / 1e6).toFixed(1), 'MB', '（サイクル数', (100000 / 48).toFixed(0) + '）');
const a = run(single, e => idling(e, 1000), 200).s, b = run(single, e => idling(e, 1000), 200).s; console.log('200 サイクルを 2 回', JSON.stringify(a) === JSON.stringify(b) ? 'ビットまで同じ' : '違う');
