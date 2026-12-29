import { describe, expect, it } from 'vitest';
import { AMBIENT, createSession, cylinderAngle, type Engine, initialState, inspect, mapCylinders, restoreState, shake, shakeOrders, type State, strokeAt, trace } from '../src/engine';
import { crankAngle } from '../src/engine/cylinders';
import { burnDuration } from '../src/engine/gas';
import { advance as advanceWith } from '../src/engine/section';
import { gasTorque, kineticEnergy } from '../src/engine/state';
import { sampleEngine } from '../src/share/experiment';
import { checkRoundTrip, engineOf, isBalanced, isDeepFrozen, type Json, move, neighbor, rotary, rpmOf, run, totalAngle, untilZero, withState } from './helpers';

// ロータリーの動き（docs/architecture.md 10.3・10.4・10.9）。形は rotary-shape.test.ts、長く動かすものは samples-rotary.test.ts。

const engine = engineOf(rotary());
const ROOMS = ['A', 'B', 'C'];
/** 始めから、`count` 区間の状態。 */
function statesOf(target: Engine, count: number, from = initialState(target)): State[] {
  const states = [from];
  while (states.length <= count) states.push(move(target, states.at(-1)!).next);
  return states;
}
const first = statesOf(engine, 144);
/** 軽いはずみ車と早い点火。逆転して止まる */
const light = (change: (json: Json) => void = () => {}): Engine =>
  engineOf(rotary((json) => {
    json.crankshaft.inertia = 0.005;
    json.start.advance = 40;
    change(json);
  }));

describe('始まりの 1 サイクル（DEF-11、STP-09、設計書 10.4）', () => {
  const steps = first.slice(0, 72).map((state) => move(engine, state).events.map(({ kind, cylinder, angle }) => ({ kind, room: ROOMS[cylinder!], angle })));
  const at = (step: number) => steps[step - 1]!.map(({ kind, room }) => `${room} ${kind}`);

  it('10.4 の表のとおりの順に、できごとが起きる', () => {
    expect(at(1)).toContain('B exhaust-open');
    expect(at(3)).toEqual(['A intake-open', 'A exhaust-close']);
    expect(at(12)).toContain('C spark');
    expect(at(21)).toEqual(['A intake-close']);
    expect(at(36)).toContain('A spark');
    expect(at(60)).toContain('B spark');
    expect(first[71]!.cycle).toBe(0);
    expect(first[72]).toMatchObject({ cycle: 1, angle: 0 });
    // どの部屋も、吸気口と排気口が 1 回ずつ開閉し、1 回ずつ点火する
    const kinds = ['intake-open', 'intake-close', 'exhaust-open', 'exhaust-close', 'spark', 'burn-end'];
    const all = steps.flat();
    for (const room of ROOMS) for (const kind of kinds) expect(all.filter((event) => event.room === room && event.kind === kind), `${room} ${kind}`).toHaveLength(1);
  });

  it('できごとの角度は、定義の角度ちょうど。点火は 540° から進角を引いた角度', () => {
    // どの部屋でも、その部屋の角度で返す
    const expected: Record<string, number> = { 'intake-open': 32, 'intake-close': 310, 'exhaust-open': 735, 'exhaust-close': 38, spark: 530 };
    const all = steps.flat().filter(({ kind }) => kind in expected);
    expect(all).toHaveLength(15);
    for (const { kind, room, angle } of all) expect(crankAngle(angle, 0, 1080), `${room} ${kind}`).toBe(crankAngle(expected[kind]!, 0, 1080));
  });

  it('A 室は、吸気の始まりの、燃え残りのガスから。B 室は膨張、C 室は圧縮の途中から', () => {
    const start = initialState(engine);
    expect([0, 1, 2].map((room) => inspect(engine, start, room).stroke)).toEqual(['intake', 'expansion', 'compression']);
    expect(inspect(engine, start).pressure).toBeCloseTo(AMBIENT.pressure, 6);
    // 1 室だけに、ごく重いはずみ車を付けて、別に回す
    const [room] = engine.chambers;
    const heavy: Engine = { ...engine, inertia: 1e9, chambers: [room], valveStops: engine.valveStops.filter(({ cylinder }) => cylinder === 0) };
    const from = initialState(heavy);
    expect(start.chambers[0]).toEqual(from.chambers[0]);
    for (const [index, angle] of [[1, 720], [2, 360]] as const) expect(start.chambers[index]).toEqual(run(heavy, from, (state) => state.angle === angle).state.chambers[0]);
    expect(isDeepFrozen(start)).toBe(true);
    expect(restoreState(engine, start)).toEqual(start);
  });

  it('火の付く順は、いつも A → B → C で、出力軸の 360° ごと', () => {
    const { events } = run(engine, initialState(engine), ({ cycle }) => cycle === 3);
    const sparks = events.filter(({ kind }) => kind === 'spark');
    expect(sparks.map(({ cylinder }) => ROOMS[cylinder!]).join('')).toBe('CABCABCAB');
    sparks.slice(1).forEach(({ angle }, i) => expect(angle - sparks[i]!.angle).toBeCloseTo(360, 6));
  });
});

describe('行程と、進めて戻すこと（STP-04・STP-11、ENG-04）', () => {
  it('「次の行程」は、選んだ部屋の 270° の境目で止まる', () => {
    for (const [room, stops] of [[0, [270, 540, 810, 1080]], [1, [90, 360, 630, 900, 1170]], [2, [180, 450, 720, 990, 1260]]] as const) {
      const session = createSession(engine);
      for (const stop of stops) {
        expect(session.nextStroke(room)).toBeNull();
        const { state } = session.current;
        expect(totalAngle(state, 1080)).toBe(stop);
        expect(cylinderAngle(state.angle, engine.chambers[room]!.delay, 1080) % 270).toBe(0);
      }
    }
  });

  it('どの部屋でも、行程の境目の直前は前の行程、ちょうどから次の行程（2aR-01・2aS-01）', () => {
    const strokes = ['intake', 'compression', 'expansion', 'exhaust', 'intake'];
    let rounded = 0;
    for (const { delay } of engine.chambers) {
      for (const [i, edge] of [270, 540, 810, 1080].entries()) {
        const angle = (delay + edge) % 1080;
        const strokeOf = (each: number) => strokeAt(cylinderAngle(each, delay, 1080), 1080);
        for (const steps of [-6, -3, -2, -1]) {
          const before = neighbor(angle || 1080, steps);
          expect(strokeOf(before), `${delay}° 遅れの ${edge}° の ${steps} 個となり`).toBe(strokes[i]);
          if (before < delay && before - delay + 1080 === edge) rounded += 1; // 丸めで、境目ちょうどになる所
        }
        for (const steps of [0, 1, 2]) expect(strokeOf(neighbor(angle, steps))).toBe(strokes[i + 1]);
      }
    }
    expect(rounded).toBeGreaterThan(3);
  });

  it('進めて戻すと、ビットまで同じ。もう一度進めても同じ', () => {
    const session = createSession(engine);
    const seen = [session.current.state];
    for (let i = 0; i < 100; i += 1) {
      expect(session.step()).toBeNull();
      seen.push(session.current.state);
    }
    for (let i = 99; i >= 0; i -= 1) {
      expect(session.stepBack()).toBe(true);
      expect(session.current.state).toBe(seen[i]);
    }
    // 履歴を使わずに計算し直しても同じ
    expect(JSON.stringify(first.slice(0, 101))).toBe(JSON.stringify(seen));
  });

  it('作られる状態は、渡された状態の検査をすべて通り、ビットまで同じで、前の記録とつながる（SHR-02）', () => {
    expect(checkRoundTrip(engine, first)).toBe(145);
    const session = createSession(light());
    const states = [session.current.state];
    while (session.step() === null) states.push(session.current.state);
    expect(states.some(({ omega }) => omega < 0)).toBe(true);
    expect(checkRoundTrip(session.engine, states)).toBeGreaterThan(20);
    // 角度は 0 以上 1,080 未満。部屋は 3 つ
    const [start] = first as [State];
    expect(restoreState(engine, withState(start, { angle: 1080 }))).toBeNull();
    expect(restoreState(engine, withState(start, { angle: 1065, omega: 0 }))).not.toBeNull();
    expect(restoreState(engine, { ...start, chambers: [start.chambers[0]] })).toBeNull();
  });

  it('圧縮の始まり（部屋の 270° ちょうど）で点火済みの状態は断る。回る向きによらない（SHR-02、3aC-01）', () => {
    const firedAs = (state: State, room: number, fired: boolean): State => ({ ...state, chambers: mapCylinders(state.chambers, (content, i) => (i === room ? { ...content, fired } : content)) });
    const passes = (state: State, room: number): readonly boolean[] => [false, true].map((fired) => restoreState(engine, firedAs(state, room, fired)) !== null);
    for (const [room, { delay }] of engine.chambers.entries()) {
      const angleOf = ({ angle }: State): number => cylinderAngle(angle, delay, 1080);
      const at = first.findIndex((state) => angleOf(state) === 270);
      expect([room, angleOf(first[at]!), first[at]!.chambers[room]!.fired, passes(first[at]!, room)]).toEqual([room, 270, false, [true, false]]);
      // 1 区間先なら、点火してから逆転して、そこに来ることがある
      expect(passes(first[at + 1]!, room)).toEqual([true, true]);
      const back = move(engine, restoreState(engine, { ...firedAs(first[at + 1]!, room, true), omega: -60 })!).next;
      expect([room, angleOf(back), back.omega < 0, back.chambers[room]!.fired, passes(back, room)]).toEqual([room, 270, true, false, [true, false]]);
    }
    // 公開済みの、自然着火を計算しないピストンの実験では、変えない（付録 B.29）
    const piston = sampleEngine('idle-1');
    const half = statesOf(piston, 12).at(-1)!;
    expect([half.angle, restoreState(piston, firedAs(half, 0, true)) !== null]).toEqual([180, true]);
  });

  describe('外から来た状態の、燃えている部屋と、サイクルの始まりの勢い（SHR-02、付録 B.30）', () => {
    const FASTEST = 120_000; // 20,000 rpm を、1 秒あたりの角度で
    const angleOf = (room: number, { angle }: State): number => cylinderAngle(angle, engine.chambers[room]!.delay, 1080);
    const passes = (target: Engine, state: State): boolean => restoreState(target, state) !== null;
    /** 2 サイクル目で、部屋 `room` が `angle` にいる記録を、燃えているものに書き換える */
    const burning = (room: number, angle: number, fired: boolean, age: number, duration: number): State =>
      withState(first.slice(72).find((state) => angleOf(room, state) === angle)!, {}, { fired, burn: { age, duration } }, room);

    it.each([0, 1, 2])('部屋 %d: 燃え始めてからの時間で、点火できる角度から、いまの角度まで動けなければ断る（3aS-01）', (room) => {
      // [部屋の角度, 点火済みか, 点火から少なくとも動いた角度]。点火できるのは 480〜560°。270° を通ると、点火済みが偽に戻る
      for (const [angle, fired, degrees] of [
        [465, true, 15], [285, true, 195], [600, true, 40], [1065, true, 505], [30, true, 550], [255, true, 775],
        [525, false, 465], [270, false, 210], [255, false, 225], [285, false, 225], [30, false, 450], [1065, false, 495],
      ] as const) {
        const answers = [1 - 1e-6, 1 + 1e-6].map((part) => passes(engine, burning(room, angle, fired, (degrees / FASTEST) * part, 0.02)));
        expect([angle, fired, answers]).toEqual([angle, fired, [false, true]]);
      }
      // 点火の手前で「燃え始めた直後」。0 でなくても、短ければ断る
      for (const age of [0, 1e-6, 0.003]) expect(passes(engine, burning(room, 525, false, age, 0.006)), `${age}`).toBe(false);
      // 点火できる角度の両端は、燃え始めの瞬間でも通る
      for (const [angle, expected] of [[465, false], [480, true], [555, true], [570, false]] as const) {
        const { omega } = burning(room, angle, true, 0, 1);
        expect([angle, passes(engine, burning(room, angle, true, 0, burnDuration(engine.fuel, omega)))]).toEqual([angle, expected]);
      }
    });

    it('燃える時間は、点火の速さで作れるものだけ。燃え始めの瞬間なら、いまの速さのもの。時刻より長くは燃えていない（3aS-01）', () => {
      const [shortest, longest] = [burnDuration(engine.fuel, FASTEST * (Math.PI / 180)), burnDuration(engine.fuel, 0)];
      expect([shortest, longest].map((each) => Number(each.toPrecision(3)))).toEqual([0.000682, 0.0575]); // 10.3 に書いた値
      expect(burnDuration(engine.fuel, (50 * Math.PI) / 30)).toBeCloseTo(longest, 12); // 50 rpm より遅ければ、50 rpm の値
      for (const [duration, expected] of [[shortest * (1 - 1e-6), false], [shortest, true], [longest, true], [longest * (1 + 1e-6), false]] as const) {
        expect(passes(engine, burning(0, 540, true, 1e-4, duration)), `${duration}`).toBe(expected);
      }
      const own = burnDuration(engine.fuel, burning(0, 525, true, 0, 1).omega);
      expect([1 - 1e-6, 1, 1 + 1e-6].map((part) => passes(engine, burning(0, 525, true, 0, own * part)))).toEqual([false, true, false]);
      const late = burning(0, 540, true, 0.001, 0.006);
      expect([0.001 * (1 - 1e-6), 0.001].map((time) => passes(engine, { ...late, time }))).toEqual([false, true]);
    });

    it('点火した瞬間、燃えたまま逆転して 270° を通ったもの、また正転して 270° を越えたものは、本当に起きるので通る（3aS-01）', () => {
      // 進角 15° なら、点火の角度が 15° の目盛りに乗る
      const early = engineOf(rotary((json) => void (json.start.advance = 15)));
      const onNotch = statesOf(early, 72);
      expect(onNotch.filter(({ chambers }) => chambers.some(({ burn }) => burn?.age === 0))).toHaveLength(3);
      // 早い点火に負けて、燃えたまま、圧縮の始まりより前まで戻る
      const weak = engineOf(rotary((json) => {
        json.crankshaft.inertia = 0.001;
        Object.assign(json.start, { rpm: 1727, throttle: 1, advance: 60 });
      }));
      const states = statesOf(weak, 40);
      const left = states.flatMap((state) => weak.chambers.flatMap((_, room) => (state.chambers[room]!.burn !== null && !state.chambers[room]!.fired ? [{ angle: angleOf(room, state), omega: state.omega }] : [])));
      expect(left.length).toBeGreaterThan(5);
      expect(left.some(({ angle, omega }) => omega < 0 && angle < 270)).toBe(true);
      expect(left.some(({ angle, omega }) => omega > 0 && angle > 270)).toBe(true);
      for (const [target, all] of [[early, onNotch], [weak, states]] as const) expect(all.filter((state) => !passes(target, state))).toEqual([]);
    });

    it('正転でサイクルの始まりにいるなら、勢いの元は、いまの運動エネルギー。逆転で着いたときは、調べない（3aS-02）', () => {
      const answers = (target: Engine, state: State): readonly boolean[] => [1 - 1e-6, 1, 1 + 1e-6, 0.01].map((part) => passes(target, { ...state, cycleEnergy: state.cycleEnergy * part }));
      for (const at of [0, 72, 144]) {
        const state = first[at]!;
        expect([state.angle, state.cycleEnergy === kineticEnergy(engine, 0, state.omega), answers(engine, state)]).toEqual([0, true, [false, true, false, false]]);
      }
      expect(answers(engine, first[73]!)).toEqual([true, true, true, true]);
      const back = move(engine, withState(first[73]!, { omega: -60 })).next;
      expect([back.angle, back.omega < 0, answers(engine, back)]).toEqual([0, true, [true, true, true, true]]);
    });

    it('公開済みのピストンの実験が受け入れるものは、変わらない（SHR-05）', () => {
      const piston = sampleEngine('idle-1');
      const states = statesOf(piston, 48);
      expect(states[23]!.angle).toBe(345);
      for (const [age, duration] of [[0, 0.006], [0, 0.1], [1e-6, 0.006]] as const) expect(passes(piston, withState(states[23]!, {}, { fired: false, burn: { age, duration } }))).toBe(true);
      expect(passes(piston, { ...states[48]!, cycleEnergy: 1 })).toBe(true);
    });
  });

  it('逆向きに通っても、どの部屋のポートも 1 回ずつ。点火はしない', () => {
    const start = withState(initialState(engine), { cycle: 3, omega: -200, controls: { throttle: 1, load: 0, advance: 10, spark: false } });
    const { events, state } = run({ ...engine, inertia: 1e3 }, start, (each) => totalAngle(each, 1080) <= 1080);
    expect([state.cycle, state.angle]).toEqual([1, 0]);
    for (const room of [0, 1, 2]) {
      const own = events.filter(({ cylinder, angle, kind }) => cylinder === room && angle > 1080 && angle <= 2160 && kind !== 'burn-end').map(({ kind }) => kind);
      expect(own.sort()).toEqual(['bottom-dead-center', 'bottom-dead-center', 'exhaust-close', 'exhaust-open', 'intake-close', 'intake-open', 'top-dead-center', 'top-dead-center']);
    }
  });
});

describe('トルクと収支（TST-08、PHY-07、ENG-05）', () => {
  it('合計のトルクは、3 室の圧力と容積の変わり方の足し算と、符号まで合う', () => {
    let negative = 0;
    for (const state of first) {
      const rooms = [0, 1, 2].map((room) => {
        const { delay, shapeAt } = engine.chambers[room]!;
        const { torque: { cylinderGas }, pressure } = inspect(engine, state, room);
        const expected = (pressure - AMBIENT.pressure) * shapeAt((state.angle - delay + 1080) % 1080).volumeSlope;
        expect(Math.abs(cylinderGas - expected)).toBeLessThan(1e-9);
        return expected;
      });
      const { torque } = inspect(engine, state);
      expect(Math.abs(torque.gas - rooms.reduce((sum, value) => sum + value, 0))).toBeLessThan(1e-9);
      expect([torque.gas, torque.reciprocating]).toEqual([gasTorque(engine, state) + 0, 0]);
      if (rooms.some((value) => value < 0)) negative += 1;
    }
    expect(negative).toBeGreaterThan(20);
  });

  it('3 室の収支を足すと、出力軸の収支に合う。逆転しても', () => {
    for (const target of [engine, light()]) {
      let state = initialState(target);
      for (let i = 0; i < 144; i += 1) {
        const result = advanceWith(target, state);
        if (result.type !== 'moved') break;
        const { next, balance } = result;
        if (!isBalanced(balance)) throw new Error(`${state.angle}° から: ${JSON.stringify(balance)}`);
        expect(balance.chambers).toHaveLength(3);
        expect(balance.chambers.reduce((sum, { gasWork }) => sum + gasWork, 0)).toBeCloseTo(balance.gasWork, 12);
        const gained = kineticEnergy(target, next.angle, next.omega) - kineticEnergy(target, state.angle, state.omega);
        expect(balance.gasWork - balance.resistanceWork).toBeCloseTo(gained, 6);
        state = next;
      }
    }
  });

  it('途中の値の結果は、1 区間の計算と同じ。最高圧力は、部屋ごとに、間引く前の点から取る（AD-20）', () => {
    for (const from of first.slice(30, 75)) {
      const traced = trace(engine, from)!;
      const { next, events, balance } = move(engine, from);
      expect({ next: traced.next, events: traced.events, balance: traced.balance }).toEqual({ next, events, balance });
      const all = [from];
      advanceWith(engine, from, undefined, ({ state }) => all.push(state));
      expect(traced.highestPressures).toEqual([0, 1, 2].map((room) => Math.max(...all.map((state) => inspect(engine, state, room).pressure))));
      expect(traced.points.length).toBeGreaterThan(14); // 約 1° ごと
      expect([traced.narrowest, traced.strongestShake]).toEqual([null, 0]);
      expect(inspect(engine, next)).toMatchObject({ valves: null, autoignition: null, hydrogen: null });
    }
  });
});

describe('台を揺らす力（PHY-19、TST-08、AD-58）', () => {
  const withWeight = (counterweight: number, change: (json: Json) => void = () => {}): Engine =>
    light((json) => {
      json.balancer.counterweight = counterweight;
      change(json);
    });
  const [mass, eccentricity] = [0.84, 0.0086];
  /** 重心の位置を、時間で 2 回微分した力。位置は出力軸の角度だけで決まるので、角度で数値微分する */
  function numericShake(state: State, acceleration: number, counterweight: number): readonly [up: number, side: number] {
    const h = 1e-3;
    const placeAt = (angle: number) => [Math.cos(angle), Math.sin(angle)].map((each) => mass * eccentricity * (1 - counterweight) * each) as [number, number];
    const toward = ((state.angle - 90) * Math.PI) / 180;
    const [before, now, after] = [toward - h, toward, toward + h].map(placeAt) as [[number, number], [number, number], [number, number]];
    return [0, 1].map((axis) => -(((after[axis]! - 2 * now[axis]! + before[axis]!) / h ** 2) * state.omega ** 2 + ((after[axis]! - before[axis]!) / (2 * h)) * acceleration)) as [number, number];
  }

  it.each([0, 0.4, 1])('おもり %d: 重心の位置を数値微分した力と合い、大きさは m·e·√(ω⁴ + α²)。逆転しても', (counterweight) => {
    const target = withWeight(counterweight);
    let state = initialState(target);
    let [turned, sped] = [0, 0];
    for (;;) {
      const { net } = inspect(target, state).torque;
      const acceleration = net / target.inertia;
      const { vertical, horizontal, couple } = shake(target, state);
      const [up, side] = numericShake(state, acceleration, counterweight);
      const unit = mass * eccentricity * (state.omega ** 2 + Math.abs(acceleration));
      expect(Math.abs(vertical - up), `${state.angle}° の上下`).toBeLessThan(1e-5 * unit + 1e-12);
      expect(Math.abs(horizontal - side), `${state.angle}° の横`).toBeLessThan(1e-5 * unit + 1e-12);
      expect(Math.hypot(vertical, horizontal)).toBeCloseTo(mass * eccentricity * (1 - counterweight) * Math.hypot(state.omega ** 2, acceleration), 9);
      expect(couple).toEqual({ vertical: 0, horizontal: 0 });
      if (counterweight === 1) expect([vertical, horizontal].every((force) => Object.is(force, 0))).toBe(true);
      if (state.omega < 0) turned += 1;
      if (Math.abs(acceleration) > 100) sped += 1;
      const result = advanceWith(target, state);
      if (result.type !== 'moved') break;
      state = result.next;
    }
    expect(Math.min(turned, sped)).toBeGreaterThan(3);
  });

  it('止まっていれば 0。逆転の瞬間は、速さが 0 でも揺れる', () => {
    const target = withWeight(0);
    const turning = untilZero(target);
    expect(inspect(target, turning).stopped).toBe(false);
    const { vertical, horizontal } = shake(target, turning);
    expect(Math.hypot(vertical, horizontal)).toBeGreaterThan(1);
    expect(shake(target, withState(initialState(target), { angle: 270, omega: 0, controls: { throttle: 0, load: 1000, advance: 10, spark: false } }))).toEqual({ vertical: 0, horizontal: 0, couple: { vertical: 0, horizontal: 0 } });
  });

  it('一定の速さなら、一次は m·e·ω² で、おもりのぶんだけ減る。二次と偶力は 0（付録 H.4）', () => {
    const unit = mass * eccentricity * ((3000 * Math.PI) / 30) ** 2;
    expect(Math.round(unit)).toBe(713);
    for (const counterweight of [0, 0.5, 1]) {
      const { plain, balanced } = shakeOrders(withWeight(counterweight), 3000);
      // 「おもり無し」は、ロータリーのおもりも 0 にしたとき
      for (const [orders, left] of [[plain, 1], [balanced, 1 - counterweight]] as const) {
        for (const way of ['vertical', 'horizontal'] as const) {
          expect(orders.first[way] / unit, `${counterweight}・${way}`).toBeCloseTo(left, 10);
          expect(orders.second[way] / unit).toBeCloseTo(0, 10);
          expect([orders.first.couple[way], orders.second.couple[way]]).toEqual([0, 0]);
        }
      }
    }
  });

  it('おもりを変えても、回転の結果はビットまで同じ（AD-21）', () => {
    const results = [0, 1].map((counterweight) => JSON.stringify(run(withWeight(counterweight), initialState(withWeight(counterweight)), ({ omega }) => omega === 0).state));
    expect(results[0]).toBe(results[1]);
  });
});

describe('操作（STP-07、PHY-18）', () => {
  it('ローターの質量は、慣性としてほんの少し効く。はずみ車に足した値と同じ', () => {
    const heavy = engineOf(rotary((json) => (json.rotor.mass = 5)));
    const added = 5 * (0.0086 ** 2 + 0.0602 ** 2 / 36);
    const same: Engine = { ...engine, inertia: 0.05 + added };
    const after = (target: Engine) => run(target, initialState(target), ({ cycle }) => cycle === 1).state;
    expect(rpmOf(after(heavy))).toBe(rpmOf(after(same)));
    expect(rpmOf(after(heavy))).not.toBe(rpmOf(first[72]!));
  });

  it('進角を変えると、その角度で点火する。点火しなければ、燃えない', () => {
    for (const advance of [0, 25, -10]) {
      const target = engineOf(rotary((json) => (json.start.advance = advance)));
      const { events } = run(target, initialState(target), ({ cycle }) => cycle === 1);
      expect(events.filter(({ kind, cylinder }) => kind === 'spark' && cylinder === 0).map(({ angle }) => angle)).toEqual([540 - advance]);
    }
    const silent = engineOf(rotary((json) => (json.start.spark = false)));
    expect(run(silent, initialState(silent), ({ cycle }) => cycle === 1).events.some(({ kind }) => kind === 'spark' || kind === 'burn-end')).toBe(false);
  });
});
