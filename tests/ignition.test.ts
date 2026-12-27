import { describe, expect, it } from 'vitest';
import { type ChamberState, type Engine, initialState, inspect, type State, trace, type Trace } from '../src/engine';
import { temperatureOf } from '../src/engine/gas';
import { dieselDelay, endGasTemperature, gasolineDelay, referenceOf } from '../src/engine/ignition';
import { advance, type EngineEvent } from '../src/engine/section';
import { coldDiesel, diesel, engineOf, isBalanced, type Json, knocking, move, run, sample, withState } from './helpers';

const ATMOSPHERE = 101325;
const near = (value: number, expected: number, share: number, message = ''): void => expect(Math.abs(value / expected - 1), message).toBeLessThanOrEqual(share);
/** 始めから `cycles` サイクルの、各区間の途中の値。 */
function traces(engine: Engine, cycles: number, from: State = initialState(engine)): { from: State; traced: Trace }[] {
  const found: { from: State; traced: Trace }[] = [];
  for (let state = from; state.cycle < from.cycle + cycles; ) {
    const traced = trace(engine, state);
    if (traced === null) break;
    found.push({ from: state, traced });
    state = traced.next;
  }
  return found;
}
const progressOf = ({ chambers: [{ autoignition }] }: State): number => autoignition?.progress ?? Number.NaN;
const named = (events: readonly EngineEvent[], kind: EngineEvent['kind']) => events.filter((event) => event.kind === kind);

describe('着火の遅れの式（PHY-11、AD-31）', () => {
  const pressures = [0.5e5, ATMOSPHERE, 1e6, 3e6, 9e6];
  const temperatures = [400, 650, 800, 1100, 2000];

  it('係数が、対数で別に計算した値と、割合 1e-12 で合う', () => {
    for (const p of pressures) {
      for (const t of temperatures) {
        const [logP, inverse] = [Math.log(p / ATMOSPHERE), 1 / t];
        near(dieselDelay(p, t), Math.exp(Math.log(0.44) - 1.19 * logP + 4650 * inverse) / 1000, 1e-12);
        // 5 は、教材の実験に合わせた仮の値
        for (const octane of [80, 90, 100]) near(gasolineDelay(octane)(p, t), Math.exp(Math.log(5 * 17.68) + 3.402 * Math.log(octane / 100) - 1.7 * logP + 3800 * inverse) / 1000, 1e-12);
      }
    }
  });

  it('軽油の式が、付録 E.1 の表の計算値になる（2bA-08）', () => {
    const table = [[739, 20, 6.83], [739, 30, 4.22], [739, 50, 2.3], [844, 23, 2.65], [897, 37, 1.09], [953, 39, 0.75]] as const;
    for (const [temperature, bar, expected] of table) expect(dieselDelay(bar * 1e5, temperature) * 1000).toBeCloseTo(expected, 2);
  });

  it('圧力と温度が上がると縮み、オクタン価が上がると延びる', () => {
    for (const delay of [dieselDelay, gasolineDelay(90)]) {
      expect(delay(2e6, 800)).toBeLessThan(delay(1.9e6, 800));
      expect(delay(2e6, 800)).toBeLessThan(delay(2e6, 790));
    }
    expect(gasolineDelay(95)(2e6, 800)).toBeGreaterThan(gasolineDelay(90)(2e6, 800));
  });

  it('大気圧に戻した温度から、断熱の式どおりの温度が求められる（AD-32）', () => {
    const { gas } = engineOf(knocking());
    const [p, t] = [1.7e6, 640];
    const reference = referenceOf(gas, p, t);
    near(endGasTemperature(gas, reference, p), t, 1e-14);
    near(endGasTemperature(gas, reference, 5e6), t * (5e6 / p) ** (0.35 / 1.35), 1e-12);
    near(reference, t * (ATMOSPHERE / p) ** (0.35 / 1.35), 1e-12);
  });

  /** 形が変わらず、熱も逃げない作動室。圧力と温度が、いつまでも同じになる */
  const still = (json: Json): Engine => {
    const engine = engineOf(json);
    const [chamber] = engine.chambers;
    const shape = { ...chamber.shapeAt(360), wallArea: 0, volumeSlope: 0, inertiaHalfSlope: 0 };
    return { ...engine, friction: 1e-9, frictionPerSpeed: 0, chambers: [{ ...chamber, shapeAt: () => shape }] };
  };
  it.each([['ガソリン', knocking()], ['軽油', diesel()]])('%s: 圧力と温度が変わらなければ、式と同じ時間で火が付く', (_, json) => {
    json.start.load = 0;
    const engine = still(json);
    const isDiesel = json.fuel === 'diesel';
    const { volume } = engine.chambers[0].shapeAt(0);
    for (const [pressure, temperature] of [[3e6, 900], [4e6, 1000], [2e6, 1100]] as const) {
      const mass = (pressure * volume) / (engine.gas.constant * temperature);
      const from = withState(initialState(engine), { angle: 240, omega: 100 }, {
        mass, energy: mass * engine.gas.heatAtVolume * temperature, fuel: mass * 0.01, fired: isDiesel, autoignition: { progress: 0, reference: null, injected: isDiesel ? { angle: 300, age: 0 } : null },
      });
      const delay = isDiesel ? dieselDelay(pressure, temperature) : gasolineDelay(90)(pressure, temperature);
      expect(inspect(engine, from).autoignition?.delay).toBeCloseTo(delay, 15);
      let elapsed = 0;
      let lit: EngineEvent | undefined;
      for (let state = from; lit === undefined && state.angle < 480; ) {
        advance(engine, state, undefined, (point, news) => {
          if (lit !== undefined) return;
          lit = news.find(({ kind }) => kind === 'ignition');
          if (lit !== undefined) elapsed = state.time + point.elapsed;
        });
        state = move(engine, state).next;
      }
      near(elapsed, delay, 1e-9);
      if (isDiesel) near(lit?.kind === 'ignition' ? (lit.waited?.age ?? 0) : 0, delay, 1e-9);
      expect(lit).toMatchObject({ kind: 'ignition', cylinder: 0, waited: isDiesel ? { angle: 300 } : null });
    }
  });
});

describe('着火の進みを足し上げる範囲（PHY-11、2bA-03）', () => {
  const engine = engineOf(knocking((json) => (json.start.spark = false)));
  const { open } = engine.definition.exhaust;

  it('始めの吸気では 0 のまま。圧縮の始まりから、排気弁が開くまでだけ増え、次の 180° で 0 に戻る', () => {
    let highest = 0;
    for (const { from, traced } of traces(engine, 3)) {
      const points = traced.points.filter(({ state }) => state.cycle === from.cycle || state.angle !== 0);
      for (const [index, { state }] of points.entries()) {
        const before = points[index - 1]?.state;
        if (before === undefined) continue;
        const grew = progressOf(state) - progressOf(before);
        if (state.angle === 180) expect(progressOf(state)).toBe(0);
        else if (before.angle >= 180 && state.angle <= open) expect(grew, `${state.angle}`).toBeGreaterThan(0);
        else expect(grew, `${state.angle}`).toBe(0);
        if (state.cycle === 0 && state.angle < 180) expect(progressOf(state)).toBe(0);
        highest = Math.max(highest, progressOf(state));
      }
    }
    expect(highest).toBeGreaterThan(0.01);
    expect(highest).toBeLessThan(1); // 火花を切っても、この実験では自然に火は付かない（付録 E.2）
  });

  it('逆転中も、範囲の中なら増え、減らない。180° で 0 に戻り、吸気では増えない', () => {
    const middle = run(engine, initialState(engine), ({ angle }) => angle === 330).state;
    const back = withState(middle, { angle: 555, omega: -150 }, { autoignition: { progress: 0.25, reference: null, injected: null } });
    let last = 0.25;
    for (let state = back; state.angle > 120; state = move(engine, state).next) {
      const { next } = move(engine, state);
      const now = progressOf(next);
      if (next.angle >= 180 && next.angle < 181) expect(now).toBe(0);
      else if (next.angle < 180) expect(now).toBe(0);
      else if (next.angle > open) expect(now).toBe(0.25); // 排気弁が開いている間は、変わらない
      else expect(now, `${next.angle}`).toBeGreaterThan(last);
      last = now;
    }
  });

  it('前の回の炎が 180° を越えて残っている間は増えず、燃え終わってから増える', () => {
    const at = run(engine, initialState(engine), ({ angle }) => angle === 180).state;
    let ends = 0;
    for (const { traced } of traces(engine, 0.5, withState(at, {}, { burn: { age: 0.0045, duration: 0.005 } }))) {
      for (const [index, { state }] of traced.points.entries()) {
        const before = traced.points[index - 1]?.state;
        if (before === undefined || state.angle >= 285 || state.angle < 180) continue;
        expect(progressOf(state) > progressOf(before), `${state.angle}`).toBe(before.chambers[0].burn === null);
      }
      ends += named(traced.events, 'burn-end').filter(({ angle }) => angle < 285).length; // この回の点火の炎は数えない
    }
    expect(ends).toBe(1);
  });
});

describe('燃料がほとんど無いガス（PHY-11、設計書 7.3・E.5）', () => {
  /** 燃料が、新しい混合気の `share` 倍だけある、圧縮の途中。熱くしてあるので、燃料があれば自然に火が付く */
  const engine = engineOf(knocking((json) => (json.start.spark = false)));
  const at = run(engine, initialState(engine), ({ angle }) => angle === 300).state;
  const [{ mass, energy }] = at.chambers;
  const hot = (share: number, omega: number, burn: ChamberState['burn'] = null) =>
    withState(at, { omega }, { energy: energy * 1.6, fuel: mass * engine.fuel.limit * share, fired: burn !== null, burn, autoignition: { progress: 0, reference: burn === null ? null : 520, injected: null } });

  it.each([['正転', 150], ['逆転', -150]])('%s: 燃料が新しい混合気の 1% 以上あるときだけ、進みが増える', (_, omega) => {
    for (const [share, expected] of [[1, true], [0.0101, true], [0.0099, false], [0, false]] as const) {
      const from = hot(share, omega);
      const { next, events } = move(engine, from);
      expect(progressOf(next) > 0, `${share}`).toBe(expected);
      expect(inspect(engine, from).autoignition?.delay !== null, `${share}`).toBe(expected);
      if (!expected) expect(named(events, 'ignition')).toEqual([]);
    }
  });

  it('炎が広がっている間は、点火したときの燃料で決める。燃え切る前に残りが 1% を割っても、足し続ける', () => {
    const burn = { age: 0.0098, duration: 0.01 };
    const left = Math.exp(-5 * (burn.age / burn.duration) ** 3); // 約 0.9%
    expect(left).toBeLessThan(0.01);
    expect(progressOf(move(engine, hot(left, 150, burn), { angle: 0.01, time: 1e-6 }).next)).toBeGreaterThan(0);
    expect(progressOf(move(engine, hot(left * 0.0099, 150, burn)).next)).toBe(0);
  });

  /** 火が付いてから燃え終わるまでの、`trace()` のすべての点の「燃えているか」と、進み。区間の継ぎ目には、同じ時刻の点が 2 つあるので、進みは 1 つだけ取る */
  function burningFrom(target: Engine, from: State) {
    const burning: boolean[] = [];
    const progress = new Map<number, number>();
    for (let state = from, isLit = false; ; ) {
      const { next, points } = trace(target, state)!;
      for (const point of points) {
        const isNow = point.state.chambers[0].burn !== null;
        if (isLit && !isNow) return { burning, progress: [...progress.values()] };
        isLit ||= isNow;
        if (!isNow) continue;
        burning.push(inspect(target, point.state).burning);
        progress.set(point.state.time, progressOf(point.state));
      }
      state = next;
    }
  }

  it('燃え始めの濃さがちょうど 1% でも、「燃えている」は燃え終わりまで変わらず、進みも止まらない（2bS-01）', () => {
    for (const [octane, compressionRatio, throttle, advance] of [[90, 13, 1, 14], [90, 10, 0.3, 60], [100, 13, 0.05, -20], [80, 13, 1, 14]] as const) {
      const target = engineOf(knocking((json) => {
        Object.assign(json, { octane });
        Object.assign(json.cylinders[0], { compressionRatio });
        Object.assign(json.start, { throttle, advance });
      }));
      const before = run(target, initialState(target), ({ angle }) => angle === 270).state;
      const thin = (part: number): State => withState(before, {}, { fuel: before.chambers[0].mass * target.fuel.limit * 0.01 * part });
      for (const part of [1, 1 - 1e-12, 1 + 1e-12, 1.01]) {
        const { burning, progress } = burningFrom(target, thin(part));
        expect(burning.length, `${part}`).toBeGreaterThan(20);
        expect(burning.every((each) => each), `${octane} ${part}`).toBe(true);
        expect(progress.every((each, i) => i === 0 || each > progress[i - 1]!), `${octane} ${part}`).toBe(true);
      }
      const { burning, progress } = burningFrom(target, thin(0.99));
      expect([new Set(burning), new Set(progress).size]).toEqual([new Set([false]), 1]);
    }
  });

  it('噴く量がちょうど 1% の軽油も、「燃えている」は燃え終わりまで変わらない（E.7、2bS-01）', () => {
    for (const [compressionRatio, wallTemperature, advance] of [[18, 147, 10], [18, 27, 20], [25, 147, -10]] as const) {
      const target = engineOf(diesel((json) => {
        Object.assign(json, { wallTemperature });
        Object.assign(json.cylinders[0], { compressionRatio });
        Object.assign(json.start, { amount: 0.01, advance });
      }));
      const { burning } = burningFrom(target, initialState(target));
      expect([burning.length > 20, new Set(burning)]).toEqual([true, new Set([true])]);
    }
  });

  it('押し戻されて逆向きに回り続けても、排気を吸ったガスには、自然着火が起きない（0.40 で直した例）', () => {
    const early = engineOf(knocking((json) => {
      json.octane = 80;
      json.cylinders[0].compressionRatio = 24.3;
      json.crankshaft.inertia = 0.01;
      Object.assign(json.start, { rpm: 1710, throttle: 0.98, load: 0, advance: 41 });
    }));
    const { state, events } = run(early, initialState(early), ({ cycle }) => cycle === -3);
    expect(state.omega).toBeLessThan(0);
    const lit = events.filter(({ kind, angle }) => (kind === 'ignition' || kind === 'knock') && angle < 0);
    expect(lit).toEqual([]);
  });
});

describe('ノッキング（PHY-12、AD-32・33）', () => {
  /** 1 サイクル目の、点火・ノッキングの瞬間の点 */
  const firstKnock = (json: Json) => {
    const engine = engineOf(json);
    const found = traces(engine, 1);
    const [events, points] = [found.flatMap(({ traced }) => traced.events), found.flatMap(({ traced }) => traced.points)];
    const [spark, knock] = [events.find(({ kind }) => kind === 'spark'), events.find(({ kind }) => kind === 'knock')];
    const at = (event?: EngineEvent) => points.find(({ state }) => state.angle === event?.angle)?.state as State;
    const index = found.findIndex(({ traced }) => knock !== undefined && traced.events.includes(knock));
    return { engine, found, events, points, spark: at(spark), knock: at(knock), event: knock, index };
  };

  it('強さは、着火の瞬間に、燃えずに残っていた燃料の割合と同じ。残りは 0.1 ミリ秒で燃え、燃え終わりは 1 回', () => {
    const { event, spark, knock, events } = firstKnock(knocking());
    const left = event?.kind === 'knock' ? event.left : 0;
    const [before, after] = [spark.chambers[0], knock.chambers[0]];
    near(after.fuel / before.fuel, left, 1e-8);
    near(Math.exp(-5 * ((knock.time - spark.time) / (before.burn?.duration ?? 0)) ** 3), left, 1e-9);
    expect(after).toMatchObject({ fired: true, burn: { age: 0, duration: 1e-4 }, autoignition: { progress: 1, reference: null, injected: null } });
    expect(events.map(({ kind }) => kind).filter((kind) => ['spark', 'knock', 'ignition', 'burn-end'].includes(kind))).toEqual(['spark', 'knock', 'burn-end']);
  });

  it('まだ燃えていない混合気の温度は、点火の瞬間から、断熱の式どおりに上がる', () => {
    const { engine, points, spark, knock } = firstKnock(knocking());
    const from = inspect(engine, spark);
    expect(from.autoignition?.endGas).toBeCloseTo(from.temperature, 9);
    let count = 0;
    let hotter = 0;
    for (const { state } of points) {
      const { pressure, temperature, autoignition } = inspect(engine, state);
      if (state.chambers[0].autoignition?.reference === null) {
        expect(autoignition?.endGas).toBeNull();
        continue;
      }
      near(autoignition?.endGas ?? 0, from.temperature * (pressure / from.pressure) ** (0.35 / 1.35), 1e-9);
      near(autoignition?.delay ?? 0, gasolineDelay(90)(pressure, autoignition?.endGas ?? 0), 1e-12);
      hotter = temperature - (autoignition?.endGas ?? 0);
      count += 1;
    }
    expect(count).toBeGreaterThan(20);
    expect(hotter).toBeGreaterThan(500); // 燃えた分が混ざった、作動室の温度のほうが、ずっと高くなる
    expect(inspect(engine, knock).autoignition).toEqual({ progress: 1, delay: null, endGas: null });
  });

  // 付録 E.2 の表。[変えたもの, 角度, 残り %, その瞬間の圧力, その区間の最高圧力（MPa）, 次の区間でも燃えているか]
  it.each<[string, (json: Json) => void, number, number, number, number, boolean]>([
    ['そのまま', () => {}, 379.805, 8.49, 5.801, 6.005, false],
    ['オクタン価 95。圧力は上がらない', (json) => (json.octane = 95), 384.931, 2.34, 4.893, 4.879, false],
    ['進角 11°', (json) => (json.start.advance = 11), 389.153, 1.66, 4.141, 4.13, true],
    ['進角 17°', (json) => (json.start.advance = 17), 374.148, 14.43, 6.823, 7.44, true],
    ['進角 30°', (json) => (json.start.advance = 30), 359.606, 18.78, 8.93, 9.319, true],
  ])('%s: 圧力の上がり方は、起きた区間の中だけで決める（2bR-05）', (_, change, angle, percent, from, highest, goesOn) => {
    const { engine, found, event, index } = firstKnock(knocking(change));
    expect(event?.angle).toBeCloseTo(angle, 3);
    expect(event?.kind === 'knock' ? event.left * 100 : 0).toBeCloseTo(percent, 1);
    const { from: before, traced } = found[index]!;
    expect((traced.surges[0]?.from ?? 0) / 1e6).toBeCloseTo(from, 3);
    expect((traced.surges[0]?.highest ?? 0) / 1e6).toBeCloseTo(highest, 3);
    expect(traced.next.chambers[0].burn !== null).toBe(goesOn);
    // ほかの区間には無い
    for (const [i, each] of found.entries()) if (i !== index) expect(each.traced.surges).toEqual([null]);

    // 最高圧力は、間引く前の点から取り、その点は残っている
    const all: State[] = [];
    advance(engine, before, undefined, ({ state }) => all.push(state));
    const after = all.slice(all.findIndex((state) => progressOf(state) === 1) + 1).map((state) => inspect(engine, state).pressure);
    expect(traced.surges[0]?.highest).toBe(Math.max(...after));
    if (highest > from) expect(traced.points.some(({ state }) => inspect(engine, state).pressure === traced.surges[0]?.highest)).toBe(true);
    traced.points.forEach(({ elapsed }, i) => expect(elapsed).toBeGreaterThan(i === 0 ? -1 : traced.points[i - 1]!.elapsed));
  });

  it('オクタン価を書かなければ、進みもノッキングも無い', () => {
    const engine = engineOf(knocking((json) => delete json.octane));
    for (const { traced } of traces(engine, 3)) {
      for (const { state } of traced.points) expect(state.chambers[0].autoignition).toBeNull();
      expect(inspect(engine, traced.next).autoignition).toBeNull();
      expect(traced.surges).toEqual([null]);
      expect(named(traced.events, 'knock')).toEqual([]);
    }
    expect(initialState(engineOf(sample('idle-1'))).chambers[0].autoignition).toBeNull();
  });

  it.each([[true], [false]])('火花より前に全部に火が付いたら、自然着火とし、その回は火花を出さない（火花を入れるか: %s）', (spark) => {
    const engine = engineOf(knocking((json) => {
      json.octane = 80;
      json.cylinders[0].compressionRatio = 22;
      Object.assign(json.start, { rpm: 1000, load: 0, advance: 0, spark });
    }));
    const found = traces(engine, 1);
    const events = found.flatMap(({ traced }) => traced.events);
    const [lit] = named(events, 'ignition');
    expect(lit).toMatchObject({ waited: null });
    expect(lit?.angle).toBeGreaterThan(330);
    expect(lit?.angle).toBeLessThan(360);
    expect([named(events, 'spark'), named(events, 'knock')]).toEqual([[], []]);
    expect(named(events, 'burn-end')).toHaveLength(1);
    const section = found.find(({ traced }) => lit !== undefined && traced.events.includes(lit))?.traced;
    const point = section?.points.find(({ state }) => state.angle === lit?.angle)?.state;
    expect(point?.chambers[0]).toMatchObject({ fired: true, burn: { age: 0, duration: 1e-4 } });
    expect(section?.surges[0]?.highest).toBeGreaterThan(section?.surges[0]?.from ?? Infinity);
    expect(point && temperatureOf(engine.gas, point.chambers[0])).toBeLessThan(1100); // 火が付く前のガスの温度
  });
});

describe('同じ瞬間か、ごく近いできごと（ENG-05、設計書 7.3、2bA-04）', () => {
  /**
   * 初めの進みを変えて、着火が、ほかのできごとの「前になる」と「後になる」の境目の、隣り合う 2 つの数まで詰める。
   * 境目の両側と、そのまわりで、できごとの順を見る。
   */
  function edge(engine: Engine, from: State, isEarly: (events: readonly EngineEvent[]) => boolean, sections = 1) {
    const tried = (progress: number) => {
      const autoignition = { ...from.chambers[0].autoignition!, progress };
      let state = withState(from, {}, { autoignition });
      const events: EngineEvent[] = [];
      for (let i = 0; i < sections; i += 1) {
        const result = advance(engine, state);
        if (result.type !== 'moved') break;
        expect(isBalanced(result.balance)).toBe(true);
        events.push(...result.events);
        state = result.next;
      }
      return { events, state };
    };
    let [low, high] = [0, 1 - 2 ** -53];
    expect([isEarly(tried(low).events), isEarly(tried(high).events)]).toEqual([false, true]);
    for (;;) {
      const middle = (low + high) / 2;
      if (middle <= low || middle >= high) break;
      if (isEarly(tried(middle).events)) high = middle;
      else low = middle;
    }
    const around = [-3, -2, -1, 1, 2, 3].map((k) => (k < 0 ? low : high) + k * 2 ** -50);
    return { late: tried(low), early: tried(high), others: around.map(tried) };
  }
  const kinds = (events: readonly EngineEvent[]) => events.map(({ kind }) => kind);
  const until = (engine: Engine, angle: number) => run(engine, initialState(engine), (state) => state.angle === angle).state;

  it('火花と同時なら、自然着火だけ。火花が先なら、ほとんど全部が残ったノッキング', () => {
    const engine = engineOf(knocking());
    const from = until(engine, 345); // 点火は 346°
    const { late, early, others } = edge(engine, from, (events) => kinds(events).includes('ignition'));
    expect(kinds(early.events).slice(0, 2)).toEqual(['ignition', 'burn-end']);
    expect(kinds(early.events)).not.toContain('spark');
    expect(kinds(late.events).slice(0, 3)).toEqual(['spark', 'knock', 'burn-end']);
    expect(late.events[1]).toMatchObject({ kind: 'knock' });
    expect(late.events[1]?.kind === 'knock' ? late.events[1].left : 0).toBeCloseTo(1, 6);
    for (const { events, state } of others) {
      expect(['ignition', 'spark']).toContain(events[0]?.kind);
      expect(state.chambers[0]).toMatchObject({ fired: true, burn: null });
    }
  });

  it('燃え終わりとちょうど同時なら、残り 0.67% のノッキングで、燃え終わりは 1 回だけ', () => {
    // 着火の遅れも、残りの燃える時間も、2 の -10 乗秒。経過を大きくしておくと、着火の瞬間のわずかな丸めが、経過では消えて、ちょうど同時になる
    const engine: Engine = { ...engineOf(knocking()), ignitionDelay: () => 2 ** -10 };
    const from = withState(until(engine, 390), { omega: 100 }, { fired: true, burn: { age: 0.125, duration: 0.125 + 2 ** -10 }, autoignition: { progress: 0, reference: 330, injected: null } });
    const { events, next, balance } = move(engine, from, { angle: 1000, time: 2 ** -12 });
    expect(kinds(events)).toEqual(['knock', 'burn-end']);
    expect(events[0]?.kind === 'knock' ? events[0].left : 0).toBeCloseTo(Math.exp(-5), 15);
    expect(next.chambers[0]).toMatchObject({ fired: true, burn: null, autoignition: { progress: 1, reference: null } });
    expect(isBalanced(balance)).toBe(true);
  });

  it('燃え終わりのごく前でも後でも、燃え終わりは 1 回だけ', () => {
    const engine = engineOf(knocking());
    const from = until(engine, 390);
    expect(from.chambers[0].burn).toBeNull(); // このサイクルは、ノッキングで燃え終わっている
    // 炎がまだ広がっているところを作る。あと少しで燃え終わる
    const flame = withState(from, {}, { fuel: from.chambers[0].mass * 1e-3, burn: { age: 0.0048, duration: 0.005 }, autoignition: { progress: 0, reference: 330, injected: null } });
    const { late, early, others } = edge(engine, flame, (events) => kinds(events).includes('knock'));
    expect(kinds(early.events)).toEqual(['knock', 'burn-end']);
    expect(early.events[0]?.kind === 'knock' ? early.events[0].left : 0).toBeCloseTo(Math.exp(-5), 9);
    expect(kinds(late.events)).toEqual(['burn-end']);
    for (const { events } of others) expect(kinds(events).filter((kind) => kind === 'burn-end')).toHaveLength(1);
  });

  it('上死点と同時なら、着火が先。ほんの少し後なら、次の区間で起きる', () => {
    const engine = engineOf(knocking((json) => (json.start.spark = false)));
    const from = until(engine, 345);
    const { late, early } = edge(engine, from, (events) => events[0]?.kind === 'ignition', 2);
    expect(kinds(early.events).slice(0, 2)).toEqual(['ignition', 'top-dead-center']);
    expect(kinds(late.events).slice(0, 2)).toEqual(['top-dead-center', 'ignition']);
    expect(late.events[1]?.angle).toBeCloseTo(360, 6);
  });

  it('排気弁が開くのと同時なら、軽油には火が付く。間に合わなければ、その後も付かない', () => {
    const engine = engineOf(coldDiesel());
    const { open } = engine.definition.exhaust;
    const from = until(engine, Math.floor(open / 15) * 15);
    expect(from.chambers[0].autoignition?.injected?.angle).toBe(350);
    const { late, early } = edge(engine, from, (events) => kinds(events).includes('ignition'), 12);
    expect(kinds(early.events).filter((kind) => kind === 'ignition' || kind === 'exhaust-open')).toEqual(['ignition', 'exhaust-open']);
    expect(kinds(late.events)).not.toContain('ignition');
    expect(late.state.chambers[0]).toMatchObject({ fired: true, burn: null, autoignition: { injected: null } });
  });

  it('逆転と同時なら、着火が先。ほんの少し後なら、逆向きに回り出してから付く', () => {
    const engine = engineOf(coldDiesel((json) => {
      json.cylinders[0].compressionRatio = 18;
      Object.assign(json.start, { rpm: 274, advance: 60 });
    }));
    const from = until(engine, 345);
    const { late, early } = edge(engine, from, (events) => events[0]?.kind === 'ignition', 2);
    expect(kinds(early.events)[0]).toBe('ignition');
    expect(kinds(late.events).slice(0, 2)).toEqual(['reversed', 'ignition']);
  });

  it('着火の瞬間が、刻みを細かくした答えと合う（ENG-05）', () => {
    const FINE = { angle: 0.25 / 8, time: 5e-5 / 8 };
    for (const [json, kind] of [[knocking(), 'knock'], [diesel(), 'ignition'], [coldDiesel((each) => (each.cylinders[0].compressionRatio = 18)), 'ignition']] as const) {
      const engine = engineOf(json);
      const [rough, fine] = [undefined, FINE].map((limits) => run(engine, initialState(engine), ({ cycle }) => cycle === 5, limits));
      const angles = (events: readonly EngineEvent[]) => events.filter((event) => event.kind === kind).map(({ angle }) => angle);
      const [mine, other] = [angles(rough!.events), angles(fine!.events)];
      expect(mine).toHaveLength(5);
      mine.forEach((angle, i) => expect(Math.abs(angle - (other[i] ?? 0))).toBeLessThan(2e-6));
      near(rough!.state.omega, fine!.state.omega, 1e-8);
    }
  });
});
