import { describe, expect, it } from 'vitest';
import { createSession, type Engine, initialState, inspect, type State, trace, withControls } from '../src/engine';
import { AMBIENT, propertiesOf, RESIDUAL_TEMPERATURE, temperatureOf } from '../src/engine/gas';
import { advance, sparkAngle, type StepLimits } from '../src/engine/section';
import { gasTorque, kineticEnergy } from '../src/engine/state';
import { backingIn, barely, belted, CYCLE, engineOf, hittingAtZero as atZero, isBalanced, isDeepFrozen, type Json, NINE, overlapped, randomDefinition, randomNumbers, rpmOf, run, sample, totalAngle, withState } from './helpers';

const LATE = 704.980649;
const EARLY = 716.902589;
const kick = (json: Json): void => void (json.start.from = 'kick');

/** 当たるか、進めなくなるまで進めた、最後の区間 */
function crash(engine: Engine, from = initialState(engine), limits?: StepLimits) {
  let state = from;
  for (let count = 1; count < 2000; count += 1) {
    const result = advance(engine, state, limits);
    if (result.type !== 'moved') return null;
    if (result.events.some(({ kind }) => kind === 'collision')) return { ...result, from: state, count };
    state = result.next;
  }
  throw new Error('当たりも止まりもしない');
}
function crashed(engine: Engine, from?: State, limits?: StepLimits) {
  const found = crash(engine, from, limits);
  if (found === null) throw new Error('当たる前に止まった');
  return found;
}
const kindsOf = ({ events }: { readonly events: readonly { readonly kind: string }[] }): string[] => events.map(({ kind }) => kind);

describe('始め方（DEF-06・DEF-15、AD-50）', () => {
  it('ベルトのある定義の「回っているところから」は、排気の初めの下死点。中身は、大気圧の燃え残りのガス', () => {
    const engine = engineOf(belted());
    const state = initialState(engine);
    const [content] = state.chambers;
    expect(state).toMatchObject({ cycle: 0, angle: 540, time: 0 });
    expect(rpmOf(state)).toBeCloseTo(1500, 9);
    expect(state.cycleEnergy).toBe(kineticEnergy(engine, 540, state.omega));
    expect(content).toMatchObject({ fuel: 0, fired: false, burn: null, autoignition: null, hydrogen: null });
    const { pressure, stroke, valves } = inspect(engine, state);
    expect(pressure).toBeCloseTo(AMBIENT.pressure, 6);
    expect(temperatureOf(propertiesOf(engine.gas, engine.fuel, content), content)).toBeCloseTo(RESIDUAL_TEMPERATURE, 9);
    expect(stroke).toBe('exhaust');
    expect(valves?.collision).toBeNull();
  });

  it('キックと、ベルトの無い定義は、いままでと同じ', () => {
    expect(initialState(engineOf(belted(5, kick))).angle).toBe(180);
    expect(initialState(engineOf(sample('idle-1'))).angle).toBe(0);
    expect(initialState(engineOf(sample('kick-start-1'))).angle).toBe(180);
  });

  it('でたらめな定義の ±8 コマのどれでも、始まりは当たる範囲の外で、1 区間は進める', () => {
    const random = randomNumbers(95);
    for (let i = 0; i < 60; i += 1) {
      const json = randomDefinition(random);
      json.cylinders[0].compressionRatio = 25;
      for (const slip of [-8, -5, -2, 0, 3, 7, 8]) {
        const engine = engineOf({ ...json, belt: { slip, lift: 15 } });
        const { angle } = initialState(engine);
        for (const { from, to } of engine.valveTrain!.contacts) expect(from.angle < to.angle ? angle < from.angle || angle > to.angle : angle < from.angle && angle > to.angle).toBe(true);
        expect(advance(engine, initialState(engine)).type).toBe('moved');
      }
    }
  });
});

describe('弁とピストンの衝突（STP-15、AD-48・49）', () => {
  it.each<[string, Json, object]>([
    ['5 コマ遅れ', belted(5), { count: 11, valves: ['exhaust'], angle: LATE, cycle: 0, rpm: 1485 }],
    ['5 コマ早い', belted(-5), { count: 12, valves: ['intake'], angle: EARLY, cycle: 0, rpm: 1481 }],
  ])('%s: ちょうどその角度で区間が終わり、速さと温度は、着いたときの値のまま残る（付録 G.4）', (_, json, expected) => {
    const engine = engineOf(json);
    const { next, events, count, from } = crashed(engine);
    expect(events).toHaveLength(1);
    const [event] = events;
    if (event?.kind !== 'collision') throw new Error('衝突していない');
    expect({ count, valves: event.valves, angle: next.angle, cycle: next.cycle, rpm: Math.round(rpmOf(next)) }).toEqual(expected);
    expect(event).toEqual({ kind: 'collision', valves: event.valves, angle: next.angle, cylinder: 0 });
    expect(isDeepFrozen(event)).toBe(true);
    expect(next.omega).toBeGreaterThan(0.99 * from.omega);
    expect(next.time).toBeGreaterThan(from.time);
  });

  it('当たったところの読み出し。当たった弁のすき間だけが、ちょうど 0', () => {
    const engine = engineOf(belted(5));
    const { valves, stroke, stopped } = inspect(engine, crashed(engine).next);
    expect(valves?.collision).toEqual({ valves: ['exhaust'], isBackward: false, angle: LATE, stroke: 'exhaust', cycle: 0 });
    expect(valves?.exhaust.clearance).toBe(0);
    expect((valves?.exhaust.lift ?? 0) * 1000).toBeCloseTo(8.63, 2); // 9.6 の文の例
    expect(valves?.intake.lift).toBe(0);
    expect((valves?.intake.clearance ?? 0) * 1000).toBeCloseTo(8.63, 2);
    expect([stroke, stopped]).toEqual(['exhaust', false]);
    expect(isDeepFrozen(valves)).toBe(true);
  });

  it('途中では、揚程とすき間だけを返す。ベルトの無い定義では、全体が null', () => {
    const engine = engineOf(belted(4));
    const state = run(engine, initialState(engine), ({ cycle, angle }) => cycle === 1 && angle === 15).state;
    const { valves } = inspect(engine, state);
    const { liftAt, clearanceAt } = engine.valveTrain!;
    expect(valves).toEqual({
      exhaust: { lift: liftAt('exhaust', 15), clearance: clearanceAt('exhaust', 15) },
      intake: { lift: 0, clearance: clearanceAt('intake', 15) },
      collision: null,
    });
    const plain = engineOf(sample('idle-1'));
    expect(inspect(plain, initialState(plain)).valves).toBeNull();
    expect(trace(plain, initialState(plain))?.narrowest).toBeNull();
  });

  it('逆転しているときは、範囲の終わりの側から当たる', () => {
    const engine = engineOf(backingIn());
    const { next, count, events } = crashed(engine);
    expect(count).toBe(32);
    expect(next.angle).toBe(engine.valveTrain?.contacts[0]?.to.angle);
    expect(next.angle).toBeCloseTo(6.346, 3);
    expect(next.omega).toBeLessThan(0);
    expect(kindsOf({ events })).toEqual(['collision']);
    expect(inspect(engine, next).valves?.collision).toEqual({ valves: ['exhaust'], isBackward: true, angle: next.angle, stroke: 'intake', cycle: next.cycle });
    expect(advance(engine, next)).toEqual({ type: 'collided' });
  });

  it('当たる角度は、刻みの細かさにも、摩擦と発熱にもよらない（ENG-04）', () => {
    for (const [slip, angle] of [[5, LATE], [-5, EARLY]] as const) {
      const engine = engineOf(belted(slip));
      for (const limits of [{ angle: 0.25, time: 5e-5 }, { angle: 0.03, time: 1e-5 }, { angle: 1, time: 3e-4 }]) expect(crashed(engine, undefined, limits).next.angle).toBe(angle);
      for (const [friction, heat] of NINE) {
        const varied: Engine = { ...engine, friction: engine.friction * friction, frictionPerSpeed: engine.frictionPerSpeed * friction, fuel: { ...engine.fuel, heat: engine.fuel.heat * heat } };
        const { next, count } = crashed(varied);
        expect([next.angle, count]).toEqual([angle, slip > 0 ? 11 : 12]);
      }
    }
  });
});

describe('同じ角度で起きることの順（STP-09・STP-15、9.3）', () => {
  it('0° なら、上死点、サイクルの番号と初めの勢い、衝突の順。行程とサイクルは、終わったほうで読む', () => {
    const engine = engineOf(atZero());
    const { next, events, from } = crashed(engine);
    expect(kindsOf({ events })).toEqual(['top-dead-center', 'collision']);
    expect(events.map(({ angle }) => angle)).toEqual([0, 0]);
    expect(next).toMatchObject({ cycle: 1, angle: 0 });
    expect(from.cycle).toBe(0);
    expect(next.cycleEnergy).toBe(kineticEnergy(engine, 720, next.omega));
    expect(next.cycleEnergy).not.toBe(from.cycleEnergy);
    const { stroke, valves } = inspect(engine, next);
    expect(stroke).toBe('exhaust');
    expect(valves?.collision).toEqual({ valves: ['intake'], isBackward: false, angle: 720, stroke: 'exhaust', cycle: 0 });
  });

  it('目盛りの上で、2 つの弁が一緒に当たる。できごとは 1 つ', () => {
    const engine = engineOf(overlapped(1, 6.725317815201886));
    const start = withState(initialState(engine), { angle: 45, omega: -50 });
    const { next, events, count } = crashed(engine, start);
    expect(count).toBe(2);
    expect(next.angle).toBe(15);
    expect(events).toEqual([{ kind: 'collision', valves: ['exhaust', 'intake'], angle: 15, cylinder: 0 }]);
    const { valves, stroke } = inspect(engine, next);
    expect([valves?.exhaust.clearance, valves?.intake.clearance, stroke]).toEqual([0, 0, 'intake']);
  });

  it('弁の開閉、衝突の順', () => {
    // 排気弁に当たる角度で、吸気弁が開き始める
    const ratio = (json: Json): void => void (json.cylinders[0].compressionRatio = 25);
    const { angle } = engineOf(belted(2, ratio)).valveTrain!.contacts[0]!.from;
    const engine = engineOf(belted(2, (json) => {
      ratio(json);
      json.intake.open = angle - 750;
    }));
    expect(kindsOf(crashed(engine))).toEqual(['intake-open', 'collision']);
  });

  it('火花、衝突の順。燃え終わりが重なっても、衝突がいちばん後', () => {
    // 吸気弁が大きく遅れ、圧縮の終わりに当たる
    const json = belted(8, (each) => {
      kick(each);
      Object.assign(each.cylinders[0], { stroke: 20, rod: 40, compressionRatio: 25 });
      Object.assign(each.intake, { open: 40, close: 280 });
      each.belt.lift = 4;
      Object.assign(each.start, { rpm: 3000, load: 0 });
    });
    const { from: { angle } } = engineOf(json).valveTrain!.contacts.find(({ from: { valves } }) => valves.includes('intake'))!;
    expect(angle).toBeGreaterThan(300);
    expect(angle).toBeLessThan(360);
    json.start.advance = 360 - angle;
    const engine = engineOf(json);
    const { next, events, from } = crashed(engine);
    expect(sparkAngle(from.controls, CYCLE)).toBe(angle);
    expect(kindsOf({ events })).toEqual(['spark', 'collision']);
    expect(next.chambers[0]).toMatchObject({ fired: true, burn: { age: 0 } });
    expect(inspect(engine, next)).toMatchObject({ stroke: 'compression', valves: { collision: { valves: ['intake'], angle, stroke: 'compression' } } });

    // 前からの炎が、着くのとちょうど同じころに燃え終わるようにする
    const duration = trace(engine, from)!.elapsed;
    const seen = new Set<string>();
    for (let i = -20; i <= 20; i += 1) {
      const burning = withState(from, {}, { burn: { age: 0, duration: duration * (1 + i * 1e-16) } });
      const kinds = kindsOf(crashed(engine, burning));
      expect(kinds.at(-1)).toBe('collision');
      expect(kinds.filter((kind) => kind === 'collision')).toHaveLength(1);
      seen.add(kinds.join());
    }
    expect([...seen]).toContain('burn-end,spark,collision');
  });

  it('2 つの端が同じ角度なら、速さの向きで、どちら向きに当たったかを決める', () => {
    const engine = engineOf(belted(5));
    const end = { angle: 30, valves: ['exhaust' as const] };
    const touching: Engine = { ...engine, valveTrain: { ...engine.valveTrain!, contacts: [{ from: end, to: end }] } };
    for (const [angle, omega, isBackward, stroke] of [[15, 100, false, 'intake'], [45, -100, true, 'intake']] as const) {
      const { next } = crashed(touching, withState(initialState(touching), { angle, omega }));
      expect(next.angle).toBe(30);
      expect(inspect(touching, next).valves?.collision).toEqual({ valves: ['exhaust'], isBackward, angle: 30, stroke, cycle: 0 });
      expect(inspect(touching, withState(next, { omega: 0 })).valves?.collision?.isBackward).toBe(false);
    }
  });
});

describe('端にいれば、いつも衝突している（STP-15、AD-49）', () => {
  it.each<[string, Json]>([['正転の側', belted(5)], ['逆転の側', backingIn()], ['0°', atZero()]])('%s: 速さの向きも、ガスの押す向きも、負荷も見ない。「止まっている」とは言わない', (_, json) => {
    const engine = engineOf(json);
    const { next } = crashed(engine);
    const torques = new Set<number>();
    for (const omega of [next.omega, -next.omega, 0]) {
      for (const share of [0.2, 1, 6]) {
        for (const load of [0, 15, 1000]) {
          const state = withState(next, { omega, controls: { ...next.controls, load } }, { energy: next.chambers[0].energy * share });
          torques.add(Math.sign(gasTorque(engine, state)));
          expect(advance(engine, state)).toEqual({ type: 'collided' });
          expect(trace(engine, state)).toBeNull();
          expect(inspect(engine, state).stopped).toBe(false);
        }
      }
    }
    if (next.angle !== 0) expect(torques).toEqual(new Set([1, -1])); // 上死点では、押す力が回す力にならない
  });
});

describe('着いた瞬間に、速さがちょうど 0 になる（STP-15、付録 G.6）', () => {
  it.each([[5, 203.851], [-5, 214.63]])('%d コマ: できごとは衝突だけで、「逆転」も「停止」も出さない', (slip, near) => {
    const { engine, rpm } = barely((value) => belted(slip, (json) => (json.start.rpm = value)));
    expect(rpm).toBeCloseTo(near, 2);
    const { next, events } = crashed(engine);
    expect(next.omega).toBe(0);
    expect(kindsOf({ events })).toEqual(['collision']);
    expect(advance(engine, next)).toEqual({ type: 'collided' });
    expect(inspect(engine, next)).toMatchObject({ stopped: false, stroke: 'exhaust', valves: { collision: { isBackward: false } } });
  });

  it.each([[0.005, 964.208], [0.02, 478.989]])('圧縮の終わりに、ガスが強く押し返すところで起きても、抵抗がガスのトルクを打ち消し、正味は 0（2dC-01）。慣性 %d', (inertia, near) => {
    // 画面からは作れない弁の時期。吸気弁が 400° まで開いていて、まだ閉じ切らないうちに、ピストンが当たる
    const { engine, rpm } = barely((value) =>
      belted(8, (json) => {
        json.belt.lift = 4;
        Object.assign(json.cylinders[0], { stroke: 20, rod: 40, compressionRatio: 25 });
        Object.assign(json.intake, { open: 40, close: 280 });
        json.crankshaft.inertia = inertia;
        Object.assign(json.start, { from: 'kick', rpm: value, throttle: 0, load: 0, spark: false });
      }));
    expect(rpm).toBeCloseTo(near, 2);
    const { next, events } = crashed(engine);
    expect([next.angle, next.omega, kindsOf({ events })]).toEqual([329.455849, 0, ['collision']]);
    const { torque, stopped } = inspect(engine, next);
    // 摩擦では支え切れない。支えているのは、弁
    expect(torque.gas).toBeLessThan(-20 * engine.friction);
    expect([torque.resistance, torque.net, stopped]).toEqual([-torque.gas, 0, false]);
    // 当たっていても、速さがあれば、抵抗は摩擦と負荷だけ
    const moving = inspect(engine, withState(next, { omega: 10 })).torque;
    expect(moving.resistance).toBeCloseTo(-(engine.friction + 10 * engine.frictionPerSpeed), 12);
  });

  it('0° で起きれば、サイクルの番号は進むが、初めの勢いは変えない（3.4）', () => {
    const { engine } = barely((value) => atZero((json) => (json.start.rpm = value)));
    const { next, events, from } = crashed(engine);
    expect(next).toMatchObject({ omega: 0, angle: 0, cycle: 1, cycleEnergy: from.cycleEnergy });
    expect(kindsOf({ events })).toEqual(['top-dead-center', 'collision']);
    expect(inspect(engine, next)).toMatchObject({ stroke: 'exhaust', valves: { collision: { angle: 720, cycle: 0, isBackward: false } } });
  });
});

describe('衝突した後の履歴（STP-15・STP-08・STP-11）', () => {
  it('着いた操作は進み、次に進めようとすると、理由を返して何も変えない', () => {
    const session = createSession(engineOf(belted(5)));
    for (let i = 0; i < 11; i += 1) expect(session.step()).toBeNull();
    const { current } = session;
    expect(kindsOf(current)).toEqual(['collision']);
    expect(session.step()).toBe('collided');
    expect(session.nextStroke()).toBe('collided');
    expect(session.current).toBe(current);
    expect(session.latest).toBe(11);
  });

  it('「次の行程」は、衝突した区間で終わる。過去の記録をたどるときも同じ', () => {
    const session = createSession(engineOf(belted(-5)));
    for (const at of [12, 12]) {
      session.seek(0);
      expect(session.nextStroke()).toBeNull();
      expect(session.current.position).toBe(at);
      expect(session.current.state.angle).toBe(EARLY);
    }
    expect(session.latest).toBe(12);
  });

  it('操作を変えると記録は増えるが、衝突したまま。戻って進め直すと、ビットまで同じ', () => {
    const session = createSession(engineOf(belted(5)));
    while (session.step() === null);
    const hit = JSON.stringify(session.current);
    for (const change of [{ load: 0 }, { throttle: 0 }, { spark: false }, { advance: 60 }]) {
      expect(session.control(change)).toBe(true);
      expect(session.current.events).toEqual([]);
      expect(session.step()).toBe('collided');
      expect(session.nextStroke()).toBe('collided');
      expect(inspect(session.engine, session.current.state).valves?.collision?.angle).toBe(LATE);
    }
    expect(session.latest).toBe(15);
    session.seek(10);
    expect(session.step()).toBeNull();
    expect(JSON.stringify(session.current)).toBe(hit);

    session.stepBack();
    expect(session.control({ load: 5 })).toBe(true); // 後の記録は捨てる
    expect(session.step()).toBeNull();
    expect(session.current.state.angle).toBe(LATE);
  });

  it('できごとが履歴の上限で消えても、衝突したことは、状態から分かる', () => {
    const session = createSession(engineOf(belted(5)), { limit: 1 });
    while (session.step() === null);
    expect(session.current.events).toEqual([]);
    expect(session.nextStroke()).toBe('collided');
  });
});

describe('区間の途中の値（PHY-07・PHY-17、9.3）', () => {
  it.each<[string, Json]>([['5 コマ遅れ', belted(5)], ['5 コマ早い', belted(-5)], ['逆転', backingIn()], ['0°', atZero()]])('%s: 衝突で短く終わった区間でも、収支が合い、いちばん狭いすき間は、当たった弁の 0', (_, json) => {
    const engine = engineOf(json);
    const { from, next, balance, events } = crashed(engine);
    expect(isBalanced(balance)).toBe(true);
    const traced = trace(engine, from);
    expect(traced?.next).toEqual(next);
    expect(traced?.events).toEqual(events);
    expect(traced?.points.at(-1)?.state).toBe(traced?.next);
    const collision = inspect(engine, next).valves?.collision;
    expect(traced?.narrowest).toEqual({ valve: collision?.valves[0], angle: collision?.angle, clearance: 0 });
  });

  it('当たらない区間では、両端と谷の、いちばん狭いところ。途中のどの点よりも広くない', () => {
    const engine = engineOf(belted(4));
    let state = initialState(engine);
    let valleys = 0;
    for (let i = 0; i < 60; i += 1) {
      const traced = trace(engine, state)!;
      const { valve, angle, clearance } = traced.narrowest!;
      const [start, end] = [totalAngle(state), totalAngle(traced.next)].map((each) => each - state.cycle * 720) as [number, number];
      expect(angle).toBeGreaterThanOrEqual(start);
      expect(angle).toBeLessThanOrEqual(end);
      expect(clearance).toBeCloseTo(engine.valveTrain!.clearanceAt(valve, angle), 15);
      for (const point of traced.points) {
        const { valves } = inspect(engine, point.state);
        expect(Math.min(valves!.exhaust.clearance, valves!.intake.clearance)).toBeGreaterThanOrEqual(clearance - 1e-15);
      }
      if (angle !== start && angle !== end && engine.valveTrain!.liftAt(valve, angle) > 0) {
        valleys += 1;
        expect(angle).toBeCloseTo(711.7, 1); // 9.6 の文の例
        expect(clearance * 1000).toBeCloseTo(0.73, 2);
      }
      state = traced.next;
    }
    expect(valleys).toBe(2);
  });

  it('逆転で 0° をまたぐ区間は、720° の側から読む', () => {
    const engine = engineOf(belted(1));
    const traced = trace(engine, withState(withControls(initialState(engine), { load: 0 }), { cycle: 0, angle: 0, omega: -100 }))!;
    expect(traced.next).toMatchObject({ cycle: -1, angle: 705 });
    expect(traced.narrowest?.angle).toBeGreaterThanOrEqual(705);
    expect(traced.narrowest?.angle).toBeLessThanOrEqual(720);
  });
});
