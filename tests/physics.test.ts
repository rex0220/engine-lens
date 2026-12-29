import { describe, expect, it } from 'vitest';
import { initialState, inspect, type State } from '../src/engine';
import type { Engine } from '../src/engine/definition/compile';
import { pistonAt } from '../src/engine/crank';
import { AMBIENT, burnDuration, DIESEL_OIL, GASOLINE, GASOLINE_WITH_OCTANE, gasRates, HYDROGEN_PORT, inSeries, isBurning, massFlow, pressureOf, type Surroundings, temperatureOf, valveAreaAt, WORKING_GAS } from '../src/engine/gas';
import { advance } from '../src/engine/section';
import { gasTorque, kineticEnergy } from '../src/engine/state';
import type { SampleId } from '../src/samples';
import { BELT, changed, CYCLE, engineOf, HYDROGEN, integrate, type Moment, move, PLAIN, rateOf, ROTARY, run, sample, SAMPLE_IDS, totalAngle, withState, ZERO } from './helpers';

const RAD = Math.PI / 180;
const { heatAtVolume: cv, constant: R, gamma, wallTransfer, wallTemperature } = WORKING_GAS;
const cp = cv + R;

/** 形の変わらない部屋の、ガスだけの計算。どの項も、around で 1 つずつ働かせられる。 */
const VOLUME = 5e-5;
const closedRoom: Surroundings = { volume: VOLUME, volumeRate: 0, wallArea: 0, intakeArea: 0, exhaustArea: 0, burn: null };
const gasOnly = (around: Partial<Surroundings>, burnTime = 0) => (moment: Moment, after: number): Moment => ({
  ...ZERO,
  ...gasRates(WORKING_GAS, GASOLINE, moment, { ...closedRoom, ...around, burn: burnTime > 0 ? { age: after, duration: burnTime } : null }),
});
const filled = (pressure: number, temperature: number, fuelShare = 0): Moment => {
  const mass = (pressure * VOLUME) / (R * temperature);
  return { ...ZERO, mass, energy: mass * cv * temperature, fuel: mass * fuelShare };
};

describe('ピストンの位置（PHY-01）', () => {
  const radius = 0.0325;
  const rod = 0.12;
  it('上死点・下死点・90° の位置', () => {
    expect(pistonAt(radius, rod, 0).travel).toBeCloseTo(0, 15);
    expect(pistonAt(radius, rod, 180).travel).toBeCloseTo(2 * radius, 15);
    expect(pistonAt(radius, rod, 90).travel).toBeCloseTo(radius + rod - Math.sqrt(rod ** 2 - radius ** 2), 15);
  });

  it('微分が、数値の微分と合う', () => {
    const h = 1e-3;
    for (let angle = 0; angle < 720; angle += 7) {
      const { slope, curve } = pistonAt(radius, rod, angle);
      const [before, after] = [pistonAt(radius, rod, angle - h), pistonAt(radius, rod, angle + h)];
      expect(slope).toBeCloseTo((after.travel - before.travel) / (2 * h * RAD), 9);
      expect(curve).toBeCloseTo((after.slope - before.slope) / (2 * h * RAD), 9);
    }
  });
});

describe('閉じた作動室（PHY-01）', () => {
  const engine = engineOf(sample('idle-1'));
  const insulated: Engine = { ...engine, gas: { ...engine.gas, wallTransfer: 0 } };
  const { shapeAt } = engine.chambers[0];

  it('熱の出入りが無ければ、圧縮と膨張で P·V^γ・温度・仕事が式と合う', () => {
    let state = withState(initialState(insulated), { angle: 225, omega: 150, controls: { throttle: 0.1, load: 0, advance: 10, spark: false } });
    const first = inspect(insulated, state);
    let work = 0;
    for (let count = 0; state.angle < 495 && count < 100; count += 1) {
      const result = move(insulated, state);
      state = result.next;
      work += result.balance.gasWork;
      const { pressure, volume, temperature } = inspect(insulated, state);
      expect((pressure * volume ** gamma) / (first.pressure * first.volume ** gamma)).toBeCloseTo(1, 9); // 100 万分の 1 より厳しい
      expect(temperature / first.temperature).toBeCloseTo((first.volume / volume) ** (gamma - 1), 9);
      const ideal = (first.pressure * first.volume - pressure * volume) / (gamma - 1) - AMBIENT.pressure * (volume - first.volume);
      expect(work).toBeCloseTo(ideal, 7);
    }
    expect(state.angle).toBe(495);
  });

  it('容積が一定なら、壁との熱のやり取りは指数関数になる', () => {
    const start = filled(AMBIENT.pressure, 1500);
    const area = 0.01;
    const end = integrate(gasOnly({ wallArea: area }), start, 0.05, 1000);
    const decay = Math.exp((-wallTransfer * area * 0.05) / (start.mass * cv));
    expect(temperatureOf(WORKING_GAS, end)).toBeCloseTo(wallTemperature + (1500 - wallTemperature) * decay, 6);
    expect(end.wallHeat).toBeCloseTo(start.energy - end.energy, 10);
  });

  it('上死点の前と後で、ガスのトルクの向きが変わる（PHY-04）', () => {
    const state = initialState(engine);
    const at = (angle: number, pressure: number) =>
      gasTorque(engine, withState(state, { angle }, { energy: (pressure * shapeAt(angle).volume) / (gamma - 1) }));
    expect(at(340, 5e5)).toBeLessThan(0);
    expect(at(380, 5e5)).toBeGreaterThan(0);
    expect(at(90, 5e4)).toBeLessThan(0); // 吸い込むときは、下がるピストンを引き止める
    // (P − P0)·A·x' を手で計算した値: x' は 90° で半径と同じ
    expect(at(90, 5e5)).toBeCloseTo((5e5 - 101325) * ((Math.PI * 0.07 ** 2) / 4) * 0.0325, 9);
    expect(at(360, 5e5)).toBeCloseTo(0, 9);
  });
});

describe('弁の流れ（PHY-02）', () => {
  it('圧力の差があれば、高い側から低い側へ流れる。差が無ければ流れない', () => {
    const area = 1e-4;
    expect(massFlow(WORKING_GAS, area, 1e5, 300, 1e5)).toBe(0);
    expect(massFlow(WORKING_GAS, area, 1e5, 300, 1.1e5)).toBe(0);
    expect(massFlow(WORKING_GAS, 0, 2e5, 300, 1e5)).toBe(0);
    const flows = [0.99, 0.9, 0.7].map((ratio) => massFlow(WORKING_GAS, area, 1e5, 300, ratio * 1e5));
    expect(flows[0]).toBeGreaterThan(0);
    expect([...flows].sort((a, b) => a - b)).toEqual(flows);
    // 音速に達した後は、増えない。頭打ちの値は、教科書の式 A·P·√(γ/RT)·(2/(γ+1))^((γ+1)/(2(γ−1))) と合う
    const choked = area * 1e5 * Math.sqrt(gamma / (R * 300)) * (2 / (gamma + 1)) ** ((gamma + 1) / (2 * (gamma - 1)));
    expect(massFlow(WORKING_GAS, area, 1e5, 300, 0.3e5)).toBeCloseTo(choked, 12);
    expect(massFlow(WORKING_GAS, area, 1e5, 300, 0)).toBeCloseTo(choked, 12);
    // 差が小さいうちは、圧縮しない流れの式 A·√(2ρΔP) に近い
    expect(massFlow(WORKING_GAS, area, 1e5, 300, 0.999e5) / (area * Math.sqrt((2 * 1e5 * 100) / (R * 300)))).toBeCloseTo(1, 2);
  });

  it('圧力の差が 0.1% より小さければ、流量は差に比例し、境目でつながる（AD-18）', () => {
    const flow = (difference: number) => massFlow(WORKING_GAS, 1e-4, 1e5, 300, 1e5 * (1 - difference));
    const edge = flow(1e-3);
    for (const part of [0.5, 0.1, 1e-3, 1e-6]) expect(flow(1e-3 * part) / (edge * part)).toBeCloseTo(1, 6);
    expect(flow(1e-3 * (1 + 1e-9)) / edge).toBeCloseTo(1, 6);
    expect(flow(4e-3) / edge).toBeCloseTo(2, 2); // 境目より大きければ、差の平方根に比例する
  });

  it('入るだけなら ΔU = cp·T0·Δm、出るだけなら T/T初 = (m/m初)^(γ−1)', () => {
    const low = filled(3e4, 350);
    const filledUp = integrate(gasOnly({ intakeArea: 2e-5 }), low, 2e-3, 400);
    expect(filledUp.mass).toBeGreaterThan(low.mass * 1.3);
    expect((filledUp.energy - low.energy) / (cp * AMBIENT.temperature * (filledUp.mass - low.mass))).toBeCloseTo(1, 12);
    expect((filledUp.fuel - low.fuel) / (filledUp.mass - low.mass)).toBeCloseTo(GASOLINE.share, 12);

    const high = filled(6e5, 1200, 0.05);
    const emptied = integrate(gasOnly({ exhaustArea: 4e-5 }), high, 1e-3, 400);
    expect(emptied.mass).toBeLessThan(high.mass * 0.8);
    expect(temperatureOf(WORKING_GAS, emptied) / 1200).toBeCloseTo((emptied.mass / high.mass) ** (gamma - 1), 9);
    expect(emptied.fuel / emptied.mass).toBeCloseTo(0.05, 12); // 燃料は、ガスと同じ割合で出ていく
  });

  it('排気の側から戻るガスは、大気と同じ 300 K で、燃料は無い（2dD-01）。圧力が高ければ、吸気の弁からも出ていく', () => {
    const back = gasOnly({ exhaustArea: 1e-5 })(filled(5e4, 500, 0.02), 0);
    expect(back.mass).toBeGreaterThan(0);
    expect(back.fuel).toBe(0);
    expect(back.energy / back.mass / cp).toBeCloseTo(300, 9);
    expect(AMBIENT.temperature).toBe(300);
    const out = gasOnly({ intakeArea: 1e-5 })(filled(2e5, 500, 0.02), 0);
    expect(out.mass).toBeLessThan(0);
    expect(out.fuel / out.mass).toBeCloseTo(0.02, 12);
  });

  it('弁と絞りの面積', () => {
    const valve = { open: -10, close: 220, area: 4e-4, crossing: null };
    expect(valveAreaAt(valve, 105, CYCLE)).toBeCloseTo(4e-4, 15);
    expect([valveAreaAt(valve, 710, CYCLE), valveAreaAt(valve, 220, CYCLE), valveAreaAt(valve, 400, CYCLE)]).toEqual([0, 0, 0]);
    expect(valveAreaAt(valve, 0, CYCLE)).toBeCloseTo(4e-4 * Math.sin((Math.PI * 10) / 230) ** 2, 15); // 720° をまたいで開いている
    expect(inSeries(3, 4)).toBeCloseTo(12 / 5, 15);
    expect([inSeries(0, 4), inSeries(3, 0), inSeries(0, 0)]).toEqual([0, 0, 0]); // NaN にならない
  });

  it('絞りを開くほど、落ち着く回転数が上がる。閉じると止まる', () => {
    const settled = (throttle: number) => {
      const engine = engineOf(changed('idle-1', (json) => (json.start.throttle = throttle)));
      return run(engine, initialState(engine), ({ cycle, omega }) => cycle >= 60 || omega <= 0).state.omega;
    };
    const speeds = [0.1, 0.124, 0.2, 1].map(settled);
    expect([...speeds].sort((a, b) => a - b)).toEqual(speeds);
    expect(speeds[0]).toBeGreaterThan(50);
    expect(settled(0)).toBe(0);
  });
});

describe('燃焼（PHY-03）', () => {
  it('減った燃料 × 発熱 = ΔU。残りの燃料は exp(−5(t/D)³)', () => {
    const duration = 0.009;
    const start = filled(1e6, 600, GASOLINE.share);
    for (const part of [0.5, 1]) {
      const end = integrate(gasOnly({}, duration), start, duration * part, 200);
      expect(end.fuel / start.fuel / Math.exp(-5 * part ** 3)).toBeCloseTo(1, 6);
      expect((end.energy - start.energy) / ((start.fuel - end.fuel) * GASOLINE.heat)).toBeCloseTo(1, 12);
      expect(end.mass).toBe(start.mass);
    }
    expect(1 - Math.exp(-5)).toBeCloseTo(0.993, 3); // t = D で 99.3% が燃える
  });

  it('燃える時間は、点火した瞬間の回転数で決まる。3,000 rpm で 50° ぶん', () => {
    const degrees = (rpm: number) => burnDuration(GASOLINE, (rpm * Math.PI) / 30) * rpm * 6;
    expect(degrees(3000)).toBeCloseTo(50, 12);
    expect(degrees(1000)).toBeLessThan(50);
    expect(burnDuration(GASOLINE, 0)).toBeCloseTo(burnDuration(GASOLINE, (50 * Math.PI) / 30), 12); // 遅すぎるときの下限
  });

  const engine = engineOf(sample('kick-start-1'));
  const controls = initialState(engine).controls;
  /** 点火したところまで進めた状態（345° で点火なら 345° の目盛り）。 */
  const lit = () => run(engine, withState(initialState(engine), { controls: { ...controls, advance: 15 } }), ({ angle }) => angle === 345).state;

  it('燃えている間は、操作を変えても燃える時間が変わらず、点火を切っても燃え続ける', () => {
    const burning = lit();
    const { burn, fuel } = burning.chambers[0];
    expect(burn).toMatchObject({ age: 0 });
    const next = move(engine, withState(burning, { controls: { throttle: 0, load: 5, advance: -20, spark: false } })).next;
    expect(next.chambers[0].burn?.duration).toBe(burn?.duration);
    expect(next.chambers[0].burn?.age).toBeCloseTo(next.time - burning.time, 12);
    expect(next.chambers[0].fuel).toBeLessThan(fuel);
  });

  it('点火の前に切れば燃えない', () => {
    const off = withState(initialState(engine), { controls: { ...controls, spark: false } });
    const { state, events } = run(engine, off, ({ angle }) => angle === 480);
    expect(events.map(({ kind }) => kind)).not.toContain('spark');
    expect(state.chambers[0].fuel).toBe(run(engine, off, ({ angle }) => angle === 225).state.chambers[0].fuel);
  });

  it('燃えている間だけ「燃えている」とする。燃える燃料がほとんど無ければ、点火しても燃えていない（UI-03、GEN-04）', () => {
    const during = (from: State): boolean[] => {
      const seen: boolean[] = [];
      for (let state = from; state.chambers[0].burn !== null; state = move(engine, state).next) seen.push(inspect(engine, state).burning);
      return seen;
    };
    const burning = lit();
    const air = withState(burning, {}, { fuel: 0 });
    expect(inspect(engine, initialState(engine)).burning).toBe(false);
    for (const [from, isReal] of [[burning, true], [air, false]] as const) {
      const seen = during(from);
      expect([seen.length > 1, new Set(seen)]).toEqual([true, new Set([isReal])]);
    }
  });

  it('燃える燃料があるかは、点火のときの濃さが新しい混合気の 1% 以上かで決める。燃え進んでも、答えは変わらない', () => {
    const duration = 0.009;
    for (const [share, isReal] of [[0.0101, true], [0.0099, false]] as const) {
      const start = filled(1e6, 600, GASOLINE.share * share);
      for (const part of [0, 0.5, 1]) {
        const gas = part === 0 ? start : integrate(gasOnly({}, duration), start, duration * part, 200);
        expect([part, isBurning(GASOLINE, gas, { age: duration * part, duration })]).toEqual([part, isReal]);
        expect(isBurning(GASOLINE, gas, null)).toBe(false);
      }
    }
  });

  // ちょうど 1% は、刻みで積分すると丸めで動くので、点火した瞬間だけを見る
  it('薄さの境目は、公開済みの実験のガソリンでは、v1.1.0 と同じ 1% ちょうど。着火の進みを計算する燃料では、わずかに低い（SHR-05、2bC-01・2bS-01）', () => {
    const lit = { age: 0, duration: 0.009 };
    for (const [fuel, isReal] of [[GASOLINE, false], [GASOLINE_WITH_OCTANE, true], [DIESEL_OIL, true]] as const) {
      const edge = 0.01 * fuel.limit;
      const burning = (part: number): boolean => isBurning(fuel, { mass: 1, energy: 1, fuel: edge * part }, lit);
      expect([burning(1 + 1e-12), burning(1), burning(1 - 5e-10), burning(1 - 2e-9)]).toEqual([true, true, isReal, false]);
    }
    expect({ ...GASOLINE_WITH_OCTANE, thinnest: GASOLINE.thinnest }).toEqual(GASOLINE); // ほかの値は同じ
    const fuelOf = (id: SampleId) => (PLAIN.includes(id) || id === BELT || id === ROTARY ? GASOLINE : id === 'knock-1' ? GASOLINE_WITH_OCTANE : HYDROGEN.includes(id) ? HYDROGEN_PORT : DIESEL_OIL);
    for (const id of SAMPLE_IDS) expect([id, engineOf(sample(id)).fuel]).toEqual([id, fuelOf(id)]);
  });

  it('閉じた作動室では、逆転しても燃えた燃料は元に戻らない', () => {
    const early = engineOf(sample('early-spark-1'));
    let state = run(early, initialState(early), ({ chambers: [{ burn }] }) => burn !== null).state;
    let turned = false;
    for (let count = 0; state.angle > 225 && count < 100; count += 1) {
      const next = move(early, state).next;
      expect(next.chambers[0].fuel).toBeLessThanOrEqual(state.chambers[0].fuel);
      turned ||= next.omega < 0;
      state = next;
    }
    expect(turned).toBe(true);
  });

  it('開いた作動室では、出入りと燃えたぶんの合計が合う', () => {
    const gas = filled(3e5, 900, 0.03);
    const burnTime = 0.004;
    const rates = gasRates(WORKING_GAS, GASOLINE, gas, { ...closedRoom, exhaustArea: 1e-4, burn: { age: 0.002, duration: burnTime } });
    const burned = (gas.fuel * 15 * 0.25) / burnTime;
    expect(rates.fuel).toBeCloseTo(rates.mass * 0.03 - burned, 12);
    expect(rates.burnHeat).toBeCloseTo(burned * GASOLINE.heat, 6);
  });

  it('逆転では点火しない', () => {
    const back = withState(initialState(engine), { angle: 375, omega: -60 });
    const { events } = run(engine, back, (state) => state.omega >= 0 || totalAngle(state) <= 270);
    expect(events.map(({ kind }) => kind)).toContain('top-dead-center');
    expect(events.map(({ kind }) => kind)).not.toContain('spark');
  });
});

describe('回転の式（PHY-04・PHY-05）', () => {
  const engine = engineOf(sample('idle-1'));
  const [chamber] = engine.chambers;
  /** ガスがクランクを押さないエンジン */
  const idleGas: Engine = { ...engine, chambers: [{ ...chamber, shapeAt: (angle) => ({ ...chamber.shapeAt(angle), volumeSlope: 0 }) }] };

  it('ガス・摩擦・負荷が無ければ、往復する部品とはずみ車の運動エネルギーの合計は変わらない', () => {
    const free = { ...idleGas, friction: 0, frictionPerSpeed: 0, inertia: 0.001 };
    let state = initialState(free);
    const speeds: number[] = [];
    for (let i = 0; i < 48; i += 1) {
      state = move(free, state).next;
      speeds.push(state.omega);
      expect(kineticEnergy(free, state.angle, state.omega) / state.cycleEnergy).toBeCloseTo(1, 9);
    }
    expect(Math.max(...speeds) / Math.min(...speeds)).toBeGreaterThan(1.05); // 速さ自体は変わっている
  });

  it('摩擦と負荷は、どちらの向きでも回転を妨げる', () => {
    const controls = { throttle: 0, load: 3, advance: 10, spark: false };
    const slowing = (omega: number) => rateOf(idleGas, controls, omega > 0 ? 1 : -1, null)({ ...ZERO, mass: 1e-4, energy: 20, omega }, 0).omega;
    expect(slowing(100)).toBeCloseTo(-(1.2 + 3 + 0.006 * 100) / 0.05, 9);
    expect(slowing(-100)).toBeCloseTo((1.2 + 3 + 0.006 * 100) / 0.05, 9);
  });

  it('刻みの途中で速さの符号が変わっても、抵抗の向きを変えず、式がなめらかにつながる（設計書 3.3、0R-02）', () => {
    const controls = { throttle: 0, load: 3, advance: 10, spark: false };
    const at = (omega: number) => rateOf(idleGas, controls, 1, null)({ ...ZERO, mass: 1e-4, energy: 20, omega }, 0);
    expect(at(-1).omega).toBeCloseTo(-(4.2 - 0.006) / 0.05, 9);
    expect(at(-1).resistanceWork).toBeCloseTo(-(4.2 - 0.006), 12);
    // 速さ 0 をはさんで、折れ目が無い
    expect(at(1).omega - at(0).omega).toBeCloseTo(at(0).omega - at(-1).omega, 9);
    expect(at(1).resistanceWork + at(-1).resistanceWork).toBeCloseTo(2 * 0.006, 12);
  });

  it('負荷だけでは回り出さない。境目の手前では止まったまま、先では押される向きへ回り出す（PHY-06）', () => {
    const still = withState(initialState(engine), { angle: 400, omega: 0 }, { energy: 200 });
    const torque = gasTorque(engine, still);
    expect(torque).toBeGreaterThan(5);
    const loaded = (load: number) => advance(engine, withState(still, { controls: { ...still.controls, load } }));
    expect(loaded(torque - 1.2 + 1e-9).type).toBe('stopped');
    expect(loaded(1000).type).toBe('stopped');
    const barely = loaded(torque - 1.2 - 0.5); // 動き出すが、ガスが冷えてすぐ止まる
    expect(barely.type === 'moved' && barely.next.angle).toBeGreaterThan(400);
    expect(barely.type === 'moved' && barely.events).toMatchObject([{ kind: 'stopped' }]);
    const forward = loaded(0);
    expect(forward.type === 'moved' && forward.next).toMatchObject({ angle: 405 });
    const before = withState(still, { angle: 340 }); // 上死点の手前なら、逆へ押される
    const backward = advance(engine, before);
    expect(backward.type === 'moved' && backward.next).toMatchObject({ angle: 330 });
  });

  it('読み出し: トルクの内訳', () => {
    const state = run(engine, initialState(engine), ({ angle }) => angle === 75).state;
    const { torque, stroke, rpm, pressure, volume } = inspect(engine, state);
    expect(stroke).toBe('intake');
    expect(pressure).toBeCloseTo(pressureOf(WORKING_GAS, state.chambers[0].energy, volume), 9);
    expect(torque.resistance).toBeCloseTo(-(1.2 + 0.006 * state.omega), 12);
    expect(torque.net).toBeCloseTo(torque.gas + torque.resistance, 12);
    expect(rpm).toBeCloseTo((state.omega * 60) / (2 * Math.PI), 9);
    const { slope, curve } = pistonAt(0.0325, 0.12, 75);
    expect(torque.reciprocating).toBeCloseTo(-0.25 * slope * curve * state.omega ** 2, 9);

    const still = inspect(engine, withState(state, { omega: 0 }, { energy: (101000 * volume) / (gamma - 1) }));
    expect(still.stopped).toBe(true);
    expect(still.torque.resistance).toBe(-still.torque.gas); // ちょうど打ち消す
    expect(still.torque.net).toBe(0);
    const pushed = inspect(engine, withState(state, { angle: 400, omega: 0 }, { energy: 200 }));
    expect([pushed.stopped, pushed.torque.net > 0, pushed.torque.resistance]).toEqual([false, true, -1.2]);
  });

  it.each([300, -300])('読み出し: 速さ %d rad/s のトルクの内訳は、回転を妨げる向きの抵抗を含む（0C-02）', (omega) => {
    const state = withState(initialState(engine), { angle: 75, omega });
    const { torque, stopped } = inspect(engine, state);
    const resistance = omega > 0 ? -3 : 3; // 1.2 + 0.006 × 300
    expect(stopped).toBe(false);
    expect(torque.resistance).toBeCloseTo(resistance, 12);
    expect(torque.gas).toBeCloseTo(gasTorque(engine, state), 12);
    expect(torque.net).toBeCloseTo(gasTorque(engine, state) + resistance, 12);
    const { slope, curve } = pistonAt(0.0325, 0.12, 75);
    expect(torque.reciprocating).toBeCloseTo(-0.25 * slope * curve * 90_000, 9); // 速さの 2 乗なので、向きによらない
  });

  it.each([[0, 'intake'], [179.9, 'intake'], [180, 'compression'], [360, 'expansion'], [540, 'exhaust'], [719.9, 'exhaust']])('%d° は %s', (angle, stroke) => {
    expect(inspect(engine, withState(initialState(engine), { angle })).stroke).toBe(stroke);
  });
});
