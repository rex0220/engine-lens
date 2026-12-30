import { describe, expect, it } from 'vitest';
import { advance, initialState, parseEngine, writePath } from '../src/engine';
import { foldAngle } from '../src/engine/units';
import { LAYOUTS, PISTON_LAYOUTS } from '../src/share/layout';
import { BUILD_TEXTS } from '../src/text';
import { arranged, belted, changed, coldDiesel, CYCLE, diesel, engineOf, hydrogen, isDeepFrozen, type Json, knocking, MULTI, problems, randomNumbers, repeated, sample, SAMPLE_IDS } from './helpers';

const broken = (change: (json: Json) => void): string[] => problems(changed('idle-1', change));
/** "a.b[0].c" の場所の値を書き換える。 */
const put = (path: string, value: unknown) => (json: Json): void => {
  const keys = path.split(/[.[\]]+/).filter((key) => key !== '');
  const last = keys.pop() as string;
  keys.reduce((at, key) => at[key], json)[last] = value;
};

/** 検査の後に残る項目だけにした JSON。形式と版は、定義には入らない */
const definitionOf = (json: Json): Json => {
  const definition = structuredClone(json);
  for (const key of ['format', 'version']) delete definition[key];
  return definition;
};

describe('定義 JSON の検査（DEF-01〜DEF-03・DEF-07）', () => {
  it.each(SAMPLE_IDS)('見本 %s を読める', (name) => {
    expect(problems(sample(name))).toEqual([]);
  });

  it.each([[null], ['x'], [[]], [undefined], [3]])('オブジェクトでない値 %j', (value) => {
    expect(problems(value)).toEqual(['error ']);
  });

  it('形式か版が違えば、ほかは調べない', () => {
    expect(broken((json) => Object.assign(json, { format: 'watch-lens-movement', fuel: 0 }))).toEqual(['error format']);
    expect(broken((json) => Object.assign(json, { version: 2, fuel: 0 }))).toEqual(['error version']);
    expect(broken((json) => (json.version = '1'))).toEqual(['error version']);
  });

  it('離れたところの誤りを、1 回でまとめて返す', () => {
    const found = broken((json) => {
      json.connections = [];
      delete json.name;
      json.crankshaft.inertia = 0;
      json.cylinders[0].bore = '70';
      json.cylinders[0].color = 'red';
      json.intake = 5;
      delete json.exhaust.close;
      json.start.spark = 1;
    });
    expect(found.sort()).toEqual(
      ['connections', 'name', 'crankshaft.inertia', 'cylinders[0].bore', 'cylinders[0].color', 'intake', 'exhaust.close', 'start.spark']
        .map((where) => `error ${where}`)
        .sort(),
    );
  });

  it('例の項目は、すべて必須で、無ければ 1 つずつ知らせる', () => {
    const paths = (value: Json, where: string): string[] =>
      Object.keys(value).flatMap((key) => {
        const path = Array.isArray(value) ? `${where}[${key}]` : where === '' ? key : `${where}.${key}`;
        const inner = value[key];
        return typeof inner === 'object' ? [...(Array.isArray(value) ? [] : [path]), ...paths(inner, path)] : [path];
      });
    const all = paths(sample('idle-1'), '');
    expect(all).toHaveLength(35);
    for (const path of all) {
      const found = broken((json) => {
        const keys = path.split(/[.[\]]+/).filter((key) => key !== '');
        const last = keys.pop() as string;
        delete keys.reduce((at, key) => at[key], json)[last];
      });
      expect(found, path).toEqual([`error ${path}`]);
    }
  });

  // [場所, 下限, 上限]。外れたら知らせは 1 つだけ
  it.each([
    ['crankshaft.inertia', 0.001, 10],
    ['crankshaft.friction', 0.1, 100],
    ['crankshaft.frictionPerSpeed', 0.0001, 0.1],
    ['balancer.counterweight', 0, 1],
    ['balancer.shaft', 0, 1],
    ['cylinders[0].compressionRatio', 4, 25],
    ['cylinders[0].reciprocatingMass', 0.001, 5],
    ['intake.open', -60, 40],
    ['intake.close', 150, 280],
    ['exhaust.open', 440, 570],
    ['exhaust.close', 680, 780],
    ['start.rpm', 100, 6000],
    ['start.throttle', 0, 1],
    ['start.load', 0, 1000],
    ['start.advance', -20, 60],
  ])('%s は %d〜%d', (path, min, max) => {
    expect(broken(put(path, min))).toEqual([]);
    expect(broken(put(path, max))).toEqual([]);
    for (const value of [min - 1e-6, max + 1e-6, String(min), null, true, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(broken(put(path, value)), String(value)).toEqual([`error ${path}`]);
    }
  });

  it('内径と行程は 20〜200 mm。ほかの項目との比は、合わせて変えて調べる', () => {
    const sized = (bore: number, stroke: number) =>
      broken((json) => {
        const piston = (Math.PI * bore ** 2) / 4;
        Object.assign(json.cylinders[0], { bore, stroke, rod: stroke * 2 });
        Object.assign(json.intake, { area: piston * 0.1, throttleArea: piston * 0.01 });
        json.exhaust.area = piston * 0.1;
      });
    expect(sized(20, 20)).toEqual([]);
    expect(sized(200, 200)).toEqual([]);
    expect(sized(19.9, 20)).toEqual(['error cylinders[0].bore']);
    expect(sized(20, 200.1)).toEqual(['error cylinders[0].stroke']);
  });

  it('部品をまたぐ範囲: コンロッドと行程、弁とピストンの面積', () => {
    const piston = (Math.PI * 70 ** 2) / 4;
    expect(broken(put('cylinders[0].rod', 65))).toEqual([]);
    expect(broken(put('cylinders[0].rod', 325))).toEqual([]);
    for (const rod of [64.9, 325.1, 0, -120]) expect(broken(put('cylinders[0].rod', rod))).toEqual(['error cylinders[0].rod']);
    for (const [path, min, max] of [['intake.area', 0.01, 0.3], ['intake.throttleArea', 0.0001, 0.3], ['exhaust.area', 0.01, 0.3]] as const) {
      expect(broken(put(path, piston * min * 1.0001))).toEqual([]);
      expect(broken(put(path, piston * max * 0.9999))).toEqual([]);
      for (const area of [piston * min * 0.999, piston * max * 1.001, 0, -400]) expect(broken(put(path, area)), `${path} ${area}`).toEqual([`error ${path}`]);
    }
  });

  it('十進でちょうど境目の値は正しい。2 進の丸め誤差では外れない（0D-02）', () => {
    const sized = (stroke: number, rod: number) => broken((json) => Object.assign(json.cylinders[0], { stroke, rod }));
    expect(20.04 * 5).toBeLessThan(100.2); // この組は、そのまま比べると外れる
    expect(sized(20.04, 100.2)).toEqual([]);
    for (let k = 2000; k <= 20000; k += 7) {
      const [stroke, rod] = [k / 100, (k * 5) / 100];
      if (sized(stroke, rod).length > 0 || sized(stroke, stroke).length > 0) throw new Error(`行程 ${stroke}`);
    }
    expect(sized(20.04, 100.2001)).toEqual(['error cylinders[0].rod']);
    expect(sized(20.04, 20.0399)).toEqual(['error cylinders[0].rod']);
  });

  it('知らない項目の名前が、ほかの項目の場所と同じ文字でも、別々に知らせる（0D-03）', () => {
    const both = broken((json) => {
      json['intake.area'] = 3;
      json.intake.area = 1;
    });
    expect(both.sort()).toEqual(['error ["intake.area"]', 'error intake.area']);
    expect(broken((json) => (json.cylinders[0]['内径'] = 70))).toEqual(['error cylinders[0]["内径"]']);
    expect(broken((json) => (json.intake.lift = 8))).toEqual(['error intake.lift']);
  });

  it('比べる相手に誤りがあれば、またぐ範囲は調べない。1 つの値だけで分かる誤りは、別に知らせる', () => {
    expect(broken(put('cylinders[0].stroke', '65'))).toEqual(['error cylinders[0].stroke']);
    expect(broken(put('cylinders[0].bore', 1000))).toEqual(['error cylinders[0].bore']);
    const both = broken((json) => {
      json.cylinders[0].bore = '70';
      json.intake.area = -400;
    });
    expect(both.sort()).toEqual(['error cylinders[0].bore', 'error intake.area']);
  });

  it('名前と燃料と始め方', () => {
    expect(broken(put('name', 'あ'.repeat(100)))).toEqual([]);
    for (const name of ['', 'あ'.repeat(101), 1]) expect(broken(put('name', name))).toEqual(['error name']);
    for (const id of ['', 'x'.repeat(21), 1]) expect(broken(put('cylinders[0].id', id))).toEqual(['error cylinders[0].id']);
    for (const fuel of ['gasolin', '', null]) expect(broken(put('fuel', fuel))).toEqual(['error fuel']);
    for (const from of ['idle', 0]) expect(broken(put('start.from', from))).toEqual(['error start.from']);
  });
});

describe('気筒の一覧と「未対応」（DEF-04・DEF-08）', () => {
  /** 2 番の気筒を足す。 */
  const second = (changes: Json = {}) => (json: Json): void => {
    json.cylinders.push({ ...json.cylinders[0], id: '2', delay: 360, ...changes });
  };

  it('水素は 1 気筒だけ。2 気筒以上は、ほかの「未対応」と、まとめて知らせる（DEF-14）', () => {
    const put2 = (changes: Json) => (json: Json): void => {
      second(changes)(json);
      Object.assign(json, { fuel: 'hydrogen', supply: 'port', hotSpot: 400 });
    };
    expect(broken(put2({}))).toEqual(['unsupported fuel']);
    expect(broken(put2({ delay: 90 }))).toEqual(['unsupported cylinders', 'unsupported fuel']);
  });

  it('書き誤りがあれば、「未対応」は知らせない', () => {
    expect(broken((json) => (second({ delay: 90 })(json), (json.start.rpm = 0)))).toEqual(['error start.rpm']);
    expect(broken(second({ id: '1' }))).toEqual(['error cylinders[1].id']);
    expect(broken(second({ delay: 720 }))).toEqual(['error cylinders[1].delay']);
  });

  it.each(PISTON_LAYOUTS)('並び %s は動かせる（DEF-09）。気筒の名前は、違ってよい', (name) => {
    expect(problems(arranged(name))).toEqual([]);
    const { delays } = LAYOUTS[name];
    const engine = engineOf(arranged(name));
    expect(engine.chambers.map(({ delay }) => delay)).toEqual(delays);
    expect(initialState(engine).chambers.length).toBe(delays.length);
  });

  it('ほかの並びは「未対応」。気筒の数と遅れが同じでも、順が違えば断る（DEF-09）', () => {
    const lined = (delays: readonly number[]) =>
      broken((json) => (json.cylinders = delays.map((delay, i) => ({ ...json.cylinders[0], id: String(i), delay }))));
    const wrong = [
      [0, 0], [0, 90], [0, 540], [0, 359.999999], [0, 240, 480], [0, 180, 540, 360], [0, 360, 180, 540], [0, 540, 180, 360, 90], [0, 180, 360, 540],
      [0, 120, 240, 360, 480, 600], [0, 480, 240, 600, 360, 120], [0, 540, 180, 360, 540, 180],
    ];
    for (const delays of wrong) expect(lined(delays), delays.join()).toEqual(['unsupported cylinders']);
  });

  it('値の違う気筒、キック、バランサー軸のある多気筒は「未対応」（DEF-09・DEF-11、6.3）', () => {
    for (const changes of [{ bore: 71 }, { stroke: 64 }, { rod: 121 }, { compressionRatio: 10.1 }, { reciprocatingMass: 0.26 }]) {
      expect(broken(second(changes)), JSON.stringify(changes)).toEqual(['unsupported cylinders']);
    }
    for (const name of MULTI) {
      expect(problems(arranged(name, (json) => (json.start.from = 'kick')))).toEqual(['unsupported start.from']);
      expect(problems(arranged(name, (json) => (json.balancer.shaft = 0.1)))).toEqual(['unsupported balancer.shaft']);
    }
    // 最後の気筒だけが違っても、見つける
    const six = arranged('6');
    six.cylinders[5].bore += 0.001;
    expect(problems(six)).toEqual(['unsupported cylinders']);
    six.start.from = 'kick';
    six.cylinders[5].delay = 0;
    expect(problems(six)).toEqual(['unsupported cylinders', 'unsupported cylinders', 'unsupported start.from']);
  });

  it('値がどれも範囲の中でも、初めの状態を計算できない多気筒は「未対応」で、例外は出ない（2aC-01）', () => {
    // 小さい気筒に、範囲いっぱいの弁を付け、長く重ねて開ける
    const extreme = (name: (typeof PISTON_LAYOUTS)[number], close: number) => {
      const json = arranged(name);
      for (const cylinder of json.cylinders) Object.assign(cylinder, { bore: 70, stroke: 20, rod: 80, compressionRatio: 25 });
      Object.assign(json.intake, { open: -60, area: 1000, throttleArea: 1000 });
      Object.assign(json.exhaust, { close, area: 1000 });
      Object.assign(json.start, { rpm: 100, throttle: 1 });
      return json;
    };
    expect(problems(extreme('6', 780))).toEqual(['unsupported cylinders']);
    expect(problems(extreme('6', 730))).toEqual([]);
    // 1 気筒は、検査を通り、動かすと「計算できない」で止まる（v1.0.0 と同じ）
    const alone = engineOf(extreme('1', 780));
    expect(advance(alone, initialState(alone))).toEqual({ type: 'failed', reason: 'step-limit' });
  });

  it('気筒の数と、1 番の気筒の遅れ', () => {
    expect(broken(put('cylinders', []))).toEqual(['error cylinders']);
    expect(broken(put('cylinders', {}))).toEqual(['error cylinders']);
    expect(broken(put('cylinders', [1]))).toEqual(['error cylinders[0]']);
    expect(broken((json) => (json.cylinders = Array.from({ length: 7 }, (_, i) => ({ ...json.cylinders[0], id: String(i) }))))).toEqual(['error cylinders']);
    expect(broken(put('cylinders[0].delay', 180))).toEqual(['error cylinders[0].delay']);
    expect(broken(put('cylinders[0].delay', -1))).toEqual(['error cylinders[0].delay']);
  });

  it('弁の面積は、すべての気筒のピストンと比べ、知らせは項目ごとに 1 つ', () => {
    expect(broken(second({ bore: 20 })).sort()).toEqual(['error exhaust.area', 'error intake.area']);
    const three = broken((json) => {
      second({ bore: 20 })(json);
      second({ bore: 21, id: '3' })(json);
    });
    expect(three.sort()).toEqual(['error exhaust.area', 'error intake.area']);
  });
});

describe('オクタン価と軽油（DEF-12・DEF-13、設計書 7.3）', () => {
  /** ガソリンだけの項目と、軽油だけの項目 */
  const onlyGasoline = { octane: 90, 'intake.throttleArea': 100, 'start.throttle': 0.5, 'start.spark': true };
  const onlyDiesel = { wallTemperature: 27, 'start.amount': 0.3, 'start.injection': true };
  const reasons = (json: Json): Record<string, string> => {
    const result = parseEngine(json);
    return result.ok ? {} : Object.fromEntries(result.diagnostics.map((each) => [writePath(each.where), BUILD_TEXTS.ja.problem(each)]));
  };

  it('3 つの実験の値を読める。書いた項目だけが、定義に入る', () => {
    for (const json of [knocking(), diesel(), coldDiesel()]) expect(engineOf(json).definition).toEqual(definitionOf(json));
    expect(engineOf(sample('idle-1')).definition).not.toHaveProperty('octane');
    expect(engineOf(sample('idle-1')).ignitionDelay).toBeNull();
  });

  it('オクタン価は、書かなくてよい。80〜100 の数に限る', () => {
    for (const octane of [80, 87.5, 100]) expect(broken(put('octane', octane)), String(octane)).toEqual([]);
    for (const octane of [79.999, 100.001, 0, -90, '90', null, true]) expect(broken(put('octane', octane)), String(octane)).toEqual(['error octane']);
  });

  it('軽油の壁の温度は、必ず書く。0〜250 ℃ の数に限り、計算では K にする', () => {
    for (const wallTemperature of [0, 27, 250]) {
      const engine = engineOf(diesel(put('wallTemperature', wallTemperature)));
      expect(engine.gas.wallTemperature).toBe(wallTemperature + 273.15);
    }
    for (const wrong of [-0.001, 250.001, '27', null]) expect(problems(diesel(put('wallTemperature', wrong))), String(wrong)).toEqual(['error wallTemperature']);
    expect(problems(diesel((json) => delete json.wallTemperature))).toEqual(['error wallTemperature']);
    expect(engineOf(knocking()).gas.wallTemperature).toBe(420); // ガソリンは、いままでの仮の値のまま
  });

  it('軽油の項目は、どれも必須で、範囲を外れたら 1 つずつ知らせる', () => {
    for (const key of ['from', 'rpm', 'amount', 'load', 'advance', 'injection']) expect(problems(diesel((json) => delete json.start[key])), key).toEqual([`error start.${key}`]);
    for (const [key, low, high] of [['amount', 0, 1], ['load', 0, 1000], ['advance', -20, 60]] as const) {
      for (const value of [low, high]) expect(problems(diesel(put(`start.${key}`, value))), `${key} ${value}`).toEqual([]);
      for (const value of [low - 0.001, high + 0.001, '1']) expect(problems(diesel(put(`start.${key}`, value))), `${key} ${value}`).toEqual([`error start.${key}`]);
    }
    expect(problems(diesel(put('start.injection', 1)))).toEqual(['error start.injection']);
  });

  it('ほかの燃料の項目は書き誤りで、どの燃料のものかを知らせる', () => {
    for (const [path, value] of Object.entries(onlyDiesel)) {
      for (const json of [changed('idle-1', put(path, value)), knocking(put(path, value))]) {
        expect(problems(json)).toEqual([`error ${path}`]);
        expect(reasons(json)[path]).toBe('軽油の定義だけに書ける項目です。');
      }
    }
    for (const [path, value] of Object.entries(onlyGasoline)) {
      const json = diesel(put(path, value));
      expect(problems(json)).toEqual([`error ${path}`]);
      expect(reasons(json)[path]).toBe(path === 'octane' ? 'ガソリンの定義だけに書ける項目です。' : 'ガソリンと水素の定義だけに書ける項目です。');
    }
    for (const [path, value] of [['supply', 'port'], ['hotSpot', 400]] as const) {
      for (const json of [knocking(put(path, value)), diesel(put(path, value))]) expect(reasons(json)[path]).toBe('水素の定義だけに書ける項目です。');
    }
    expect(reasons(knocking(put('start.color', 1)))['start.color']).toBe('知らない項目です。');
    // 燃料の名前だけを替えたときは、替えた後の燃料にそろえて知らせる
    expect(broken(put('fuel', 'diesel')).sort()).toEqual(['intake.throttleArea', 'start.amount', 'start.injection', 'start.spark', 'start.throttle', 'wallTemperature'].map((where) => `error ${where}`));
    expect(broken(put('fuel', 'hydrogen')).sort()).toEqual(['error hotSpot', 'error supply']);
  });

  it('気筒が 2 つ以上なら、オクタン価も軽油も「未対応」', () => {
    for (const name of MULTI) {
      expect(problems(arranged(name, put('octane', 90)))).toEqual(['unsupported octane']);
      expect(problems(repeated(diesel(), name))).toEqual(['unsupported fuel']);
    }
  });
});

describe('検査を通った定義（DEF-05・DEF-06・ENG-06）', () => {
  it('中まで凍結してあり、元の JSON を書き換えても変わらない', () => {
    const json = sample('idle-1');
    const engine = engineOf(json);
    expect(isDeepFrozen(engine)).toBe(true);
    const before = JSON.stringify(engine);
    json.cylinders[0].bore = 100;
    json.start.rpm = 5;
    json.crankshaft.inertia = 9;
    expect(JSON.stringify(engine)).toBe(before);
    expect(engine.definition).toMatchObject({ name: json.name, fuel: 'gasoline', cylinders: [{ bore: 70 }], start: { rpm: 1000 } });
  });

  it('mm・mm² を m・m² にする。容積は、手で計算した値と合う', () => {
    const { chambers: [chamber], inertia, friction } = engineOf(sample('idle-1'));
    expect([inertia, friction]).toEqual([0.05, 1.2]);
    // 内径 70 mm・行程 65 mm の行程容積は 250.1493 cc。圧縮比 10 なので、すき間はその 1/9
    expect(chamber.shapeAt(180).volume - chamber.shapeAt(0).volume).toBeCloseTo(250.1493e-6, 10);
    expect(chamber.shapeAt(180).volume / chamber.shapeAt(0).volume).toBeCloseTo(10, 10);
    expect([chamber.intake.area, chamber.throttleArea ?? 0, chamber.exhaust.area].map((v) => +v.toPrecision(12))).toEqual([4e-4, 5e-5, 4e-4]);
  });

  it('弁の角度を 1e-6° の格子にそろえる（AD-14）', () => {
    const { chambers: [{ intake, exhaust }], valveStops } = engineOf(
      changed('idle-1', (json) => {
        Object.assign(json.intake, { open: 0.0000004, close: 220.0000004 });
        Object.assign(json.exhaust, { open: 499.9999996, close: 719.9999996 });
      }),
    );
    expect([intake.open, intake.close, exhaust.open, exhaust.close]).toEqual([0, 220, 500, 720]);
    expect(valveStops.map(({ angle }) => angle)).toEqual([0, 220, 500, 0]);
  });

  it('停留点の角度は、0〜720° に折り返した後も、格子の数のまま。どの燃料でも、何気筒でも、ずらしても同じ（AD-14、2dC-02）', () => {
    const random = randomNumbers(29);
    const micro = (from: number, to: number): number => Math.round((from + (to - from) * random()) * 1e6) / 1e6;
    let differs = 0;
    for (let i = 0; i < 400; i += 1) {
      const [open, close, begin, end] = [micro(-60, 20), micro(180, 280), micro(450, 540), micro(680, 760)];
      const turn = (json: Json): void => {
        Object.assign(json.intake, { open, close });
        Object.assign(json.exhaust, { open: begin, close: end });
      };
      const slip = Math.floor(random() * 17) - 8;
      const kinds = [[changed('idle-1', turn), 0], [repeated(changed('idle-1', turn), MULTI[i % MULTI.length]!), 0], [diesel(turn), 0], [hydrogen(turn), 0], [belted(slip, turn), slip]] as const;
      const [json, teeth] = kinds[i % kinds.length]!;
      for (const { angle, crank } of engineOf(json).valveStops) {
        for (const each of [angle, crank]) expect([each, each >= 0 && each < 720]).toEqual([Math.round(each * 1e6) / 1e6, true]);
      }
      expect(engineOf(json).valveStops.slice(0, 4).map(({ angle }) => Math.round(angle * 1e6))).toEqual([open, close, begin, end].map((angle) => (Math.round(angle * 1e6) + teeth * 15e6 + 1440e6) % 720e6));
      if ([open, end].some((angle) => foldAngle(angle, CYCLE) !== Math.round(foldAngle(angle, CYCLE) * 1e6) / 1e6)) differs += 1;
    }
    expect(differs).toBeGreaterThan(50);
  });

  it('「回っているところから」と「キック」', () => {
    const running = initialState(engineOf(sample('idle-1')));
    expect(running).toMatchObject({ cycle: 0, angle: 0, time: 0, controls: { throttle: 0.124, load: 0, advance: 10, spark: true } });
    expect(running.omega).toBeCloseTo((1000 * 2 * Math.PI) / 60, 10);
    expect(running.chambers[0]).toMatchObject({ fuel: 0, fired: false, burn: null });

    const kicked = initialState(engineOf(sample('kick-start-1')));
    expect(kicked).toMatchObject({ cycle: 0, angle: 180, controls: { throttle: 1 } });
    const { mass, fuel } = kicked.chambers[0];
    expect(fuel / mass).toBeCloseTo(1 / 15.7, 12);
    // 1 気圧・300 K の混合気。気体の状態方程式で、277.94 cc が 0.32710 g
    expect(mass * 1e3).toBeCloseTo((101325 * 277.9437e-6 * 1e3) / (287 * 300), 6);
  });

  it('-0 は 0 にそろえる', () => {
    const result = parseEngine(JSON.parse(JSON.stringify(sample('idle-1')).replace('"load":0', '"load":-0')));
    expect(result.ok && Object.is(result.engine.definition.start.load, 0)).toBe(true);
  });
});
