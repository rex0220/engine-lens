import { describe, expect, it } from 'vitest';
import { type ChamberState, type ControlChanges, createSession, type Engine, initialState, restoreState, type State } from '../src/engine';
import { checkRoundTrip, coldDiesel, copied, diesel, engineOf, isDeepFrozen, type Json, knocking, links, move, run, sample, withState } from './helpers';

const cold = (ratio: number, start: Json = {}): Engine =>
  engineOf(coldDiesel((json) => {
    json.cylinders[0].compressionRatio = ratio;
    Object.assign(json.start, start);
  }));
const at = (engine: Engine, angle: number): State => run(engine, initialState(engine), (state) => state.cycle === 0 && state.angle === angle).state;
/** 自然着火の値を書き換えた状態。 */
const lit = (state: State, changes: Partial<NonNullable<ChamberState['autoignition']>>, chamber: Partial<ChamberState> = {}, others: Partial<State> = {}): State =>
  withState(state, others, { ...chamber, autoignition: { ...state.chambers[0].autoignition!, ...changes } });
const passes = (engine: Engine, state: State): boolean => restoreState(engine, copied(state)) !== null;

const gasoline = engineOf(knocking());
const [starting, missing] = [cold(18), cold(10)];
const reference = at(gasoline, 360).chambers[0].autoignition?.reference ?? 0;
const injected = { angle: 350, age: 0.001 };
const flame = { age: 0.001, duration: 0.005 };

describe('自然着火のある状態の検査（SHR-02、設計書 7.3 の表、2bA-06・2bR-04）', () => {
  it.each<[string, Json, ControlChanges]>([
    ['ノッキング', knocking(), { advance: 20, throttle: 0.8 }],
    ['ディーゼルのアイドル', diesel(), { amount: 1, advance: 30 }],
    ['冷えた始動', coldDiesel(), { load: 2, injection: false }],
  ])('%s で作られる状態は、すべて通り、ビットまで同じで、前の記録とつながる', (_, json, change) => {
    const session = createSession(engineOf(json));
    const states = [session.current.state];
    for (let i = 0; i < 620 && session.step() === null; i += 1) {
      states.push(session.current.state);
      if (i === 200 && session.control(change)) states.push(session.current.state);
    }
    expect(checkRoundTrip(session.engine, states)).toBeGreaterThan(250);
  });

  /** 表の行ごとの、エンジンが作った状態と、1 か所だけ変えて断るもの */
  type Row = readonly [string, Engine, State, (state: State) => Readonly<Record<string, State>>];
  const rows: readonly Row[] = [
    ['ガソリン、点火の前', gasoline, at(gasoline, 345), (state) => ({
      '進みが 1': lit(state, { progress: 1 }),
      '進みが負': lit(state, { progress: -1e-9 }),
      '混合気の温度がある': lit(state, { reference }),
      '噴いたことになっている': lit(state, { injected }),
      '進みがあるのに、前の炎が残っている': withState(state, {}, { burn: flame }),
    })],
    ['ガソリン、炎が広がっている', gasoline, at(gasoline, 360), (state) => ({
      '点火していない': withState(state, {}, { fired: false }),
      '燃えていない': withState(state, {}, { burn: null }),
      '混合気の温度が無い': lit(state, { reference: null }),
      '混合気が熱すぎる': lit(state, { reference: 9000 }),
      '混合気が冷たすぎる': lit(state, { reference: 15 }),
      '進みが 1': lit(state, { progress: 1 }),
      '噴いたことになっている': lit(state, { injected }),
    })],
    ['ガソリン、一気に燃えている', engineOf(knocking((json) => (json.start.advance = 17))), at(engineOf(knocking((json) => (json.start.advance = 17))), 375), (state) => ({
      '燃える時間が 0.1 ミリ秒でない': withState(state, {}, { burn: { age: 5e-5, duration: 1.01e-4 } }),
      '点火していない': withState(state, {}, { fired: false }),
      '進みが 1 でない': lit(state, { progress: 0.999 }),
      '混合気の温度がある': lit(state, { reference }),
    })],
    ['ガソリン、燃え終わった', gasoline, at(gasoline, 390), (state) => ({
      '進みが 1 を超える': lit(state, { progress: 1 + 1e-12 }),
      '混合気の温度がある': lit(state, { reference }),
      '噴いたことになっている': lit(state, { injected }),
    })],
    ['ガソリン、前の回の燃焼が残っている', gasoline, lit(at(gasoline, 195), { progress: 0 }, { burn: flame }), (state) => ({
      '進みがある': lit(state, { progress: 0.1 }),
      '混合気の温度がある': lit(state, { reference }),
      '点火したのに、混合気の温度が無い': withState(state, {}, { fired: true }),
    })],
    ['軽油、まだ噴いていない', starting, at(starting, 345), (state) => ({
      '進みがある': lit(state, { progress: 0.1 }),
      '噴いたことになっている': lit(state, { injected }),
      '混合気の温度がある': lit(state, { reference }),
      '噴いていないのに、燃えている': withState(state, {}, { fired: true, burn: flame }),
    })],
    ['軽油、着火待ち', starting, at(starting, 360), (state) => {
      const waiting = state.chambers[0].autoignition!.injected!;
      return {
        '噴いていない': withState(state, {}, { fired: false }),
        '燃えている': withState(state, {}, { burn: flame }),
        '進みが 1': lit(state, { progress: 1 }),
        '混合気の温度がある': lit(state, { reference }),
        '燃料が 0': withState(state, {}, { fuel: 0 }),
        '噴いた角度が早すぎる': lit(state, { injected: { ...waiting, angle: 299.999 } }),
        '噴いた角度が遅すぎる': lit(state, { injected: { ...waiting, angle: 380.001 } }),
        '時間が負': lit(state, { injected: { ...waiting, age: -1e-9 } }),
        '時間が、状態の時刻より長い': lit(state, { injected: { ...waiting, age: state.time * 1.001 } }),
        '時間が 0 なのに、角度が違う': lit(state, { progress: 0, injected: { ...waiting, age: 0 } }),
        '排気弁が開いた後': withState(state, { angle: 510 }),
        '圧縮が始まる前': withState(state, { angle: 165 }),
        'ちょうど 180°': withState(state, { angle: 180 }),
      };
    }],
    ['軽油、燃えている', starting, at(starting, 375), (state) => ({
      '進みが 1 でない': lit(state, { progress: 0.999 }),
      '噴いていない': withState(state, {}, { fired: false }),
      '混合気の温度がある': lit(state, { reference }),
      '噴いた角度がまだある': lit(state, { injected }),
    })],
    ['軽油、燃え終わった', starting, at(starting, 555), (state) => ({
      '混合気の温度がある': lit(state, { reference }),
      '噴いた角度がまだある': lit(state, { injected }),
      '噴いていない': withState(state, {}, { fired: false }),
    })],
    ['軽油、付かなかった', missing, at(missing, 555), (state) => ({
      '進みが負': lit(state, { progress: -0.1 }),
      '混合気の温度がある': lit(state, { reference }),
      '噴いた角度がまだある': lit(state, { injected }),
      '燃えている': withState(state, {}, { burn: flame }),
      '噴いていない': withState(state, {}, { fired: false }),
    })],
    ['軽油、前の回の燃焼が残っている', starting, withState(at(starting, 195), {}, { burn: flame }), (state) => ({
      '進みがある': lit(state, { progress: 0.1 }),
      '噴いた角度がある': lit(state, { injected }),
      '混合気の温度がある': lit(state, { reference }),
    })],
  ];
  it.each(rows)('%s: そのままなら通り、1 か所だけ変えると断る', (_, engine, state, changes) => {
    const restored = restoreState(engine, copied(state));
    expect(restored).toEqual(state);
    expect(isDeepFrozen(restored)).toBe(true);
    const cases = { ...changes(state), '自然着火の値が無い': withState(state, {}, { autoignition: null }) };
    for (const [name, wrong] of Object.entries(cases)) expect(passes(engine, wrong), name).toBe(false);
  });

  it('噴いた瞬間（時間 0）は、噴いた角度にいて、進みが 0 のときだけ通る', () => {
    const engine = cold(18, { advance: 15 });
    const state = at(engine, 345);
    expect(state.chambers[0].autoignition).toEqual({ progress: 0, reference: null, injected: { angle: 345, age: 0 } });
    expect(passes(engine, state)).toBe(true);
    expect(passes(engine, lit(state, { progress: 1e-9 }))).toBe(false);
    expect(passes(engine, lit(state, { injected: { angle: 350, age: 0 } }))).toBe(false);
    expect(passes(engine, withState(state, { angle: 360 }))).toBe(false);
  });

  it('180° ちょうどでは、点火も噴射も済ませておらず、進みは 0', () => {
    for (const engine of [gasoline, starting]) {
      const state = at(engine, 180);
      expect(passes(engine, state)).toBe(true);
      expect(passes(engine, withState(state, {}, { fired: true }))).toBe(false);
      expect(passes(engine, lit(state, { progress: 0.01 }))).toBe(false);
      expect(passes(engine, withState(state, {}, { burn: flame }))).toBe(true); // 前の回の炎が残って、180° に着いた
    }
  });

  it('燃料の上限は、ガソリンなら吸気の割合、軽油なら噴ける上限', () => {
    for (const engine of [gasoline, starting]) {
      const state = at(engine, 345);
      const full = state.chambers[0].mass * engine.fuel.limit;
      expect([1, 1 + 1e-6].map((times) => passes(engine, withState(state, {}, { fuel: full * times })))).toEqual([true, false]);
    }
    expect(starting.fuel.limit).toBeCloseTo(1 / 20.3, 12);
    expect(gasoline.fuel.limit).toBe(gasoline.fuel.share);
  });

  it('操作は、その燃料のものが、過不足なくそろっているときだけ通る', () => {
    for (const [engine, other] of [[gasoline, starting], [starting, gasoline]] as const) {
      const state = at(engine, 345);
      const controls = { ...state.controls } as Json;
      expect(passes(engine, withState(state, { controls: { ...at(other, 345).controls } }))).toBe(false);
      expect(passes(engine, withState(state, { controls: { ...at(other, 345).controls, ...controls } }))).toBe(false);
      expect(passes(engine, withState(state, { controls: { ...controls, color: 1 } }))).toBe(false);
      for (const key of Object.keys(controls)) {
        const { [key]: removed, ...rest } = controls;
        expect(removed).toBeDefined();
        expect(passes(engine, withState(state, { controls: rest })), key).toBe(false);
      }
    }
  });

  it('数でないもの・有限でないものは、どこにあっても断る', () => {
    const [burning, waiting] = [at(gasoline, 360), at(starting, 360)];
    const wrongs = [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, '1', null, undefined];
    for (const wrong of wrongs as number[]) {
      expect(restoreState(gasoline, lit(burning, { progress: wrong })), String(wrong)).toBeNull();
      expect(restoreState(gasoline, lit(burning, { reference: wrong })), String(wrong)).toBeNull();
      const { injected: now } = waiting.chambers[0].autoignition!;
      for (const key of ['angle', 'age']) {
        const state = lit(waiting, { injected: { ...now!, [key]: wrong } });
        expect(restoreState(starting, state), `${key} = ${String(wrong)}`).toBeNull();
      }
    }
  });

  it('自然着火を計算しない定義では、値があれば断る', () => {
    const idle = engineOf(sample('idle-1'));
    const state = initialState(idle);
    expect(restoreState(idle, state)).toEqual(state);
    expect(restoreState(idle, withState(state, {}, { autoignition: { progress: 0, reference: null, injected: null } }))).toBeNull();
  });
});

describe('自然着火のある記録とのつながり（AD-22、設計書 7.3）', () => {
  /** 区間の初めと終わりの状態 */
  const section = (engine: Engine, angle: number) => {
    const before = at(engine, angle);
    return { engine, before, next: move(engine, before).next };
  };
  const near = 1 + 0.9e-6;
  const far = 1 + 1.1e-6;

  it('進みは 1e-6、温度と時間は割合で 1e-6 まで、差を許す。噴いた角度は、等しいことを求める', () => {
    const burning = section(gasoline, 345); // 点火は 346°
    const waiting = section(starting, 345); // 噴射は 350°
    const [{ autoignition: flamed }] = burning.next.chambers;
    const [{ autoignition: waited }] = waiting.next.chambers;
    if (flamed?.reference == null || waited?.injected == null) throw new Error('試したい様子になっていない');
    const { angle, age } = waited.injected;
    const allowed = ({ engine, before }: ReturnType<typeof section>, state: State): boolean => links(engine, before, state);
    for (const [share, expected] of [[1, true], [near, true], [far, false]] as const) {
      expect(allowed(burning, lit(burning.next, { progress: flamed.progress + share - 1 })), `進み ${share}`).toBe(expected);
      expect(allowed(burning, lit(burning.next, { reference: flamed.reference * share })), `温度 ${share}`).toBe(expected);
      expect(allowed(waiting, lit(waiting.next, { progress: waited.progress + share - 1 })), `軽油の進み ${share}`).toBe(expected);
      expect(allowed(waiting, lit(waiting.next, { injected: { angle, age: age * share } })), `時間 ${share}`).toBe(expected);
    }
    expect(allowed(waiting, lit(waiting.next, { injected: { angle: angle + 1e-9, age } }))).toBe(false);
  });

  it('いまの様子が違えば、数がどれほど近くても、つながらない', () => {
    // 軽油が燃え終わった区間。進みが 1 なら「燃え終わった」、1 よりわずかに小さければ「付かなかった」になる
    let before = at(starting, 375);
    while (move(starting, before).next.chambers[0].burn !== null) before = move(starting, before).next;
    const { next } = move(starting, before);
    expect(links(starting, before, next)).toBe(true);
    const missed = lit(next, { progress: 1 - 1e-9 });
    expect(passes(starting, missed)).toBe(true);
    expect(links(starting, before, missed)).toBe(false);
  });
});
