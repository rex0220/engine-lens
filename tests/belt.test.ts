import { describe, expect, it } from 'vitest';
import { type Engine, initialState, type ValveName, valveAreaAt } from '../src/engine';
import { advance } from '../src/engine/section';
import { foldAngle } from '../src/engine/units';
import { mergeZones, narrowestBetween, type TickZone } from '../src/engine/valves';
import { belted, changed, CYCLE, diesel, engineOf, hydrogen, isDeepFrozen, type Json, knocking, MULTI, overlapped, picker, problems, randomDefinition, randomNumbers, repeated, run, sample } from './helpers';

const VALVES: readonly ValveName[] = ['exhaust', 'intake'];
const trainOf = (engine: Engine) => {
  if (engine.valveTrain === null) throw new Error('弁とピストンの位置を計算していません');
  return engine.valveTrain;
};
/** 範囲の端を「正転で当たる角度と弁、逆転で当たる角度と弁」にして返す */
const contactsOf = (json: Json) => trainOf(engineOf(json)).contacts.map(({ from, to }) => [from.angle, from.valves.join('・'), to.angle, to.valves.join('・')]);

/** 試験の側で、クランクとコンロッドの三角形から求めたすき間（mm）。エンジンの式を使わない */
function clearanceByHand(json: Json, valve: ValveName, angle: number): number {
  const { stroke, rod, compressionRatio } = json.cylinders[0];
  const { slip, lift } = json.belt;
  const theta = (angle * Math.PI) / 180;
  const pin = [(stroke / 2) * Math.sin(theta), (stroke / 2) * Math.cos(theta)] as const;
  const top = pin[1] + Math.sqrt(rod ** 2 - pin[0] ** 2);
  const [open = 0, close = 0] = [json[valve].open, json[valve].close].map((value: number) => Math.round(value * 1e6) / 1e6); // 弁の角度は、格子にそろえる（AD-14）
  const since = (((angle - open - 15 * slip) % 720) + 720) % 720;
  const rise = since < close - open ? (lift * (1 - Math.cos((2 * Math.PI * since) / (close - open)))) / 2 : 0;
  return stroke / (compressionRatio - 1) + stroke / 2 + rod - top - rise;
}
/** でたらめな定義に、でたらめなずれと揚程を付けたもの。当たりやすい値を多めにする */
function randomBelt(random: () => number): Json {
  const json = randomDefinition(random);
  const pick = picker(random);
  if (random() < 0.5) json.cylinders[0].compressionRatio = pick(12, 25);
  json.belt = { slip: Math.floor(random() * 17) - 8, lift: random() < 0.4 ? 15 : pick(1, 15) };
  return json;
}

describe('定義に書くベルトのずれ（DEF-12・DEF-15）', () => {
  it('ガソリンで、気筒が 1 つの定義に書ける。書かなければ、項目も作らず、弁とピストンの位置も計算しない', () => {
    expect(problems(belted())).toEqual([]);
    expect(engineOf(belted()).definition).toMatchObject({ belt: { slip: 5, lift: 9 } });
    const plain = engineOf(sample('idle-1'));
    expect('belt' in plain.definition).toBe(false);
    expect(plain.valveTrain).toBeNull();
    expect(isDeepFrozen(engineOf(belted()))).toBe(true);
  });

  it.each<[string, Json, readonly string[]]>([
    ['軽油', diesel((json) => (json.belt = { slip: 1, lift: 9 })), ['error belt']],
    ['水素', hydrogen((json) => (json.belt = { slip: 1, lift: 9 })), ['error belt']],
    ['オクタン価と一緒', knocking((json) => (json.belt = { slip: 1, lift: 9 })), ['unsupported belt']],
    ...MULTI.map((name): [string, Json, readonly string[]] => [name, repeated(belted(1), name), ['unsupported belt']]),
    ['オブジェクトでない', belted(0, (json) => (json.belt = 5)), ['error belt']],
    ['空', belted(0, (json) => (json.belt = {})), ['error belt.slip', 'error belt.lift']],
    ['揚程が無い', belted(0, (json) => delete json.belt.lift), ['error belt.lift']],
    ['ずれが無い', belted(0, (json) => delete json.belt.slip), ['error belt.slip']],
    ['知らない項目', belted(0, (json) => (json.belt.relief = 1)), ['error belt.relief']],
    ['半分のコマ', belted(0.5), ['error belt.slip']],
    ['9 コマ', belted(9), ['error belt.slip']],
    ['早まる向きに 9 コマ', belted(-9), ['error belt.slip']],
    ['文字', belted(0, (json) => (json.belt.slip = '5')), ['error belt.slip']],
    ['揚程が小さい', belted(0, (json) => (json.belt.lift = 0.99)), ['error belt.lift']],
    ['揚程が大きい', belted(0, (json) => (json.belt.lift = 15.01)), ['error belt.lift']],
  ])('書けないもの: %s', (_, json, expected) => {
    expect(problems(json)).toEqual(expected);
  });

  it('範囲の端は書ける。-0 は 0 にそろえる', () => {
    for (const slip of [-8, 8]) for (const lift of [1, 15]) expect(problems(belted(slip, (json) => (json.belt.lift = lift)))).toEqual([]);
    expect(engineOf(belted(-0)).definition).toMatchObject({ belt: { slip: 0 } });
  });
});

describe('弁の時期のずれ（PHY-16）', () => {
  const LAST = 180 + 720 * 2;
  const happened = (json: Json) => {
    const engine = engineOf(json);
    const { events } = run(engine, initialState(engine), ({ cycle, angle }) => cycle * 720 + angle >= LAST);
    return (kind: string): number[] => events.filter((event) => event.kind === kind).map(({ angle }) => angle);
  };
  const kick = (json: Json): void => void (json.start.from = 'kick');
  const straight = happened(belted(0, (json) => {
    kick(json);
    delete json.belt;
  }));

  it.each([-3, -1, 0, 2, 4])('%d コマで、弁の 4 つのできごとが、どれも同じだけ動く。火花は動かない', (slip) => {
    const shifted = happened(belted(slip, kick));
    for (const kind of ['intake-open', 'intake-close', 'exhaust-open', 'exhaust-close']) {
      const expected = [-1, 0, 1, 2, 3].flatMap((cycle) => straight(kind).slice(0, 1).map((angle) => (angle % 720) + 720 * cycle + 15 * slip));
      expect(shifted(kind)).toEqual(expected.filter((angle) => angle > 180 && angle <= LAST));
      expect(shifted(kind).length).toBeGreaterThanOrEqual(2);
    }
    expect(shifted('spark')).toEqual([350, 1070]);
    expect(straight('spark')).toEqual([350, 1070]);
  });

  it('定義の角度は、ずれの無いときのもののまま残る', () => {
    const { definition, chambers: [{ intake, exhaust }] } = engineOf(belted(5));
    const { intake: before, exhaust: after } = sample('idle-1');
    expect(definition).toMatchObject({ intake: before, exhaust: after });
    expect([intake.open, intake.close, exhaust.open, exhaust.close]).toEqual([before.open, before.close, after.open, after.close].map((angle: number) => angle + 75));
  });
});

describe('揚程とすき間（PHY-17）', () => {
  it('揚程は、通り道の面積と同じ割合で変わる。いちばん大きいところで、定義の揚程になる', () => {
    const engine = engineOf(belted(3, (json) => (json.belt.lift = 7.5)));
    const { chambers: [chamber] } = engine;
    for (const valve of VALVES) {
      const { area, open, close } = chamber[valve];
      for (let angle = 0; angle < 720; angle += 3.7) expect(trainOf(engine).liftAt(valve, angle) / 0.0075).toBeCloseTo(valveAreaAt(chamber[valve], angle, CYCLE) / area, 14);
      expect(trainOf(engine).liftAt(valve, ((open + close) / 2 + 720) % 720)).toBeCloseTo(0.0075, 15);
    }
  });

  it('すき間が、クランクとコンロッドの三角形から別に求めた値と合う', () => {
    const random = randomNumbers(91);
    for (let i = 0; i < 60; i += 1) {
      const json = randomBelt(random);
      const { clearanceAt } = trainOf(engineOf(json));
      for (const valve of VALVES) for (let angle = 0; angle < 720; angle += 11.3) expect(Math.abs(clearanceAt(valve, angle) * 1000 - clearanceByHand(json, valve, angle))).toBeLessThan(1e-9);
    }
  });

  it('標準では、両方の弁が閉じた上死点で 7.22 mm', () => {
    const json = belted(0, (each) => (each.cylinders[0].compressionRatio = 10));
    const { stroke } = json.cylinders[0];
    for (const valve of VALVES) expect(trainOf(engineOf(json)).clearanceAt(valve, 360) * 1000).toBeCloseTo(stroke / 9, 10);
    expect(stroke / 9).toBeCloseTo(7.22, 2);
  });

  it('下死点では、値の範囲の端でも 5.83 mm 残る。始まりが、当たる範囲に入らない（AD-50）', () => {
    const json = belted(8, (each) => {
      Object.assign(each.cylinders[0], { stroke: 20, rod: 20, compressionRatio: 25, bore: 70 });
      each.belt.lift = 15;
    });
    expect(20 + 20 / 24 - 15).toBeCloseTo(5.83, 2);
    for (let slip = -8; slip <= 8; slip += 1) {
      json.belt.slip = slip;
      for (const valve of VALVES) for (const angle of [180, 540]) expect(trainOf(engineOf(json)).clearanceAt(valve, angle) * 1000).toBeGreaterThan(5.833);
    }
  });
});

describe('当たる範囲（PHY-17・STP-15、AD-48、付録 G.3）', () => {
  const ratio = (value: number) => (json: Json): void => void (json.cylinders[0].compressionRatio = value);
  const lift = (value: number) => (json: Json): void => void (json.belt.lift = value);

  it.each<[string, Json, readonly (readonly (number | string)[])[]]>([
    ['見本の値、5 コマ遅れ', belted(5), [[704.980649, 'exhaust', 3.097411, 'exhaust']]],
    ['見本の値、5 コマ早い', belted(-5), [[716.902589, 'intake', 15.019351, 'intake']]],
    ['見本の値、4 コマ遅れ', belted(4), []],
    ['見本の値、ずれ無し', belted(0), []],
    ['1 点だけで触れる', belted(7, lift(65 / 9)), [[719.999638, 'exhaust', 0.000362, 'exhaust']]],
    ['1 点から 10^-12 mm 増やす', belted(7, lift(65 / 9 + 1e-12)), [[719.999638, 'exhaust', 0.000362, 'exhaust']]],
    ['1 点から 10^-12 mm 減らす', belted(7, lift(65 / 9 - 1e-12)), [[719.999638, 'exhaust', 0.000362, 'exhaust']]],
    ['1 点から 10^-8 mm 減らす', belted(7, lift(65 / 9 - 1e-8)), []],
    ['きりのよい寸法で、1 点だけ', belted(7, (json) => {
      Object.assign(json.cylinders[0], { stroke: 21, rod: 42, compressionRatio: 4 });
      json.belt.lift = 7;
    }), [[719.99945, 'exhaust', 0.00055, 'exhaust']]],
    ['丸めると 720° になる', belted(-5, lift(8.584837000210458)), [[0, 'intake', 11.482638, 'intake']]],
    ['ちょうど 0° で当たる', belted(-5, ratio(9.58483698)), [[0, 'intake', 11.942093, 'intake']]],
    ['2 つの弁の範囲が重なる', overlapped(0, 15), [[673.867668, 'exhaust', 46.132332, 'intake']]],
    ['2 つの弁が 15° で終わる', overlapped(1, 6.725317815201886), [[694.492801, 'exhaust', 15, 'exhaust・intake']]],
    ['2 つの弁が 30° で終わる', overlapped(2, 13.362321640962792), [[680.990067, 'exhaust', 30, 'exhaust・intake']]],
  ])('%s', (_, json, expected) => {
    expect(contactsOf(json)).toEqual(expected);
  });

  it('端が弁の開閉と同じ目盛りなら、同じ数になる。0° より前の角度を折り返しただけでは、最後の桁が、目盛りの数と違うことがある（2dC-02）', () => {
    // 排気弁に当たる角度と同じところで、吸気弁が開き始めるようにする
    let differs = 0;
    for (let value = 23; value <= 25; value += 0.02) {
      const { tick, open } = ((from: number) => ({ tick: from, open: Math.round((from - 720 - 30) * 1e6) / 1e6 }))(Number(contactsOf(belted(2, ratio(value)))[0]?.[0]));
      const engine = engineOf(belted(2, (json) => {
        ratio(value)(json);
        json.intake.open = open;
      }));
      if (foldAngle(Math.round((open + 30) * 1e6) / 1e6, CYCLE) !== tick) differs += 1;
      expect(engine.valveStops.find(({ forward }) => forward === 'intake-open')?.crank).toBe(tick);
      expect(trainOf(engine).contacts[0]?.from).toEqual({ angle: tick, valves: ['exhaust'] });
    }
    expect(differs).toBeGreaterThan(0);
  });

  it('でたらめな定義で、0.05° ごとの総当たりと同じ。端は、0 以上 720 未満で、格子に乗る', () => {
    const random = randomNumbers(92);
    let count = 0;
    for (let i = 0; i < 150; i += 1) {
      const json = randomBelt(random);
      const { contacts } = trainOf(engineOf(json));
      count += contacts.length;
      for (const { from, to } of contacts) {
        for (const { angle, valves } of [from, to]) {
          expect(angle).toBeGreaterThanOrEqual(0);
          expect(angle).toBeLessThan(720);
          expect(angle).toBeCloseTo(Math.round(angle * 1e6) / 1e6, 12);
          for (const valve of valves) expect(Math.abs(clearanceByHand(json, valve, angle))).toBeLessThan(1e-5);
        }
      }
      for (let step = 0; step < 14_400; step += 1) {
        const angle = step / 20;
        const isIn = contacts.some(({ from: { angle: from }, to: { angle: to } }) => (from <= to ? angle >= from && angle <= to : angle >= from || angle <= to));
        const narrowest = Math.min(...VALVES.map((valve) => clearanceByHand(json, valve, angle)));
        if (isIn !== narrowest <= 0 && Math.abs(narrowest) > 1e-6) throw new Error(JSON.stringify([json, angle, narrowest, contacts]));
      }
    }
    expect(count).toBeGreaterThan(40);
  });

  it.each([
    [8.2, null], [9, 6], [10, 5], [11, 5], [12, 4], [13, 4], [14, 4], [15, 3], [16, 3], [20, 3], [25, 2],
  ])('圧縮比 %d では、当たるのは %s コマから。遅れる向きも、早まる向きも同じ（UI-19、9.4）', (value, first) => {
    for (const side of [1, -1]) {
      const hits = [1, 2, 3, 4, 5, 6, 7, 8].filter((slip) => contactsOf(belted(side * slip, ratio(value))).length > 0);
      expect(hits[0] ?? null).toBe(first);
      if (first !== null) expect(hits).toHaveLength(9 - first); // その先の 8 コマまで、ずっと当たる
    }
  });

  it.each([
    [2, 22.968597737], [3, 14.570551624], [5, 9.2899299603], [7, 8.2222222215],
  ])('%d コマでは、圧縮比 %d が、当たる境目（付録 G.6）', (slip, value) => {
    for (const side of [1, -1]) {
      expect(contactsOf(belted(side * slip, ratio(value)))).toHaveLength(1);
      expect(contactsOf(belted(side * slip, ratio(value - 1e-6)))).toEqual([]);
    }
  });
});

describe('2 つの弁の範囲のまとめ方（AD-48、2dR-02・03）', () => {
  const STEP = 60_000_000;
  const POINTS = 12;
  /** `from`・`to` は、1 周を 12 に分けた点の番号 */
  const zone = (valve: ValveName, from: number, to: number): TickZone => ({ from: { tick: from * STEP, valves: [valve] }, to: { tick: to * STEP, valves: [valve] } });
  /** 別のやり方で作った和。点と、点の間を、交互に 24 のますに並べて塗る */
  function painted(zones: readonly (readonly [ValveName, number, number])[]) {
    const cells = Array.from({ length: 2 * POINTS }, () => false);
    for (const [, from, to] of zones) for (let i = 0; i <= 2 * ((to - from + POINTS) % POINTS); i += 1) cells[(2 * from + i) % cells.length] = true;
    if (cells.every(Boolean)) return null; // 1 周すべてで当たる弁は無い
    const ends: { from: number; to: number }[] = [];
    cells.forEach((cell, i) => {
      if (!cell || cells.at(i - 1) === true) return;
      let last = i;
      while (cells[(last + 1) % cells.length] === true) last += 1;
      ends.push({ from: (i / 2) * STEP, to: ((last / 2) % POINTS) * STEP });
    });
    const names = (at: number, side: 1 | 2): ValveName[] => VALVES.filter((valve) => zones.some((each) => each[0] === valve && each[side] * STEP === at));
    return ends.map(({ from, to }) => ({ from: { tick: from, valves: names(from, 1) }, to: { tick: to, valves: names(to, 2) } }));
  }
  const ordered = (zones: readonly TickZone[]) => [...zones].sort((a, b) => a.from.tick - b.from.tick);

  it('同じ端・接するだけ・片方が含まれる・0° をまたぐ・1 点の、すべての組で、別のやり方の和と同じ', () => {
    let [together, apart] = [0, 0];
    for (let code = 0; code < POINTS ** 4; code += 1) {
      const [a = 0, b = 0, c = 0, d = 0] = [0, 1, 2, 3].map((place) => Math.floor(code / POINTS ** place) % POINTS);
      const expected = painted([['exhaust', a, b], ['intake', c, d]]);
      if (expected === null) continue;
      const found = ordered(mergeZones([zone('exhaust', a, b), zone('intake', c, d)]));
      if (JSON.stringify(found) !== JSON.stringify(expected)) throw new Error(JSON.stringify([a, b, c, d, found, expected]));
      if (found.length === 1) together += 1;
      else apart += 1;
    }
    expect(together).toBeGreaterThan(5000);
    expect(apart).toBeGreaterThan(3000);
  });

  it('3 つ以上でも、まとめる順によらない', () => {
    const random = randomNumbers(93);
    for (let i = 0; i < 3000; i += 1) {
      const zones = Array.from({ length: 4 }, (_, index): readonly [ValveName, number, number] => {
        const from = Math.floor(random() * POINTS);
        return [index % 2 === 0 ? 'exhaust' : 'intake', from, (from + Math.floor(random() * 4)) % POINTS];
      });
      const expected = painted(zones);
      if (expected !== null) expect(ordered(mergeZones(zones.map((each) => zone(...each))))).toEqual(expected);
    }
  });
});

describe('区間の中で、いちばん狭いすき間（PHY-17、9.3）', () => {
  it('でたらめな定義と区間で、総当たりと合う', () => {
    const random = randomNumbers(94);
    let inside = 0;
    for (let i = 0; i < 100; i += 1) {
      const json = randomBelt(random);
      const train = trainOf(engineOf(json));
      for (let start = 0; start < 720; start += 15) {
        const end = start + 15 * random();
        const [low, high] = random() < 0.5 ? [start, end] : [end, start];
        const { valve, angle, clearance } = narrowestBetween(train, low, high);
        let least = Infinity;
        for (let step = 0; step <= 300; step += 1) for (const each of VALVES) least = Math.min(least, clearanceByHand(json, each, start + ((end - start) * step) / 300));
        expect(clearance * 1000).toBeLessThanOrEqual(least + 1e-9);
        expect(clearance * 1000).toBeGreaterThan(least - 0.02 * (1 + Math.abs(least)));
        expect(clearance * 1000).toBeCloseTo(clearanceByHand(json, valve, angle), 9);
        if (angle !== start && angle !== end) inside += 1;
      }
    }
    expect(inside).toBeGreaterThan(50);
  });
});

describe('ずれ 0 は、書いていない定義と同じ（SHR-05・DEF-15）', () => {
  const kick = (json: Json): void => void (json.start.from = 'kick');
  /** 同じ値の、`belt` を書いたものと書かないもの */
  const pair = (json: Json): readonly [Engine, Engine] => {
    const { belt: _, ...plain } = json;
    return [engineOf(json), engineOf(plain)];
  };

  it.each<[string, Json]>([['見本の値', belted(0, kick)], ['アイドル', { ...changed('idle-1', kick), belt: { slip: 0, lift: 9 } }]])('当たる範囲の無い定義をキックで始めると、ビットまで同じ（%s）', (_, json) => {
    const [engine, plain] = pair(json);
    let [state, other] = [initialState(engine), initialState(plain)];
    expect(state).toEqual(other);
    for (let i = 0; i < 400; i += 1) {
      const [now, before] = [advance(engine, state), advance(plain, other)];
      expect(now).toEqual(before); // 0 と -0 も区別する
      if (now.type !== 'moved' || before.type !== 'moved') throw new Error('進めません');
      [state, other] = [now.next, before.next];
    }
  });

  it('ずれ 0 でも当たる定義は、当たる区間の手前まで同じ', () => {
    const [engine, plain] = pair(overlapped(0, 15, kick));
    let [state, other] = [initialState(engine), initialState(plain)];
    let same = 0;
    for (;;) {
      const [now, before] = [advance(engine, state), advance(plain, other)];
      if (now.type !== 'moved' || before.type !== 'moved') throw new Error('進めません');
      if (now.events.some(({ kind }) => kind === 'collision')) break;
      expect(now).toEqual(before);
      [state, other] = [now.next, before.next];
      same += 1;
    }
    expect(state).toMatchObject({ cycle: 0, angle: 660 });
    expect(same).toBeGreaterThan(30);
  });
});
