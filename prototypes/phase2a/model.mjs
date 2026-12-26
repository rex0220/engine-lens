// 使い捨ての試作（docs/architecture.md 6 章・付録 D）。1 区間の計算を、気筒の数だけの作動室で行う。
// ガス・ピストン・弁の式は製品のもの（src/engine/）をそのまま使い、刻みと停留点だけを書き直した。
import { compileEngine } from '../../src/engine/definition/compile.ts';
import { AMBIENT, burnDuration, gasRates, inSeries, pressureOf, RESIDUAL_TEMPERATURE, temperatureOf, valveAreaAt } from '../../src/engine/gas.ts';
import { CYCLE, foldAngle, RADIANS_PER_DEGREE, RADIANS_PER_SECOND_PER_RPM, snapAngle } from '../../src/engine/units.ts';

export const LAYOUTS = {
  1: { delays: [0], scale: 1 },
  '2-360': { delays: [0, 360], scale: 0.7937005259840998 },
  '2-180': { delays: [0, 180], scale: 0.7937005259840998 },
  4: { delays: [0, 540, 180, 360], scale: 0.6299605249474366 },
  6: { delays: [0, 480, 240, 600, 120, 360], scale: 0.5503212081491045 },
};

/**
 * 1 気筒の定義を、総排気量を変えずに、並びの気筒へ分ける。絞りの面積は、合計を同じにする。
 * `throttle` は 1 気筒あたりの絞りの面積の割合、`wall` は壁の面積に掛ける数（どちらも check-split.mjs の比べに使う）。
 */
export function engineOf(json, layout = '1', { throttle = 1 / LAYOUTS[layout].delays.length, wall = 1 } = {}) {
  const { delays, scale: k } = LAYOUTS[layout];
  const [c] = json.cylinders;
  const single = compileEngine({
    ...json,
    cylinders: [{ ...c, bore: c.bore * k, stroke: c.stroke * k, rod: c.rod * k, reciprocatingMass: c.reciprocatingMass / delays.length }],
    intake: { ...json.intake, area: json.intake.area * k * k, throttleArea: json.intake.throttleArea * throttle },
    exhaust: { ...json.exhaust, area: json.exhaust.area * k * k },
  });
  const [chamber] = single.chambers;
  const shapeAt = wall === 1 ? chamber.shapeAt : (angle) => { const shape = chamber.shapeAt(angle); return { ...shape, wallArea: shape.wallArea * wall }; };
  return { ...single, chambers: delays.map((delay) => ({ ...chamber, shapeAt, delay })) };
}

// 途中の値は、数の並びで持つ。足し上げの式を、項目ごとに書かずに済む
const [ANGLE, OMEGA, RESIST, HEAD] = [0, 1, 2, 3];
const [MASS, ENERGY, FUEL, WORK, BURN, WALL, ENTHALPY, EACH] = [0, 1, 2, 3, 4, 5, 6, 7];
const NOTCH = 15;
/**
 * 気筒の角度。遅れ 0 なら、角度をそのまま返す。720 も、逆向きに 0° へ着く刻みの途中で出る、ごく小さい負の角度も直さない。
 * 720 を足すと、ピストンの式の丸めが変わり、仕事の最後の桁が製品と違うことがある（付録 D.1）
 */
export const localOf = (angle, delay) => (delay === 0 ? angle : angle < delay ? Math.min(angle - delay + CYCLE, BEFORE_CYCLE) : angle - delay);
/** 720 より小さい、いちばん大きい数。位相のごく手前（1e-14° ほど）では、720 を足すと、丸めで 720 ちょうどになる（2aR-01） */
const BEFORE_CYCLE = 719.9999999999999;

export const gasTorque = ({ gas, chambers }, { angle, chambers: contents }) =>
  chambers.reduce((sum, { shapeAt, delay }, i) => {
    const { volume, volumeSlope } = shapeAt(localOf(angle, delay));
    return sum + (pressureOf(gas, contents[i].energy, volume) - AMBIENT.pressure) * volumeSlope;
  }, 0);
export const kinetic = ({ inertia, chambers }, angle, omega) =>
  (chambers.reduce((sum, { shapeAt, delay }) => sum + shapeAt(localOf(angle, delay)).inertia, inertia) * omega * omega) / 2;
export const isStopped = (engine, state) => state.omega === 0 && Math.abs(gasTorque(engine, state)) <= engine.friction + state.controls.load;

function rateOf({ inertia, friction, frictionPerSpeed, gas, fuel, chambers }, controls, direction, burning) {
  return (m, after) => {
    const angle = m[ANGLE];
    const omega = m[OMEGA];
    const out = new Float64Array(m.length);
    let torque = 0;
    let half = 0;
    let whole = inertia;
    for (let i = 0; i < chambers.length; i += 1) {
      const chamber = chambers[i];
      const at = HEAD + i * EACH;
      const local = localOf(angle, chamber.delay);
      const shape = chamber.shapeAt(local);
      const burn = burning[i];
      const rates = gasRates(gas, fuel, { mass: m[at + MASS], energy: m[at + ENERGY], fuel: m[at + FUEL] }, {
        volume: shape.volume,
        volumeRate: shape.volumeSlope * omega,
        wallArea: shape.wallArea,
        intakeArea: inSeries(valveAreaAt(chamber.intake, local), chamber.throttleArea * controls.throttle),
        exhaustArea: valveAreaAt(chamber.exhaust, local),
        burn: burn === null ? null : { age: burn.age + after, duration: burn.duration },
      });
      const each = (pressureOf(gas, m[at + ENERGY], shape.volume) - AMBIENT.pressure) * shape.volumeSlope;
      torque += each;
      half += shape.inertiaHalfSlope;
      whole += shape.inertia;
      out[at + MASS] = rates.mass;
      out[at + ENERGY] = rates.energy;
      out[at + FUEL] = rates.fuel;
      out[at + WORK] = each * omega;
      out[at + BURN] = rates.burnHeat;
      out[at + WALL] = rates.wallHeat;
      out[at + ENTHALPY] = rates.enthalpy;
    }
    const forward = direction * omega;
    const resistance = friction + controls.load + frictionPerSpeed * forward;
    out[ANGLE] = omega / RADIANS_PER_DEGREE;
    out[OMEGA] = (torque - direction * resistance - half * omega * omega) / whole;
    out[RESIST] = resistance * forward;
    return out;
  };
}
function moved(from, rate, h) {
  const next = new Float64Array(from.length);
  for (let i = 0; i < next.length; i += 1) next[i] = from[i] + rate[i] * h;
  return next;
}
function rungeKutta(rate, from, h, first = rate(from, 0)) {
  const a = first;
  const b = rate(moved(from, a, h / 2), h / 2);
  const c = rate(moved(from, b, h / 2), h / 2);
  const d = rate(moved(from, c, h), h);
  const mean = new Float64Array(a.length);
  for (let i = 0; i < mean.length; i += 1) mean[i] = (a[i] + 2 * b[i] + 2 * c[i] + d[i]) / 6;
  return { next: moved(from, mean, h), accelerations: [a[OMEGA], b[OMEGA], c[OMEGA], d[OMEGA]] };
}
function stepPair(rate, from, h) {
  const first = rate(from, 0);
  const whole = rungeKutta(rate, from, h, first);
  const half = rungeKutta(rate, from, h / 2, first);
  const rest = rungeKutta((m, after) => rate(m, h / 2 + after), half.next, h / 2);
  const { next } = rest;
  let [largest, change] = [0, 0];
  for (const { accelerations } of [whole, half, rest]) for (const a of accelerations) {
    largest = Math.max(largest, Math.abs(a));
    change = Math.max(change, Math.abs(a - first[OMEGA]));
  }
  const calm = h * largest <= Math.abs(from[OMEGA]) / 2 || change <= Math.abs(first[OMEGA]) / 2;
  const errorOf = (key, scale) => Math.abs(next[key] - whole.next[key]) / 15 / (1e-10 * scale);
  let error = errorOf(OMEGA, Math.max(Math.abs(from[OMEGA]), Math.abs(next[OMEGA])));
  for (let at = HEAD; at < from.length; at += EACH) error = Math.max(error, errorOf(at + MASS, from[at + MASS]), errorOf(at + ENERGY, from[at + ENERGY]));
  return { next, calm, error };
}

/** 停留点。できごとは [種類, 気筒の番号（0 から）] */
function stopsFrom({ chambers, valveStops }, controls, from, direction) {
  const end = direction > 0 ? (Math.floor(from / NOTCH) + 1) * NOTCH : (Math.ceil(from / NOTCH) - 1) * NOTCH;
  const stops = [{ angle: end, events: [] }];
  const add = (folded, event) => {
    const angle = folded === 0 && direction > 0 ? CYCLE : folded;
    if (direction * (angle - from) <= 0 || direction * (end - angle) < 0) return;
    const same = stops.find((stop) => stop.angle === angle);
    if (same === undefined) stops.push({ angle, events: [event] });
    else same.events.push(event);
  };
  chambers.forEach(({ delay }, i) => {
    const local = foldAngle(end - delay);
    if (local % 180 === 0) stops[0].events.push([local % 360 === 0 ? 'top-dead-center' : 'bottom-dead-center', i]);
    const crank = (angle) => snapAngle(foldAngle(angle + delay));
    for (const { angle, forward, backward } of valveStops) add(crank(angle), [direction > 0 ? forward : backward, i]);
    if (direction > 0) add(crank(snapAngle(360 - controls.advance)), ['spark-angle', i]);
  });
  return stops.sort((a, b) => direction * (a.angle - b.angle));
}

function stepToward(rate, from, target, direction, h) {
  const isBack = (m) => direction * m[OMEGA] <= 0;
  const isOver = (m) => direction * (m[ANGLE] - target) >= 0;
  const after = (time) => stepPair(rate, from, time).next;
  const with0 = (m, changes) => { const copy = Float64Array.from(m); for (const [k, v] of changes) copy[k] = v; return copy; };
  let time = h;
  let { next: end, calm, error } = stepPair(rate, from, time);
  while (!(calm && error <= 1) && time > 1e-9) {
    time = Math.max(time / 2, 1e-9);
    ({ next: end, calm, error } = stepPair(rate, from, time));
  }
  const longest = Math.max(error <= 1 / 32 ? 2 * time : time, 1e-9);
  if (isBack(end)) {
    if (calm) for (let low = 0; ; ) {
      const middle = low + (time - low) / 2;
      if (middle <= low || middle >= time) break;
      const tried = after(middle);
      if (isBack(tried)) { time = middle; end = tried; } else low = middle;
    }
    end = with0(end, [[OMEGA, 0]]);
  }
  if (!isOver(end) || end[ANGLE] === target) return { moment: end, time, longest };
  let [low, high] = [0, time];
  for (let i = 0; i < 60 && Math.abs(end[ANGLE] - target) >= 1e-11; i += 1) {
    const middle = low + (high - low) / 2;
    const aimed = isBack(end) ? middle : time + ((target - end[ANGLE]) * RADIANS_PER_DEGREE) / end[OMEGA];
    const tried = aimed > low && aimed < high ? aimed : middle;
    if (tried === low || tried === high) break;
    time = tried;
    end = after(time);
    if (isOver(end)) high = time; else low = time;
  }
  return { moment: with0(end, [[ANGLE, target], [OMEGA, isBack(end) ? 0 : end[OMEGA]]]), time, longest };
}

export const STANDARD = { angle: 0.25, time: 5e-5 };
export const count = { pairs: 0 };
export function advance(engine, state, limits = STANDARD) {
  if (isStopped(engine, state)) return { type: 'stopped' };
  const { controls } = state;
  const direction = (state.omega !== 0 ? state.omega : gasTorque(engine, state)) > 0 ? 1 : -1;
  let { cycle, cycleEnergy, time } = state;
  const fired = state.chambers.map((c) => c.fired);
  const burning = state.chambers.map((c) => c.burn);
  const crossesBack = direction < 0 && state.angle === 0;
  if (crossesBack) cycle -= 1;
  const start = Float64Array.from([crossesBack ? CYCLE : state.angle, state.omega, 0, ...state.chambers.flatMap((c) => [c.mass, c.energy, c.fuel, 0, 0, 0, 0])]);
  let now = start;
  const events = [];
  // 停留点のできごとは、気筒の角度を格子の値で書く。燃え終わりと速さ 0 は、着いた角度のまま
  const happen = (kind, i, onGrid = true) => {
    const local = foldAngle(localOf(now[ANGLE], i === null ? 0 : engine.chambers[i].delay));
    events.push({ kind, cylinder: i, angle: onGrid ? snapAngle(local) : local });
  };
  let [steps, longest] = [0, Infinity];
  for (const stop of stopsFrom(engine, controls, start[ANGLE], direction)) {
    while (now[ANGLE] !== stop.angle) {
      steps += 2;
      count.pairs += 1;
      if (steps > 50_000) return { type: 'failed', reason: 'step-limit' };
      let length = 2 * Math.min(limits.time, (limits.angle * RADIANS_PER_DEGREE) / Math.max(Math.abs(now[OMEGA]), 1e-9));
      for (const burn of burning) if (burn !== null) length = Math.min(length, burn.duration - burn.age);
      const reached = stepToward(rateOf(engine, controls, direction, [...burning]), now, stop.angle, direction, Math.min(longest, length));
      now = reached.moment;
      time += reached.time;
      longest = reached.longest;
      if (!now.every(Number.isFinite) || Math.abs(now[OMEGA]) > 20_000 * RADIANS_PER_SECOND_PER_RPM) return { type: 'failed', reason: 'out-of-range' };
      for (let i = 0; i < burning.length; i += 1) {
        if (now[HEAD + i * EACH + MASS] <= 0 || now[HEAD + i * EACH + ENERGY] <= 0) return { type: 'failed', reason: 'out-of-range' };
        if (burning[i] === null) continue;
        burning[i] = { age: burning[i].age + reached.time, duration: burning[i].duration };
        if (burning[i].age >= burning[i].duration) { burning[i] = null; happen('burn-end', i, false); }
      }
      if (now[OMEGA] === 0) break;
    }
    if (now[ANGLE] !== stop.angle) break;
    for (const [kind, i] of stop.events) {
      if (kind !== 'spark-angle') happen(kind, i);
      else if (controls.spark && !fired[i] && burning[i] === null) {
        fired[i] = true;
        burning[i] = { age: 0, duration: burnDuration(engine.fuel, now[OMEGA]) };
        happen('spark', i);
      }
      if (kind === 'bottom-dead-center' && foldAngle(stop.angle - engine.chambers[i].delay) === 180) fired[i] = false;
    }
    if (stop.angle === CYCLE && now[OMEGA] > 0) cycleEnergy = kinetic(engine, now[ANGLE], now[OMEGA]);
    if (now[OMEGA] === 0) break;
  }
  const wraps = now[ANGLE] === CYCLE;
  const next = {
    cycle: wraps ? cycle + 1 : cycle, angle: wraps ? 0 : now[ANGLE] + 0, omega: now[OMEGA] + 0, time, cycleEnergy,
    chambers: fired.map((done, i) => { const at = HEAD + i * EACH; return { mass: now[at], energy: now[at + ENERGY], fuel: now[at + FUEL], fired: done, burn: burning[i] }; }),
    controls,
  };
  if (next.omega === 0) happen(!isStopped(engine, next) && direction * gasTorque(engine, next) < 0 ? 'reversed' : 'stopped', null, false);
  const sum = (key) => fired.reduce((total, _, i) => total + now[HEAD + i * EACH + key], 0);
  const before = kinetic(engine, start[ANGLE], start[OMEGA]);
  const mechanical = { error: sum(WORK) - now[RESIST] - (kinetic(engine, now[ANGLE], now[OMEGA]) - before), scale: before + Math.abs(sum(WORK)) + Math.abs(now[RESIST]) };
  const chambers = engine.chambers.map(({ shapeAt, delay }, i) => {
    const at = HEAD + i * EACH;
    const change = shapeAt(localOf(now[ANGLE], delay)).volume - shapeAt(localOf(start[ANGLE], delay)).volume;
    return { gasWork: now[at + WORK], burnHeat: now[at + BURN], wallHeat: now[at + WALL], enthalpy: now[at + ENTHALPY], error: now[at + ENTHALPY] + now[at + BURN] - now[at + WALL] - now[at + WORK] - AMBIENT.pressure * change - (now[at + ENERGY] - start[at + ENERGY]), scale: start[at + ENERGY] };
  });
  return { type: 'moved', next, events, balance: { mechanical, chambers, resistanceWork: now[RESIST] } };
}

/**
 * 初めの状態。1 番の気筒は、いままでと同じ（吸気の上死点に、燃え残りのガス）。
 * ほかの気筒は、自分の吸気の上死点の同じ状態から、初めの回転数のまま、いまの角度まで回してきたものとする。
 */
export function initialState(engine) {
  const { from, rpm, throttle, load, advance: ahead, spark } = engine.definition.start;
  const { gas, fuel } = engine;
  const controls = { throttle, load, advance: ahead, spark };
  const omega = rpm * RADIANS_PER_SECOND_PER_RPM;
  const running = from === 'running';
  const angle = running ? 0 : 180;
  const fill = (chamber, local) => {
    const T = running ? RESIDUAL_TEMPERATURE : AMBIENT.temperature;
    const mass = (AMBIENT.pressure * chamber.shapeAt(local).volume) / (gas.constant * T);
    return { mass, energy: mass * gas.heatAtVolume * T, fuel: running ? 0 : mass * fuel.share, fired: false, burn: null };
  };
  const chambers = engine.chambers.map((chamber) => {
    if (chamber.delay === 0) return fill(chamber, angle);
    // ごく重いはずみ車で、1 気筒だけを回す
    const alone = { ...engine, inertia: 1e9, chambers: [{ ...chamber, delay: 0 }] };
    let state = { cycle: 0, angle: 0, omega, time: 0, cycleEnergy: 1, chambers: [fill(chamber, 0)], controls };
    while (state.angle !== CYCLE - chamber.delay) state = advance(alone, state).next;
    return state.chambers[0];
  });
  return { cycle: 0, angle, omega, time: 0, cycleEnergy: kinetic(engine, angle, omega), chambers, controls };
}
export { pressureOf, temperatureOf };
