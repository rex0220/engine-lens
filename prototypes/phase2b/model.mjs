// 使い捨ての試作（docs/architecture.md 7 章・付録 E）。1 気筒の計算に、着火の遅れの積み上げと、軽油の噴射を足した。
// ガス・ピストン・弁の式は製品のもの（src/engine/）をそのまま使い、刻みと停留点だけを書き直した。
import { compileEngine } from '../../src/engine/definition/compile.ts';
import { AMBIENT, burnDuration, GASOLINE, gasRates, inSeries, pressureOf, RESIDUAL_TEMPERATURE, temperatureOf, valveAreaAt, WORKING_GAS } from '../../src/engine/gas.ts';
import { CYCLE, foldAngle, RADIANS_PER_DEGREE, RADIANS_PER_SECOND_PER_RPM, snapAngle } from '../../src/engine/units.ts';

const ATM = 101325;
/** 着火の遅れ（秒）。圧力は Pa、温度は K。出典は付録 E.1 */
export const DELAYS = {
  /** Douaud と Eyzat（1978）。オクタン価 80〜100 */
  gasoline: (octane) => (p, T) => 0.01768 * (octane / 100) ** 3.402 * (p / ATM) ** -1.7 * Math.exp(3800 / T),
  /** Wolfer（1938） */
  wolfer: (p, T) => 0.44e-3 * (p / ATM) ** -1.19 * Math.exp(4650 / T),
  /** Watson（1980） */
  watson: (p, T) => 3.45e-3 * (p / 1e5) ** -1.02 * Math.exp(2100 / T),
};
/** 軽油。燃える時間は仮の値 */
export const DIESEL = { heat: 42.5e6 * 0.8, share: 0, burn: { angle: 50, rpm: 3000, power: 0.26, minRpm: 50 } };
/** 噴ける量の上限。作動室のガスの質量に対する割合。空気の量は、燃え切るのに要る量の 1.4 倍 */
export const FUEL_LIMIT = 1 / (14.5 * 1.4);
/** ノッキングで、残りが燃え尽きるまでの時間（秒）。仮の値。比べるために変えられる */
export const knocking = { duration: 1e-4 };

/**
 * 定義（ガソリンの JSON）からエンジンを作る。
 * `octane` があればノッキングを計算する。`diesel` なら軽油。`delay` は着火の遅れに掛ける数。`wall` は壁の温度（K）。
 * `hold` は、回転数を保つための重いはずみ車。
 */
export function engineOf(json, { octane, diesel = false, law = DELAYS.wolfer, scale = 1, wall = WORKING_GAS.wallTemperature, gamma = WORKING_GAS.gamma, ratio, hold = false, inertia, drag, friction = 1, heat = 1, burnAngle } = {}) {
  const [c] = json.cylinders;
  const single = compileEngine({ ...json, cylinders: [{ ...c, compressionRatio: ratio ?? c.compressionRatio }] });
  const base = diesel ? DIESEL : GASOLINE;
  const fuel = { ...base, heat: base.heat * heat, burn: { ...base.burn, angle: burnAngle ?? base.burn.angle } };
  const rule = diesel ? law : octane === undefined ? null : DELAYS.gasoline(octane);
  const [chamber] = single.chambers;
  return {
    ...single, diesel, exhaustOpen: json.exhaust.open, fuel, gas: { ...WORKING_GAS, wallTemperature: wall, gamma, heatAtVolume: WORKING_GAS.constant / (gamma - 1) },
    delayOf: rule === null ? null : (p, T) => scale * rule(p, T),
    inertia: hold ? 1e9 : (inertia ?? single.inertia), friction: single.friction * friction, frictionPerSpeed: (drag ?? single.frictionPerSpeed) * friction,
    chamber: { ...chamber, throttleArea: diesel ? null : chamber.throttleArea },
  };
}

const [ANGLE, OMEGA, RESIST, MASS, ENERGY, FUEL, WORK, BURN, WALL, ENTHALPY, READY, SIZE] = Array.from({ length: 12 }, (_, i) => i);
const NOTCH = 15;

export const volumeOf = (engine, angle) => engine.chamber.shapeAt(angle).volume;
export const gasTorque = ({ gas, chamber }, { angle, energy }) => {
  const { volume, volumeSlope } = chamber.shapeAt(angle);
  return (pressureOf(gas, energy, volume) - AMBIENT.pressure) * volumeSlope;
};
export const kinetic = ({ inertia, chamber }, angle, omega) => ((inertia + chamber.shapeAt(angle).inertia) * omega * omega) / 2;
export const isStopped = (engine, state) => state.omega === 0 && Math.abs(gasTorque(engine, state)) <= engine.friction + state.controls.load;
/** 炎がまだ届いていないガスの温度。点火したときの温度から、断熱で圧縮されたもの。`cold` は、大気圧に戻したときの温度 */
export const endGasOf = (gas, cold, pressure) => cold * (pressure / ATM) ** ((gas.gamma - 1) / gas.gamma);

/** 足し上げるか。組の初めに決め、途中では替えない（圧縮の始まりから、排気弁が開くまで） */
export function isGathering({ delayOf, diesel, exhaustOpen }, angle, direction, { burn, fired, waiting }) {
  if (delayOf === null) return false;
  if (!(direction > 0 ? angle >= 180 && angle < exhaustOpen : angle > 180 && angle <= exhaustOpen)) return false;
  return diesel ? waiting !== null : fired === (burn !== null);
}
function rateOf({ inertia, friction, frictionPerSpeed, gas, fuel, chamber, delayOf }, controls, direction, { burn, cold, gathers }) {
  return (m, after) => {
    const [angle, omega] = [m[ANGLE], m[OMEGA]];
    const shape = chamber.shapeAt(angle);
    const valve = valveAreaAt(chamber.intake, angle);
    const content = { mass: m[MASS], energy: m[ENERGY], fuel: m[FUEL] };
    const rates = gasRates(gas, fuel, content, {
      volume: shape.volume, volumeRate: shape.volumeSlope * omega, wallArea: shape.wallArea,
      intakeArea: chamber.throttleArea === null ? valve : inSeries(valve, chamber.throttleArea * controls.throttle),
      exhaustArea: valveAreaAt(chamber.exhaust, angle),
      burn: burn === null ? null : { age: burn.age + after, duration: burn.duration },
    });
    const pressure = pressureOf(gas, m[ENERGY], shape.volume);
    const torque = (pressure - AMBIENT.pressure) * shape.volumeSlope;
    const resistance = friction + controls.load + frictionPerSpeed * direction * omega;
    const out = new Float64Array(SIZE);
    // 積み上げるのは、まだ自然着火していない間だけ。ガソリンは点火の前と炎の広がる間、軽油は噴いてから燃え始めるまで
    if (gathers && m[READY] < 1) {
      out[READY] = 1 / delayOf(pressure, burn === null ? temperatureOf(gas, content) : endGasOf(gas, cold, pressure));
    }
    out[ANGLE] = omega / RADIANS_PER_DEGREE;
    out[OMEGA] = (torque - direction * resistance - shape.inertiaHalfSlope * omega * omega) / (inertia + shape.inertia);
    out[RESIST] = resistance * direction * omega;
    out[MASS] = rates.mass; out[ENERGY] = rates.energy; out[FUEL] = rates.fuel;
    out[WORK] = torque * omega; out[BURN] = rates.burnHeat; out[WALL] = rates.wallHeat; out[ENTHALPY] = rates.enthalpy;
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
/** 1 組で許す誤差。細かくしたときの差を見るために変える */
export const tolerance = { value: 1e-10 };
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
  const error = Math.max(errorOf(OMEGA, Math.max(Math.abs(from[OMEGA]), Math.abs(next[OMEGA]))), errorOf(MASS, from[MASS]), errorOf(ENERGY, from[ENERGY]), errorOf(READY, 1));
  return { next, calm, error };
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

/** 停留点へ向けて 1 組進める。途中で、速さが 0 になるか、積み上げが 1 に届けば、その瞬間で終わる。 */
function stepToward(rate, from, target, direction, h) {
  const isBack = (m) => direction * m[OMEGA] <= 0;
  const isOver = (m) => direction * (m[ANGLE] - target) >= 0;
  const isLit = (m) => from[READY] < 1 && m[READY] >= 1;
  let time = h;
  let { next: end, calm, error } = stepPair(rate, from, time);
  while (!(calm && error <= 1) && time > 1e-9) { time = Math.max(time / 2, 1e-9); ({ next: end, calm, error } = stepPair(rate, from, time)); }
  const longest = Math.max(error <= 1 / 32 ? 2 * time : time, 1e-9);
  const isPast = (m) => isBack(m) || isOver(m) || isLit(m);
  if (isPast(end) && !(isOver(end) && end[ANGLE] === target && !isLit(end))) {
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

/** 次の 15° の目盛りか、速さが 0 になる瞬間まで進める。`seen` には、途中の値を渡す。 */
export function advance(engine, state, seen) {
  if (isStopped(engine, state)) return { type: 'stopped' };
  const { controls } = state;
  const direction = (state.omega !== 0 ? state.omega : gasTorque(engine, state)) > 0 ? 1 : -1;
  let { cycle, time, fired, burn, cold, waiting } = state;
  const crossesBack = direction < 0 && state.angle === 0;
  if (crossesBack) cycle -= 1;
  let now = new Float64Array(SIZE);
  now.set([crossesBack ? CYCLE : state.angle, state.omega, 0, state.mass, state.energy, state.fuel, 0, 0, 0, 0, state.ready]);
  const start = now;
  const events = [];
  let [steps, longest] = [0, Infinity];
  for (const [target, kinds] of stopsFrom(engine, controls, start[ANGLE], direction)) {
    while (now[ANGLE] !== target) {
      steps += 2;
      if (steps > 50_000) return { type: 'failed', reason: 'step-limit' };
      let length = 2 * Math.min(5e-5, (0.25 * RADIANS_PER_DEGREE) / Math.max(Math.abs(now[OMEGA]), 1e-9));
      if (burn !== null) length = Math.min(length, burn.duration - burn.age);
      const before = now[READY];
      const reached = stepToward(rateOf(engine, controls, direction, { burn, cold, gathers: isGathering(engine, now[ANGLE], direction, { burn, fired, waiting }) }), now, target, direction, Math.min(longest, length));
      now = reached.moment; time += reached.time; longest = reached.longest;
      if (!now.every(Number.isFinite) || Math.abs(now[OMEGA]) > 2100 || now[MASS] <= 0 || now[ENERGY] <= 0) return { type: 'failed', reason: 'out-of-range' };
      if (burn !== null) burn = { age: burn.age + reached.time, duration: burn.duration };
      const pressure = pressureOf(engine.gas, now[ENERGY], volumeOf(engine, now[ANGLE]));
      if (before < 1 && now[READY] >= 1) {
        const left = engine.diesel || burn === null ? 1 : Math.exp(-5 * (burn.age / burn.duration) ** 3);
        const temperature = burn === null ? temperatureOf(engine.gas, { mass: now[MASS], energy: now[ENERGY] }) : endGasOf(engine.gas, cold, pressure);
        events.push({ kind: engine.diesel || burn === null ? 'ignition' : 'knock', angle: now[ANGLE], left, pressure, temperature, delay: waiting === null ? null : time - waiting.time });
        waiting = null;
        burn = { age: 0, duration: engine.diesel ? burnDuration(engine.fuel, Math.abs(now[OMEGA])) : knocking.duration };
        fired = true;
        longest = Infinity;
      } else if (burn !== null && burn.age >= burn.duration) { burn = null; events.push({ kind: 'burn-end', angle: now[ANGLE] }); }
      seen?.({ angle: now[ANGLE], pressure, temperature: temperatureOf(engine.gas, { mass: now[MASS], energy: now[ENERGY] }), endGas: burn === null ? null : endGasOf(engine.gas, cold, pressure), ready: now[READY], fuel: now[FUEL], omega: now[OMEGA], time, burning: burn !== null });
      if (now[OMEGA] === 0) break;
    }
    if (now[ANGLE] !== target) break;
    for (const kind of kinds) {
      if (kind !== 'start-angle') events.push({ kind, angle: target });
      else if (controls.spark && !fired && burn === null) {
        const room = Math.max(0, now[MASS] * FUEL_LIMIT - now[FUEL]);
        const injected = engine.diesel ? Math.min(controls.amount * now[MASS] * FUEL_LIMIT, room) : null;
        if (injected === 0) continue; // 噴く量が 0 か、上限まで空きが無ければ、噴いたことにしない
        fired = true;
        const pressure = pressureOf(engine.gas, now[ENERGY], volumeOf(engine, target));
        if (engine.diesel) { now[FUEL] += injected; waiting = { angle: target, time }; }
        else {
          burn = { age: 0, duration: burnDuration(engine.fuel, now[OMEGA]) };
          cold = temperatureOf(engine.gas, { mass: now[MASS], energy: now[ENERGY] }) * (ATM / pressure) ** ((engine.gas.gamma - 1) / engine.gas.gamma);
        }
        events.push({ kind: engine.diesel ? 'injection' : 'spark', injected, angle: target, pressure, temperature: temperatureOf(engine.gas, { mass: now[MASS], energy: now[ENERGY] }) });
      }
      if (kind === 'bottom' && target === 180) { fired = false; waiting = null; now[READY] = 0; }
      if (direction > 0 && kind === 'exhaust-open') waiting = null; // 付かなかった
    }
    if (now[OMEGA] === 0) break;
  }
  const wraps = now[ANGLE] === CYCLE;
  const next = { cycle: wraps ? cycle + 1 : cycle, angle: wraps ? 0 : now[ANGLE], omega: now[OMEGA], time, mass: now[MASS], energy: now[ENERGY], fuel: now[FUEL], fired, burn, ready: now[READY], cold, waiting, controls };
  if (next.omega === 0) events.push({ kind: !isStopped(engine, next) && direction * gasTorque(engine, next) < 0 ? 'reversed' : 'stopped', angle: next.angle });
  const change = volumeOf(engine, now[ANGLE]) - volumeOf(engine, start[ANGLE]);
  const residual = {
    mechanical: (now[WORK] - now[RESIST] - (kinetic(engine, now[ANGLE], now[OMEGA]) - kinetic(engine, start[ANGLE], start[OMEGA]))) / kinetic(engine, start[ANGLE], start[OMEGA] || 1),
    gas: (now[ENTHALPY] + now[BURN] - now[WALL] - now[WORK] - AMBIENT.pressure * change - (now[ENERGY] - start[ENERGY])) / start[ENERGY],
  };
  return { type: 'moved', next, events, gasWork: now[WORK], residual };
}

/** 初めの状態。`running` は吸気の上死点から、`kick` は圧縮の始まる下死点から。 */
export function initialState(engine, { from = 'running', rpm = 1000, throttle = 1, load = 0, advance: ahead = 10, spark = true, amount = 0.3 } = {}) {
  const isRunning = from === 'running';
  const angle = isRunning ? 0 : 180;
  const T = isRunning ? RESIDUAL_TEMPERATURE : AMBIENT.temperature;
  const mass = (AMBIENT.pressure * volumeOf(engine, angle)) / (engine.gas.constant * T);
  return {
    cycle: 0, angle, omega: rpm * RADIANS_PER_SECOND_PER_RPM, time: 0, mass, energy: mass * engine.gas.heatAtVolume * T, fuel: isRunning ? 0 : mass * engine.fuel.share,
    fired: false, burn: null, ready: 0, cold: 0, waiting: null, controls: { throttle, load, advance: ahead, spark, amount },
  };
}
/** 決めたサイクルの数だけ回し（キックなら、次の 0° まで）、最後の 1 サイクルのできごとと、最高圧力を返す。 */
export function settle(engine, start, cycles) {
  let state = initialState(engine, start);
  let [events, peak, work, worst] = [[], 0, 0, 0];
  for (let i = 0; i < cycles * 48 + (start.from === 'kick' ? 36 : 0); i += 1) {
    if (state.angle === 0) [events, peak, work] = [[], 0, 0];
    const result = advance(engine, state, ({ pressure }) => { peak = Math.max(peak, pressure); });
    if (result.type !== 'moved') return { state, events, peak, work, worst, halt: result.reason ?? 'stopped' };
    events.push(...result.events); work += result.gasWork;
    worst = Math.max(worst, Math.abs(result.residual.gas), Math.abs(result.residual.mechanical));
    state = result.next;
    if (state.omega === 0) return { state, events, peak, work, worst, halt: events.at(-1).kind };
  }
  return { state, events, peak, work, worst, halt: null };
}
