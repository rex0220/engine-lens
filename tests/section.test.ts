import { describe, expect, it } from 'vitest';
import { type Engine, initialState, type State } from '../src/engine';
import { advance, type Balance, type StepLimits } from '../src/engine/section';
import { gasTorque, isStopped, kineticEnergy } from '../src/engine/state';
import { changed, engineOf, ENOUGH, isDeepFrozen, type Json, move, rpmOf, run, sample, SAMPLES, totalAngle, untilZero, withState } from './helpers';

const kinds = (events: readonly { kind: string }[]): string[] => events.map(({ kind }) => kind);
const idle = engineOf(sample('idle'));
/** キック・絞り全開の定義を、少し変えたもの。 */
const kick = (rpm: number, start: Json = {}): Engine => engineOf(changed('kick-start', (json) => Object.assign(json.start, { rpm, ...start })));

/** 収支の 2 つの残りが、PHY-07 の限りに収まるか。 */
const isBalanced = ({ mechanical, chamber }: Balance): boolean =>
  [mechanical, chamber].every(({ error, scale }) => Math.abs(error) <= Math.max(1e-6 * scale, 1e-18));
const LIMITS = (micro: number): StepLimits => ({ angle: 0.25, time: micro * 1e-6 });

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
    const engine = engineOf(sample('light-flywheel'));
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
    expect(first.events).toContainEqual({ kind: 'top-dead-center', angle: 0 });
    expect(Object.is(first.next.angle, 0)).toBe(true); // -0 ではない
    const second = move(idle, first.next);
    expect(second.next).toMatchObject({ cycle: 2, angle: 705, cycleEnergy: 12 });
    // 正転に戻して 0° を通れば、新しい値になる
    const forward = move(idle, withState(second.next, { omega: 100 })).next;
    expect(forward).toMatchObject({ cycle: 3, angle: 0 });
    expect(forward.cycleEnergy).toBe(kineticEnergy(idle, 0, forward.omega));
  });

  it('状態を書き換えず、返すものは中まで凍結してある（ENG-03）', () => {
    const state = initialState(engineOf(sample('early-spark')));
    const before = JSON.stringify(state);
    const result = advance(kick(700), state);
    expect(JSON.stringify(state)).toBe(before);
    expect(isDeepFrozen(state) && isDeepFrozen(result)).toBe(true);
  });

  it('同じ操作を 2 回行うと、ビットまで同じ（ENG-02）', () => {
    const twice = [0, 1].map(() => run(engineOf(sample('early-spark')), initialState(engineOf(sample('early-spark'))), () => false));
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
    expect(events.filter(({ kind }) => kind === 'spark')).toEqual([{ kind: 'spark', angle: 345 }]);
  });

  it('弁の角度が目盛りやほかの弁と重なっても、正転でも逆転でも 1 回ずつ', () => {
    const engine = engineOf(
      changed('kick-start', (json) => {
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
      const engine = engineOf(changed('idle', (json) => (json.start.advance = first)));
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
    const engine = engineOf(changed('idle', (json) => (json.crankshaft.inertia = 0.006)));
    const { state, events, halt } = run(engine, initialState(engine), () => false);
    expect(halt).toBe('stopped');
    expect(isStopped(engine, state)).toBe(true);
    expect(events.filter(({ kind }) => kind === 'reversed')).toHaveLength(2);
    expect(kinds(events).at(-1)).toBe('stopped');
    expect(Math.abs(gasTorque(engine, state))).toBeLessThanOrEqual(1.2);
    expect(state.time).toBeCloseTo(0.497, 3);
  });

  it('止まった後に負荷を減らすと、動き出す（0B-01）', () => {
    const engine = engineOf(changed('idle', (json) => (json.start.load = 50)));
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
    ['0A-01', 10, 1e-4, 0.7802, 1e-3],
    ['0R-01', 18.509, 1e-5, 7.234954, 1e-5],
    ['0R-02', 18.49, 10 ** -3.5, 53.883776, 1e-5],
    ['0R-08', 10, 1e-7, 0.001, 1e-9],
  ])('%s: 動き出した直後にまた止まる瞬間を、刻みの上限によらず見つける', (_, degrees, less, micro, tolerance) => {
    const { engine, state } = balanced(degrees, less);
    for (const limit of [50, 25, 10, 1, 0.1]) {
      const { next, balance, events } = move(engine, state, LIMITS(limit));
      expect(Math.abs((next.time - state.time) * 1e6 - micro), `刻み ${limit} µs`).toBeLessThan(tolerance);
      expect(next.omega).toBe(0);
      expect(isStopped(engine, next)).toBe(true);
      expect(kinds(events)).toEqual(['stopped']);
      expect(isBalanced(balance)).toBe(true);
    }
  });

  it('0R-03: 点火の角度の手前で止まれば点火せず、ちょうどか先なら、点火してから速さが 0 になる', () => {
    const spark = 341.905991;
    const restAt = (rpm: number) => untilZero(kick(rpm)).angle;
    let low = 500;
    let high = 500.00001;
    for (;;) {
      const middle = (low + high) / 2;
      if (middle === low || middle === high) break;
      if (restAt(middle) < spark) low = middle;
      else high = middle;
    }
    const seen = new Set<string>();
    for (let k = -40; k <= 40; k += 1) {
      const rpm = high + k * 2 ** -44; // 500 の近くの、隣り合う数の間隔
      const gap = restAt(rpm) - spark;
      const engine = kick(rpm, { advance: 360 - spark });
      const { state, events } = run(engine, initialState(engine), ({ omega }) => omega === 0);
      const near = Math.sign(gap);
      seen.add(['手前', 'ちょうど', '先'][near + 1] as string);
      expect(state.chambers[0].fired, `差 ${gap}`).toBe(gap >= 0);
      expect(kinds(events).slice(-2), `差 ${gap}`).toEqual(gap >= 0 ? ['spark', 'reversed'] : ['bottom-dead-center', 'intake-close', 'reversed'].slice(-2));
    }
    expect([...seen].sort()).toEqual(['ちょうど', '先', '手前'].sort());
  });
});

describe('刻みの粗さ（ENG-05）', () => {
  it('標準の見本の、30 サイクル後の回転数の誤差が 0.001% 以下', () => {
    const after = (limits?: StepLimits) => rpmOf(run(idle, initialState(idle), ({ cycle }) => cycle === 30, limits).state);
    const fine = after({ angle: 0.25 / 8, time: 5e-5 / 8 });
    expect(Math.abs(after() / fine - 1)).toBeLessThan(1e-5);
    expect(fine).toBeCloseTo(955.607, 3); // 試作の値（付録 A.1）
  });

  it.each(SAMPLES)('%s の結末は、刻みを 1/4 にしても変わらない', (name) => {
    const engine = engineOf(sample(name));
    const ending = (limits?: StepLimits) => {
      const { events, halt } = run(engine, initialState(engine), ({ cycle }) => cycle >= 30, limits);
      return [halt, kinds(events).find((kind) => kind === 'reversed' || kind === 'stopped')];
    };
    expect(ending({ angle: 0.25 / 4, time: 5e-5 / 4 })).toEqual(ending());
  });
});

describe('エネルギーの収支（PHY-07）', () => {
  const off = (json: Json) => (json.start.spark = false);
  it.each([
    ...SAMPLES.map((name) => [name, sample(name)] as const),
    ['点火を切ったアイドル', changed('idle', off)] as const,
    ['点火を切ったキック', changed('kick-start', off)] as const,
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
