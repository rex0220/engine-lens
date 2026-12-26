import { describe, expect, it } from 'vitest';
import { createSession, type Engine, initialState, inspect, type Opening, restoreState, type State, withControls } from '../src/engine';
import { advance, MAX_OMEGA } from '../src/engine/section';
import { kineticEnergy } from '../src/engine/state';
import { changed, engineOf, isDeepFrozen, type Json, move, picker, randomDefinition, randomNumbers, sample, SAMPLE_IDS, untilZero, withState } from './helpers';

const idle = engineOf(sample('idle-1'));
const light = engineOf(sample('light-flywheel-1'));
const start = initialState(idle);
/** 履歴を、渡された状態から始める。 */
const open = (engine: Engine, state: State, before?: State) => createSession(engine, { opening: { state, before } });
/** `before` を使えたか */
const links = (engine: Engine, before: State, state: State): boolean => !open(engine, state, before).droppedBefore;
/** 文字にして読み戻したもの。凍結していない、別の値になる */
const copied = (state: State): State => JSON.parse(JSON.stringify(state)) as State;

/** 履歴の記録を 1 件ずつ、外へ出して読み戻し、同じ記録になるかを見る。 */
function checkRoundTrip(engine: Engine, states: readonly State[]): number {
  let count = 0;
  for (const [index, state] of states.entries()) {
    const restored = restoreState(engine, copied(state));
    if (restored === null) throw new Error(`断られた: ${JSON.stringify([engine.definition, state])}`);
    if (JSON.stringify(restored) !== JSON.stringify(state)) throw new Error(`違う: ${JSON.stringify([restored, state])}`);
    const before = states[index - 1];
    if (before !== undefined && !links(engine, before, restored)) throw new Error(`つながらない: ${JSON.stringify([engine.definition, before, state])}`);
    count += 1;
  }
  return count;
}

describe('渡された状態の検査（SHR-02、設計書 5.3）', () => {
  it.each(SAMPLE_IDS)('%s で作られる状態は、すべて通り、ビットまで同じで、前の記録とつながる', (id) => {
    const session = createSession(engineOf(sample(id)));
    const states = [session.current.state];
    for (let i = 0; i < 400 && session.step() === null; i += 1) {
      states.push(session.current.state);
      if (i % 90 === 50 && session.control({ load: i % 4, throttle: 0.2 + i / 1000 })) states.push(session.current.state);
    }
    expect(checkRoundTrip(session.engine, states)).toBeGreaterThan(20);
  });

  it.each([1, 2])('種 %d: でたらめな定義と操作で作られる状態も、すべて通ってつながる', (seed) => {
    const random = randomNumbers(100 + seed);
    const pick = picker(random);
    let count = 0;
    for (let i = 0; i < 40; i += 1) {
      const session = createSession(engineOf(randomDefinition(random)));
      const states = [session.current.state];
      for (let k = 0; k < 60 && session.step() === null; k += 1) {
        states.push(session.current.state);
        if (random() < 0.05 && session.control({ throttle: pick(0, 1), advance: pick(-20, 60), load: random() < 0.5 ? 0 : pick(0.1, 1000) })) {
          states.push(session.current.state);
        }
      }
      count += checkRoundTrip(session.engine, states);
    }
    expect(count).toBeGreaterThan(1000);
  });

  it('返す状態は中まで凍結した新しい値で、-0 は 0 になる。渡した値は変えない', () => {
    const value = copied(withState(start, { omega: -0, angle: -0 }, { burn: { age: 0, duration: 0.01 } }));
    const restored = restoreState(idle, { ...value, omega: -0, extra: 1 } as State);
    expect(isDeepFrozen(restored)).toBe(true);
    expect(Object.is(restored?.omega, 0)).toBe(true);
    expect(restored).not.toHaveProperty('extra');
    expect(Object.isFrozen(value.chambers[0])).toBe(false);
  });

  const [content] = start.chambers;
  /** 圧力を保って、温度だけを変えた中身 */
  const heated = (times: number) => ({ mass: content.mass / times, fuel: 0 });
  const fastest = kineticEnergy(idle, 0, MAX_OMEGA);
  it.each<[string, Json, Json?]>([
    ['サイクルが整数でない', { cycle: 1.5 }],
    ['サイクルが大きすぎる（1A-01）', { cycle: 2 ** 53 }],
    ['サイクルが小さすぎる', { cycle: -1e9 - 1 }],
    ['時刻が負', { time: -1e-9 }],
    ['時刻が大きすぎる（1A-01）', { time: 1e15 }],
    ['角度が 720', { angle: 720 }],
    ['角度が負', { angle: -15 }],
    ['速すぎる', { omega: MAX_OMEGA * 1.001 }],
    ['逆向きに速すぎる', { omega: -MAX_OMEGA * 1.001 }],
    ['目盛りの外で回っている（1A-03）', { angle: 180 - 5e-7 }],
    ['cycleEnergy が 0', { cycleEnergy: 0 }],
    ['cycleEnergy が小さすぎる（1A-02）', { cycleEnergy: 5e-324 }],
    ['cycleEnergy が小さすぎる。速さは 0（1R-01）', { cycleEnergy: 5e-324, omega: 0 }],
    ['cycleEnergy が大きすぎる（1R-08）', { cycleEnergy: 1e21 }],
    ['質量が 0', {}, { mass: 0, fuel: 0 }],
    ['質量が大きすぎて、絶対零度に近い（1A-02）', {}, { mass: 1e308 }],
    ['エネルギーが負', {}, { energy: -1 }],
    ['質量もエネルギーも負', {}, { mass: -content.mass, energy: -content.energy, fuel: -content.mass }],
    ['質量が負', {}, { mass: -content.mass }],
    ['エネルギーが 0', {}, { energy: 0 }],
    ['圧力が高すぎる', {}, { mass: content.mass * 2e4, energy: content.energy * 2e4 }],
    ['圧力が低すぎる', {}, { mass: content.mass * 1e-6, energy: content.energy * 1e-6 }],
    ['熱すぎる', {}, heated(26)],
    ['冷たすぎる', {}, heated(1 / 17)],
    ['燃料が負', {}, { fuel: -1e-12 }],
    ['燃料が、吸気の割合よりわずかに多い（1E-01）', {}, { fuel: content.mass * idle.fuel.share * (1 + 1e-6) }],
    ['中身が、すべて燃料（1E-01）', {}, { fuel: content.mass }],
    ['燃える時間が短すぎる', {}, { burn: { age: 0, duration: 9e-5 } }],
    ['燃える時間が長すぎる', {}, { burn: { age: 0, duration: 0.11 } }],
    ['燃え終わっている', {}, { burn: { age: 0.01, duration: 0.01 } }],
    ['燃焼の経過が負', {}, { burn: { age: -1e-9, duration: 0.01 } }],
    ['点火を済ませたかが、真偽でない', {}, { fired: 0 }],
    ['絞りが範囲の外', { controls: { ...start.controls, throttle: 1.1 } }],
    ['負荷が範囲の外', { controls: { ...start.controls, load: -1 } }],
    ['進角が範囲の外', { controls: { ...start.controls, advance: 61 } }],
    ['点火の入り切りが、真偽でない', { controls: { ...start.controls, spark: 1 } }],
  ])('断る: %s', (_, changes, chamber = {}) => {
    expect(restoreState(idle, start)).toEqual(start);
    expect(restoreState(idle, withState(start, changes, chamber))).toBeNull();
  });

  it('数でないもの・有限でないものは、どこにあっても断る', () => {
    const paths = ['cycle', 'angle', 'omega', 'time', 'cycleEnergy', 'mass', 'energy', 'fuel', 'age', 'duration', 'throttle', 'load', 'advance'];
    for (const key of paths) {
      for (const wrong of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, '1', null, undefined]) {
        const value: Json = copied(withState(start, {}, { burn: { age: 0, duration: 0.01 } }));
        const owner = [value, value.chambers[0], value.chambers[0].burn, value.controls].find((each) => key in each);
        owner[key] = wrong;
        expect(restoreState(idle, value), `${key} = ${String(wrong)}`).toBeNull();
      }
    }
  });

  it('境目の値は通る', () => {
    for (const changes of [{ cycle: 1e9 }, { cycle: -1e9 }, { time: 1e6 }, { cycleEnergy: 1e-12 }, { cycleEnergy: fastest }, { omega: MAX_OMEGA }, { omega: -MAX_OMEGA }, { angle: 705 }]) {
      expect(restoreState(idle, withState(start, changes)), JSON.stringify(changes)).not.toBeNull();
    }
    expect(restoreState(idle, withState(start, { angle: 123.456, omega: 0 }))).not.toBeNull();
  });

  it('圧力と温度がちょうど端の状態は、三角関数の最後の桁が違う CPU でも開ける（2aC-04）', () => {
    const { heatAtVolume } = idle.gas;
    const at = (mass: number, energy: number): State => withState(start, { angle: 45, omega: 100 }, { mass, energy, fuel: 0 });
    /** 圧力か温度が、ちょうど `goal` になるエネルギー */
    const energyFor = (mass: number, key: 'pressure' | 'temperature', goal: number): number => goal / inspect(idle, at(mass, 1))[key];
    const edges = [
      [1.6e-10, energyFor(1.6e-10, 'pressure', 1), 'pressure', 1],
      [1, energyFor(1, 'pressure', 1e9), 'pressure', 1e9],
      [1e-4, 1e-4 * heatAtVolume * 50, 'temperature', 50],
      [1e-4, 1e-4 * heatAtVolume * 20_000, 'temperature', 20_000],
    ] as const;
    const real = { cos: Math.cos, sin: Math.sin };
    /** 答えの最後の桁を `steps` だけずらす。0 は、どの CPU でもちょうど 0 */
    const shifted = (of: (angle: number) => number, steps: number) => (angle: number): number => {
      if (of(angle) === 0) return 0;
      const view = new DataView(new ArrayBuffer(8));
      view.setFloat64(0, of(angle));
      view.setBigInt64(0, view.getBigInt64(0) + BigInt(steps));
      return view.getFloat64(0);
    };
    for (const [mass, energy, key, goal] of edges) {
      expect(inspect(idle, at(mass, energy))[key] / goal).toBeCloseTo(1, 12);
      for (const [cos, sin] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        Object.assign(Math, { cos: shifted(real.cos, cos), sin: shifted(real.sin, sin) });
        try {
          expect(restoreState(idle, at(mass, energy)), `${key} ${goal}、cos ${cos}、sin ${sin}`).not.toBeNull();
        } finally {
          Object.assign(Math, real);
        }
      }
      // 広げるのは、割合で 1e-9 だけ
      const out = goal === 1 || goal === 50 ? -1 : 1;
      expect([1e-10, 1e-6].map((share) => restoreState(idle, at(mass, energy * (1 + out * share))) !== null), `${key} ${goal}`).toEqual([true, false]);
    }
  });

  it('燃料が上限いっぱいでも、燃え終わるまで、すべて通る（1E-01）', () => {
    const { heatAtVolume } = idle.gas;
    const mass = 1e-3;
    let state = restoreState(idle, withState(start, { angle: 360, omega: 100 }, { mass, energy: mass * heatAtVolume * 900, fuel: mass * idle.fuel.share, fired: true, burn: { age: 0, duration: 1e-4 } }));
    expect(state).not.toBeNull();
    let hottest = 0;
    for (let i = 0; i < 24; i += 1) {
      state = restoreState(idle, move(idle, state!).next);
      expect(state, `${i}`).not.toBeNull();
      hottest = Math.max(hottest, inspect(idle, state!).temperature);
    }
    expect(state!.chambers[0].burn).toBeNull();
    expect(hottest).toBeGreaterThan(3000); // 燃えている
  });

  it('温度の範囲の端から始まる、手で書いた状態は、進めると範囲を出ることがある。計算は壊れない（1E-01）', () => {
    const mass = 1e-3;
    const hot = restoreState(idle, withState(start, { angle: 315, omega: 100 }, { mass, energy: mass * idle.gas.heatAtVolume * 19_990, fuel: 0 }))!;
    const { next } = move(idle, hot);
    expect(inspect(idle, next).temperature).toBeGreaterThan(20_000);
    expect(restoreState(idle, next)).toBeNull();
    expect(Number.isFinite(inspect(idle, move(idle, next).next).pressure)).toBe(true);
  });

  it('サイクルと時刻が上限の状態からも進めるが、進んだ先は、もう通らない（1C-07）', () => {
    for (const changes of [{ time: 1e6 }, { cycle: 1e9, angle: 705 }]) {
      const { next } = move(idle, restoreState(idle, withState(start, changes))!);
      expect([next.time > 1e6, next.cycle > 1e9].filter(Boolean), JSON.stringify(changes)).toHaveLength(1);
      expect(restoreState(idle, next)).toBeNull();
      expect(restoreState(idle, withState(next, { time: 0, cycle: 0 }))).not.toBeNull();
    }
  });
});

describe('検査を通る状態からは、壊れずに計算を続けられる（ENG-07、1R-01）', () => {
  it.each([1, 2, 3])('種 %d: でたらめな状態から 12 区間進めても、画面に出す値が有限で、時刻が戻らない', (seed) => {
    const random = randomNumbers(500 + seed);
    const pick = picker(random);
    let tried = 0;
    let sections = 0;
    for (let i = 0; i < 40; i += 1) {
      const engine = engineOf(randomDefinition(random));
      for (let k = 0; k < 4; k += 1) {
        const isStill = random() < 0.4;
        const valve = engine.valveStops[Math.floor(random() * 4)]?.angle ?? 0;
        const angle = isStill && random() < 0.6 ? (random() < 0.3 ? valve : random() * 719.99) : 15 * Math.floor(random() * 48);
        const { volume } = engine.chambers[0].shapeAt(angle);
        const temperature = pick(50, 20_000);
        const mass = (pick(1, 1e9) * volume) / (engine.gas.constant * temperature);
        const duration = pick(1e-4, 0.1);
        const state = restoreState(engine, {
          cycle: Math.round(pick(-1e9, 1e9)),
          angle,
          omega: isStill ? 0 : (random() < 0.5 ? -1 : 1) * pick(1e-12, MAX_OMEGA),
          time: pick(1e-9, 1e6),
          cycleEnergy: pick(1e-12, kineticEnergy(engine, 0, MAX_OMEGA)),
          chambers: [{ mass, energy: mass * engine.gas.heatAtVolume * temperature, fuel: mass * engine.fuel.share * [0, 1, random()][Math.floor(random() * 3)]!, fired: random() < 0.5, burn: random() < 0.5 ? null : { age: duration * random() * 0.999, duration } }],
          controls: { throttle: pick(0, 1), load: random() < 0.4 ? 0 : pick(0.1, 1000), advance: pick(-20, 60), spark: random() < 0.9 },
        });
        if (state === null) continue; // 圧力と温度が、丸めで境目を外れたもの
        tried += 1;
        let now = state;
        for (let n = 0; n < 12; n += 1) {
          const result = advance(engine, now);
          if (result.type !== 'moved') break;
          const { next, balance } = result;
          const { pressure, temperature: hot, volume: space, rpm, torque, kineticEnergy: motion } = inspect(engine, next);
          const shown = [pressure, hot, space, rpm, ...Object.values(torque), (motion / next.cycleEnergy) * 100, balance.gasWork, balance.resistanceWork, next.time];
          if (!shown.every(Number.isFinite) || next.time < now.time) throw new Error(JSON.stringify([engine.definition, now, next]));
          sections += 1;
          now = next;
        }
      }
    }
    expect(tried).toBeGreaterThan(100);
    expect(sections).toBeGreaterThan(500);
  });
});

describe('渡された状態から始める履歴（STP-10、SHR-04）', () => {
  /** 軽いはずみ車の、逆転する区間 */
  const turned = untilZero(light);
  let turning = initialState(light);
  while (move(light, turning).next.omega !== 0) turning = move(light, turning).next;

  it('直前の記録があれば、1 件戻れて、できごとも分かる。Reset は、定義の初めの状態に戻す', () => {
    const session = open(light, turned, turning);
    expect(session.current).toEqual({ position: 1, cause: { type: 'section' }, state: turned, events: move(light, turning).events });
    expect(session.current.state).toBe(turned); // 計算し直した値ではなく、渡された値
    expect(session.current.events.at(-1)?.kind).toBe('reversed');
    expect([session.oldest, session.latest, session.droppedBefore]).toEqual([0, 1, false]);
    expect(session.stepBack()).toBe(true);
    expect(session.current).toEqual({ position: 0, cause: { type: 'opened' }, state: turning, events: [] });
    expect(session.stepBack()).toBe(false);
    session.step();
    expect(session.current.state).toBe(turned); // 記録をたどる
    expect(session.step()).toBeNull();
    expect(session.current).toMatchObject({ position: 2, state: move(light, turned).next });
    expect([0, 1, 2].map((position) => session.record(position)).every(isDeepFrozen)).toBe(true);
    session.reset();
    expect(session.current).toEqual({ position: 0, cause: { type: 'initial' }, state: initialState(light), events: [] });
    expect(session.latest).toBe(0);
  });

  it('操作だけが違えば、操作の記録になる', () => {
    const changedState = withControls(turned, { load: 3, spark: false });
    const session = open(light, changedState, turned);
    expect(session.current).toMatchObject({ cause: { type: 'control', changes: { load: 3, spark: false } }, events: [] });
    session.stepBack();
    expect(session.current.state).toBe(turned);
    // 操作を変えて戻した記録は、初めの状態と同じ値で、直前の記録を持つ
    const loaded = withControls(start, { load: 3 });
    const back = withControls(loaded, { load: 0 });
    expect(back).toEqual(start);
    expect(open(idle, back, loaded).current).toMatchObject({ position: 1, cause: { type: 'control', changes: { load: 0 } } });
  });

  it('「始まり」が定義の初めの状態と同じ値なら、initial とする', () => {
    expect(open(idle, copied(start)).current.cause).toEqual({ type: 'initial' });
    expect(open(idle, withControls(start, { load: 1 })).current.cause).toEqual({ type: 'opened' });
    const session = open(idle, move(idle, start).next, start);
    expect(session.record(0).cause).toEqual({ type: 'initial' });
  });

  it('直前の記録が無い・つながらない・上限が 1 のときは、いまの状態だけで始める（1A-12・1R-09）', () => {
    expect(open(light, turned)).toMatchObject({ droppedBefore: false, latest: 0 });
    const lost = open(light, turned, start);
    expect([lost.droppedBefore, lost.latest, lost.current.cause, lost.current.events]).toEqual([true, 0, { type: 'opened' }, []]);
    const opening: Opening = { state: turned, before: turning };
    const single = createSession(light, { limit: 1, opening });
    expect([single.droppedBefore, single.oldest, single.latest]).toEqual([true, 0, 0]);
    expect(single.current.state).toBe(turned);
    expect(createSession(light, { limit: 2, opening })).toMatchObject({ droppedBefore: false, latest: 1 });
    // 同じ状態どうし、逆の順、2 区間離れたもの
    expect(links(light, turned, turned)).toBe(false);
    expect(links(light, turned, turning)).toBe(false);
    expect(links(light, turning, move(light, turned).next)).toBe(false);
    const stopped = withState(start, { omega: 0 });
    expect(links(idle, stopped, withState(stopped, { time: 1 }))).toBe(false); // 進まない
  });
});

describe('直前の記録とのつながり（AD-22）', () => {
  /** 燃えている途中の区間。連続な値が、どれも 0 でない */
  const kick = engineOf(sample('kick-start-1'));
  let before = initialState(kick);
  while (before.chambers[0].burn === null) before = move(kick, before).next;
  const { next } = move(kick, before);
  const [gas] = next.chambers;
  const { burn } = gas;
  if (burn === null || next.omega === 0) throw new Error('燃えている途中の区間ではない');
  const continuous: Record<string, (times: number) => State> = {
    omega: (times) => withState(next, { omega: next.omega * times }),
    time: (times) => withState(next, { time: before.time + (next.time - before.time) * times }),
    cycleEnergy: (times) => withState(next, { cycleEnergy: next.cycleEnergy * times }),
    mass: (times) => withState(next, {}, { mass: gas.mass * times }),
    energy: (times) => withState(next, {}, { energy: gas.energy * times }),
    fuel: (times) => withState(next, {}, { fuel: gas.fuel + gas.mass * (times - 1) }),
    age: (times) => withState(next, {}, { burn: { ...burn, age: burn.age + burn.duration * (times - 1) } }),
    duration: (times) => withState(next, {}, { burn: { ...burn, duration: burn.duration * times } }),
  };

  it.each(Object.keys(continuous))('%s は、別の機械の小さな差を許し、大きな差は許さない（1A-04）', (key) => {
    const at = continuous[key] as (times: number) => State;
    for (const times of [1 + 3e-15, 1 - 3e-15, 1 + 5e-7, 1 - 5e-7]) expect(links(kick, before, at(times)), String(times)).toBe(true);
    for (const times of [1 + 3e-6, 1 - 3e-6]) expect(links(kick, before, at(times)), String(times)).toBe(false);
  });

  it('連続でない値は、少しの違いも許さない', () => {
    expect(links(kick, before, next)).toBe(true);
    for (const other of [
      withState(next, { cycle: 1 }),
      withState(next, { angle: next.angle + 15 }),
      withState(next, { controls: { ...next.controls, load: 1e-9 } }),
      withState(next, {}, { fired: !gas.fired }),
      withState(next, {}, { burn: null }),
      withState(next, { omega: 0 }),
    ]) {
      expect(links(kick, before, other)).toBe(false);
    }
  });

  it('回る向きは、許す差に収まる速さでも、違えば使わない（1C-01）', () => {
    // 15° にやっと届く負荷を探す。着いたときの速さは、許す差（100 rad/s の 1e-6 倍）より小さい
    const loaded = (load: number) => withState(start, { angle: 0, omega: 100, cycleEnergy: 250, controls: { ...start.controls, load } });
    const isOver = (load: number): boolean => move(idle, loaded(load)).next.omega > 0;
    let [over, short] = [900, 1000];
    for (let i = 0; i < 80; i += 1) {
      const middle = (over + short) / 2;
      if (isOver(middle)) over = middle;
      else short = middle;
    }
    const from = loaded(over);
    const arrived = move(idle, from).next;
    const turned = withState(arrived, { omega: -1e-7 });
    expect(arrived.angle).toBe(15);
    expect(arrived.omega).toBeGreaterThan(0);
    expect(arrived.omega - turned.omega).toBeLessThan(1e-4);
    expect([links(idle, from, arrived), restoreState(idle, turned) !== null, links(idle, from, turned)]).toEqual([true, true, false]);
  });

  it('速さが 0 かどうかと、止まっているかどうかは、わずかな差でも、違えば使わない', () => {
    // 弁の閉じた、圧力の低いガスを引き伸ばしながら、逆向きに 225° へやっと届く速さを探す。
    // 着いたときの速さは、許す差より小さい。ガスの力が残っているので、速さが 0 でも止まらない
    const kicked = initialState(engineOf(sample('kick-start-1')));
    const [full] = kicked.chambers;
    const thin = (omega: number) => withState(kicked, { angle: 240, omega: -omega }, { energy: full.energy / 2, mass: full.mass / 2, fuel: 0 });
    const reach = (omega: number) => move(idle, thin(omega)).next;
    const isOver = (omega: number): boolean => reach(omega).angle === 225 && reach(omega).omega < 0;
    let [low, high] = [1e-6, 40];
    for (let i = 0; i < 80; i += 1) {
      const middle = (low + high) / 2;
      if (isOver(middle)) high = middle;
      else low = middle;
    }
    // その近くの数を順に試し、着いたときの速さがいちばん小さいものを使う
    const tries = Array.from({ length: 60 }, (_, i) => high * (1 + i * 2 ** -52)).filter(isOver);
    const slowest = tries.reduce((best, omega) => (reach(omega).omega > reach(best).omega ? omega : best));
    const arrived = reach(slowest);
    const halted = withState(arrived, { omega: 0 });
    expect(Math.abs(arrived.omega)).toBeLessThan(1e-4);
    expect(inspect(idle, halted).stopped).toBe(false);
    expect(links(idle, thin(slowest), arrived)).toBe(true);
    expect(links(idle, thin(slowest), halted)).toBe(false);

    // 逆転するか止まるかの、境目の負荷を探す
    const zero = (load: number) => {
      const loaded = withControls(initialState(light), { load });
      let at = loaded;
      while (move(light, at).next.omega !== 0) at = move(light, at).next;
      return { before: at, state: move(light, at).next };
    };
    let [turns, stops] = [0, 900];
    for (let i = 0; i < 80; i += 1) {
      const middle = (turns + stops) / 2;
      if (inspect(light, zero(middle).state).stopped) stops = middle;
      else turns = middle;
    }
    const edge = zero(stops);
    const { energy } = edge.state.chambers[0];
    const others = [1 + 5e-7, 1 - 5e-7].map((times) => withState(edge.state, {}, { energy: energy * times }));
    const kept = others.filter((other) => links(light, edge.before, other));
    expect(links(light, edge.before, edge.state)).toBe(true);
    expect(others.map((other) => inspect(light, other).stopped).sort()).toEqual([false, true]); // 片方だけ、止まり方が違う
    expect(kept.map((other) => inspect(light, other).stopped)).toEqual([true]);
  });

  it('長く動かした後でも、時刻の戻る記録は使わない（1R-02）。時刻の増えない短い区間は使う（1R-03）', () => {
    const from = withState(start, { time: 900_000 });
    const after = move(idle, from).next;
    expect(links(idle, from, after)).toBe(true);
    expect(links(idle, from, withState(after, { time: 899_999.9 }))).toBe(false);
    expect(links(idle, from, withState(after, { time: after.time + 1e-8 }))).toBe(true); // 刻みごとに足すときの丸めのぶん
    expect(links(idle, from, withState(after, { time: 900_000 }))).toBe(false); // 2.5 ミリ秒の区間で、増えていない
    const crawling = withState(from, { omega: 1e-10 });
    const still = move(idle, crawling).next;
    expect(still.time).toBe(crawling.time);
    expect(links(idle, crawling, still)).toBe(true);
    expect(links(idle, crawling, withState(still, { time: 899_999.999999 }))).toBe(false);
  });

  it('目盛りに着いた区間の角度は、ちょうど同じでなければ使わない（1A-03・1R-04）', () => {
    let from = start;
    while (move(idle, from).next.angle !== 180) from = move(idle, from).next;
    const bottom = move(idle, from).next;
    expect(links(idle, from, bottom)).toBe(true);
    for (const angle of [180 - 5e-7, 180 + 5e-7, 180 - 1e-13]) expect(links(idle, from, withState(bottom, { angle })), String(angle)).toBe(false);
  });

  it('途中で速さが 0 になった角度は、1e-6° まで許す。間に停留点があれば使わない（1R-04）', () => {
    const turned = untilZero(light);
    let from = initialState(light);
    while (move(light, from).next.omega !== 0) from = move(light, from).next;
    expect(links(light, from, withState(turned, { angle: turned.angle + 5e-7 }))).toBe(true);
    expect(links(light, from, withState(turned, { angle: turned.angle + 2e-6 }))).toBe(false);

    // 目盛りのすぐ先で逆転する区間。315° ちょうど・手前は、別のできごとになる
    const slow = withState(from, { angle: 315, omega: 1e-4 });
    const just = move(light, slow).next;
    expect(just.angle).toBeGreaterThan(315);
    expect(just.angle).toBeLessThan(315 + 1e-9);
    expect(links(light, slow, just)).toBe(true);
    expect(links(light, slow, withState(just, { angle: 315 }))).toBe(false);
    expect(links(light, slow, withState(just, { angle: 315 - 1e-9 }))).toBe(false);

    // 逆転した角度のすぐ先・ちょうど・すぐ手前に、弁や点火の角度がある場合
    const near = Math.round(turned.angle * 1e6) / 1e6;
    const gap = near - turned.angle;
    expect(gap).not.toBe(0);
    const sparkNear = engineOf(changed('light-flywheel-1', (json) => (json.start.advance = 360 - near)));
    const there = (engine: Engine) => {
      let at = initialState(engine);
      while (move(engine, at).next.omega !== 0) at = move(engine, at).next;
      return { from: at, turned: move(engine, at).next };
    };
    const spark = there(sparkNear);
    const beyond = withState(spark.turned, { angle: spark.turned.angle + 2 * gap });
    expect(links(sparkNear, spark.from, spark.turned)).toBe(true);
    expect(links(light, from, withState(turned, { angle: turned.angle + 2 * gap }))).toBe(true); // 間に何も無ければ使う
    expect(links(sparkNear, spark.from, beyond)).toBe(false);
    expect(links(sparkNear, spark.from, withState(spark.turned, { angle: near }))).toBe(false);
  });
});
