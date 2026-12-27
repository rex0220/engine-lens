import { describe, expect, it } from 'vitest';
import { type ControlChanges, createSession, type Engine, initialState, inspect, isDiesel, isIgnitionOn, type State, trace, withControls } from '../src/engine';
import { advance, type EngineEvent } from '../src/engine/section';
import { coldDiesel, diesel, engineOf, isBalanced, type Json, knocking, move, rpmOf, run, sample, totalAngle, withState } from './helpers';

/** 冷えた始動の、圧縮比と、始めの値を変えたもの */
const cold = (ratio: number, start: Json = {}): Engine =>
  engineOf(coldDiesel((json) => {
    json.cylinders[0].compressionRatio = ratio;
    Object.assign(json.start, start);
  }));
const named = <K extends EngineEvent['kind']>(events: readonly EngineEvent[], kind: K) => events.filter((event): event is EngineEvent & { readonly kind: K } => event.kind === kind);
/** できごとと、その直前と直後の状態。途中の値は、間引く前のもの。 */
function moments(engine: Engine, from: State, until: (state: State) => boolean) {
  const found: { event: EngineEvent; before: State; after: State }[] = [];
  const states: State[] = [from];
  for (let state = from; !until(state); state = states.at(-1) as State) {
    let last = state;
    const result = advance(engine, state, undefined, (point, news) => {
      for (const event of news) found.push({ event, before: last, after: point.state });
      last = point.state;
    });
    if (result.type !== 'moved') break;
    expect(isBalanced(result.balance)).toBe(true);
    states.push(result.next);
  }
  return { found, states };
}
const reach = (engine: Engine, angle: number, from = initialState(engine)): State => run(engine, from, (state) => totalAngle(state) >= angle).state;

describe('軽油の噴射（PHY-13、AD-34・AD-35）', () => {
  it('操作は、噴く量・負荷・噴射の時期・噴射の入り切り。ガソリンの操作は受け付けない', () => {
    const [mine, other] = [engineOf(diesel()), engineOf(knocking())];
    expect([isDiesel(mine), isDiesel(other)]).toEqual([true, false]);
    const [state, gasoline] = [initialState(mine), initialState(other)];
    expect(state.controls).toEqual({ amount: 0.3, load: 0, advance: 10, injection: true });
    expect(withControls(state, { amount: 0.5, injection: false }).controls).toEqual({ amount: 0.5, load: 0, advance: 10, injection: false });
    expect(isIgnitionOn(withControls(state, { injection: false }).controls)).toBe(false);
    expect(withControls(state, { amount: 0.3 })).toBe(state);
    for (const wrong of [{ throttle: 0.5 }, { spark: true }, { amount: 1.01 }, { amount: Number.NaN }, { injection: 1 }, { advance: 61 }, { color: 1 }]) {
      expect(() => withControls(state, wrong as unknown as ControlChanges), JSON.stringify(wrong)).toThrow(RangeError);
    }
    for (const wrong of [{ amount: 0.5 }, { injection: true }]) expect(() => withControls(gasoline, wrong), JSON.stringify(wrong)).toThrow(RangeError);
  });

  it('噴く角度まで、作動室に燃料は無い。噴いた質量だけ増え、100% でも、燃え切る量の 1.4 倍の空気がある', () => {
    for (const amount of [0.01, 0.3, 1]) {
      const engine = engineOf(diesel((json) => (json.start.amount = amount)));
      const { found, states } = moments(engine, initialState(engine), ({ cycle }) => cycle === 1);
      for (const { cycle, angle, chambers } of states) if (cycle === 0 && angle < 350) expect(chambers[0].fuel).toBe(0);
      const [each] = found.filter(({ event }) => event.kind === 'injection');
      if (each?.event.kind !== 'injection') throw new Error('噴射がない');
      const [before, after] = [each.before.chambers[0], each.after.chambers[0]];
      expect(each.event).toMatchObject({ angle: 350, cylinder: 0 });
      expect(after.fuel - before.fuel).toBe(each.event.injected);
      expect(each.event.injected / after.mass).toBeCloseTo(amount / (14.5 * 1.4), 12);
      expect(after.mass / after.fuel).toBeGreaterThan(14.5 * 1.39);
      expect(after).toMatchObject({ fired: true, burn: null, autoignition: { progress: 0, reference: null, injected: { angle: 350, age: 0 } } });
      // 質量もエネルギーも、噴射では変わらない
      expect(inspect(engine, each.after).pressure / inspect(engine, each.before).pressure).toBeCloseTo(1, 1);
    }
  });

  // 付録 E.3 の表。[噴いた質量 mg, 噴く空気の温度 K, 着火の角度, 遅れ ms]
  it.each([
    ['アイドルの 1 サイクル目', engineOf(diesel()), 1, 3.88, 892, 354.846, 0.859],
    ['アイドルの 30 サイクル目', engineOf(diesel()), 30, 3.93, 889, 355.298, 0.854],
    ['始動、圧縮比 18 の 1 サイクル目', cold(18), 1, 4.49, 699, 362.89, 3.418],
  ])('%s: 噴いてから、着火の遅れが過ぎて、火が付く', (_, engine, cycle, milligrams, kelvin, angle, milliseconds) => {
    const from = run(engine, initialState(engine), (state) => state.cycle === cycle - 1).state;
    const { found } = moments(engine, from, (state) => state.cycle === cycle);
    const [injection, ignition, end] = ['injection', 'ignition', 'burn-end'].map((kind) => found.filter(({ event }) => event.kind === kind));
    expect([injection!.length, ignition!.length, end!.length]).toEqual([1, 1, 1]);
    const [injected, lit] = [injection![0]!, ignition![0]!];
    if (injected.event.kind !== 'injection' || lit.event.kind !== 'ignition') throw new Error('できごとの種類が違う');
    expect(injected.event.injected * 1e6).toBeCloseTo(milligrams, 2);
    expect(inspect(engine, injected.after).temperature).toBeCloseTo(kelvin, -0.5);
    expect(lit.event.angle).toBeCloseTo(angle, 3);
    expect((lit.event.waited?.age ?? 0) * 1000).toBeCloseTo(milliseconds, 3);
    expect(lit.event.waited?.age).toBeCloseTo(lit.after.time - injected.after.time, 12);
    expect(lit.event.waited?.angle).toBe(350);
    expect(lit.after.chambers[0]).toMatchObject({ burn: { age: 0 }, autoignition: { progress: 1, injected: null } });
    expect(lit.after.chambers[0].burn?.duration).toBeGreaterThan(1e-3); // ノッキングと違い、ふつうの速さで燃える
    expect(found.some(({ event }) => event.kind === 'spark' || event.kind === 'knock')).toBe(false);
  });

  it('待っている間は、いまの進みと、いまの圧力と温度での遅れを読める', () => {
    const engine = cold(18);
    const waiting = reach(engine, 360);
    expect(inspect(engine, waiting).autoignition).toMatchObject({ endGas: null });
    expect(inspect(engine, waiting).autoignition?.progress).toBeGreaterThan(0.1);
    expect(inspect(engine, waiting).autoignition?.delay).toBeGreaterThan(1e-4);
    expect(inspect(engine, reach(engine, 345)).autoignition).toEqual({ progress: 0, delay: null, endGas: null });
    expect(inspect(engine, reach(engine, 375)).autoignition).toEqual({ progress: 1, delay: null, endGas: null });
  });

  it('噴射が 15° の目盛りや上死点と重なっても、1 回だけ噴く', () => {
    for (const [degrees, angle] of [[15, 345], [0, 360], [60, 300], [-20, 380]] as const) {
      const engine = engineOf(diesel((json) => (json.start.advance = degrees)));
      const { events } = run(engine, initialState(engine), ({ cycle }) => cycle === 2);
      expect(named(events, 'injection').map((event) => event.angle)).toEqual([angle, angle + 720]);
      expect(named(events, 'ignition')).toHaveLength(degrees === -20 ? 0 : 2); // 上死点の後 20° では、膨張で冷えて付かない
    }
  });

  it('量が 0% か、噴射が切なら、噴射も着火も無く、その回を済みにしない', () => {
    for (const start of [{ amount: 0 }, { injection: false }]) {
      const engine = engineOf(diesel((json) => Object.assign(json.start, start)));
      const { found, states } = moments(engine, initialState(engine), ({ cycle }) => cycle === 2);
      expect(found.filter(({ event }) => ['injection', 'ignition', 'burn-end'].includes(event.kind))).toEqual([]);
      for (const { chambers: [content] } of states) expect(content).toMatchObject({ fired: false, fuel: 0, autoignition: { progress: 0, injected: null } });
    }
  });
});

describe('火が付かないとき（PHY-13、2bA-02・2bR-01）', () => {
  it.each([[15, 0.90607], [15.4, 0.994289], [15.425, 0.999987]])('圧縮比 %d では付かない。排気弁が開いたら待つのをやめ、その後の排気と吸気でも付かない', (ratio, most) => {
    const engine = cold(ratio);
    const { found, states } = moments(engine, initialState(engine), ({ cycle, angle }) => cycle === 1 && angle === 345);
    expect(found.map(({ event }) => event.kind).filter((kind) => kind === 'injection' || kind === 'ignition')).toEqual(['injection']);
    const { open } = engine.definition.exhaust;
    let last = Infinity;
    for (const state of states) {
      const [{ fuel, autoignition, fired }] = state.chambers;
      const at = totalAngle(state);
      if (at < 360) continue;
      expect(autoignition?.injected !== null, `${at}`).toBe(at < open);
      if (at > open && at < 900) {
        expect(autoignition?.progress).toBeCloseTo(most, 5); // 進みは、次の圧縮まで残る
        expect(fired).toBe(true);
        expect(fuel).toBeLessThanOrEqual(last);
        last = fuel;
      }
      if (at === 900) expect([autoignition?.progress, fired]).toEqual([0, false]);
    }
    expect(last).toBeGreaterThan(0);
    expect(last).toBeLessThan((found.find(({ event }) => event.kind === 'injection')?.after.chambers[0].fuel ?? 0) / 5); // 燃えずに排気される
  });

  it('圧縮比を少し上げると、排気弁が開く前に付く', () => {
    for (const [ratio, angle] of [[15.4333, 396.208], [15.44, 392.854], [15.5, 383.937], [16, 372.313]] as const) {
      const engine = cold(ratio);
      const { events } = run(engine, initialState(engine), ({ cycle }) => cycle === 1);
      expect(named(events, 'ignition')[0]?.angle, `${ratio}`).toBeCloseTo(angle, 1);
    }
  });

  // 付録 E.3 の「燃え残りと、次の噴射」
  it.each([
    [10, 1.463, 14.262, { amount: 1 }],
    [4, 7.201, 10.575, { amount: 1, rpm: 6000, advance: 15 }],
  ])('圧縮比 %d で 100%% 噴くと、2 回目は、残りの %d mg と合わせて 100%% になる %d mg しか噴かない（2bA-01）', (ratio, left, milligrams, start) => {
    const engine = cold(ratio, start);
    const { found } = moments(engine, initialState(engine), ({ cycle }) => cycle === 2);
    const [, second] = found.filter(({ event }) => event.kind === 'injection');
    if (second?.event.kind !== 'injection') throw new Error('2 回目の噴射がない');
    const [before, after] = [second.before.chambers[0], second.after.chambers[0]];
    expect(before.fuel * 1e6).toBeCloseTo(left, 2);
    expect(second.event.injected * 1e6).toBeCloseTo(milligrams, 2);
    expect((before.fuel + second.event.injected) / after.fuel).toBeCloseTo(1, 12);
    expect(after.fuel / (after.mass * engine.fuel.limit)).toBeCloseTo(1, 12);
  });

  it('残りがあっても、合計が 100% に届かなければ、決めた量を噴く。空きが無ければ、噴かず、済みにもしない', () => {
    const engine = cold(10);
    const at = reach(engine, 345);
    const { mass } = at.chambers[0];
    const full = mass * engine.fuel.limit;
    const tried = (fuel: number) => {
      const { found, states } = moments(engine, withState(at, {}, { fuel }), ({ angle }) => angle >= 360);
      const event = found.find((each) => each.event.kind === 'injection')?.event;
      return { injected: event?.kind === 'injection' ? event.injected / full : 0, last: states.at(-1)!.chambers[0] };
    };
    expect(tried(full * 0.5).injected).toBeCloseTo(0.3, 6);
    expect(tried(full * 0.9).injected).toBeCloseTo(0.1, 6);
    for (const fuel of [full, full * (1 - 1e-10)]) {
      const { injected, last } = tried(fuel);
      expect(injected).toBe(0);
      expect(last).toMatchObject({ fired: false, autoignition: { injected: null } });
    }
  });
});

describe('火を待つ間の逆転（PHY-06・PHY-13、2bR-02・2bR-03）', () => {
  it('圧縮比 18・274 rpm・60° 前: 逆向きに回りながら付く。角度の差は、位置の差になる', () => {
    const engine = cold(18, { rpm: 274, advance: 60 });
    const { events } = run(engine, initialState(engine), ({ chambers: [{ autoignition }] }) => autoignition?.progress === 1);
    const [injection, reversed, ignition] = [named(events, 'injection')[0], named(events, 'reversed')[0], named(events, 'ignition')[0]];
    expect(injection?.angle).toBe(300);
    expect(reversed?.angle).toBeCloseTo(350.695, 3);
    expect(ignition?.angle).toBeCloseTo(348.752, 3);
    expect(events.indexOf(reversed!)).toBeLessThan(events.indexOf(ignition!));
    expect((ignition?.waited?.age ?? 0) * 1000).toBeCloseTo(79.83, 2);
    expect(ignition?.waited?.angle).toBe(300);
  });

  it('圧縮比 10・200 rpm・60° 前: 付かずに 180° まで戻ると、待つのをやめ、進みは 0 に、軽油は残る', () => {
    const engine = cold(10, { rpm: 200, advance: 60 });
    const { found, states } = moments(engine, initialState(engine), ({ angle, omega }) => omega < 0 && angle === 180);
    expect(found.map(({ event }) => event.kind).filter((kind) => !kind.endsWith('-center') && !kind.startsWith('intake'))).toEqual(['injection']);
    const turned = states.find(({ omega }) => omega === 0);
    expect(turned?.angle).toBeCloseTo(335.609, 3);
    const back = states.at(-1)!;
    const before = states.at(-2)!;
    expect(before.chambers[0].autoignition?.injected?.angle).toBe(300);
    expect(before.chambers[0].autoignition?.progress).toBeGreaterThan(0.02);
    expect(back.chambers[0]).toMatchObject({ fired: false, autoignition: { progress: 0, reference: null, injected: null } });
    expect(back.chambers[0].fuel * 1e6).toBeCloseTo(4.633, 2);
  });

  it('冷えた始動（圧縮比 10）は、11 回噴いても付かず、逆転して止まる', () => {
    const engine = cold(10);
    const { state, events, halt } = run(engine, initialState(engine), () => false);
    expect(halt).toBe('stopped');
    expect(named(events, 'injection')).toHaveLength(11);
    expect(named(events, 'ignition')).toEqual([]);
    expect(events.filter(({ kind }) => kind === 'reversed' || kind === 'stopped').map(({ kind }) => kind)).toEqual(['reversed', 'reversed', 'stopped']);
    expect(state.time).toBeCloseTo(5.525, 3);
  });
});

describe('操作の列（PHY-13・STP-12、2bA-07）', () => {
  const engine = cold(18); // 180° から始まり、噴射は 350°、着火は 362.9°
  /** 決めた角度（通算）に着くたびに操作して、2 サイクル進める */
  const played = (changes: Readonly<Record<number, ControlChanges>>) => {
    let state = initialState(engine);
    const events: EngineEvent[] = [];
    while (state.cycle < 2) {
      const change = changes[totalAngle(state)];
      if (change !== undefined) state = withControls(state, change);
      const { cycle } = state;
      const result = move(engine, state);
      for (const event of result.events) if (['injection', 'ignition'].includes(event.kind)) events.push({ ...event, angle: event.angle + 720 * cycle });
      state = result.next;
    }
    return { injections: named(events, 'injection').map(({ angle }) => angle), ignitions: named(events, 'ignition').map(({ angle }) => angle) };
  };

  it('噴射の角度がまだ先なら、0% から戻しても、切ってから入れても、その回に噴く', () => {
    for (const [off, on] of [[{ amount: 0 }, { amount: 0.3 }], [{ injection: false }, { injection: true }]]) {
      expect(played({ 180: off!, 345: on! }).injections).toEqual([350, 1070]);
      expect(played({ 180: off!, 360: on! }).injections).toEqual([1070]); // 過ぎていれば、次の回
    }
  });

  it('噴いた後に時期を遅らせても、2 回目は噴かない。いまの角度より前へ早めると、その回は噴かない', () => {
    const usual = played({});
    const later = played({ 360: { advance: -20 } });
    expect(later.injections).toEqual([350, 1100]);
    expect(later.ignitions[0]).toBe(usual.ignitions[0]);
    expect(played({ 330: { advance: 40 } }).injections).toEqual([1040]);
  });

  it('待っている間に切っても、量を 0% にしても、噴いた分には火が付く', () => {
    const usual = played({});
    for (const change of [{ injection: false }, { amount: 0 }]) {
      const { injections, ignitions } = played({ 360: change });
      expect([injections, ignitions]).toEqual([[350], [usual.ignitions[0]]]);
    }
  });

  it('噴いた後、180° に着く前に逆転して戻っても、もう噴かない。逆向きでも噴かない', () => {
    const early = cold(10, { advance: 60 });
    const waiting = reach(early, 315);
    const { state: back, events } = run(early, withState(waiting, { omega: -waiting.omega }), ({ angle }) => angle === 240);
    expect(named(events, 'injection')).toEqual([]);
    expect(back.chambers[0]).toMatchObject({ fired: true, autoignition: { injected: { angle: 300 } } });
    const again = run(early, withState(back, { omega: waiting.omega }), ({ angle }) => angle === 330);
    expect(named(again.events, 'injection')).toEqual([]);
    expect(again.state.chambers[0].autoignition?.injected?.age).toBeGreaterThan(waiting.chambers[0].autoignition?.injected?.age ?? Infinity);

    // 噴く前に逆向きに通っても、噴かない
    const before = reach(early, 285);
    expect(named(run(early, withState(before, { angle: 330, omega: -30 }), ({ angle }) => angle <= 285).events, 'injection')).toEqual([]);
  });

  it('前の回の燃焼が残っている間は、噴かない', () => {
    const at = reach(engine, 345);
    const { events } = run(engine, withState(at, {}, { burn: { age: 0, duration: 0.05 } }), ({ angle }) => angle === 375);
    expect(named(events, 'injection')).toEqual([]);
  });
});

describe('履歴と、次の行程（STP-02・STP-03・STP-06・STP-13、ENG-03）', () => {
  const engines: readonly [string, Json, ControlChanges][] = [
    ['ノッキング', knocking(), { advance: 5 }],
    ['ディーゼルのアイドル', diesel(), { amount: 0.5 }],
    ['冷えた始動', coldDiesel(), { load: 1 }],
  ];
  it.each(engines)('%s: 戻って進めても、始めから進めたものとビットまで同じ。できごとも同じ', (_, json, change) => {
    const engine = engineOf(json);
    const session = createSession(engine);
    const texts = [JSON.stringify(session.current)];
    for (let i = 0; i < 150; i += 1) {
      expect(session.step()).toBeNull();
      if (i === 70) expect(session.control(change)).toBe(true);
      texts.push(JSON.stringify(session.current));
    }
    for (let i = 0; i < 100; i += 1) session.stepBack();
    for (let i = 0; i < 100; i += 1) session.step();
    expect(JSON.stringify(session.current)).toBe(texts.at(-1));

    // 途中の状態から、記録を使わずに進めても同じ
    session.stepBack();
    const { state } = session.current;
    expect(JSON.stringify(advance(engine, JSON.parse(JSON.stringify(state)) as State))).toBe(JSON.stringify(advance(engine, state)));
    expect(trace(engine, state)?.next).toEqual(move(engine, state).next);
  });

  it.each(engines)('%s: 次の行程は、噴射や着火では止まらず、上死点か下死点で終わる', (_, json) => {
    const session = createSession(engineOf(json));
    const from = totalAngle(session.current.state); // キックは、圧縮の始まりから
    for (let i = 1; i <= 8; i += 1) {
      expect(session.nextStroke()).toBeNull();
      expect(totalAngle(session.current.state)).toBe(from + 180 * i);
    }
  });
});

describe('回り続ける実験の値（付録 E.3）', () => {
  it('アイドルは、200 サイクルで 1,270 rpm まで上がる', () => {
    const engine = engineOf(diesel());
    expect(rpmOf(run(engine, initialState(engine), ({ cycle }) => cycle === 200).state)).toBeCloseTo(1269.8, 0);
  });

  it('自然着火を計算しない定義の状態には、何も足していない（SHR-05）', () => {
    expect(initialState(engineOf(sample('idle-1'))).chambers[0].autoignition).toBeNull();
  });
});
