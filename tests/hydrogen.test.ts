import { describe, expect, it } from 'vitest';
import { AMBIENT, type ControlChanges, createSession, type Engine, initialState, inspect, isHydrogen, type State, trace, valveAreaAt, withControls } from '../src/engine';
import { directInjection } from '../src/engine/injection';
import { advance, type EngineEvent } from '../src/engine/section';
import { backfire, CYCLE, diesel, engineOf, held, hydrogen, isBalanced, type Json, knocking, move, problems, rateOf, rpmOf, run, sample, totalAngle, withState, ZERO } from './helpers';

const mg = (kg: number): number => kg * 1e6;
const named = <K extends EngineEvent['kind']>(events: readonly EngineEvent[], kind: K) => events.filter((event): event is EngineEvent & { readonly kind: K } => event.kind === kind);
/** 直噴に替える */
const direct = (json: Json): void => void (json.supply = 'direct');
const changing = (...changes: readonly ((json: Json) => void)[]) => (json: Json): void => changes.forEach((change) => change(json));
const start = (values: Json) => (json: Json): void => void Object.assign(json.start, values);
const hot = (celsius: number) => (json: Json): void => void (json.hotSpot = celsius);
/** 区間ごとの、初めの状態と結果。終わるか、`count` 区間まで。 */
function sections(engine: Engine, count: number, from = initialState(engine)) {
  const found: { from: State; next: State; events: readonly EngineEvent[]; returned: number }[] = [];
  for (let state = from; found.length < count;) {
    const result = advance(engine, state);
    if (result.type !== 'moved') break;
    expect(isBalanced(result.balance)).toBe(true); // PHY-07。直噴で入れた水素も、出入りしたガスに入る
    found.push({ from: state, next: result.next, events: result.events, returned: result.returned[0] ?? NaN });
    state = result.next;
  }
  return found;
}
const content = (state: State) => {
  const { hydrogen: mixture, autoignition, ...rest } = state.chambers[0];
  if (mixture === null || autoignition === null) throw new Error('水素の状態ではない');
  return { ...rest, ...mixture, progress: autoignition.progress };
};
const reach = (engine: Engine, angle: number, from = initialState(engine)): State => run(engine, from, (state) => totalAngle(state) >= angle).state;

describe('水素の定義（DEF-12・DEF-14、設計書 8.3）', () => {
  it('入れ方と、熱い所の温度を、必ず書く。ほかの燃料の項目は書けない', () => {
    expect([hydrogen(), hydrogen(direct), backfire()].map((json) => problems(json))).toEqual([[], [], []]);
    expect(isHydrogen(engineOf(hydrogen()))).toBe(true);
    expect([knocking(), diesel(), sample('idle-1')].map((json) => isHydrogen(engineOf(json)))).toEqual([false, false, false]);
    const without = (key: string) => problems(hydrogen((json) => void delete json[key]));
    expect([without('supply'), without('hotSpot')]).toEqual([['error supply'], ['error hotSpot']]);
    const wrongs: readonly (readonly [string, Json])[] = [
      ['supply', 'PORT'], ['supply', null], ['hotSpot', 199.999], ['hotSpot', 900.001], ['hotSpot', '400'], ['octane', 90], ['wallTemperature', 147],
    ];
    for (const [key, value] of wrongs) expect(problems(hydrogen((json) => void (json[key] = value))), `${key} ${value}`).toEqual([`error ${key}`]);
    for (const value of [200, 900]) expect(problems(hydrogen(hot(value)))).toEqual([]);
    for (const [key, value] of [['amount', 1], ['injection', true]] as const) expect(problems(hydrogen(start({ [key]: value })))).toEqual([`error start.${key}`]);
    expect(problems(hydrogen((json) => void delete json.intake.throttleArea))).toEqual(['error intake.throttleArea']);
  });

  it('入れ方と、熱い所の温度は、ほかの燃料の定義には書けない', () => {
    for (const json of [sample('idle-1'), knocking(), diesel()]) {
      expect(problems({ ...json, supply: 'port' })).toEqual(['error supply']);
      expect(problems({ ...json, hotSpot: 400 })).toEqual(['error hotSpot']);
    }
  });

  it('操作は、ガソリンと同じ', () => {
    const state = initialState(engineOf(hydrogen()));
    expect(state.controls).toEqual({ throttle: 0.124, load: 0, advance: 5, spark: true });
    expect(withControls(state, { throttle: 1, spark: false }).controls).toEqual({ throttle: 1, load: 0, advance: 5, spark: false });
    for (const wrong of [{ amount: 0.5 }, { injection: true }] as ControlChanges[]) expect(() => withControls(state, wrong)).toThrow(RangeError);
  });

  it('水素でない定義には、何も足していない（SHR-05）', () => {
    for (const json of [sample('idle-1'), knocking(), diesel()]) {
      const engine = engineOf(json);
      const state = initialState(engine);
      const { returned, next } = move(engine, state);
      expect([state.chambers[0].hydrogen, next.chambers[0].hydrogen, inspect(engine, state).hydrogen, returned, trace(engine, state)?.returned]).toEqual([null, null, null, [null], [null]]);
    }
  });
});

describe('水素だけの計算（SHR-05、2cC-02）', () => {
  it('ガソリンと軽油では、吸気側へ出ている間も、燃えた後のガスと、吸気側へ出た量を、足していない', () => {
    /** 吸気弁が開き、大気圧の 2 倍のガスが吸気側へ出ていく瞬間の、変わる速さ */
    const flowOut = (json: Json, burn: { readonly age: number; readonly duration: number } | null) => {
      const engine = engineOf(json);
      const { angle, omega, chambers: [{ mass, energy }], controls } = withState(initialState(engine), { angle: 100, omega: 100 });
      const scale = (2 * AMBIENT.pressure) / inspect(engine, withState(initialState(engine), { angle: 100, omega: 100 })).pressure;
      return rateOf(engine, controls, 1, burn)({ ...ZERO, angle, omega, mass: mass * scale, energy: energy * scale, fuel: mass * 0.01 }, 0);
    };
    for (const burn of [null, { age: 0.001, duration: 0.004 }]) {
      for (const json of [sample('idle-1'), knocking(), diesel()]) {
        const rates = flowOut(json, burn);
        expect([rates.mass < 0, rates.burned, rates.back]).toEqual([true, 0, 0]);
      }
      const rates = flowOut(backfire(), burn);
      expect(rates.back).toBeGreaterThan(0);
      expect(rates.back).toBeCloseTo(-rates.mass, 12); // 100° では、開いているのは吸気弁だけ
    }
  });
});

describe('ガスの成分（PHY-14、AD-38）', () => {
  it('吸気管への噴射のキックは、体積の 29.5% が水素の理論混合気から始まる。空気の体積は、そのぶん減る', () => {
    const [port, straight, gasoline] = [hydrogen(start({ from: 'kick' })), hydrogen(changing(direct, start({ from: 'kick' }))), sample('kick-start-1')].map((json) => engineOf(json)) as [Engine, Engine, Engine];
    const { hydrogen: mixture, pressure, temperature } = inspect(port, initialState(port));
    expect(mixture?.share).toBeCloseTo(0.295, 3);
    expect(pressure).toBeCloseTo(AMBIENT.pressure, 6);
    expect(temperature).toBeCloseTo(300, 9);
    const state = content(initialState(port));
    expect(state.mass / state.fuel).toBeCloseTo(35.3, 10);
    expect(state).toMatchObject({ burned: 0, lit: 'none', progress: 0, fired: false, burn: null });
    // 体積の割合は、分子の数の割合。水素 2.016 g/mol、空気は 8.314 / 287
    const [fuelMoles, airMoles] = [1 / 2.016, 34.3 / (8314 / 287)];
    expect(mixture?.share).toBeCloseTo(fuelMoles / (fuelMoles + airMoles), 4);

    const air = inspect(straight, initialState(straight)).hydrogen;
    expect(air?.share).toBe(0);
    expect((mixture?.air ?? 0) / (air?.air ?? 1)).toBeCloseTo(1 - 0.295, 3);
    expect(air?.air).toBeCloseTo((initialState(gasoline).chambers[0].mass * AMBIENT.temperature) / 300, 12);
  });

  it('運転中の始めは、800 K の、燃えた後のガスだけ', () => {
    for (const json of [hydrogen(), hydrogen(direct)]) {
      const engine = engineOf(json);
      const state = content(initialState(engine));
      expect([state.burned, state.fuel]).toEqual([state.mass, 0]);
      expect(inspect(engine, initialState(engine))).toMatchObject({ hydrogen: { share: 0, air: 0 } });
      expect(inspect(engine, initialState(engine)).temperature).toBeCloseTo(800, 9);
      const volume = engine.chambers[0].shapeAt(0).volume;
      expect(state.mass).toBeCloseTo((AMBIENT.pressure * volume) / (337 * 800), 15);
    }
  });

  it('弁が閉じている間に燃えると、水素 1 kg と空気 34.3 kg が、燃えた後のガス 35.3 kg になる。全体の質量は変わらない', () => {
    const engine = engineOf(hydrogen());
    const [before, after] = [reach(engine, 345), reach(engine, 435)];
    const [a, b] = [content(before), content(after)];
    const used = a.fuel - b.fuel;
    expect(b.mass).toBe(a.mass);
    expect(used / a.fuel).toBeCloseTo(1 - Math.exp(-5), 6);
    expect((b.burned - a.burned) / used).toBeCloseTo(35.3, 6);
    expect(((inspect(engine, before).hydrogen?.air ?? 0) - (inspect(engine, after).hydrogen?.air ?? 0)) / used).toBeCloseTo(34.3, 6);
  });

  // 付録 F.2。回転数を保った 12 サイクル目の、点火のときの空気（mg）と、そのサイクルの熱（J）。ガソリンの空気は、燃料の 14.7 倍
  it.each<[string, number, readonly (readonly [number, number])[]]>([
    ['1,000 rpm・全開', 1, [[228.0, 542], [174.0, 484], [243.6, 677]]],
    ['1,000 rpm・絞り 12.4%', 0.124, [[45.5, 108], [40.2, 112], [48.7, 135]]],
  ])('%s: 吸気管への噴射では空気が減り、直噴では減らない', (_, throttle, rows) => {
    const engines = [sample('idle-1'), hydrogen(), hydrogen(direct)].map((json) => held({ ...json, start: { ...json.start, rpm: 1000, throttle, load: 0, advance: 5 } }));
    engines.forEach((engine, i) => {
      const from = run(engine, initialState(engine), ({ cycle }) => cycle === 11).state;
      let heat = 0;
      let air = 0;
      for (let state = from; state.cycle === 11; ) {
        const { next, balance, events } = move(engine, state);
        heat += balance.chambers[0].burnHeat;
        if (named(events, 'spark').length > 0) air = i === 0 ? state.chambers[0].fuel * 14.7 : (inspect(engine, state).hydrogen?.air ?? 0);
        state = next;
      }
      expect(mg(air)).toBeCloseTo(rows[i]![0], 0);
      expect(heat).toBeCloseTo(rows[i]![1], -0.5);
    });
  });
});

describe('直噴（AD-39、DEF-14、PHY-07、2cA-02）', () => {
  it('吸気弁が閉じた瞬間に、いまある空気を、残りの水素と合わせて燃やし切る量を噴く。圧力は約 1.4 倍になる', () => {
    const engine = engineOf(backfire(direct));
    const from = reach(engine, 210);
    const points = trace(engine, from)!.points;
    const at = points.findIndex(({ state }) => state.angle === 220);
    const [before, after] = [points[at]!, points[at + 1]!];
    expect([after.elapsed, after.state.angle]).toEqual([before.elapsed, 220]);
    const [[close, injection]] = [move(engine, from).events];
    expect([close?.kind, injection?.kind, injection?.angle, injection?.cylinder]).toEqual(['intake-close', 'injection', 220, 0]);
    const injected = injection?.kind === 'injection' ? injection.injected : 0;
    const [a, b] = [content(before.state), content(after.state)];
    expect(a.fuel).toBe(0);
    expect(b.fuel).toBe(injected);
    expect(b.mass - a.mass).toBeCloseTo(injected, 18);
    expect(injected).toBeCloseTo((a.mass - a.burned) / 34.3, 15);
    // 300 K の水素の、エンタルピー（比熱比 1.35、気体定数 4,124）
    expect((b.energy - a.energy) / injected).toBeCloseTo(((4124 * 1.35) / 0.35) * 300, 0);
    expect(inspect(engine, before.state).pressure / 1e6).toBeCloseTo(0.1, 3);
    expect(inspect(engine, after.state).pressure / 1e6).toBeCloseTo(0.142, 3);
    expect(b).toMatchObject({ fired: false, burn: null, progress: 0 });
  });

  it.each([[150, 9.536, 0], [180, 9.536, 0], [180.5, 9.536, 1], [220, 9.356, 1]])('吸気弁が %d° で閉じるキックでも、最初の火花のときに水素が %d mg ある', (close, milligrams, injections) => {
    const engine = engineOf(hydrogen(changing(direct, start({ from: 'kick', rpm: 1500, throttle: 1 }), (json) => void (json.intake.close = close))));
    const before = initialState(engine);
    expect(inspect(engine, before).pressure / 1e6).toBeCloseTo(injections === 0 ? 0.159 : 0.101, 3);
    const found = sections(engine, 36);
    const at = found.findIndex(({ events }) => named(events, 'spark').length > 0);
    expect(mg(content(found[at]!.from).fuel)).toBeCloseTo(milligrams, 3);
    expect(found.slice(0, at).flatMap(({ events }) => named(events, 'injection'))).toHaveLength(injections);
  });

  it('点火を切っても噴く。水素が残っていれば、そのぶん少なく噴き、上限まで残っていれば、噴かず、できごとも出さない', () => {
    const engine = engineOf(backfire(changing(direct, start({ spark: false }))));
    const from = reach(engine, 210);
    const tried = (state: State) => named(move(engine, state).events, 'injection')[0]?.injected ?? null;
    const usual = tried(from) ?? 0;
    expect(usual).toBeGreaterThan(5e-6);
    const { mass, burned } = content(from);
    const full = (mass - burned) / 35.3; // 空気の一部を水素に替えて、理論混合気にする量
    expect(tried(withState(from, {}, { fuel: full / 2 }))! / usual).toBeCloseTo(0.5, 1);
    expect(tried(withState(from, {}, { fuel: full * 1.01 }))).toBeNull();
    // 噴いた後に、逆向きに通っても噴かない。また正転で閉じても、もう空きが無い
    const closed = move(engine, from).next;
    const back = move(engine, withState(closed, { omega: -closed.omega }));
    expect(back.events.map(({ kind }) => kind)).toEqual(['intake-open']);
    const again = tried(withState(back.next, { omega: closed.omega }));
    expect((again ?? 0) / usual).toBeLessThan(0.1); // 開いている間に出入りしたぶんだけ
  });
});

describe('直噴の、噴かないとき（AD-39）', () => {
  it('空気が残っていないか、足りない量が 10 億分の 1 より少なければ、噴かない', () => {
    const { gas, fuel } = engineOf(hydrogen(direct));
    const [air, full] = [3.43e-4, 1e-5];
    const tried = (left: number) => directInjection(gas, fuel, { mass: air + left, energy: 100, fuel: left, hydrogen: { burned: 0 } })?.injected ?? null;
    expect(tried(0)).toBeCloseTo(full, 18);
    expect(tried(full * (1 - 2e-9)) ?? 0).toBeGreaterThan(0);
    for (const left of [full * (1 - 0.5e-9), full, full * 1.1]) expect(tried(left)).toBeNull();
    expect(directInjection(gas, fuel, { mass: 1e-4, energy: 100, fuel: 0, hydrogen: { burned: 1e-4 } })).toBeNull();
  });

  it('逆回転で、吸気弁の開く角度を通って閉じても、噴かない', () => {
    const engine = engineOf(hydrogen(direct));
    const from = reach(engine, 720 + 15);
    const found = sections(engine, 3, withState(from, { omega: -from.omega }));
    const events = found.flatMap((each) => each.events);
    expect(named(events, 'intake-close').map(({ angle }) => angle)).toEqual([710]);
    expect(named(events, 'injection')).toEqual([]);
    expect(content(found.at(-1)!.next).fuel).toBeLessThanOrEqual(content(from).fuel);
  });
});

describe('熱い所での着火（PHY-15、AD-41〜43）', () => {
  it('着火の遅れは、1.5e-10 × exp(14500 / 熱い所の温度) 秒。圧力とガスの温度によらない（PHY-11）', () => {
    for (const [celsius, milliseconds] of [[400, 340], [500, 20.9], [600, 2.44], [700, 0.444], [900, 0.035]] as const) {
      const { ignitionDelay } = engineOf(hydrogen(hot(celsius)));
      const expected = 1.5e-10 * Math.exp(14500 / (celsius + 273.15));
      for (const [pressure, temperature] of [[1e4, 300], [5e6, 3000]] as const) expect(ignitionDelay!(pressure, temperature) / expected).toBeCloseTo(1, 12);
      expect((expected * 1000) / milliseconds).toBeCloseTo(1, 1);
    }
  });

  it('足し上げるのは、吸気弁が開き、燃えておらず、水素が体積の 4% 以上の間だけ。進みは、時間 ÷ 遅れ', () => {
    for (const json of [hydrogen(), backfire(hot(500)), backfire(), backfire(hot(900))]) {
      const engine = engineOf(json);
      const delay = engine.ignitionDelay!(0, 0);
      let gathered = 0;
      let state = initialState(engine);
      for (let i = 0; i < 96; i += 1) {
        let last = state;
        const result = advance(engine, state, undefined, ({ state: now }) => {
          const [a, b] = [content(last), content(now)];
          const span = now.time - last.time;
          const middle = (last.angle + now.angle) / 2;
          if (b.progress > a.progress) {
            gathered += 1;
            expect((b.progress - a.progress) / (span / delay)).toBeCloseTo(1, 5);
            expect(valveAreaAt(engine.chambers[0].intake, middle, CYCLE)).toBeGreaterThan(0);
            expect([a.burn, b.burn]).toEqual([null, null]);
            for (const each of [last, now]) expect(inspect(engine, each).hydrogen?.share).toBeGreaterThan(0.04 * (1 - 2e-9));
          } else if (span > 0 && b.progress === a.progress) {
            // 足していないのは、弁が閉じているか、燃えているか、薄いとき
            const isIdle = valveAreaAt(engine.chambers[0].intake, middle, CYCLE) === 0 || a.burn !== null || (inspect(engine, last).hydrogen?.share ?? 0) < 0.04;
            expect(isIdle, `${last.angle}`).toBe(true);
          } else if (b.progress < a.progress) expect(b.progress).toBe(0);
          last = now;
        });
        if (result.type !== 'moved') break;
        state = result.next;
      }
      expect(gathered).toBeGreaterThan(10); // 400 ℃ でも、進みは 0 より大きくなる
    }
  });

  it('読み出しの着火の遅れは、足し上げている間だけ', () => {
    const engine = engineOf(backfire(hot(500)));
    const told = (angle: number) => inspect(engine, reach(engine, angle)).autoignition;
    expect(told(90)).toMatchObject({ delay: engine.ignitionDelay!(0, 0), endGas: null });
    expect(told(90)?.progress).toBeGreaterThan(0.1);
    for (const angle of [0, 225, 360, 540]) expect(told(angle)).toEqual({ progress: 0, delay: null, endGas: null });
  });

  it.each([[400, 0.056], [500, 0.912]])('%d ℃ でも、180° では進みが %d のまま続き、`fired` は偽に戻る（2cA-05）', (celsius, progress) => {
    const engine = engineOf(backfire(hot(celsius)));
    const state = reach(engine, 180);
    expect(content(state).progress).toBeCloseTo(progress, 3);
    const later = sections(engine, 3, state); // 220° まで
    expect(later[0]!.next.angle === 195 && content(later[0]!.next).progress > progress).toBe(true);
    expect(later.flatMap(({ events }) => named(events, 'intake-ignition'))).toHaveLength(celsius === 500 ? 1 : 0);
    const second = reach(engine, 720 + 180);
    expect([content(reach(engine, 720 + 165)).fired, content(second).fired]).toEqual([true, false]);
  });

  /** 90° で、作動室の圧力が高く、出ていくだけの状態。水素の量だけを変える（付録 F.6） */
  const leaving = (engine: Engine, fuel: number): State =>
    withState(initialState(engine), { angle: 90, omega: 50 * Math.PI }, { mass: 0.00020892168930629324, energy: 160.92939267707612, fuel, hydrogen: { burned: 0, lit: 'none' } });

  it('水素がちょうど 4% で、出ていくだけのとき、着火の遅れのとおりに 90.315° で付く。薄ければ付かない（2cA-01、AD-43）', () => {
    const engine = engineOf(backfire(hot(900)));
    const lit = (fuel: number) => named(move(engine, leaving(engine, fuel)).events, 'intake-ignition').map(({ angle }) => angle)[0] ?? null;
    const share = (fuel: number) => inspect(engine, leaving(engine, fuel)).hydrogen?.share ?? 0;
    const [below, exact, above] = [6.040571495008829e-7, 6.040571495008831e-7, 6.040571495008833e-7];
    expect(share(exact)).toBe(0.04);
    expect(share(below)).toBeLessThan(0.04);
    expect(share(above)).toBeGreaterThan(0.04);
    for (const fuel of [exact, above, 6.05e-7]) expect(lit(fuel)).toBeCloseTo(90.315, 3);
    expect(lit(6.03e-7)).toBeNull();
    expect(lit(below) ?? 95).toBeGreaterThan(90.4); // 境目のすぐ下では、丸めで途中から届くことがある（8.3 の「残ること」）
  });

  it('ちょうど 4% で出ていくだけなら、丸めで境目を行き来しても、足し上げは止まらない（2cA-01）', () => {
    const engine = engineOf(backfire(hot(900)));
    for (let k = 0; k < 80; k += 1) {
      const mass = 0.0002 * (1 + k / 200);
      const made = (fuel: number) => withState(leaving(engine, fuel), {}, { mass });
      const share = (fuel: number) => inspect(engine, made(fuel)).hydrogen!.share;
      // 割合が 4% 以上になる、いちばん少ない量
      let fuel = (0.04 * 287 * mass) / (4124 - 3837 * 0.04);
      while (share(fuel) >= 0.04) fuel *= 1 - Number.EPSILON;
      while (share(fuel) < 0.04) fuel *= 1 + Number.EPSILON;
      const [fire] = named(move(engine, made(fuel)).events, 'intake-ignition');
      expect(fire?.angle, `${k}`).toBeCloseTo(90.315, 2);
    }
  });

  it('吸気弁の閉じる角度が目盛りに乗っていても、着いたときには、進みは 0 に戻っている', () => {
    for (const close of [195, 225]) {
      const engine = engineOf(backfire(changing(hot(400), (json) => void (json.intake.close = close))));
      const from = reach(engine, close - 15);
      expect(content(from).progress).toBeGreaterThan(0.03);
      const { next } = move(engine, from);
      expect([next.angle, content(next).progress]).toEqual([close, 0]);
      const { points } = trace(engine, from)!;
      expect(points.slice(-2).map(({ state }) => content(state).progress > 0)).toEqual([true, false]);
    }
  });

  it('薄くなったら、進みは 0 に戻り、また濃くなれば、初めから足す', () => {
    const engine = engineOf(backfire(hot(500)));
    const from = reach(engine, 90);
    expect(content(from).progress).toBeGreaterThan(0.1);
    const { mass } = content(from);
    // 水素を 4% のすぐ下にする。混合気を吸い込むので、この区間の中で、また 4% を越える
    const thin = withState(from, {}, { fuel: mass * 0.0028, hydrogen: { burned: mass * 0.9, lit: 'none' } });
    expect(inspect(engine, thin).hydrogen?.share).toBeLessThan(0.04);
    const { points, next } = trace(engine, thin)!;
    expect(points.slice(0, 2).map(({ elapsed, state }) => [elapsed, content(state).progress])).toEqual([[0, content(from).progress], [0, 0]]);
    const delay = engine.ignitionDelay!(0, 0);
    expect(inspect(engine, next).hydrogen?.share).toBeGreaterThan(0.04);
    const gathered = content(next).progress * delay;
    expect(gathered).toBeGreaterThan(0);
    expect(gathered).toBeLessThan(next.time - thin.time);
  });
});

describe('バックファイア（PHY-15、AD-45）', () => {
  // 付録 F.3 の 1 サイクル目
  const FIRES = [[31.166, 18.5, 0.082], [77.88, 18.3, 0.065], [134.192, 13.4, 0.073], [204.129, 8.3, 0.089]] as const;

  it('1 回の吸気に 4 回火が付き、圧縮の前に燃えてしまう。火花はその後も出るが、燃える水素はほとんど無い', () => {
    const engine = engineOf(backfire());
    const found = sections(engine, 48);
    const fires = found.flatMap(({ events }) => named(events, 'intake-ignition'));
    expect(fires).toHaveLength(FIRES.length);
    FIRES.forEach(([angle, percent], i) => {
      expect(fires[i]?.angle).toBeCloseTo(angle, 3);
      expect((fires[i]?.hydrogen ?? 0) * 100).toBeCloseTo(percent, 1);
      expect(fires[i]?.cylinder).toBe(0);
    });
    const pressures: number[] = [];
    for (const { from } of found) {
      const { points } = trace(engine, from)!;
      points.forEach(({ state }, k) => {
        if (content(state).burn?.age === 0 && state.angle < 220) pressures.push(inspect(engine, state).pressure / 1e6, content(points[k - 1]!.state).progress);
      });
    }
    FIRES.forEach(([, , pressure], i) => {
      expect(pressures[2 * i]).toBeCloseTo(pressure, 3);
      expect(pressures[2 * i + 1]).toBe(1); // 付く直前の点
    });
    const spark = found.find(({ events }) => named(events, 'spark').length > 0);
    expect(spark?.from.angle).toBe(345);
    expect(content(spark!.from)).toMatchObject({ fired: false }); // 吸気中の着火では、済んだことにならない
    expect(mg(content(spark!.from).fuel)).toBeLessThan(0.02);
    expect(rpmOf(found.at(-1)!.next)).toBeLessThan(1500);
  });

  it('付いた後は、水素の速さで燃え、燃え切ると、また足し上げる', () => {
    const engine = engineOf(backfire());
    const { points } = trace(engine, reach(engine, 30))!;
    const lit = points.find(({ state }) => content(state).burn?.age === 0)!.state;
    const { burn, progress, lit: mark } = content(lit);
    expect([progress, mark]).toEqual([0, 'returning']);
    // 3,000 rpm で 20°、回転数の 0.26 乗に比例
    expect((burn?.duration ?? 0) * 6 * rpmOf(lit)).toBeCloseTo(20 * (rpmOf(lit) / 3000) ** 0.26, 9);
    const kinds = sections(engine, 48).flatMap(({ events }) => events.map(({ kind }) => kind)).filter((kind) => kind === 'intake-ignition' || kind === 'burn-end' || kind === 'spark');
    expect(kinds.slice(0, 8)).toEqual(['intake-ignition', 'burn-end', 'intake-ignition', 'burn-end', 'intake-ignition', 'burn-end', 'intake-ignition', 'burn-end']);
  });

  /** 0.1 mg 以上戻って「バックファイア」と書く区間の数と、火の付いた回数（付録 F.7） */
  it.each<[string, number, number, Json]>([
    ['そのまま', 67, 128, backfire()],
    ['直噴に替え、火花を切って始める', 13, 25, backfire(changing(direct, start({ spark: false })))],
    ['直噴・700 ℃ に替え、火花を切って始める', 13, 30, backfire(changing(direct, hot(700), start({ spark: false })))],
    ['500 ℃ に替える', 18, 56, backfire(hot(500))],
    ['アイドルを直噴・600 ℃ に替え、火花を切って始める', 6, 14, hydrogen(changing(direct, hot(600), start({ spark: false })))],
  ])('%s: 止まるまでに %d 回付き、書く区間は %d（2cR-02）', (_, fires, spans, json) => {
    const found = sections(engineOf(json), 2000);
    expect(found.at(-1)?.next.omega).toBe(0);
    expect(found.flatMap(({ events }) => named(events, 'intake-ignition'))).toHaveLength(fires);
    expect(found.filter(({ returned }) => returned >= 1e-7)).toHaveLength(spans);
  });

  it('戻った量は、燃えている間に始まった逆流を、流れの向きが変わるまで、区間をまたいで数えたもの（2cR-02）', () => {
    for (const json of [backfire(), backfire(hot(500)), backfire(hot(900)), backfire(changing(direct, start({ spark: false })))]) {
      const engine = engineOf(json);
      const { intake, exhaust } = engine.chambers[0];
      let [state, isCounting, compared, uncounted] = [initialState(engine), false, 0, 0];
      for (let i = 0; i < 400; i += 1) {
        let [last, counted, whole] = [state, 0, 0];
        const isOpen = (angle: number): boolean => valveAreaAt(intake, angle, CYCLE) > 0;
        const result = advance(engine, state, undefined, ({ state: now }) => {
          if (now.time > last.time && isOpen((last.angle + now.angle) / 2)) {
            const isOut = inspect(engine, now).pressure > AMBIENT.pressure;
            const lost = Math.max(0, content(last).mass - content(now).mass); // 排気弁が閉じていれば、減ったぶんは、すべて吸気弁から出た
            if (isOut && (isCounting || content(last).burn !== null)) isCounting = true;
            else if (!isOut) isCounting = false;
            if (isOut) whole += lost;
            if (isCounting && isOut) counted += lost;
          } else if (!isOpen((last.angle + now.angle) / 2) && now.time > last.time) isCounting = false;
          last = now;
        });
        if (result.type !== 'moved') break;
        const { next, returned: [returned] } = result;
        if (valveAreaAt(exhaust, state.angle, CYCLE) === 0 && valveAreaAt(exhaust, next.angle, CYCLE) === 0) {
          expect(mg(Math.abs((returned ?? NaN) - counted)), `${state.cycle} サイクル目 ${state.angle}°`).toBeLessThan(0.01); // 向きの変わる組の中の、入ったぶん
          compared += 1;
          if (whole - counted > 1e-7) uncounted += 1;
        } else expect(returned).toBeGreaterThanOrEqual(0);
        state = next;
      }
      expect(compared).toBeGreaterThan(200);
      if (json.supply === 'direct') expect(uncounted).toBeGreaterThan(5); // 火が消えた後に、ピストンが押し戻しただけの区間
    }
  });

  it('燃え終わった次の区間でも、続いている逆流を数える。火の付いていない吸気では 0（2cA-03）', () => {
    const engine = engineOf(backfire());
    const spans = Object.fromEntries(sections(engine, 48).map(({ from, returned }) => [from.angle, mg(returned)]));
    expect(spans[165]).toBeCloseTo(0.338956, 5);
    expect(spans[195]).toBeCloseTo(0.000469, 5);
    expect(spans[210]).toBeCloseTo(0.23, 2);
    const cold = sections(held(backfire(changing(hot(400), start({ rpm: 1000 })))), 96);
    expect(cold.every(({ returned }) => returned === 0)).toBe(true);
    // 押し戻しは起きている
    const [before, after] = [210, 225].map((angle) => cold.find(({ next }) => next.cycle === 1 && next.angle === angle)!.next);
    expect(content(after!).mass).toBeLessThan(content(before!).mass);
  });

  it('印は、付いたら `returning`、燃え終わって流れが吸い込みに戻ったら `settled`、次に吸気弁が開いたら `none`。180° でも火花でも変わらない', () => {
    const engine = engineOf(backfire(changing(direct, start({ spark: false }))));
    const marks: string[] = [];
    let state = initialState(engine);
    for (let i = 0; i < 48 * 4; i += 1) {
      const result = advance(engine, state, undefined, ({ state: now }) => {
        const { lit } = content(now);
        if (marks.at(-1)?.split('@')[0] !== lit) marks.push(`${lit}@${now.angle.toFixed(0)}`);
      });
      if (result.type !== 'moved') throw new Error(result.type);
      state = result.next;
    }
    const kinds = marks.map((mark) => mark.split('@')[0]);
    expect(kinds.slice(0, 7)).toEqual(['none', 'returning', 'settled', 'none', 'returning', 'settled', 'none']);
    expect(marks.filter((mark) => mark.startsWith('none')).slice(1).every((mark) => mark === 'none@710')).toBe(true);
    expect(marks.some((mark) => mark === 'none@180')).toBe(false);
  });

  it.each(['none', 'returning', 'settled'] as const)('220° ちょうど・速さ 0・印が %s の状態から、開く側へ動き出すと、印は `none` で、戻った量は 0（2cR-01）', (lit) => {
    const engine = engineOf(backfire(hot(200)));
    const { volume } = engine.chambers[0].shapeAt(220);
    const from = withState(initialState(engine), { angle: 220, omega: 0, controls: { throttle: 1, load: 0, advance: 5, spark: true } }, { mass: 3e-4, energy: (202650 * volume) / 0.35, fuel: 0, hydrogen: { burned: 3e-4, lit } });
    const { next, events, returned } = move(engine, from);
    expect([next.angle, returned, content(next).lit]).toEqual([210, [0], 'none']);
    expect(events).toEqual([]);
    expect(mg(content(from).mass - content(next).mass)).toBeCloseTo(58.044, 2);
    // 吸気弁の開く 710° から、正転で出るとき
    const opening = move(engine, withState(from, { angle: 710 }, { mass: 6e-7, energy: (1000 * engine.chambers[0].shapeAt(710).volume) / 0.35, hydrogen: { burned: 6e-7, lit } }));
    expect(opening.next.angle).toBeGreaterThan(710);
    expect([opening.returned, content(opening.next).lit]).toEqual([[0], 'none']);
  });

  it('直噴なら、火花が入っていれば、900 ℃ でも 1 回も付かない。火花の前に逆転すると、吸気弁がまた開いた直後に付く（2cA-04）', () => {
    for (const json of [hydrogen(changing(direct, hot(900))), backfire(changing(direct, hot(900)))]) {
      expect(sections(engineOf(json), 48 * 30).flatMap(({ events }) => named(events, 'intake-ignition'))).toEqual([]);
    }
    const engine = engineOf(hydrogen(changing(direct, hot(900), start({ from: 'kick', rpm: 100, throttle: 1 }))));
    const told = sections(engine, 9).flatMap(({ events }) => events.map(({ kind, angle }) => `${kind} ${angle.toFixed(2)}`));
    expect(told).toEqual(['intake-close 220.00', 'injection 220.00', 'reversed 235.79', 'intake-open 220.00', 'intake-ignition 219.99', 'burn-end 209.60', 'bottom-dead-center 180.00']);
  });
});

describe('途中の値（UI-05・UI-06、2cR-03、設計書 8.3）', () => {
  /** 点の間を補った進み。減る所では、前の点の値のまま（`reel.ts` と同じ） */
  const shownAt = (points: readonly { elapsed: number; state: State }[], elapsed: number): number => {
    const next = points.findIndex((point) => point.elapsed > elapsed);
    const [a, b] = [points[next - 1]!, points[next]!];
    const [from, to] = [content(a.state).progress, content(b.state).progress];
    return to < from ? from : from + ((to - from) * (elapsed - a.elapsed)) / (b.elapsed - a.elapsed);
  };

  it.each([300, 1500, 6000])('%d rpm: 残した点から補った着火の進みが、計算の途中の値と、1e-9 まで合う', (rpm) => {
    for (const celsius of [500, 600, 700, 800, 900]) {
      const engine = held(backfire(changing(hot(celsius), start({ rpm }))));
      let state = initialState(engine);
      let checked = 0;
      for (let i = 0; i < 96; i += 1) {
        const all = [{ elapsed: 0, state }];
        advance(engine, state, undefined, (point) => all.push(point));
        const { points, next, elapsed } = trace(engine, state)!;
        expect(points.at(-1)).toEqual({ elapsed, state: next });
        all.forEach((point, k) => {
          const before = all[k - 1];
          if (before === undefined) return;
          const middle = (before.elapsed + point.elapsed) / 2;
          if (!(middle > before.elapsed && middle < point.elapsed)) return;
          const [a, b] = [content(before.state).progress, content(point.state).progress];
          const real = b < a ? a : (a + b) / 2;
          expect(Math.abs(shownAt(points, middle) - real)).toBeLessThan(1e-9);
          checked += b > a ? 1 : 0;
        });
        state = next;
      }
      expect(checked).toBeGreaterThan(3);
    }
  });

  it('900 ℃ の最初の着火（9.504°）の途中、9.35° で、進みは 51%', () => {
    const engine = engineOf(backfire(hot(900)));
    const { points } = trace(engine, initialState(engine))!;
    const end = points.findIndex(({ state }) => content(state).progress === 1);
    const begin = points.slice(0, end).map(({ state }) => content(state).progress).lastIndexOf(0);
    const [from, to] = [points[begin]!, points[end]!];
    expect(from.state.angle).toBeCloseTo(9.189, 3);
    expect(to.state.angle).toBeCloseTo(9.504, 3);
    const elapsed = from.elapsed + ((9.35 - from.state.angle) / (to.state.angle - from.state.angle)) * (to.elapsed - from.elapsed);
    expect(shownAt(points, elapsed)).toBeCloseTo(0.51, 2);
  });

  it('着火と直噴では、直前と直後の 2 点を、同じ時刻に残す。その後の、いちばん圧力の高い点も残す。ノッキングの圧力は無い', () => {
    let [fires, injections, peaks] = [0, 0, 0];
    for (const json of [backfire(), backfire(hot(800)), backfire(direct), backfire(changing(direct, hot(700), start({ spark: false })))]) {
      const engine = engineOf(json);
      for (const { from } of sections(engine, 200)) {
        const traced = trace(engine, from)!;
        const { points, events } = traced;
        expect(traced.surges).toEqual([null]);
        points.forEach(({ elapsed }, k) => expect(elapsed).toBeGreaterThanOrEqual(points[k - 1]?.elapsed ?? 0));
        for (const { angle, kind } of events) {
          if (kind !== 'intake-ignition' && kind !== 'injection') continue;
          const at = points.findIndex(({ state }, k) => k > 0 && points[k - 1]!.elapsed === points[k]!.elapsed && Math.abs(state.angle - angle) < 1e-9);
          expect(at, `${kind} ${angle}`).toBeGreaterThan(0);
          const [before, after] = [content(points[at - 1]!.state), content(points[at]!.state)];
          if (kind === 'intake-ignition') expect([before.progress, before.burn, after.progress, after.burn?.age]).toEqual([1, null, 0, 0]);
          else expect(after.fuel).toBeGreaterThan(before.fuel);
          if (kind === 'intake-ignition') fires += 1;
          else injections += 1;
          const since = points.slice(at);
          const all: State[] = [];
          advance(engine, from, undefined, (point) => void (point.elapsed >= points[at]!.elapsed && all.push(point.state)));
          const highest = Math.max(...all.map((state) => inspect(engine, state).pressure));
          expect(Math.max(...since.map(({ state }) => inspect(engine, state).pressure))).toBe(highest);
          if (highest > inspect(engine, points[at]!.state).pressure) peaks += 1;
        }
      }
    }
    expect([fires > 50, injections > 5, peaks > 40]).toEqual([true, true, true]);
  });
});

describe('できごとの順と、履歴（STP-02・STP-06・STP-09、ENG-03、2cA-01）', () => {
  it('着火が、吸気弁の閉じる瞬間や、180° と重なっても、決まった順に 1 回ずつ起きる', () => {
    for (const [target, celsius] of [[180, 500], [220, 400]] as const) {
      // 着く時刻をはさんで、進みの初めの値を変える。500 ℃ では、220° に着く前に 1 度付いて、燃えている途中になる
      const engine = engineOf(backfire(hot(celsius)));
      const delay = engine.ignitionDelay!(0, 0);
      const from = reach(engine, target === 180 ? 165 : 210);
      const base = withState(from, {}, { autoignition: { progress: 0, reference: null, injected: null } });
      const plain = trace(engine, base)!;
      const arrival = plain.points.find(({ state }) => state.angle === target)!;
      const need = 1 - arrival.elapsed / delay;
      const kinds = [-1e-6, -1e-12, 0, 1e-12, 1e-6].map((shift) => {
        const { events, next } = move(engine, withState(base, {}, { autoignition: { progress: need + shift, reference: null, injected: null } }));
        expect(content(next).fired).toBe(false);
        return events.filter(({ kind }) => kind !== 'burn-end').map(({ kind }) => kind);
      });
      const stop = target === 180 ? 'bottom-dead-center' : 'intake-close';
      for (const told of kinds) expect([[stop], [stop, 'intake-ignition'], ['intake-ignition', stop]]).toContainEqual(told);
      expect(kinds.at(-1)).toEqual(['intake-ignition', stop]);
      expect(kinds[0]).toEqual([stop]); // 180° では、次の区間のすぐ初めに付く。閉じたら、もう付かない
      const { next } = move(engine, withState(base, {}, { autoignition: { progress: need - 1e-6, reference: null, injected: null } }));
      expect(content(next).progress).toBeCloseTo(target === 180 ? 1 : 0, 5);
      expect(named(move(engine, next).events, 'intake-ignition')).toHaveLength(target === 180 ? 1 : 0);
    }
  });

  it.each<[string, Json, ControlChanges]>([
    ['アイドル', hydrogen(), { throttle: 0.2 }],
    ['バックファイア', backfire(), { load: 5 }],
    ['直噴で火花を切る', backfire(direct), { spark: false }],
  ])('%s: 戻って進めても、始めから進めたものとビットまで同じ。できごとも同じ', (_, json, change) => {
    const engine = engineOf(json);
    const session = createSession(engine);
    const texts = [JSON.stringify(session.current)];
    for (let i = 0; i < 200; i += 1) {
      expect(session.step()).toBeNull();
      if (i === 70) expect(session.control(change)).toBe(true);
      texts.push(JSON.stringify(session.current));
    }
    for (let i = 0; i < 150; i += 1) session.stepBack();
    for (let i = 0; i < 150; i += 1) session.step();
    expect(JSON.stringify(session.current)).toBe(texts.at(-1));
    session.stepBack();
    const { state } = session.current;
    expect(JSON.stringify(advance(engine, JSON.parse(JSON.stringify(state)) as State))).toBe(JSON.stringify(advance(engine, state)));
    expect(trace(engine, state)?.next).toEqual(move(engine, state).next);
    expect(trace(engine, state)?.returned).toEqual(move(engine, state).returned);
  });

  it('次の行程は、吸気中の着火や直噴では止まらず、上死点か下死点で終わる', () => {
    for (const json of [backfire(), backfire(direct)]) {
      const session = createSession(engineOf(json));
      for (let i = 1; i <= 8; i += 1) {
        expect(session.nextStroke()).toBeNull();
        expect(totalAngle(session.current.state)).toBe(180 * i);
      }
    }
  });
});

describe('刻みの細かさ（ENG-04、AD-43）', () => {
  const fine = { angle: 0.25 / 8, time: 5e-5 / 8 };
  it.each([[600, 'port'], [900, 'port'], [900, 'direct']] as const)('%d ℃・%s: 火の付く角度が、刻みを 8 分の 1 にした答えと、0.0001° まで合う', (celsius, supply) => {
    const engine = engineOf(backfire(changing(hot(celsius), (json) => void (json.supply = supply), start({ spark: supply === 'port' }))));
    const fires = (limits?: typeof fine) => named(run(engine, initialState(engine), ({ cycle }) => cycle === 4, limits).events, 'intake-ignition');
    const [usual, exact] = [fires(), fires(fine)];
    expect(usual.length).toBeGreaterThan(supply === 'port' ? 10 : 2);
    expect(usual).toHaveLength(exact.length);
    usual.forEach(({ angle, hydrogen: share }, i) => {
      expect(Math.abs(angle - exact[i]!.angle)).toBeLessThan(1e-4);
      expect(share).toBeCloseTo(exact[i]!.hydrogen, 7);
    });
  });
});
