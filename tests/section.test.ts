import { describe, expect, it } from 'vitest';
import { type Engine, initialState, type State, trace } from '../src/engine';
import { advance, type StepLimits } from '../src/engine/section';
import { gasTorque, isStopped, kineticEnergy } from '../src/engine/state';
import { belted, changed, engineOf, ENOUGH, isBalanced, isDeepFrozen, type Json, move, rpmOf, run, sample, SAMPLE_IDS, SINGLES, stepPair, totalAngle, untilZero, withState, ZERO } from './helpers';

const kinds = (events: readonly { kind: string }[]): string[] => events.map(({ kind }) => kind);
const idle = engineOf(sample('idle-1'));
/** キック・絞り全開の定義を、少し変えたもの。 */
const kick = (rpm: number, start: Json = {}): Engine => engineOf(changed('kick-start-1', (json) => Object.assign(json.start, { rpm, ...start })));

const LIMITS = (micro: number): StepLimits => ({ angle: 0.25, time: micro * 1e-6 });

/** 吸気弁の開きと排気弁の閉じだけを変える */
const together = (open: number, close: number) => (json: Json): void => {
  json.intake.open = open;
  json.exhaust.close = close;
};

describe('1 区間（STP-01・ENG-04）', () => {
  it('1,000 サイクル進めても、角度はちょうど 15° の倍数', () => {
    let state = initialState(idle);
    let count = 0;
    while (state.cycle < 1000 && count < 50_000) {
      state = move(idle, state).next;
      count += 1;
      if (state.cycle * 48 + state.angle / 15 !== count) throw new Error(`${count} 区間目で ${totalAngle(state)}°`);
    }
    expect(count).toBe(48_000);
    expect(state.angle).toBe(0);
  });

  it('途中で速さが 0 になれば、その瞬間で終わる。逆へ回り出した後は、また目盛りに乗る', () => {
    const engine = engineOf(sample('light-flywheel-1'));
    const zero = untilZero(engine);
    expect(zero.angle % 15).not.toBe(0);
    expect(zero.angle).toBeCloseTo(328, 0);
    const next = move(engine, zero).next;
    expect([next.angle, next.omega < 0]).toEqual([315, true]);
  });

  it('逆転で 0° に着いてもサイクルは変わらず、そこを出ると 1 つ減る。cycleEnergy は変わらない', () => {
    const from = withState(initialState(idle), { cycle: 3, angle: 15, omega: -100, cycleEnergy: 12 });
    const first = move(idle, from);
    expect(first.next).toMatchObject({ cycle: 3, angle: 0, cycleEnergy: 12 });
    expect(first.events).toContainEqual({ kind: 'top-dead-center', angle: 0, cylinder: 0 });
    expect(Object.is(first.next.angle, 0)).toBe(true); // -0 ではない
    const second = move(idle, first.next);
    expect(second.next).toMatchObject({ cycle: 2, angle: 705, cycleEnergy: 12 });
    // 正転に戻して 0° を通れば、新しい値になる
    const forward = move(idle, withState(second.next, { omega: 100 })).next;
    expect(forward).toMatchObject({ cycle: 3, angle: 0 });
    expect(forward.cycleEnergy).toBe(kineticEnergy(idle, 0, forward.omega));
  });

  it('状態を書き換えず、返すものは中まで凍結してある（ENG-03）', () => {
    const state = initialState(engineOf(sample('early-spark-1')));
    const before = JSON.stringify(state);
    const result = advance(kick(700), state);
    expect(JSON.stringify(state)).toBe(before);
    expect(isDeepFrozen(state) && isDeepFrozen(result)).toBe(true);
  });

  it('同じ操作を 2 回行うと、ビットまで同じ（ENG-02）', () => {
    const twice = [0, 1].map(() => run(engineOf(sample('early-spark-1')), initialState(engineOf(sample('early-spark-1'))), () => false));
    expect(JSON.stringify(twice[0])).toBe(JSON.stringify(twice[1]));
  });
});

describe('できごと（STP-09）', () => {
  it('落ち着いた 1 サイクルの、順と角度', () => {
    const start = run(idle, initialState(idle), ({ cycle }) => cycle === 2).state;
    const { events } = run(idle, start, ({ cycle }) => cycle === 3);
    const burnEnd = events.find(({ kind }) => kind === 'burn-end')?.angle ?? 0;
    expect(events.map(({ kind, angle }) => [kind, angle - 1440])).toEqual([
      ['exhaust-close', 10],
      ['bottom-dead-center', 180],
      ['intake-close', 220],
      ['spark', 350],
      ['top-dead-center', 360],
      ['burn-end', burnEnd - 1440],
      ['exhaust-open', 500],
      ['bottom-dead-center', 540],
      ['intake-open', 710],
      ['top-dead-center', 720],
    ]);
    expect(burnEnd - 1440).toBeGreaterThan(360);
    expect(burnEnd - 1440).toBeLessThan(400);
  });

  it.each([15, 15.000000000000057, 14.999999999999943, 15.0000001])('進角 %d° は、345° の目盛りで 1 回だけ点火する（0A-02）', (degrees) => {
    const engine = kick(700, { advance: degrees });
    const { events } = run(engine, initialState(engine), ({ angle }) => angle >= 480);
    expect(events.filter(({ kind }) => kind === 'spark')).toEqual([{ kind: 'spark', angle: 345, cylinder: 0 }]);
  });

  it.each<[string, Json, number]>([
    ['ずれ無し', belted(0, together(-4.876544, 715.123456)), 715.123456],
    ['1 コマ遅れ', belted(1, together(-4.876544, 715.123456)), 10.123456],
    ['5 コマ早い', belted(-5, together(-32.636372, 687.363628)), 612.363628],
    ['`belt` の無い定義', changed('idle-1', together(10.386711, 730.386711)), 10.386711],
  ])('%s: 2 つの弁が同じ角度なら、折り返しても 1 つの停留点になり、途中の点も 1 つ（AD-14、2dC-02）', (_, json, angle) => {
    const engine = engineOf(json);
    let state = initialState(engine);
    for (let i = 0; i < 60; i += 1) {
      const result = move(engine, state);
      const both = result.events.filter(({ kind }) => kind === 'intake-open' || kind === 'exhaust-close');
      if (both.length > 0) {
        expect(both.map((event) => event.angle)).toEqual([angle, angle]);
        const points = trace(engine, state)!.points.filter((point) => Math.abs(point.state.angle - angle) < 1e-3);
        expect(points.map((point) => point.state.angle)).toEqual([angle]);
        return;
      }
      state = result.next;
    }
    throw new Error('弁が動かない');
  });

  it('弁の角度が目盛りやほかの弁と重なっても、正転でも逆転でも 1 回ずつ', () => {
    const engine = engineOf(
      changed('kick-start-1', (json) => {
        Object.assign(json.intake, { open: 0.0000004, close: 225 });
        json.exhaust.close = 719.9999996;
      }),
    );
    const valves = (from: State, count: number) => {
      const events: { kind: string; angle: number }[] = [];
      let state = from;
      for (let i = 0; i < count; i += 1) {
        const result = move(engine, state);
        events.push(...result.events.filter(({ kind }) => /^(intake|exhaust)/.test(kind)));
        state = result.next;
      }
      return events.map(({ kind, angle }) => `${kind} ${angle}`).sort();
    };
    const from = withState(initialState(engine), { angle: 0, omega: 120 });
    expect(valves(from, 48)).toEqual(['exhaust-close 0', 'exhaust-open 500', 'intake-close 225', 'intake-open 0']);
    // 720° から逆へ。始点の 0° は含めず、終点の 0° を含める
    expect(valves(withState(from, { omega: -120 }), 48)).toEqual(['exhaust-close 500', 'exhaust-open 0', 'intake-close 0', 'intake-open 225']);
  });

  it('進角を途中で変えても、1 回の圧縮に 1 回だけ点火する（PHY-03、0B-02）', () => {
    /** changes は、角度ごとの新しい進角 */
    const sparks = (first: number, changes: Record<number, number>): number[] => {
      const engine = engineOf(changed('idle-1', (json) => (json.start.advance = first)));
      let state = initialState(engine);
      const found: number[] = [];
      for (let count = 0; state.cycle < 2 && count < 100; count += 1) {
        const advanceTo = changes[totalAngle(state)];
        if (advanceTo !== undefined) state = withState(state, { controls: { ...state.controls, advance: advanceTo } });
        const from = state;
        const result = move(engine, state);
        found.push(...result.events.filter(({ kind }) => kind === 'spark').map(({ angle }) => angle + 720 * from.cycle));
        state = result.next;
      }
      return found;
    };
    expect(sparks(60, { 345: -20 })).toEqual([300, 1100]); // 点火の後に遅らせる
    expect(sparks(10, { 330: 40, 345: -20 })).toEqual([380, 1100]); // 飛び越してから遅らせる
    expect(sparks(10, { 330: 40 })).toEqual([1040]); // 飛び越したまま
  });
});

describe('止まる・逆転する（PHY-06）', () => {
  it('逆転の後も同じ式で続け、行き来して止まる', () => {
    const engine = engineOf(changed('idle-1', (json) => (json.crankshaft.inertia = 0.006)));
    const { state, events, halt } = run(engine, initialState(engine), () => false);
    expect(halt).toBe('stopped');
    expect(isStopped(engine, state)).toBe(true);
    expect(events.filter(({ kind }) => kind === 'reversed')).toHaveLength(2);
    expect(kinds(events).at(-1)).toBe('stopped');
    expect(Math.abs(gasTorque(engine, state))).toBeLessThanOrEqual(1.2);
    expect(state.time).toBeCloseTo(0.497, 3);
  });

  it('止まった後に負荷を減らすと、動き出す（0B-01）', () => {
    const engine = engineOf(changed('idle-1', (json) => (json.start.load = 50)));
    const { state } = run(engine, initialState(engine), () => false);
    expect(state.angle).toBeCloseTo(292.448, 3);
    expect(advance(engine, state)).toEqual({ type: 'stopped' });
    const free = withState(state, { controls: { ...state.controls, load: 0 } });
    expect(move(engine, free).next).toMatchObject({ angle: 300 });
  });

  /** キック 500 rpm で反転した瞬間に、ガスのトルクが抵抗を less だけ上回る負荷へ替えた状態。 */
  const balanced = (degrees: number, less: number) => {
    const engine = kick(500, { advance: degrees });
    const zero = untilZero(engine);
    return { engine, state: withState(zero, { controls: { ...zero.controls, load: Math.abs(gasTorque(engine, zero)) - engine.friction - less } }) };
  };
  it.each([
    ['0A-01', 10, 1e-4, 0.78],
    ['0R-01', 18.509, 1e-5, 6.92],
    ['0R-02', 18.49, 10 ** -3.5, 53.24],
    ['0R-08', 10, 1e-7, 0.001],
  ])('%s: 動き出した直後にまた止まる瞬間を、刻みの上限によらず見つける', (_, degrees, less, micro) => {
    const { engine, state } = balanced(degrees, less);
    const times = [50, 25, 10, 1, 0.1].map((limit) => {
      const { next, balance, events } = move(engine, state, LIMITS(limit));
      expect(next.omega).toBe(0);
      expect(isStopped(engine, next)).toBe(true);
      expect(kinds(events)).toEqual(['stopped']);
      expect(isBalanced(balance)).toBe(true);
      return (next.time - state.time) * 1e6;
    });
    // 刻みの上限どうしは厳しく比べる。値そのものは、始点の状態のごくわずかな違いで動くので、ゆるく比べる
    for (const time of times) expect(Math.abs(time - (times.at(-1) ?? 0))).toBeLessThan(1e-5);
    expect(Math.abs((times[0] ?? 0) / micro - 1)).toBeLessThan(0.002);
  });

  it('0R-03: 点火の角度の手前で止まれば点火せず、ちょうどか先なら、点火してから速さが 0 になる', () => {
    const restAt = (rpm: number) => untilZero(kick(rpm)).angle;
    const seen = new Set<string>();
    // 止まる角度がちょうど格子に乗る回転数は、いつもあるとは限らないので、いくつかの格子で探す
    for (let place = 1; place <= 6; place += 1) {
      const spark = Math.round(restAt(500) * 1e6 + place) / 1e6;
      let low = 500;
      let high = 500.001;
      expect(restAt(high)).toBeGreaterThan(spark);
      for (;;) {
        const middle = (low + high) / 2;
        if (middle === low || middle === high) break;
        if (restAt(middle) < spark) low = middle;
        else high = middle;
      }
      for (let k = -20; k <= 20; k += 1) {
        const rpm = high + k * 2 ** -44; // 500 の近くの、隣り合う数の間隔
        const gap = restAt(rpm) - spark;
        const engine = kick(rpm, { advance: 360 - spark });
        const { state, events } = run(engine, initialState(engine), ({ omega }) => omega === 0);
        seen.add(['手前', 'ちょうど', '先'][Math.sign(gap) + 1] as string);
        expect(state.chambers[0].fired, `差 ${gap}`).toBe(gap >= 0);
        expect(kinds(events).slice(-2), `差 ${gap}`).toEqual(gap >= 0 ? ['spark', 'reversed'] : ['intake-close', 'reversed']);
      }
    }
    expect([...seen].sort()).toEqual(['ちょうど', '先', '手前'].sort());
  });
});

describe('刻みの粗さ（ENG-05）', () => {
  it('標準の見本の、30 サイクル後の回転数の誤差が 0.001% 以下', () => {
    const after = (limits?: StepLimits) => rpmOf(run(idle, initialState(idle), ({ cycle }) => cycle === 30, limits).state);
    const fine = after({ angle: 0.25 / 8, time: 5e-5 / 8 });
    expect(Math.abs(after() / fine - 1)).toBeLessThan(1e-5);
    expect(fine).toBeCloseTo(955.598, 3); // 試作は 955.607（付録 A.1）。差は、ごく弱い流れの式（AD-18）による
  });

  // 多気筒の実験は、時間がかかるので、samples-fine.test.ts に分ける
  it.each(SINGLES)('%s の結末は、刻みを 1/4 にしても変わらない', (name) => {
    const engine = engineOf(sample(name));
    const ending = (limits?: StepLimits) => {
      const { events, halt } = run(engine, initialState(engine), ({ cycle }) => cycle >= 30, limits);
      return [halt, kinds(events).find((kind) => kind === 'reversed' || kind === 'stopped')];
    };
    expect(ending({ angle: 0.25 / 4, time: 5e-5 / 4 })).toEqual(ending());
  });
});

describe('刻みの誤差（設計書 3.5 の 4、AD-17・AD-18）', () => {
  it.each(['omega', 'mass', 'energy'] as const)('%s だけが指数関数で増えるとき、誤差の見積もりが本当の誤差と合う（AD-17）', (key) => {
    const from = { ...ZERO, omega: 100, mass: 1e-3, energy: 200 };
    const h = 0.1;
    const { next, error } = stepPair((moment) => ({ ...ZERO, [key]: moment[key] }), from, h);
    const actual = Math.abs(next[key] - from[key] * Math.exp(h));
    const scale = key === 'omega' ? next.omega : from[key];
    expect(error).toBeGreaterThan(1);
    expect((error * 1e-10 * scale) / actual).toBeCloseTo(1, 1); // 許す誤差は、比べる大きさの 100 億分の 1
  });

  it('着火の進みだけが指数関数で増えるときも、誤差の見積もりが本当の誤差と合う。比べる大きさは 1（PHY-11、設計書 7.3）', () => {
    const from = { ...ZERO, omega: 100, mass: 1e-3, energy: 200, progress: 0.5 };
    const h = 0.1;
    const { next, error } = stepPair((moment) => ({ ...ZERO, progress: moment.progress }), from, h);
    const actual = Math.abs(next.progress - from.progress * Math.exp(h));
    expect(error).toBeGreaterThan(1);
    expect((error * 1e-10) / actual).toBeCloseTo(1, 1);
  });

  it('0C-01: 急に減速しても収支が合い、止まる角度の先にある弁は開かない（PHY-07・STP-09）', () => {
    const engine = engineOf(
      changed('idle-1', (json) => {
        json.crankshaft.inertia = 0.001;
        Object.assign(json.cylinders[0], { stroke: 200, rod: 200, reciprocatingMass: 5 });
        Object.assign(json.start, { rpm: 500, load: 1000 });
        json.intake.open = 0.078431;
      }),
    );
    const { next, events, balance } = move(engine, initialState(engine));
    expect(isBalanced(balance)).toBe(true);
    expect(Math.abs(next.angle - 0.0784292732)).toBeLessThan(2e-8); // 直す前のコードで、刻みを 1/64 にした値
    expect(kinds(events)).toEqual(['stopped']);

    // ガスが関わらないエンジンでも同じ。上死点の近くでは、速さが狂ってもガスの値はほとんど変わらない
    const [chamber] = engine.chambers;
    const still: Engine = {
      ...engine,
      gas: { ...engine.gas, wallTransfer: 0 },
      chambers: [{ ...chamber, shapeAt: (angle) => ({ ...chamber.shapeAt(angle), volumeSlope: 0 }) }],
    };
    const rough = move(still, initialState(still));
    const fine = move(still, initialState(still), { angle: 0.25 / 64, time: 5e-5 / 64 });
    const { error, scale } = rough.balance.mechanical;
    expect(Math.abs(error) / scale).toBeLessThan(5e-7);
    expect(Math.abs(rough.next.angle - fine.next.angle)).toBeLessThan(5e-8);
  });

  it('0S-01: 止まる角度のすぐ先の弁は開かず、すぐ手前の弁は開く。差が角度の格子 1 つより小さくても同じ（STP-09）', () => {
    // 止まる角度は、刻みを 1/256 にすると 2.058359040926°
    const eventsWith = (open: number) => {
      const engine = engineOf(
        changed('idle-1', (json) => {
          json.crankshaft.inertia = 0.001;
          Object.assign(json.cylinders[0], { stroke: 200, rod: 200, reciprocatingMass: 5 });
          Object.assign(json.start, { rpm: 1000, load: 151 });
          json.intake.open = open;
        }),
      );
      const { next, events } = move(engine, initialState(engine));
      expect(Math.abs(next.angle - 2.058359040926)).toBeLessThan(3e-8);
      return kinds(events);
    };
    expect(eventsWith(2.05836)).toEqual(['stopped']);
    expect(eventsWith(2.058359)).toEqual(['intake-open', 'stopped']);
  });

  it('0S-01: 速さ 0 から動き出し、長くかかって止まる角度も、細かい刻みの答えと合う（STP-09）', () => {
    const engine = engineOf(
      changed('idle-1', (json) => {
        Object.assign(json.crankshaft, { inertia: 0.005, friction: 0.339, frictionPerSpeed: 0.0554 });
        Object.assign(json.cylinders[0], { bore: 154.3, stroke: 29.2, rod: 58.4, compressionRatio: 16.4, reciprocatingMass: 0.518 });
        Object.assign(json.intake, { area: 935, throttleArea: 1.87 });
        json.exhaust.area = 3862;
        Object.assign(json.start, { throttle: 1, load: 0 });
      }),
    );
    const from = withState(initialState(engine), { angle: 24.5944442, omega: 0 }, { mass: 4.1317e-5, energy: 14.14805, fuel: 6.68185e-7 });
    const rough = move(engine, from);
    const fine = move(engine, from, { angle: 0.25 / 16, time: 5e-5 / 16 });
    expect(kinds(rough.events)).toEqual(['stopped']);
    expect(rough.next.angle).toBeCloseTo(16.259, 3);
    expect(Math.abs(rough.next.angle - fine.next.angle)).toBeLessThan(1e-8); // 許す誤差を 10 倍にすると、1e-7° ずれる
  });

  it.each([
    ['早すぎる点火の、逆転の後', sample('early-spark-1')],
    ['点火を切り、絞りを開けたアイドル', changed('idle-1', (json) => Object.assign(json.start, { spark: false, throttle: 1 }))],
    ['大きな気筒と軽いはずみ車', changed('idle-1', (json) => {
      Object.assign(json.crankshaft, { inertia: 0.019, friction: 0.1 });
      Object.assign(json.cylinders[0], { bore: 200, stroke: 23, rod: 46, reciprocatingMass: 0.058 });
      Object.assign(json.intake, { area: 9000, throttleArea: 9000 });
      json.exhaust.area = 9000;
      Object.assign(json.start, { rpm: 300, throttle: 1, spark: false });
    })],
  ])('%s: 弁が開いてゆっくり動くときも、途中で止まるときも、細かい刻みの答えと合う（PHY-02、0S-02）', (_, json) => {
    const engine = engineOf(json);
    const FINE: StepLimits = { angle: 0.25 / 16, time: 5e-5 / 16 };
    let state = initialState(engine);
    let compared = 0;
    let stopped = false;
    for (let count = 0; count < ENOUGH; count += 1) {
      const result = advance(engine, state);
      if (result.type !== 'moved') break;
      const { next } = result;
      // 遅すぎて、細かい刻みでは上限の回数に届くところは比べない
      const fine = Math.abs(rpmOf(state)) < 150 ? advance(engine, state, FINE) : null;
      if (fine?.type === 'moved') {
        const [mine, other] = [next.chambers[0], fine.next.chambers[0]];
        const fastest = Math.max(Math.abs(state.omega), Math.abs(fine.next.omega));
        const far = Math.max(
          Math.abs(mine.mass / other.mass - 1),
          Math.abs(mine.energy / other.energy - 1),
          Math.abs(next.omega - fine.next.omega) / fastest,
          Math.abs(totalAngle(next) - totalAngle(fine.next)),
        );
        if (far > 1e-6) throw new Error(`${totalAngle(state)}° から: ${far} ずれた`);
        stopped ||= next.omega === 0;
        compared += 1;
      }
      state = next;
    }
    expect([compared > 5, stopped]).toEqual([true, true]);
  });
});

describe('エネルギーの収支（PHY-07）', () => {
  const off = (json: Json) => (json.start.spark = false);
  it.each([
    ...SAMPLE_IDS.map((name) => [name, sample(name)] as const),
    ['点火を切ったアイドル', changed('idle-1', off)] as const,
    ['点火を切ったキック', changed('kick-start-1', off)] as const,
  ])('%s の、すべての区間で合う', (_, json) => {
    const engine = engineOf(json);
    let state = initialState(engine);
    let count = 0;
    while (state.cycle < 30 && count < ENOUGH) {
      const result = advance(engine, state);
      if (result.type !== 'moved') break;
      const { next, balance } = result;
      if (!isBalanced(balance)) throw new Error(`${totalAngle(state)}° から: ${JSON.stringify(balance)}`);
      // 残りは、両端の状態から別に求めた増減と比べたもの
      const gained = kineticEnergy(engine, next.angle, next.omega) - kineticEnergy(engine, state.angle, state.omega);
      expect(balance.gasWork - balance.resistanceWork - gained).toBeCloseTo(balance.mechanical.error, 9);
      expect(balance.resistanceWork).toBeGreaterThanOrEqual(0);
      state = next;
      count += 1;
    }
    expect(count).toBeGreaterThan(10);
    expect(count).toBeLessThan(ENOUGH);
  });
});
