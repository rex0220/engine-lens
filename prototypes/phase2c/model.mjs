// 使い捨ての試作（docs/architecture.md 8 章・付録 F）。1 気筒の計算に、水素の体積、直噴、熱い所での着火を足した。
// 弁・ピストン・流れの式は製品のもの（src/engine/）をそのまま使い、ガスの成分と、刻みと停留点を書き直した。
import { compileEngine } from '../../src/engine/definition/compile.ts';
import { AMBIENT, burnDuration, GASOLINE, inSeries, massFlow, RESIDUAL_TEMPERATURE, valveAreaAt, WORKING_GAS } from '../../src/engine/gas.ts';
import { CYCLE, RADIANS_PER_DEGREE, RADIANS_PER_SECOND_PER_RPM, snapAngle } from '../../src/engine/units.ts';

const { gamma: GAMMA, constant: AIR, wallTemperature: WALL_T, wallTransfer: TRANSFER } = WORKING_GAS;
/** 水素の気体定数（J/(kg·K)）。8.314 / 0.002016 */
const HYDROGEN_CONSTANT = 4124;
/** 水素 1 kg を燃やし切る空気（kg） */
export const AIR_PER_HYDROGEN = 34.3;
/** 理論混合気が燃えた後のガス（水蒸気と窒素）の気体定数。H2 + 0.5 O2 + 1.88 N2（3.38 mol）が、H2O + 1.88 N2（2.88 mol）になるので、395.7 × 2.88 / 3.38 */
export const BURNED_CONSTANT = 337;
export const HYDROGEN = { heat: 120e6 * 0.8, share: 1 / (1 + AIR_PER_HYDROGEN), limit: 1 / (1 + AIR_PER_HYDROGEN), thinnest: 0.01, burn: { angle: 20, rpm: 3000, power: 0.26, minRpm: 50 } };
/** 着火の遅れ（秒）。FM99-5 の表の、理論混合気 105 点（0.43〜2.5 気圧、857〜1,323 K）への当てはめ */
export const delayAt = (temperature) => 1.5e-10 * Math.exp(14500 / temperature);

/**
 * `supply` は 'port'（吸気管への噴射）・'direct'（直噴）・'gasoline'（比べるため）。`spot` は熱い所の温度（K）か null。
 * `burned` を false にすると、燃えた後のガスを空気と同じとみなす。`repeat` を false にすると、1 回の吸気で 1 回だけ付く。
 */
export function engineOf(json, { supply = 'gasoline', spot = null, burned = true, repeat = true, scale = 1, friction = 1, heat = 1, burnAngle, inertia, ratio, thinnest, volume = true, hold = false } = {}) {
  const [c] = json.cylinders;
  const single = compileEngine({ ...json, cylinders: [{ ...c, compressionRatio: ratio ?? c.compressionRatio }] });
  const base = supply === 'gasoline' ? GASOLINE : HYDROGEN;
  const fuel = { ...base, heat: base.heat * heat, thinnest: thinnest ?? base.thinnest, burn: { ...base.burn, angle: burnAngle ?? base.burn.angle } };
  const isHydrogen = supply !== 'gasoline';
  const constants = { fuel: isHydrogen && volume ? HYDROGEN_CONSTANT - AIR : 0, burned: isHydrogen && burned && volume ? BURNED_CONSTANT - AIR : 0 };
  const fresh = supply === 'direct' ? 0 : fuel.share;
  return {
    ...single, supply, spot, repeat, scale, fuel, fresh, constants, freshConstant: AIR + constants.fuel * fresh, inertia: hold ? 1e9 : (inertia ?? single.inertia),
    friction: single.friction * friction, frictionPerSpeed: single.frictionPerSpeed * friction, chamber: single.chambers[0],
  };
}
const [ANGLE, OMEGA, RESIST, MASS, ENERGY, FUEL, BURNED, WORK, HEAT, WALL, ENTHALPY, READY, BACK, SIZE] = Array.from({ length: 14 }, (_, i) => i);
const NOTCH = 15;
const pressureOf = (energy, volume) => ((GAMMA - 1) * energy) / volume;
export const constantOf = ({ constants }, { mass, fuel, burned }) => AIR + (constants.fuel * fuel + constants.burned * burned) / mass;
export const temperatureOf = (engine, gas) => (gas.energy * (GAMMA - 1)) / (gas.mass * constantOf(engine, gas));
export const volumeOf = (engine, angle) => engine.chamber.shapeAt(angle).volume;
const gasTorque = ({ chamber }, { angle, energy }) => { const { volume, volumeSlope } = chamber.shapeAt(angle); return (pressureOf(energy, volume) - AMBIENT.pressure) * volumeSlope; };
const kinetic = ({ inertia, chamber }, angle, omega) => ((inertia + chamber.shapeAt(angle).inertia) * omega * omega) / 2;
const isStopped = (engine, state) => state.omega === 0 && Math.abs(gasTorque(engine, state)) <= engine.friction + state.controls.load;
/** 空気の量（kg）。燃えた後のガスと、水素を除いたもの */
export const airOf = ({ fuel }, gas) => Math.max(0, gas.mass - gas.burned - gas.fuel / (fuel.share * (1 + AIR_PER_HYDROGEN)));
/** 水素が、作動室のガスの体積に占める割合 */
export const volumeShareOf = (engine, gas) => (HYDROGEN_CONSTANT * gas.fuel) / (gas.mass * constantOf(engine, gas));
/** 空気の中で火が付く、いちばん薄い濃さ（体積の割合）。Stępień（2021）の 4〜75% */
export const LEANEST = 0.04;
/** 薄さの境目を越える瞬間の扱い。'found' は、瞬間を探して刻みを終える。'pair' は、刻みの組の初めだけ見る。'stage' は、刻みの途中の値でも見る（後の 2 つは、比べるため） */
export const check = { leanest: LEANEST, by: 'found' };
/** 足し始めるのは、4% 以上になったとき。やめるのは、割合で 10^-9 だけ低い境目を下回ったとき。成分の変わらない流出で、丸めのために行き来しないように（2cA-01） */
const isRich = (engine, gas) => volumeShareOf(engine, gas) >= check.leanest;
const isLean = (engine, gas) => volumeShareOf(engine, gas) < check.leanest * (1 - 1e-9);

function rateOf(engine, controls, direction, burn, atSpot) {
  const { inertia, friction, frictionPerSpeed, fuel, chamber } = engine;
  const heatAt = GAMMA / (GAMMA - 1);
  return (m, after) => {
    const shape = chamber.shapeAt(m[ANGLE]);
    const gas = { mass: m[MASS], energy: m[ENERGY], fuel: m[FUEL], burned: m[BURNED] };
    const constant = constantOf(engine, gas);
    const [pressure, temperature] = [pressureOf(gas.energy, shape.volume), temperatureOf(engine, gas)];
    const out = new Float64Array(SIZE);
    const pass = (area, share, burned, from, key) => {
      if (pressure < AMBIENT.pressure) {
        const flow = massFlow({ gamma: GAMMA, constant: from }, area, AMBIENT.pressure, AMBIENT.temperature, pressure);
        out[MASS] += flow; out[ENTHALPY] += flow * heatAt * from * AMBIENT.temperature; out[FUEL] += flow * share; out[BURNED] += flow * burned;
      } else {
        const flow = massFlow({ gamma: GAMMA, constant }, area, pressure, temperature, AMBIENT.pressure);
        out[MASS] -= flow; out[ENTHALPY] -= flow * heatAt * constant * temperature; out[FUEL] -= (flow * gas.fuel) / gas.mass; out[BURNED] -= (flow * gas.burned) / gas.mass;
        if (key !== undefined) out[key] += flow;
      }
    };
    pass(inSeries(valveAreaAt(chamber.intake, m[ANGLE]), chamber.throttleArea * controls.throttle), engine.fresh, 0, engine.freshConstant, BACK);
    pass(valveAreaAt(chamber.exhaust, m[ANGLE]), 0, 1, AIR + engine.constants.burned, undefined);
    const lit = burn === null ? 0 : (gas.fuel * 15 * ((burn.age + after) / burn.duration) ** 2) / burn.duration;
    out[HEAT] = lit * fuel.heat; out[FUEL] -= lit; out[BURNED] += lit / fuel.share;
    out[WALL] = TRANSFER * shape.wallArea * (temperature - WALL_T);
    const torque = (pressure - AMBIENT.pressure) * shape.volumeSlope;
    const resistance = friction + controls.load + frictionPerSpeed * direction * m[OMEGA];
    out[ENERGY] = out[ENTHALPY] + out[HEAT] - out[WALL] - pressure * shape.volumeSlope * m[OMEGA];
    out[ANGLE] = m[OMEGA] / RADIANS_PER_DEGREE;
    out[OMEGA] = (torque - direction * resistance - shape.inertiaHalfSlope * m[OMEGA] ** 2) / (inertia + shape.inertia);
    out[RESIST] = resistance * direction * m[OMEGA]; out[WORK] = torque * m[OMEGA];
    if (atSpot && (check.by !== 'stage' || (m[READY] < 1 && isRich(engine, gas)))) out[READY] = 1 / (engine.scale * delayAt(engine.spot));
    return out;
  };
}
const moved = (from, rate, h) => from.map((value, i) => value + rate[i] * h);
function rungeKutta(rate, from, h, a, began) {
  const b = rate(moved(from, a, h / 2), began + h / 2);
  const c = rate(moved(from, b, h / 2), began + h / 2);
  const d = rate(moved(from, c, h), began + h);
  return { next: from.map((value, i) => value + ((a[i] + 2 * b[i] + 2 * c[i] + d[i]) / 6) * h), slopes: [a[OMEGA], b[OMEGA], c[OMEGA], d[OMEGA]] };
}
export const count = { pairs: 0 };
/** 1 組で許す誤差と、刻みの長さに掛ける数。細かくしたときの差を見るために変える */
export const tolerance = { value: 1e-10, length: 1 };
function stepPair(rate, from, h) {
  count.pairs += 1;
  const a = rate(from, 0);
  const whole = rungeKutta(rate, from, h, a, 0);
  const half = rungeKutta(rate, from, h / 2, a, 0);
  const rest = rungeKutta(rate, half.next, h / 2, rate(half.next, h / 2), h / 2);
  const { next } = rest;
  const slopes = [whole, half, rest].flatMap((each) => each.slopes);
  const calm = h * Math.max(...slopes.map(Math.abs)) <= Math.abs(from[OMEGA]) / 2 || Math.max(...slopes.map((s) => Math.abs(s - a[OMEGA]))) <= Math.abs(a[OMEGA]) / 2;
  const errorOf = (key, scale) => Math.abs(next[key] - whole.next[key]) / 15 / (tolerance.value * scale);
  return { next, calm, error: Math.max(errorOf(OMEGA, Math.max(Math.abs(from[OMEGA]), Math.abs(next[OMEGA]))), errorOf(MASS, from[MASS]), errorOf(ENERGY, from[ENERGY]), errorOf(READY, 1)) };
}
function stopsFrom({ chamber, valveStops }, controls, from, direction) {
  const end = direction > 0 ? (Math.floor(from / NOTCH) + 1) * NOTCH : (Math.ceil(from / NOTCH) - 1) * NOTCH;
  const stops = new Map([[end, end % 180 === 0 ? [end % 360 === 0 ? 'top' : 'bottom'] : []]]);
  const add = (folded, kind) => {
    const angle = folded === 0 && direction > 0 ? CYCLE : folded;
    if (direction * (angle - from) <= 0 || direction * (end - angle) < 0) return;
    stops.set(angle, [...(stops.get(angle) ?? []), kind]);
  };
  for (const { angle, forward, backward } of valveStops) add(angle, direction > 0 ? forward : backward);
  if (direction > 0) add(snapAngle(360 - controls.advance), 'start-angle');
  return [...stops].sort(([a], [b]) => direction * (a - b));
}
function stepToward(rate, from, target, direction, h, isCrossed) {
  const isBack = (m) => direction * m[OMEGA] <= 0;
  const isOver = (m) => direction * (m[ANGLE] - target) >= 0;
  const isLit = (m) => from[READY] < 1 && m[READY] >= 1;
  let time = h;
  let { next: end, calm, error } = stepPair(rate, from, time);
  while (!(calm && error <= 1) && time > 1e-9) { time = Math.max(time / 2, 1e-9); ({ next: end, calm, error } = stepPair(rate, from, time)); }
  const longest = Math.max(error <= 1 / 32 ? 2 * time : time, 1e-9);
  const isPast = (m) => isBack(m) || isOver(m) || isLit(m) || isCrossed(m);
  if (isPast(end) && !(isOver(end) && end[ANGLE] === target && !isLit(end) && !isCrossed(end))) {
    for (let low = 0, i = 0; i < 60; i += 1) {
      const middle = low + (time - low) / 2;
      if (middle <= low || middle >= time) break;
      const { next: tried } = stepPair(rate, from, middle);
      if (isPast(tried)) { time = middle; end = tried; } else low = middle;
    }
    if (isBack(end)) end[OMEGA] = 0;
    if (isLit(end)) end[READY] = 1;
    if (isOver(end)) end[ANGLE] = target;
  }
  return { moment: end, time, longest };
}
/** 直噴で噴く水素の質量と、一緒に入るエネルギー */
function injectionInto(engine, content) {
  const injected = Math.max(0, airOf(engine, content) / AIR_PER_HYDROGEN - content.fuel);
  return { injected, enthalpy: (injected * (AIR + engine.constants.fuel) * GAMMA * AMBIENT.temperature) / (GAMMA - 1) };
}
/**
 * 次の 15° の目盛りか、速さが 0 になる瞬間まで進める。`seen` には、途中の値を渡す。着火の進みが 0 に戻る所では、直前と直後の 2 つを渡す（2cR-03）。
 * `lit` は、この回の吸気で火が付いたかの印（AD-45）。none = 付いていない。returning = 付いて、そのための逆流が続いているかもしれない。settled = 付いたが、燃え終わって、流れが吸い込みに戻った。
 */
export function advance(engine, state, seen) {
  if (isStopped(engine, state)) return { type: 'stopped' };
  const { controls } = state;
  const direction = (state.omega !== 0 ? state.omega : gasTorque(engine, state)) > 0 ? 1 : -1;
  let { cycle, time, fired, burn, lit } = state;
  const crossesBack = direction < 0 && state.angle === 0;
  if (crossesBack) cycle -= 1;
  let now = new Float64Array(SIZE);
  now.set([crossesBack ? CYCLE : state.angle, state.omega, 0, state.mass, state.energy, state.fuel, state.burned, 0, 0, 0, 0, state.ready, 0]);
  const start = now;
  const events = [];
  let [steps, longest, open, returned] = [0, Infinity, valveAreaAt(engine.chamber.intake, start[ANGLE]) > 0, 0];
  const beganShut = !open;
  const contentOf = (m) => ({ mass: m[MASS], energy: m[ENERGY], fuel: m[FUEL], burned: m[BURNED] });
  const readings = () => ({ angle: now[ANGLE], pressure: pressureOf(now[ENERGY], volumeOf(engine, now[ANGLE])), temperature: temperatureOf(engine, contentOf(now)), ...contentOf(now), burn, back: now[BACK], ready: now[READY], time });
  for (const [target, kinds] of stopsFrom(engine, controls, start[ANGLE], direction)) {
    open = valveAreaAt(engine.chamber.intake, (now[ANGLE] + target) / 2) > 0;
    if (now === start && beganShut && open) lit = 'none'; // 弁の角度ちょうどから、開く側へ動き出した（2cR-01）
    while (now[ANGLE] !== target) {
      steps += 2;
      if (steps > 50_000 / tolerance.length) return { type: 'failed', reason: 'step-limit' };
      let length = 2 * tolerance.length * Math.min(5e-5, (0.25 * RADIANS_PER_DEGREE) / Math.max(Math.abs(now[OMEGA]), 1e-9));
      if (burn !== null) length = Math.min(length, burn.duration - burn.age);
      const mayLight = engine.spot !== null && open && burn === null && (engine.repeat || lit === 'none');
      const atSpot = mayLight && (check.by === 'stage' || (now[READY] > 0 ? !isLean(engine, contentOf(now)) : isRich(engine, contentOf(now))));
      if (mayLight && !atSpot && now[READY] > 0) { now[READY] = 0; seen?.(readings()); } // 薄くなってやめたら、初めから
      const watched = check.by === 'found' && mayLight ? (atSpot ? (m) => isLean(engine, contentOf(m)) : (m) => isRich(engine, contentOf(m))) : () => false;
      const reached = stepToward(rateOf(engine, controls, direction, burn, atSpot), now, target, direction, Math.min(longest, length), watched);
      const before = now;
      now = reached.moment; time += reached.time; longest = reached.longest;
      if (!now.every(Number.isFinite) || Math.abs(now[OMEGA]) > 2100 || now[MASS] <= 0 || now[ENERGY] <= 0) return { type: 'failed', reason: 'out-of-range' };
      if (burn !== null) burn = { ...burn, age: burn.age + reached.time };
      if (lit === 'returning') returned += now[BACK] - before[BACK];
      if (now[READY] >= 1) {
        seen?.(readings());
        now[READY] = 0;
        events.push({ kind: 'backfire', ...readings(), share: now[FUEL] / now[MASS] / engine.fuel.share });
        burn = { age: 0, duration: burnDuration(engine.fuel, Math.abs(now[OMEGA])) }; lit = 'returning'; longest = Infinity;
      } else if (burn !== null && burn.age >= burn.duration) { burn = null; events.push({ kind: 'burn-end', angle: now[ANGLE] }); }
      if (lit === 'returning' && burn === null && open && pressureOf(now[ENERGY], volumeOf(engine, now[ANGLE])) <= AMBIENT.pressure) lit = 'settled';
      seen?.(readings());
      if (now[OMEGA] === 0) break;
    }
    if (now[ANGLE] !== target) break;
    for (const kind of kinds) {
      if (kind !== 'start-angle') events.push({ kind, angle: target });
      else if (controls.spark && !fired && burn === null) {
        fired = true; burn = { age: 0, duration: burnDuration(engine.fuel, now[OMEGA]) };
        events.push({ kind: 'spark', ...readings(), share: now[FUEL] / now[MASS] / engine.fuel.share });
      }
      if (kind === 'bottom' && target === 180) fired = false;
      if (kind === 'intake-open') { now[READY] = 0; lit = 'none'; }
      if (kind === 'intake-close') {
        if (now[READY] > 0) { now[READY] = 0; seen?.(readings()); }
        if (engine.supply === 'direct' && direction > 0) {
          const content = contentOf(now);
          const { injected, enthalpy } = injectionInto(engine, content);
          now[MASS] += injected; now[FUEL] += injected; now[ENERGY] += enthalpy; now[ENTHALPY] += enthalpy;
          events.push({ kind: 'injection', injected, ...readings(), before: pressureOf(content.energy, volumeOf(engine, target)) });
          seen?.(readings());
        }
      }
    }
    if (now[OMEGA] === 0) break;
  }
  const wraps = now[ANGLE] === CYCLE;
  const next = { cycle: wraps ? cycle + 1 : cycle, angle: wraps ? 0 : now[ANGLE], omega: now[OMEGA], time, ...contentOf(now), fired, burn, lit, ready: now[READY], controls };
  if (next.omega === 0) events.push({ kind: !isStopped(engine, next) && direction * gasTorque(engine, next) < 0 ? 'reversed' : 'stopped', angle: next.angle });
  const change = volumeOf(engine, now[ANGLE]) - volumeOf(engine, start[ANGLE]);
  const residual = {
    mechanical: (now[WORK] - now[RESIST] - (kinetic(engine, now[ANGLE], now[OMEGA]) - kinetic(engine, start[ANGLE], start[OMEGA]))) / kinetic(engine, start[ANGLE], start[OMEGA] || 1),
    gas: (now[ENTHALPY] + now[HEAT] - now[WALL] - now[WORK] - AMBIENT.pressure * change - (now[ENERGY] - start[ENERGY])) / start[ENERGY],
  };
  return { type: 'moved', next, events, gasWork: now[WORK], burnHeat: now[HEAT], wallHeat: now[WALL], back: now[BACK], returned, residual };
}
export function initialState(engine, { from = 'running', rpm = 1000, throttle = 1, load = 0, advance: ahead = 10, spark = true } = {}) {
  const isRunning = from === 'running';
  const angle = isRunning ? 0 : 180;
  const T = isRunning ? RESIDUAL_TEMPERATURE : AMBIENT.temperature;
  const constant = isRunning ? AIR + engine.constants.burned : engine.freshConstant;
  const mass = (AMBIENT.pressure * volumeOf(engine, angle)) / (constant * T);
  let content = { mass, energy: (AMBIENT.pressure * volumeOf(engine, angle)) / (GAMMA - 1), fuel: isRunning ? 0 : mass * engine.fresh, burned: isRunning ? mass : 0 };
  // 直噴のキックで、吸気弁がもう閉じていれば、噴いた後から始める（2cA-02）
  if (!isRunning && engine.supply === 'direct' && valveAreaAt(engine.chamber.intake, angle) === 0) {
    const { injected, enthalpy } = injectionInto(engine, content);
    content = { ...content, mass: mass + injected, energy: content.energy + enthalpy, fuel: injected };
  }
  return {
    cycle: 0, angle, omega: rpm * RADIANS_PER_SECOND_PER_RPM, time: 0, ...content,
    fired: false, burn: null, lit: 'none', ready: 0, controls: { throttle, load, advance: ahead, spark },
  };
}
export const rpmOf = (state) => (state.omega * 30) / Math.PI;
/** 決めたサイクルの数だけ回し、サイクルごとの記録を返す。 */
export function run(engine, start, cycles) {
  let state = initialState(engine, start);
  const rows = [];
  let worst = 0;
  const blank = () => ({ events: [], peak: 0, hottest: 0, work: 0, heat: 0, wall: 0, back: 0, returned: 0, spanPeak: 0 });
  let row = blank();
  for (let i = 0; i < cycles * 48; i += 1) {
    const result = advance(engine, state, ({ pressure, temperature, angle }) => { row.peak = Math.max(row.peak, pressure); row.hottest = Math.max(row.hottest, temperature); if (angle < 220) row.spanPeak = Math.max(row.spanPeak, pressure); });
    if (result.type !== 'moved') return { state, rows, worst, halt: result.reason ?? 'stopped' };
    row.events.push(...result.events); row.work += result.gasWork; row.heat += result.burnHeat; row.wall += result.wallHeat; row.back += result.back; row.returned += result.returned;
    worst = Math.max(worst, Math.abs(result.residual.gas), Math.abs(result.residual.mechanical));
    state = result.next;
    if (state.angle === 0) { rows.push({ ...row, rpm: rpmOf(state) }); row = blank(); }
    if (state.omega === 0) return { state, rows: [...rows, row], worst, halt: result.events.at(-1).kind };
  }
  return { state, rows, worst, halt: null };
}
