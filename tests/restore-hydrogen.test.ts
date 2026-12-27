import { describe, expect, it } from 'vitest';
import { type ChamberState, type ControlChanges, createSession, type Engine, initialState, inspect, restoreState, type State } from '../src/engine';
import { advance } from '../src/engine/section';
import { backfire, checkRoundTrip, copied, engineOf, hydrogen, isDeepFrozen, type Json, knocking, links, move, run, sample, withState } from './helpers';

const at = (engine: Engine, angle: number): State => run(engine, initialState(engine), (state) => state.cycle === 0 && state.angle === angle).state;
/** 着火の進みと、水素の値を書き換えた状態。 */
const put = (state: State, progress: number, mixture: Json = {}, chamber: Partial<ChamberState> = {}, others: Partial<State> = {}): State =>
  withState(state, others, { ...chamber, autoignition: { progress, reference: null, injected: null }, hydrogen: { ...state.chambers[0].hydrogen!, ...mixture } });
const passes = (engine: Engine, state: State): boolean => restoreState(engine, copied(state)) !== null;
const progressOf = (state: State): number => state.chambers[0].autoignition!.progress;
const straight = (json: Json): void => void (json.supply = 'direct');

const [cool, hot] = [engineOf(backfire((json) => (json.hotSpot = 500))), engineOf(backfire())];
const idle = engineOf(hydrogen());
const flame = { age: 0.0005, duration: 0.002 };

describe('水素の状態の検査（SHR-02、設計書 8.3 の表、2cA-05・2cA-06）', () => {
  it.each<[string, Json, ControlChanges]>([
    ['アイドル', hydrogen(), { throttle: 0.3, advance: 20 }],
    ['バックファイア', backfire(), { load: 2 }],
    ['直噴で、途中から火花を切る', backfire(straight), { spark: false }],
    ['直噴のキック', hydrogen((json) => (straight(json), (json.start.from = 'kick'), (json.intake.close = 180))), { throttle: 1 }],
  ])('%s で作られる状態は、すべて通り、ビットまで同じで、前の記録とつながる', (_, json, change) => {
    const session = createSession(engineOf(json));
    const states = [session.current.state];
    for (let i = 0; i < 620 && session.step() === null; i += 1) {
      states.push(session.current.state);
      if (i === 200 && session.control(change)) states.push(session.current.state);
    }
    expect(checkRoundTrip(session.engine, states)).toBeGreaterThan(400);
  });

  it('範囲の端を組み合わせた 128 通りの、すべての区間の終わりが通り、元と同じ値に戻る（2cA-05・2cA-06）', () => {
    let count = 0;
    for (const supply of ['port', 'direct']) for (const ratio of [4, 25]) for (const hotSpot of [200, 900]) for (const rpm of [100, 6000]) for (const throttle of [0, 1]) for (const ahead of [-20, 60]) for (const spark of [true, false]) {
      const engine = engineOf(hydrogen((json) => {
        Object.assign(json, { supply, hotSpot });
        json.cylinders[0].compressionRatio = ratio;
        Object.assign(json.start, { rpm, throttle, advance: ahead, spark });
      }));
      const states = [initialState(engine)];
      for (let i = 0; i < 144; i += 1) {
        const result = advance(engine, states.at(-1)!);
        if (result.type !== 'moved') break;
        states.push(result.next);
      }
      count += checkRoundTrip(engine, states);
    }
    expect(count).toBeGreaterThan(9500);
  });

  /** 表の行ごとの、エンジンが作った状態と、1 か所だけ変えて断るもの */
  type Row = readonly [string, Engine, State, (state: State) => Readonly<Record<string, State>>];
  const rows: readonly Row[] = [
    ['燃えておらず、吸気弁が開いている', cool, at(cool, 90), (state) => ({
      '進みが 1': put(state, 1),
      '進みが負': put(state, -1e-9),
      '進みがあるのに、水素が薄い': put(state, progressOf(state), {}, { fuel: state.chambers[0].mass * 0.0028 }),
      '進みがあるのに、水素が無い': put(state, progressOf(state), {}, { fuel: 0 }),
      '進みがあるのに、燃えている': put(state, progressOf(state), {}, { burn: flame }),
      '混合気の温度がある': withState(state, {}, { autoignition: { progress: 0, reference: 300, injected: null } }),
      '噴いたことになっている': withState(state, {}, { autoignition: { progress: 0, reference: null, injected: { angle: 80, age: 0.001 } } }),
    })],
    ['吸気弁が開いたまま、ちょうど 180°', cool, at(cool, 180), (state) => ({
      '点火したことになっている': withState(state, {}, { fired: true }),
      '進みが 1': put(state, 1),
    })],
    ['燃えておらず、吸気弁が閉じている', cool, at(cool, 345), (state) => ({
      '進みがある': put(state, 1e-9),
      '進みがあって、ちょうど閉じる角度': put(state, 1e-9, {}, {}, { angle: 220, omega: 0 }),
      '進みがあって、ちょうど開く角度': put(state, 1e-9, {}, {}, { angle: 710, omega: 0 }),
    })],
    ['濃い混合気を吸って、吸気弁が閉じている', idle, at(idle, 300), (state) => ({
      '進みがある': put(state, 1e-9),
      '進みがあって、ちょうど閉じる角度': put(state, 1e-9, {}, {}, { angle: 220, omega: 0 }),
      '進みがあって、ちょうど開く角度': put(state, 1e-9, {}, {}, { angle: 710, omega: 0 }),
    })],
    ['吸気中に火が付いて、燃えている', hot, at(hot, 45), (state) => ({
      '進みがある': put(state, 1e-9),
      '進みが 1': put(state, 1),
      '燃え終わる時間を過ぎている': withState(state, {}, { burn: { age: 0.01, duration: 0.01 } }),
    })],
  ];
  it.each(rows)('%s: そのままなら通り、1 か所だけ変えると断る', (_, engine, state, changes) => {
    const restored = restoreState(engine, copied(state));
    expect(restored).toEqual(state);
    expect(isDeepFrozen(restored)).toBe(true);
    const { mass, fuel, hydrogen: mixture } = state.chambers[0];
    const { autoignition } = state.chambers[0];
    const wrongs = {
      ...changes(state),
      '着火の進みの値が無い': withState(state, {}, { autoignition: null }),
      '水素の値が無い': withState(state, {}, { hydrogen: null }),
      '燃えた後のガスが負': withState(state, {}, { hydrogen: { ...mixture!, burned: -1e-12 } }),
      '燃えた後のガスが多すぎる': put(state, 0, { burned: (mass - 35.3 * fuel) * (1 + 1e-6) + mass * 1e-6 }),
      '水素が多すぎる': put(state, 0, {}, { fuel: ((mass - mixture!.burned) / 35.3) * (1 + 1e-6) + mass * 1e-6 }),
      '印が、3 つのどれでもない': withState(state, {}, { hydrogen: { ...mixture!, lit: 'lit' as 'none' } }),
      '印が無い': withState(state, {}, { hydrogen: { burned: mixture!.burned } as NonNullable<ChamberState['hydrogen']> }),
    };
    for (const [name, wrong] of Object.entries(wrongs)) expect(passes(engine, wrong), name).toBe(false);
    for (const lit of ['none', 'returning', 'settled'] as const) expect(passes(engine, withState(state, {}, { autoignition, hydrogen: { ...mixture!, lit } })), lit).toBe(true);
  });

  it('進みがあるときの濃さは、割合で 1e-6 まで許す。別の機械の丸めの分', () => {
    const state = at(cool, 90);
    /** 水素の体積の割合が `share` になる量 */
    const thin = (share: number): State => {
      const { mass, hydrogen: mixture } = state.chambers[0];
      // 割合 = 4124 f / (287 m + 3837 f + 50 b) を、f について解く
      const fuel = (share * (287 * mass + 50 * mixture!.burned)) / (4124 - 3837 * share);
      const made = put(state, 0.1, {}, { fuel });
      expect(inspect(cool, made).hydrogen?.share).toBeCloseTo(share, 12);
      return made;
    };
    expect([1, 1 - 0.9e-6, 1 - 1.1e-6].map((times) => passes(cool, thin(0.04 * times)))).toEqual([true, true, false]);
    expect(passes(cool, put(thin(0.03), 0))).toBe(true);
  });

  it('ほとんどが燃えた後のガスでも、丸めだけで断らない（2cA-06）', () => {
    const state = at(cool, 345);
    const { mass } = state.chambers[0];
    for (const fuel of [0, mass * 1e-12, mass * 1e-9]) expect(passes(cool, put(state, 0, { burned: mass - 35.3 * fuel }, { fuel })), String(fuel)).toBe(true);
  });

  it('温度は、成分から求めた気体定数で調べる', () => {
    const state = at(cool, 345);
    const { volume } = cool.chambers[0].shapeAt(345);
    // 水素が多いほど、同じエネルギーでも冷たい。空気なら 50 K を超え、理論混合気なら下回る
    const [mass, pressure] = [(2e5 * volume) / (340 * 50), 2e5];
    const made = (fuel: number, burned: number) => put(state, 0, { burned }, { mass, energy: (pressure * volume) / 0.35, fuel });
    expect(inspect(cool, made(0, 0)).temperature).toBeCloseTo((340 / 287) * 50, 9);
    expect([made(0, 0), made(mass / 35.3, 0)].map((each) => passes(cool, each))).toEqual([true, false]);
  });

  it('数でないもの・有限でないものは、どこにあっても断る', () => {
    const state = at(hot, 45);
    for (const wrong of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, '1', null, undefined] as number[]) {
      expect(restoreState(hot, withState(state, {}, { hydrogen: { burned: wrong, lit: 'none' } })), String(wrong)).toBeNull();
      expect(restoreState(hot, put(state, wrong)), String(wrong)).toBeNull();
    }
    for (const wrong of [0, null, undefined, 'None']) expect(restoreState(hot, withState(state, {}, { hydrogen: { burned: 0, lit: wrong as 'none' } }))).toBeNull();
  });

  it('水素でない定義では、水素の値があれば断る。操作は、ガソリンと同じものだけ', () => {
    for (const json of [sample('idle-1'), knocking()]) {
      const engine = engineOf(json);
      const state = initialState(engine);
      expect(restoreState(engine, state)).toEqual(state);
      expect(restoreState(engine, withState(state, {}, { hydrogen: { burned: 0, lit: 'none' } }))).toBeNull();
    }
    const state = initialState(hot);
    expect(passes(hot, withState(state, { controls: { amount: 1, load: 0, advance: 5, injection: true } }))).toBe(false);
  });
});

describe('水素の記録とのつながり（AD-22、設計書 8.3）', () => {
  const near = 1 + 0.9e-6;
  const far = 1 + 1.1e-6;
  it('進みは 1e-6、燃えた後のガスは質量に対して 1e-6 まで、差を許す。印は、等しいことを求める', () => {
    const before = at(cool, 90);
    const { next } = move(cool, before);
    const [{ mass, autoignition, hydrogen: mixture }] = next.chambers;
    for (const [share, expected] of [[1, true], [near, true], [far, false]] as const) {
      expect(links(cool, before, put(next, autoignition!.progress + share - 1)), `進み ${share}`).toBe(expected);
      expect(links(cool, before, put(next, autoignition!.progress, { burned: mixture!.burned + mass * (share - 1) })), `燃えた後のガス ${share}`).toBe(expected);
    }
    for (const lit of ['returning', 'settled']) expect(links(cool, before, put(next, autoignition!.progress, { lit })), lit).toBe(false);
  });

  it('操作だけが違う記録は、水素の値も印も同じときだけ、操作の記録とみなす', () => {
    const state = at(hot, 45);
    const controls = { ...state.controls, load: 3 };
    expect(links(hot, state, withState(state, { controls }))).toBe(true);
    const mixture = state.chambers[0].hydrogen!;
    expect(links(hot, state, withState(state, { controls }, { hydrogen: { ...mixture, lit: 'settled' } }))).toBe(false);
    expect(links(hot, state, withState(state, { controls }, { hydrogen: { ...mixture, burned: mixture.burned * (1 + 1e-15) } }))).toBe(false);
  });
});
