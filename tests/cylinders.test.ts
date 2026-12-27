import { describe, expect, it } from 'vitest';
import { advance, createSession, cylinderAngle, type Engine, type EngineEvent, initialState, inspect, restoreState, shake, shakeOrders, type State, strokeAt, strokeBetween, trace } from '../src/engine';
import { pistonAt } from '../src/engine/crank';
import { crankAngle } from '../src/engine/cylinders';
import * as motion from '../src/engine/motion';
import { advance as advanceWith } from '../src/engine/section';
import { gasTorque, kineticEnergy } from '../src/engine/state';
import { LAYOUT_IDS, type LayoutId, LAYOUTS } from '../src/share/layout';
import {
  arranged, engineOf, ENOUGH, isBalanced, isDeepFrozen, type Json, move, MULTI, randomNumbers, rpmOf, run, totalAngle, untilZero, withState,
} from './helpers';

// 多気筒（docs/architecture.md 6.3・6.9）。画面は tests/ui/cylinders.test.tsx、共有 URL は share-multi.test.ts。

const engines = new Map(LAYOUT_IDS.map((name) => [name, engineOf(arranged(name))]));
const engine = (name: LayoutId): Engine => engines.get(name)!;
const delaysOf = (name: LayoutId): readonly number[] => LAYOUTS[name].delays;
/** `steps` 個となりの数。 */
function neighbor(value: number, steps: number): number {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  view.setBigInt64(0, view.getBigInt64(0) + BigInt(steps));
  return view.getFloat64(0);
}
/** 始めから、`count` 区間の状態。 */
function statesOf(target: Engine, count: number, from = initialState(target)): State[] {
  const states = [from];
  while (states.length <= count) {
    const result = advance(target, states.at(-1)!);
    if (result.type !== 'moved') break;
    states.push(result.next);
  }
  return states;
}
/** 状態を、1 区間の計算の途中の値にする。 */
function momentOf({ angle, omega, chambers }: State): motion.Moment {
  const moment = motion.createMoment(chambers.length);
  moment[motion.ANGLE] = angle;
  moment[motion.OMEGA] = omega;
  chambers.forEach(({ mass, energy, fuel }, i) => {
    moment[motion.placeOf(i, motion.MASS)] = mass;
    moment[motion.placeOf(i, motion.ENERGY)] = energy;
    moment[motion.placeOf(i, motion.FUEL)] = fuel;
  });
  return moment;
}

describe('気筒の角度（AD-26、TST-06）', () => {
  it.each(MULTI)('並び %s: 遅れの直前は排気、ちょうどから吸気（2aR-01）', (name) => {
    const still = withState(initialState(engine(name)), { omega: 0 });
    for (const [cylinder, delay] of delaysOf(name).entries()) {
      if (delay === 0) continue;
      const strokes = [-3, -2, -1, 0, 1, 2].map((steps) => {
        const angle = neighbor(delay, steps);
        expect(cylinderAngle(angle, delay)).toBeLessThan(720);
        // 速さ 0 の状態は、目盛りの外でも共有できる
        const state = restoreState(engine(name), withState(still, { angle }));
        expect(state?.angle).toBe(angle);
        expect(strokeAt(cylinderAngle(angle, delay))).toBe(inspect(engine(name), state!, cylinder).stroke);
        return inspect(engine(name), state!, cylinder).stroke;
      });
      expect(strokes, `${delay}°`).toEqual(['exhaust', 'exhaust', 'exhaust', 'intake', 'intake', 'intake']);
    }
  });

  it.each(MULTI)('並び %s: ほかの行程の境目でも、直前は前の行程、ちょうどから次の行程（2aC-03）', (name) => {
    for (const [cylinder, delay] of delaysOf(name).entries()) {
      for (const [edge, before, after] of [[180, 'intake', 'compression'], [360, 'compression', 'expansion'], [540, 'expansion', 'exhaust']] as const) {
        const crank = (delay + edge) % 720;
        const strokeOf = (angle: number) => {
          const local = cylinderAngle(angle, delay);
          expect(Math.abs(local - edge), `${angle}° の ${delay}° 遅れ`).toBeLessThan(1e-12);
          return strokeAt(local);
        };
        // クランクの 0° の手前は、720° の手前
        expect([-6, -3, -2, -1].map((steps) => strokeOf(neighbor(crank || 720, steps))), `${cylinder + 1} 番の ${edge}°`).toEqual(Array(4).fill(before));
        expect([0, 1, 2, 3].map((steps) => strokeOf(neighbor(crank, steps))), `${cylinder + 1} 番の ${edge}°`).toEqual(Array(4).fill(after));
        expect(cylinderAngle(crank, delay)).toBe(edge);
      }
    }
  });

  it.each(MULTI)('並び %s: 境目の前後で、クランクの角度が増えたとき、気筒の角度は減らない（2aS-01）', (name) => {
    let rounded = 0;
    for (const delay of delaysOf(name)) {
      for (const edge of [180, 360, 540, 720]) {
        const crank = (delay + edge) % 720;
        let last = 0;
        // クランクの 0° と 720° は、続きの数ではないので、手前だけを見る。気筒の 720° の後は 0° に戻る
        const until = crank === 0 || edge === 720 ? -1 : 300;
        for (let steps = -300; steps <= until; steps += 1) {
          const angle = neighbor(crank || 720, steps);
          const local = cylinderAngle(angle, delay);
          if (local < last) throw new Error(`${delay}° 遅れの ${edge}° の ${steps} 個となりで、${last}° から ${local}° に戻った`);
          last = local;
          // 引き算の丸めで境目に着く所は、境目の 1 つ手前の数
          if (steps < 0 && angle < delay && angle - delay + 720 === edge) {
            expect(local, `${angle}° の ${delay}° 遅れ`).toBe(neighbor(edge, -1));
            rounded += 1;
          }
        }
      }
    }
    expect(rounded).toBeGreaterThan(0);
  });

  it('区間の行程は、低い側の角度で決まる。両端の平均が、丸めで境目になっても変わらない（2aC-02）', () => {
    const strokes = ['intake', 'compression', 'expansion', 'exhaust'];
    for (const [i, stroke] of strokes.entries()) {
      const [from, to] = [i * 180, (i + 1) * 180] as const;
      for (const [start, end] of [[from, to], [from, from + 15], [to - 15, to], [neighbor(to, -1), to], [neighbor(to, -3), to], [from, neighbor(from, 1)]] as const) {
        expect([strokeBetween(start, end), strokeBetween(end, start)], `${start}〜${end}`).toEqual([stroke, stroke]);
      }
    }
  });

  it('遅れが 0 なら、720 も、ごく小さい負の角度も、そのまま返す（付録 D.1）', () => {
    for (const angle of [0, 14.999999999999998, 719.9999999999999, 720, -1e-13]) expect(cylinderAngle(angle, 0)).toBe(angle);
  });

  it('格子に乗った角度は、クランクの角度に直しても格子に乗り、同じ角度になるものは、ちょうど同じ数になる（AD-14）', () => {
    const random = randomNumbers(26);
    for (const delay of [120, 180, 240, 360, 480, 540, 600]) {
      for (let i = 0; i < 300; i += 1) {
        const crank = Math.floor(random() * 720e6) / 1e6;
        const angle = Math.round(((crank - delay + 720) % 720) * 1e6) / 1e6;
        if (crankAngle(angle, delay) !== crank) throw new Error(`${angle}° の ${delay}° 遅れは ${crankAngle(angle, delay)}°（${crank}° のはず）`);
        expect(Math.abs(cylinderAngle(crank, delay) - angle)).toBeLessThan(1e-9);
      }
    }
    expect([crankAngle(360, 360), crankAngle(0, 540), crankAngle(710, 360)]).toEqual([0, 540, 350]);
  });
});

describe('それぞれの気筒と、1 本のクランク（TST-06、PHY-09）', () => {
  it.each(MULTI)('並び %s: 1 番の気筒の角度を遅れだけずらすと、ほかの気筒の容積・行程・弁の開きになる', (name) => {
    const target = engine(name);
    const start = withState(initialState(target), { omega: 0 });
    for (let angle = 0; angle < 720; angle += 7.5) {
      for (const [cylinder, delay] of delaysOf(name).entries()) {
        const alone = inspect(target, withState(start, { angle: (angle - delay + 720) % 720 }));
        const actual = inspect(target, withState(start, { angle }), cylinder);
        expect([actual.volume, actual.stroke]).toEqual([alone.volume, alone.stroke]);
      }
    }
    // 弁の開きは、開閉の角度で見る。どの気筒の弁も、気筒の角度では同じ
    for (const { cylinder, angle, crank } of target.valveStops) {
      expect(crank).toBeCloseTo((angle + delaysOf(name)[cylinder]!) % 720, 9);
      expect(target.valveStops.filter((each) => each.cylinder === cylinder).map((each) => each.angle)).toEqual(target.valveStops.slice(0, 4).map((each) => each.angle));
    }
    expect(target.valveStops.length).toBe(4 * delaysOf(name).length);
  });

  it.each(MULTI)('並び %s: どの気筒の質量・エネルギー・燃料・仕事の変わる速さも、気筒 1 つのエンジンを、気筒の角度に置いたときとビットまで同じ', (name) => {
    const target = engine(name);
    const delays = delaysOf(name);
    const alone = engineOf({ ...arranged(name), cylinders: arranged(name).cylinders.slice(0, 1) });
    const [out, own] = [motion.createMoment(delays.length), motion.createMoment(1)];
    const usual = initialState(target);
    // 弁の開閉・燃焼・圧縮がすべて入るように、1 サイクルを 1° おきに調べる
    for (let angle = 0; angle < 720; angle += 1) {
      const contents = usual.chambers.map((content, i) => ({ ...content, energy: content.energy * (1 + i / 7), fuel: content.mass * 0.01 * (i + 1) }));
      const burning = contents.map((_, i) => (i % 2 === 0 ? null : { age: 0.001 * i, duration: 0.009 }));
      const state: State = { ...usual, angle, chambers: contents as unknown as State['chambers'] };
      motion.rateOf(target, usual.controls, 1, burning)(momentOf(state), 2e-5, out);
      delays.forEach((delay, i) => {
        motion.rateOf(alone, usual.controls, 1, [burning[i]!])(momentOf({ ...state, angle: (angle - delay + 720) % 720, chambers: [contents[i]!] }), 2e-5, own);
        const [mine, expected] = [out.slice(motion.placeOf(i, 0), motion.placeOf(i + 1, 0)), own.slice(motion.placeOf(0, 0))];
        if (!mine.every((value, k) => Object.is(value, expected[k]))) throw new Error(`${angle}° の ${i} 番目: ${mine.join()} と ${expected.join()}`);
      });
    }
  });

  it.each(LAYOUT_IDS)('並び %s: 往復する部品のトルクは、全気筒の和（質量 × x′ × x″ × 速さの 2 乗）', (name) => {
    const [delays, k] = [delaysOf(name), LAYOUTS[name].scale];
    for (let angle = 0; angle < 720; angle += 37.5) {
      const { torque } = inspect(engine(name), withState(initialState(engine(name)), { angle, omega: 80 }));
      const sum = delays.reduce((total, delay) => {
        const { slope, curve } = pistonAt(0.0325 * k, 0.12 * k, angle - delay);
        return total + (0.25 / delays.length) * slope * curve * 6400;
      }, 0);
      expect(torque.reciprocating).toBeCloseTo(-sum, 9);
    }
  });

  it.each([
    ['1', [1], [720]],
    ['2-360', [1, 2], [360, 360]],
    ['2-180', [1, 2], [180, 540]],
    ['4', [1, 3, 4, 2], [180, 180, 180, 180]],
    ['6', [1, 5, 3, 6, 2, 4], [120, 120, 120, 120, 120, 120]],
  ] as const)('並び %s の点火の順は %j、間隔は %j°（DEF-09）', (name, order, gaps) => {
    const { events } = run(engine(name), initialState(engine(name)), ({ cycle }) => cycle === 4);
    const sparks = events.filter(({ kind, angle }) => kind === 'spark' && angle > 720 && angle < 2700);
    const first = sparks.findIndex(({ cylinder }) => cylinder === 0);
    const cycle = sparks.slice(first, first + order.length + 1);
    expect(cycle.map(({ cylinder }) => cylinder! + 1)).toEqual([...order, 1]);
    expect(cycle.slice(1).map(({ angle }, i) => Math.round((angle - cycle[i]!.angle) * 1e6) / 1e6)).toEqual(gaps);
  });

  it.each(LAYOUT_IDS)('並び %s: ガスのトルクは、気筒ごとのトルクの和。圧力と温度は、気筒ごとに違う', (name) => {
    for (const state of statesOf(engine(name), 96).slice(60)) {
      const readings = state.chambers.map((_, i) => inspect(engine(name), state, i));
      const sum = readings.reduce((total, { torque }) => total + torque.cylinderGas, 0);
      expect(sum).toBeCloseTo(readings[0]!.torque.gas, 10);
      expect(new Set(readings.map(({ torque: { gas, net }, rpm, kineticEnergy: energy }) => [gas, net, rpm, energy].join())).size).toBe(1); // 全体の値は、どの気筒で読んでも同じ
      expect(new Set(readings.map(({ pressure }) => pressure)).size).toBe(readings.length);
    }
    expect(() => inspect(engine(name), initialState(engine(name)), delaysOf(name).length)).toThrow(RangeError);
    expect(() => inspect(engine(name), initialState(engine(name)), -1)).toThrow(RangeError);
  });

  it.each(MULTI)('並び %s: 角度と速さが同じなら、ある気筒の中身を変えても、ほかの気筒の変わる速さはビットまで同じ。クランクの加速だけが変わる（2aA-04）', (name) => {
    const target = engine(name);
    const count = delaysOf(name).length;
    const rateFor = ({ controls, chambers }: State, moment: motion.Moment, changed: number, burn: motion.Burning | null): number[] => {
      const out = motion.createMoment(count);
      const burning = chambers.map((content, i) => (i === changed ? burn : content.burn));
      motion.rateOf(target, controls, 1, burning)(moment, 1e-5, out);
      return [...out];
    };
    for (const state of statesOf(target, 96).slice(48, 96).filter((_, i) => i % 5 === 0)) {
      const usual = rateFor(state, momentOf(state), -1, null);
      for (let cylinder = 0; cylinder < count; cylinder += 1) {
        const moment = momentOf(state);
        const [at, end] = [motion.placeOf(cylinder, 0), motion.placeOf(cylinder + 1, 0)];
        const { mass, energy } = state.chambers[cylinder]!;
        moment[at + motion.MASS] = mass * 1.3;
        moment[at + motion.ENERGY] = energy * 1.7;
        moment[at + motion.FUEL] = mass * 0.03;
        const actual = rateFor(state, moment, cylinder, { age: 0.001, duration: 0.006 });
        const isShared = (place: number): boolean => place !== motion.OMEGA && (place < at || place >= end);
        actual.forEach((value, place) => {
          if (isShared(place) && !Object.is(value, usual[place])) throw new Error(`${state.angle}° で ${cylinder} 番目を変えると、${place} が ${usual[place]} から ${value}`);
        });
        expect(actual[at + motion.ENERGY]).not.toBe(usual[at + motion.ENERGY]);
        // 加速の差は、その気筒のトルクの差 ÷ 慣性
        const swapped = withState(state, {}, { energy: energy * 1.7 }, cylinder);
        const inertia = 2 * kineticEnergy(target, state.angle, 1);
        const expected = (gasTorque(target, swapped) - gasTorque(target, state)) / inertia;
        expect(Math.abs(actual[motion.OMEGA]! - usual[motion.OMEGA]! - expected)).toBeLessThan(1e-9 * (Math.abs(expected) + Math.abs(usual[motion.OMEGA]!)));
      }
    }
  });
});

describe('初めの状態（DEF-11、AD-27）', () => {
  it.each(MULTI)('並び %s: 1 番は 1 気筒と同じ。ほかは、自分の吸気の上死点から、同じ速さで回してきたもの', (name) => {
    const target = engine(name);
    const start = initialState(target);
    // 気筒 1 つの大きさのエンジンに、ごく重いはずみ車を付けて、別に回す
    const alone = engineOf({ ...arranged(name), cylinders: arranged(name).cylinders.slice(0, 1) });
    const heavy: Engine = { ...alone, inertia: 1e9 };
    expect(start.chambers[0]).toEqual(initialState(alone).chambers[0]);
    for (const [cylinder, delay] of delaysOf(name).entries()) {
      const content = start.chambers[cylinder]!;
      if (delay > 0) expect(content).toEqual(run(heavy, initialState(heavy), ({ angle }) => angle === 720 - delay).state.chambers[0]);
      expect(content.burn !== null).toBe(delay === 360); // 350° で点火したばかりなのは、360° 遅れの気筒だけ
      expect(inspect(target, start, cylinder).pressure).toBeGreaterThan(1e4);
    }
    expect(start).toMatchObject({ cycle: 0, angle: 0, time: 0, omega: (1000 * Math.PI) / 30, cycleEnergy: kineticEnergy(target, 0, start.omega) });
    expect(isDeepFrozen(start)).toBe(true);
    expect(initialState(target)).toBe(start); // エンジンごとに 1 回だけ計算する
    expect(restoreState(target, start)).toEqual(start);
  });

  it('絞り・進角・点火の初めの値も効く', () => {
    const base = initialState(engine('4'));
    for (const change of [{ throttle: 1 }, { advance: 40 }, { spark: false }]) {
      const other = initialState(engineOf(arranged('4', (json) => Object.assign(json.start, change))));
      expect(other.chambers[0]).toEqual(base.chambers[0]);
      expect(other.chambers.slice(1), JSON.stringify(change)).not.toEqual(base.chambers.slice(1));
    }
  });
});

describe('1 区間（ENG-04・ENG-05、STP-09）', () => {
  it.each(LAYOUT_IDS)('並び %s: どの気筒の上死点・下死点も 15° の目盛りに乗り、1 サイクルのできごとは、気筒ごとに 1 回ずつ', (name) => {
    const target = engine(name);
    const delays = delaysOf(name);
    const { events, state } = run(target, initialState(target), ({ cycle }) => cycle === 4);
    expect(state.angle).toBe(0);
    const ONCE = { 'intake-open': 1, 'intake-close': 1, 'exhaust-open': 1, 'exhaust-close': 1, spark: 1, 'burn-end': 1, 'top-dead-center': 2, 'bottom-dead-center': 2 };
    for (const [cylinder, delay] of delays.entries()) {
      // 気筒の角度で 2 サイクル目の、360° から 1080° まで。境目に、弁と点火は無い
      const own = events.filter((event) => event.cylinder === cylinder && event.angle - delay > 900 && event.angle - delay <= 1620);
      expect(Object.fromEntries(Object.keys(ONCE).map((kind) => [kind, own.filter((event) => event.kind === kind).length]))).toEqual(ONCE);
      for (const { kind, angle } of own) if (kind.endsWith('-center')) expect(angle % 15).toBe(0);
    }
    expect(events.every(({ cylinder }) => cylinder !== null)).toBe(true);
  });

  it.each([
    ['ちょうど同じ角度', 10],
    ['点火が、格子 1 つだけ先', 10.000001],
    ['点火が、格子 1 つだけ後', 9.999999],
  ])('ある気筒の点火と、360° 遅れの気筒の吸気弁が、%s でも、どちらも 1 回ずつ', (_, advanced) => {
    for (const name of ['2-360', '4', '6'] as const) {
      const target = engineOf(arranged(name, (json) => (json.start.advance = advanced)));
      const partner = delaysOf(name).indexOf(360);
      const { events } = run(target, initialState(target), ({ cycle }) => cycle === 3);
      const near = events.filter(({ kind, angle }) => (kind === 'spark' || kind === 'intake-open') && Math.abs(angle - 1070) < 1);
      const expected = [{ kind: 'intake-open', angle: 1070, cylinder: partner }, { kind: 'spark', angle: 1080 - advanced, cylinder: 0 }];
      const byKind = (a: EngineEvent, b: EngineEvent): number => a.kind.localeCompare(b.kind);
      expect([...near].sort(byKind).map((event) => ({ ...event, angle: Math.round(event.angle * 1e6) / 1e6 }))).toEqual(expected);
    }
  });

  it.each(MULTI)('並び %s: 逆向きに通っても、どの気筒の弁も上死点・下死点も 1 回ずつ。点火はしない', (name) => {
    const target = engine(name);
    const start = withState(initialState(target), { cycle: 3, omega: -200, controls: { throttle: 1, load: 0, advance: 10, spark: false } });
    const heavy: Engine = { ...target, inertia: 1e3 };
    const { events, state } = run(heavy, { ...start, chambers: start.chambers }, (each) => totalAngle(each) <= 720);
    expect([state.cycle, state.angle]).toEqual([1, 0]);
    for (const [cylinder] of delaysOf(name).entries()) {
      const own = events.filter((event) => event.cylinder === cylinder && event.angle > 720 && event.angle <= 1440 && event.kind !== 'burn-end').map(({ kind }) => kind);
      expect(own.sort()).toEqual(['bottom-dead-center', 'bottom-dead-center', 'exhaust-close', 'exhaust-open', 'intake-close', 'intake-open', 'top-dead-center', 'top-dead-center']);
    }
  });

  it.each(LAYOUT_IDS)('並び %s: 軽いはずみ車と早い点火では、何度か逆転してから止まる。刻みを 4 分の 1 にしても、同じところで逆転して止まる', (name) => {
    const target = engineOf(arranged(name, (json) => (Object.assign(json.crankshaft, { inertia: 0.001, friction: 0.3 }), json.start.advance = 40)));
    const { events, halt, state } = run(target, initialState(target), () => false);
    expect(halt).toBe('stopped');
    expect(inspect(target, state)).toMatchObject({ stopped: true, rpm: 0 });
    // 速さが 0 になったのはエンジン全体のことなので、気筒の番号は無く、角度はクランクのもの
    const zeros = events.filter(({ kind }) => kind === 'reversed' || kind === 'stopped');
    expect(zeros.map(({ kind }) => kind)).toEqual([...zeros.slice(1).map(() => 'reversed'), 'stopped']);
    expect(zeros.length).toBeGreaterThan(1);
    expect(zeros.every(({ cylinder }) => cylinder === null)).toBe(true);
    expect(zeros.at(-1)!.angle).toBeCloseTo(totalAngle(state), 9);

    const fine = run(target, initialState(target), () => false, { angle: 0.25 / 4, time: 5e-5 / 4 });
    expect(fine.events.map(({ kind, cylinder }) => [kind, cylinder])).toEqual(events.map(({ kind, cylinder }) => [kind, cylinder]));
    fine.events.forEach(({ angle }, i) => expect(Math.abs(angle - events[i]!.angle)).toBeLessThan(1e-4));
  });

  it.each(LAYOUT_IDS)('並び %s: どの気筒の燃焼も、点火から、決めた時間がちょうどたったところで終わる', (name) => {
    const burns = new Map<number, { readonly from: number; readonly duration: number }>();
    let ended = 0;
    for (const from of statesOf(engine(name), 144)) {
      for (const { state } of trace(engine(name), from)!.points.slice(1)) {
        state.chambers.forEach(({ burn }, i) => {
          const started = burns.get(i);
          if (burn !== null && burn.age === 0) burns.set(i, { from: state.time, duration: burn.duration });
          if (burn !== null || started === undefined) return;
          expect(Math.abs(state.time - started.from - started.duration)).toBeLessThan(1e-12);
          burns.delete(i);
          ended += 1;
        });
      }
    }
    expect(ended).toBeGreaterThanOrEqual(2 * delaysOf(name).length);
  });

  it.each(LAYOUT_IDS)('並び %s: どの区間でも、すべての気筒の質量とエネルギーが、細かい刻みの答えと合う（AD-17、PHY-02）', (name) => {
    const target = engine(name);
    let largest = 0;
    for (const from of statesOf(target, 48)) {
      const [rough, fine] = [move(target, from).next, move(target, from, { angle: 0.25 / 16, time: 5e-5 / 16 }).next];
      fine.chambers.forEach(({ mass, energy }, i) => {
        const mine = rough.chambers[i]!;
        largest = Math.max(largest, Math.abs(mine.mass / mass - 1), Math.abs(mine.energy / energy - 1));
      });
    }
    expect(largest).toBeLessThan(1e-8); // 実際は 2e-9 以下。誤差を 1 番の気筒だけで見ると、4e-7 から 6e-6 になる
  });

  it.each(LAYOUT_IDS)('並び %s: 刻みを 8 分の 1 にしても、回転数の差は 10 万分の 1 より小さい（ENG-05）', (name) => {
    const target = engine(name);
    const after = (scale: number) => {
      let state = initialState(target);
      while (state.cycle < 6) state = move(target, state, { angle: 0.25 / scale, time: 5e-5 / scale }).next;
      return rpmOf(state);
    };
    expect(Math.abs(after(1) / after(8) - 1)).toBeLessThan(1e-5);
  });
});

describe('エネルギーの収支（PHY-07）', () => {
  it.each(LAYOUT_IDS)('並び %s: 機械の側と、気筒ごとの作動室の側が合う。仕事の合計は、気筒ごとの和', (name) => {
    const target = engine(name);
    let state = initialState(target);
    while (state.cycle < 4) {
      const { next, balance } = move(target, state);
      if (!isBalanced(balance)) throw new Error(`${totalAngle(state)}° から: ${JSON.stringify(balance)}`);
      expect(balance.chambers.length).toBe(delaysOf(name).length);
      expect(balance.chambers.reduce((sum, { gasWork }) => sum + gasWork, 0)).toBeCloseTo(balance.gasWork, 12);
      const gained = kineticEnergy(target, next.angle, next.omega) - kineticEnergy(target, state.angle, state.omega);
      expect(balance.gasWork - balance.resistanceWork).toBeCloseTo(gained, 6);
      state = next;
    }
  });
});

describe('途中の値（UI-05・UI-15、AD-20）', () => {
  it.each(LAYOUT_IDS)('並び %s: 結果は advance() と同じ。最高圧力は全気筒の最大で、いちばん速い・遅いときも、間引く前の点から取る', (name) => {
    const target = engine(name);
    let hidden = 0;
    for (const from of statesOf(target, 60).slice(12, 60)) {
      const traced = trace(target, from)!;
      const { type: _, ...plain } = move(target, from);
      expect({ next: traced.next, events: traced.events, balance: traced.balance, returned: traced.returned }).toEqual(plain);
      const all = [from];
      advanceWith(target, from, undefined, ({ state }) => all.push(state));
      const pressures = (states: readonly State[]) => states.flatMap((state) => state.chambers.map((__, i) => inspect(target, state, i).pressure));
      const speeds = all.map(({ omega }) => Math.abs(omega));
      expect([traced.highestPressure, traced.fastest, traced.slowest]).toEqual([Math.max(...pressures(all)), Math.max(...speeds), Math.min(...speeds)]);
      expect(traced.highestPressures).toEqual(target.chambers.map((_, i) => Math.max(...all.map((state) => inspect(target, state, i).pressure))));
      const kept = traced.points.map(({ state }) => state);
      if (Math.max(...pressures(kept)) < traced.highestPressure || Math.max(...kept.map(({ omega }) => omega)) < traced.fastest) hidden += 1;
    }
    expect(hidden).toBeGreaterThan(0); // 間引いた点だけでは、見逃すところがある
  });

  it('逆向きでも、速さの大きさで返す。途中で速さが 0 になれば、いちばん遅いときは 0', () => {
    const target = engineOf(arranged('1', (json) => (json.crankshaft.inertia = 0.005)));
    const zero = untilZero(target);
    const back = trace(target, zero)!;
    expect(back.next.omega).toBeLessThan(0);
    expect(back.slowest).toBe(0);
    expect(back.fastest).toBeGreaterThanOrEqual(-back.next.omega);
  });
});

describe('台を揺らす力と偶力（PHY-10）', () => {
  /** 部品の位置を時間で 2 回数値微分して求めた、力と偶力。エンジンの力の式は使わない。 */
  function numericShake(target: Engine, state: State): number[] {
    const { balancer, cylinders } = target.definition;
    const count = cylinders.length;
    /** 短い時間 `time` の後の、クランクの角度 */
    const angleAfter = (time: number): number => {
      const burning = state.chambers.map(({ burn }) => burn);
      const rate = motion.rateOf(target, state.controls, 1, burning);
      const [slopes, next] = [motion.createSlopes(momentOf(state).length), motion.createMoment(count)];
      rate(momentOf(state), 0, slopes.a);
      motion.rungeKutta(rate, momentOf(state), time, 0, slopes, next);
      return next[motion.ANGLE]!;
    };
    /** 質量 × 位置の合計と、それに、並びの真ん中からの位置を掛けた合計。1 番から最後へ向かう向きが正 */
    const placesAt = (degrees: number): number[] => {
      const sums = [0, 0, 0, 0];
      cylinders.forEach(({ bore, stroke, rod, reciprocatingMass, delay }, i) => {
        const theta = ((degrees - delay) * Math.PI) / 180;
        const [up, side] = [(stroke / 2000) * Math.cos(theta), (stroke / 2000) * Math.sin(theta)];
        const piston = up + Math.sqrt((rod / 1000) ** 2 - side ** 2);
        const along = (i - (count - 1) / 2) * ((bore / 1000) * 8) / 7;
        const [vertical, horizontal] = [(piston - balancer.counterweight * up) * reciprocatingMass, -balancer.counterweight * side * reciprocatingMass];
        [vertical, horizontal, along * vertical, along * horizontal].forEach((value, k) => (sums[k]! += value));
      });
      return sums;
    };
    const h = 2e-5;
    const [before, now, after] = [-h, 0, h].map((time) => placesAt(angleAfter(time)));
    return now!.map((middle, k) => -(before![k]! - 2 * middle + after![k]!) / h ** 2);
  }

  it.each(MULTI.flatMap((name) => [0, 0.5].map((weight) => [name, weight] as const)))('並び %s・おもり %d: 部品の位置を数値微分した力・偶力と、符号まで合う（2aA-05）', (name, weight) => {
    const target = engineOf(arranged(name, (json) => (json.balancer.counterweight = weight)));
    const scale = 0.25 * 0.0325 * 100 ** 2;
    const seen = [0, 0, 0, 0];
    for (const state of statesOf(target, 60).slice(4)) {
      const { vertical, horizontal, couple } = shake(target, state);
      const actual = [vertical, horizontal, couple.vertical, couple.horizontal];
      numericShake(target, state).forEach((expected, k) => {
        expect(Math.abs(actual[k]! - expected), `${state.angle}° の ${k} 番目`).toBeLessThan((k < 2 ? 1 : 0.1) * 1e-3 * scale);
        seen[k] = Math.max(seen[k]!, Math.abs(actual[k]!));
      });
    }
    // 偶力が出るのは、180° の 2 気筒だけ（加速が変わるぶんの、ごく小さい偶力は除く）
    expect([seen[2]! > 0.01 * scale, seen[3]! > 0.01 * scale]).toEqual([name === '2-180', name === '2-180' && weight > 0]);
  });

  it.each(LAYOUT_IDS)('並び %s: 一次と二次の大きさが、式の展開の値と合う', (name) => {
    const [delays, k] = [delaysOf(name), LAYOUTS[name].scale];
    const { plain, balanced } = shakeOrders(engine(name), 3000);
    const [radius, mass, spacing] = [0.0325 * k, 0.25 / delays.length, 0.08 * k];
    const unit = mass * radius * (100 * Math.PI) ** 2;
    const lambda = 32.5 / 120;
    const second = lambda + lambda ** 3 / 4 + (15 * lambda ** 5) / 128 + (35 * lambda ** 7) / 512;
    /** 1 回転に `order` 回の揺れを、遅れのぶんずらして足し合わせた大きさ。`weigh` は、位置の重み */
    const total = (order: number, weigh: (i: number) => number): number => {
      const parts = (turn: (radians: number) => number) => delays.reduce((sum, delay, i) => sum + weigh(i) * turn((order * delay * Math.PI) / 180), 0);
      return Math.hypot(parts(Math.cos), parts(Math.sin));
    };
    const place = (i: number): number => (i - (delays.length - 1) / 2) * spacing;
    const near = (actual: number, expected: number): void => expect(Math.abs(actual - expected)).toBeLessThan(1e-5 * unit);
    for (const [{ first, second: twice }, up, side] of [[plain, 1, 0], [balanced, 0.5, 0.5]] as const) {
      near(first.vertical, up * unit * total(1, () => 1));
      near(first.horizontal, side * unit * total(1, () => 1));
      near(first.couple.vertical, up * unit * total(1, place));
      near(first.couple.horizontal, side * unit * total(1, place));
      near(twice.vertical, second * unit * total(2, () => 1));
      near(twice.couple.vertical, second * unit * total(2, place));
      near(twice.horizontal, 0);
      near(twice.couple.horizontal, 0);
    }
  });

  it('標準の値での大きさ（設計書 付録 D.3）', () => {
    const sizes = LAYOUT_IDS.map((name) => {
      const { plain, balanced } = shakeOrders(engine(name), 3000);
      return [name, ...[plain, balanced].flatMap(({ first, second }) => [Math.round(first.vertical), Math.round(second.vertical), first.couple.vertical.toFixed(1)])];
    });
    expect(Object.fromEntries(sizes.map(([name, ...values]) => [name, values]))).toEqual({
      1: [802, 221, '0.0', 401, 221, '0.0'],
      '2-360': [636, 176, '0.0', 318, 176, '0.0'],
      '2-180': [0, 176, '20.2', 0, 176, '10.1'],
      4: [0, 139, '0.0', 0, 139, '0.0'],
      6: [0, 0, '0.0', 0, 0, '0.0'],
    });
  });
});

describe('履歴と、気筒の選択（STP-02〜STP-05・STP-11）', () => {
  it.each(LAYOUT_IDS)('並び %s: nextStroke(i) は step() の繰り返しと同じで、気筒 i の上死点か下死点で終わる', (name) => {
    for (const [cylinder, delay] of delaysOf(name).entries()) {
      const [session, plain] = [createSession(engine(name)), createSession(engine(name))];
      for (let stroke = 1; stroke <= 5; stroke += 1) {
        expect(session.nextStroke(cylinder)).toBeNull();
        do plain.step();
        while (cylinderAngle(plain.current.state.angle, delay) % 180 !== 0);
        expect(session.current).toEqual(plain.current);
        expect(session.current.events.some((event) => event.cylinder === cylinder && event.kind.endsWith('-center'))).toBe(true);
      }
      // 1 つ目の行程は、遅れのぶん短いことがある
      expect(session.latest * 15).toBe(4 * 180 + (delay % 180 === 0 ? 180 : delay % 180));
    }
    expect(() => createSession(engine(name)).nextStroke(delaysOf(name).length)).toThrow(RangeError);
  });

  it.each(MULTI)('並び %s: 戻って同じ操作からやり直すと、ビットまで同じ記録になる。操作は、すべての気筒に効く', (name) => {
    const session = createSession(engine(name));
    const steps = (count: number) => Array.from({ length: count }, () => (session.step(), session.current));
    steps(50);
    session.control({ throttle: 1 });
    const first = steps(48);
    session.seek(50);
    session.control({ throttle: 1 }); // 後の記録を捨てて、計算し直す
    expect(session.latest).toBe(51);
    const again = steps(48);
    expect(again).toEqual(first);
    expect(again.at(-1)).not.toBe(first.at(-1));
    session.seek(50);
    session.control({ load: 0.001 }); // 絞りを変えなかったときと比べる
    steps(48).at(-1)!.state.chambers.forEach(({ mass }, i) => expect(Math.abs(first.at(-1)!.state.chambers[i]!.mass / mass - 1)).toBeGreaterThan(0.01));
  });
});

describe('渡された状態（SHR-02・SHR-04、設計書 6.3）', () => {
  it.each(MULTI)('並び %s: エンジンの作った状態はすべて通り、直前の記録とつながる', (name) => {
    const target = engine(name);
    const states = statesOf(target, 60);
    states.forEach((state, i) => {
      const before = states[i - 1];
      expect(restoreState(target, state)).toEqual(state);
      if (before === undefined) return;
      const session = createSession(target, { opening: { before, state } });
      expect([session.latest, session.droppedBefore]).toEqual([1, false]);
      expect(session.current).toMatchObject({ cause: { type: 'section' }, events: move(target, before).events });
    });
  });

  it.each(MULTI)('並び %s: 気筒の数が違えば断る', (name) => {
    const target = engine(name);
    const { chambers: [first, ...others], ...rest } = initialState(target);
    expect(restoreState(target, { ...rest, chambers: [first, ...others.slice(1)] })).toBeNull();
    expect(restoreState(target, { ...rest, chambers: [first, ...others, first] })).toBeNull();
    expect(restoreState(target, initialState(engine('1')))).toBeNull();
    expect(restoreState(engine('1'), initialState(target))).toBeNull();
  });

  it.each(MULTI)('並び %s: どの気筒の中身も調べる', (name) => {
    const target = engine(name);
    const start = initialState(target);
    for (const [cylinder, { mass, energy }] of start.chambers.entries()) {
      const wrong: Json[] = [
        { mass: 0 }, { mass: Number.NaN }, { mass: mass * 100 }, { energy: -energy }, { energy: energy * 1e6 }, { fuel: -1e-9 }, { fuel: mass }, { fired: 1 },
        { burn: { age: 0, duration: 1 } }, { burn: { age: 0.01, duration: 0.01 } }, { burn: { age: null, duration: 0.01 } },
      ];
      for (const changes of wrong) expect(restoreState(target, withState(start, {}, changes, cylinder)), `${cylinder}: ${JSON.stringify(changes)}`).toBeNull();
      expect(restoreState(target, withState(start, {}, { mass: mass * 1.01 }, cylinder))).not.toBeNull();
    }
  });

  it.each(MULTI)('並び %s: どの気筒の中身が合わなくても、直前の記録を使わない。ごく小さな差は許す', (name) => {
    const target = engine(name);
    const [before, state] = statesOf(target, 31).slice(-2) as [State, State];
    const drops = (changed: State): boolean => createSession(target, { opening: { before, state: changed } }).droppedBefore;
    state.chambers.forEach(({ mass, energy, fired }, cylinder) => {
      expect(drops(withState(state, {}, { mass: mass * (1 + 1e-8), energy: energy * (1 - 1e-8) }, cylinder))).toBe(false);
      for (const changes of [{ mass: mass * 1.00001 }, { energy: energy * 1.00001 }, { fired: !fired }]) expect(drops(withState(state, {}, changes, cylinder)), `${cylinder}: ${JSON.stringify(changes)}`).toBe(true);
    });
  });

  it('途中で速さが 0 になった角度のずれは、別の気筒の点火や弁をはさめば許さない（1A-03）', () => {
    // 2 番の気筒（360° 遅れ）の弁の 350°（クランク）を、逆転した角度のすぐそばに置く
    const target = engineOf(arranged('2-360', (json) => (json.crankshaft.inertia = 0.001, json.start.load = 3)));
    const zero = untilZero(target);
    expect(zero.angle % 15).not.toBe(0);
    let before = initialState(target);
    for (let count = 0; count < ENOUGH; count += 1) {
      const { next } = move(target, before);
      if (next.omega === 0) break;
      before = next;
    }
    const near = (shift: number, stops = target.valveStops): boolean =>
      createSession({ ...target, valveStops: stops }, { opening: { before, state: withState(zero, { angle: zero.angle + shift }) } }).droppedBefore;
    expect([near(0), near(5e-7), near(5e-6)]).toEqual([false, false, true]);
    // すぐ先に、2 番の気筒の弁があれば、またいだものとみなす
    const [stop] = target.valveStops.filter(({ cylinder }) => cylinder === 1);
    expect(near(5e-7, [...target.valveStops, { ...stop!, crank: zero.angle + 3e-7 }])).toBe(true);
  });
});
