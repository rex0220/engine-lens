import { describe, expect, it } from 'vitest';
import { type Diagnostic, parseEngine, writePath } from '../src/engine';
import { rotarySizeOf } from '../src/engine/definition/compile';
import { compressionLimits, flankFault, flankOf, mouthAreaOf, roomShape } from '../src/engine/rotary';
import { BUILD_TEXTS } from '../src/text';
import { engineOf, isDeepFrozen, type Json, neighbor, problems, rotary } from './helpers';

// ロータリーの定義の検査（DEF-16、docs/architecture.md 10.3・10.9）。

const found = (change: (json: Json) => void): readonly string[] => problems(rotary(change));
const diagnosticsOf = (json: Json): readonly Diagnostic[] => {
  const result = parseEngine(json);
  return result.ok ? [] : result.diagnostics;
};
/** "a.b" の場所の値を書き換える */
const put = (path: string, value: unknown) => (json: Json): void => {
  const [section, key] = path.split('.') as [string, string];
  json[section][key] = value;
};
/** 形を替え、面積を、その壁に合わせる */
const shaped = (rotor: Partial<Record<'eccentricity' | 'radius' | 'width' | 'compressionRatio', number>>, change: (json: Json) => void = () => {}): Json =>
  rotary((json) => {
    Object.assign(json.rotor, rotor);
    const face = Math.sqrt(3) * json.rotor.radius * json.rotor.width;
    Object.assign(json.intake, { area: face * 0.02, throttleArea: face * 0.005 });
    json.exhaust.area = face * 0.02;
    change(json);
  });
/** 日本語の知らせの文 */
const sayJa = (diagnostic: Diagnostic | undefined): string => (diagnostic === undefined ? '' : BUILD_TEXTS.ja.problem(diagnostic));
/** 知らせの中の、小数点のある数か、整数。`before` は、その数のすぐ後の言葉 */
const numberBefore = (diagnostic: Diagnostic | undefined, before: string): number => {
  const number = new RegExp(`(\\d+(?:\\.\\d+)?)${before}`).exec(sayJa(diagnostic))?.[1];
  if (number === undefined) throw new Error(`数がありません: ${JSON.stringify(diagnostic)}`);
  return Number(number);
};

describe('ロータリーの定義（DEF-16）', () => {
  it('見本の値を読める。組み立てた値は、中まで凍結してある', () => {
    const engine = engineOf(rotary());
    expect([engine.period, engine.chambers.map(({ delay }) => delay), engine.reciprocating, engine.valveTrain, engine.ignitionDelay]).toEqual([1080, [0, 360, 720], null, null, null]);
    expect(engine.rotor).toMatchObject({ eccentricity: 8.6e-3, mass: 0.84, counterweight: 1 });
    // DEF-17 の 125 cc から、0.07% 大きい
    expect(engine.rotor!.swept * 1e6).toBeCloseTo(125.09, 2);
    // ローターのぶんは、はずみ車の 0.3%（PHY-19）
    expect(engine.inertia).toBeCloseTo(0.05 + 0.84 * (0.0086 ** 2 + 0.0602 ** 2 / 36), 15);
    expect(isDeepFrozen(engine)).toBe(true);
    expect(engine.definition).not.toHaveProperty('cylinders');
  });

  it('cylinders と rotor は、どちらか 1 つだけ。形が決まらないので、時期の範囲は調べない', () => {
    const cylinder = { id: '1', bore: 70, stroke: 65, rod: 120, compressionRatio: 10, reciprocatingMass: 0.25, delay: 0 };
    expect(found((json) => (json.cylinders = [cylinder]))).toEqual(['error rotor']);
    expect(found((json) => delete json.rotor)).toEqual(['error cylinders']);
    // ほかの誤りは、一緒に知らせる
    expect([...found((json) => Object.assign(json, { cylinders: [cylinder], name: '' }))].sort()).toEqual(['error name', 'error rotor']);
  });

  it('例の項目は、すべて必須で、無ければ 1 つずつ知らせる', () => {
    const json = rotary();
    const paths = ['crankshaft', 'balancer', 'rotor', 'intake', 'exhaust', 'start'].flatMap((section) => Object.keys(json[section]).map((key) => [section, key] as const));
    expect(paths).toHaveLength(3 + 2 + 5 + 4 + 3 + 6);
    for (const [section, key] of paths) expect(found((each) => delete each[section][key]), `${section}.${key}`).toEqual([`error ${section}.${key}`]);
  });

  it('知らない項目を断る。歯数比は 3:2 に決まっているので、書けない', () => {
    expect(found((json) => (json.rotor.gearRatio = 1.5))).toEqual(['error rotor.gearRatio']);
    expect(found((json) => (json.rotor = 5))).toEqual(['error rotor']);
  });

  // [場所, 下限, 上限]。外れたら、知らせは 1 つだけ
  it.each([
    ['rotor.mass', 0.01, 5],
    ['intake.open', -60, 80],
    ['intake.close', 250, 380],
  ])('%s は %d〜%d', (path, min, max) => {
    for (const value of [min, max]) expect(found(put(path, value)), String(value)).toEqual([]);
    for (const value of [min - 1e-6, max + 1e-6, String(min), null, Number.NaN]) expect(found(put(path, value)), String(value)).toEqual([`error ${path}`]);
  });

  it('偏心量は 3〜25 mm、頂点までは 20〜250 mm、幅は 15〜200 mm', () => {
    for (const [eccentricity, radius] of [[3, 21], [25, 175], [4, 20], [25, 250]] as const) expect(problems(shaped({ eccentricity, radius })), `${eccentricity}・${radius}`).toEqual([]);
    for (const width of [15, 200]) expect(problems(shaped({ width })), `${width}`).toEqual([]);
    expect(problems(shaped({ eccentricity: 2.99, radius: 21 }))).toEqual(['error rotor.eccentricity']);
    expect(problems(shaped({ eccentricity: 25.01, radius: 175 }))).toEqual(['error rotor.eccentricity']);
    expect(problems(shaped({ eccentricity: 3, radius: 19.99 }))).toEqual(['error rotor.radius']);
    expect(problems(shaped({ eccentricity: 25, radius: 250.01 }))).toEqual(['error rotor.radius']);
    expect(problems(shaped({ width: 14.99 }))).toEqual(['error rotor.width']);
    expect(problems(shaped({ width: 200.01 }))).toEqual(['error rotor.width']);
  });

  it('頂点までは、偏心量の 5〜11 倍。外れていれば、その形から決まる上限は調べない', () => {
    for (const [eccentricity, radius] of [[8.6, 43], [8.6, 94.6], [8, 40], [8, 88]] as const) expect(problems(shaped({ eccentricity, radius })), `${eccentricity}・${radius}`).toEqual([]);
    for (const [eccentricity, radius] of [[8, 39.9], [8, 88.1]] as const) expect(problems(shaped({ eccentricity, radius, compressionRatio: 20 })), `${eccentricity}・${radius}`).toEqual(['error rotor.radius']);
  });

  it('面積は、1 室の壁の弦 × 幅の 0.5〜15%。絞りは 0.005〜15%。知らせの数を入れると通る', () => {
    const face = Math.sqrt(3) * 60.2 * 46.5;
    for (const [path, min, max] of [['intake.area', 0.005, 0.15], ['intake.throttleArea', 0.00005, 0.15]] as const) {
      for (const value of [face * min, face * max]) expect(found(put(path, value)), path).toEqual([]);
      for (const [value, before] of [[face * min * 0.999, ' mm² 以上'], [face * max * 1.001, ' mm² 以下']] as const) {
        expect(found(put(path, value)), path).toEqual([`error ${path}`]);
        expect(found(put(path, numberBefore(diagnosticsOf(rotary(put(path, value)))[0], before))), path).toEqual([]);
      }
    }
    expect(found(put('exhaust.area', face * 0.005))).toEqual([]);
    expect(found(put('exhaust.area', face * 0.00499))).toEqual(['error exhaust.area']);
  });
});

describe('排気口の時期と広さ（DEF-16、AD-55）', () => {
  it('開くのは 640〜800°、閉じるのは、その 365〜450° 後', () => {
    const timed = (open: number, close: number) => found((json) => Object.assign(json.exhaust, { open, close, area: 30 }));
    for (const [open, span] of [[640, 365], [640, 450], [800, 365], [800, 450], [735.1, 365], [735.1, 450]] as const) expect(timed(open, open + span), `${open} + ${span}`).toEqual([]);
    for (const span of [364.99, 450.01, 0, -300]) expect(timed(735, 735 + span), `${span}`).toEqual(['error exhaust.close']);
    // 開く角度が誤っていれば、それだけを知らせる。閉じる角度の範囲は、決まらない
    for (const open of [639.99, 800.01]) expect(timed(open, open + 20), `${open}`).toEqual(['error exhaust.open']);
    const [diagnostic] = diagnosticsOf(rotary((json) => (json.exhaust.close = 1090)));
    expect(sayJa(diagnostic)).toBe('排気口が開く角度（735°）の 365〜450° 後（1100 以上 1185 以下）にしてください。');
  });

  it('角度を細かく書いても、通ったものは、組み立てた後も範囲に入る。断ったものは、知らせの数を入れると通る（3aC-02）', () => {
    const timed = (open: number, close: number, area = 50) => rotary((json) => Object.assign(json.exhaust, { open, close, area }));
    const limitsOf = (diagnostic: Diagnostic | undefined) => [' 以上', ' 以下'].map((before) => numberBefore(diagnostic, before));
    // 格子にそろえると、開いている間が 364.999999° と 450.000001° になる
    for (const [open, close] of [[735.00000051, 1100.00000049], [735.00000049, 1185.00000051]] as const) expect(problems(timed(open, close)), `${open}`).toEqual(['error exhaust.close']);
    // 知らせの下限を入れても、通らなかったもの
    const limits = limitsOf(diagnosticsOf(timed(735.0000265, 1000))[0]);
    for (const close of limits) expect(problems(timed(735.0000265, close)), `${close}`).toEqual([]);

    const size = rotarySizeOf(rotary().rotor);
    const answers = [0, 0];
    for (let i = 0; i < 600; i += 1) {
      const open = 700 + i / 7 + (i % 3) * 5e-7;
      const span = i % 2 === 0 ? 365 : 450;
      const close = open + span + ((i % 11) - 5) * 3e-7;
      const result = parseEngine(timed(open, close));
      answers[Number(result.ok)]! += 1;
      if (!result.ok) {
        for (const each of limitsOf(result.diagnostics[0])) expect(problems(timed(open, each)), `${open} ${each}`).toEqual([]);
        continue;
      }
      const { exhaust } = result.engine.chambers[0];
      expect([Math.round(exhaust.crossing! * 1e6) >= 5e6, Math.round(exhaust.crossing! * 1e6) <= 90e6], `${open} ${close}`).toEqual([true, true]);
      const mouth = mouthAreaOf(size, exhaust.open, exhaust.close);
      expect(mouth).toBeGreaterThanOrEqual(exhaust.area);
      // 上限ちょうどの広さ。mm² に直すときの丸めで、最後の桁だけ口を越えるものは断る（3aS-03）
      const full = parseEngine(timed(open, close, mouth * 1e6));
      if (full.ok) expect(mouth).toBeGreaterThanOrEqual(full.engine.chambers[0].exhaust.area);
    }
    expect(Math.min(...answers)).toBeGreaterThan(100);
    const most = 114.45866112741882;
    expect([most, neighbor(most, -1)].map((area) => problems(timed(661.155556, 1026.155556, area)))).toEqual([['error exhaust.area'], []]);
    // 口の広さの上限も、組み立てた後の口で決める。ちょうどまで通す
    const built = mouthAreaOf(size, 735.000001, 1100.000001) * 1e6;
    expect([built, built * (1 + 1e-9)].map((area) => problems(timed(735.00000051, 1100.00000051, area)))).toEqual([[], ['error exhaust.area']]);
  });

  // [時期, R ÷ e, 有効な面積の上限（mm²）, それを決めるもの]。値は、試作で求めたもの（付録 H.6）
  it.each([
    [735, 1118, 7, 437.7, 'この時期の口は'],
    [735, 1100, 7, 98.2, 'この時期の口は'],
    [800, 1250, 5, 727.3, '15%'],
  ] as const)('%d〜%d°、R ÷ e が %d: 上限は %d mm²（3aR-04）', (open, close, ratio, most, reason) => {
    const json = (area: number) => rotary((each) => {
      Object.assign(each.exhaust, { open, close, area });
      if (ratio !== 7) each.rotor.eccentricity = 60.2 / ratio;
    });
    expect(problems(json(most - 0.1))).toEqual([]);
    expect(problems(json(most + 0.1))).toEqual(['error exhaust.area']);
    const [diagnostic] = diagnosticsOf(json(900));
    expect(sayJa(diagnostic)).toContain(reason);
    const written = numberBefore(diagnostic, reason === '15%' ? ' mm² 以下' : ' mm² まで');
    expect(written).toBeCloseTo(most, 0);
    expect(problems(json(written))).toEqual([]);
  });

  it('時期も誤っていれば、時期の誤りだけを知らせる', () => {
    expect(found((json) => Object.assign(json.exhaust, { close: 1300, area: 900 }))).toEqual(['error exhaust.close']);
    expect(found((json) => Object.assign(json.exhaust, { open: 600, area: 900 }))).toEqual(['error exhaust.open']);
  });

  it('いちばん狭い口でも、有効な面積の下限の 0.5% より広い', () => {
    for (let ratio = 5; ratio <= 11; ratio += 0.5) {
      const size = rotarySizeOf({ eccentricity: 60.2 / ratio, radius: 60.2, width: 46.5 });
      for (let open = 640; open <= 800; open += 10) expect(mouthAreaOf(size, open, open + 365) / (Math.sqrt(3) * size.radius * size.width), `${ratio}・${open}`).toBeGreaterThan(0.0145);
    }
  });
});

describe('圧縮比の上限と下限（DEF-16、AD-54、3aR-02）', () => {
  // [R ÷ e, 下限, 上限, 知らせに書く上限]。値は、試作で求めて四捨五入したもの（付録 H.2）。知らせの数は、上限なら切り捨て、下限なら切り上げ
  it.each([
    [5, 5.72, 10.95, 10.94],
    [7, 3.42, 14.09, 14.09],
    [11, null, 18.61, 18.61],
  ] as const)('R ÷ e が %d なら、%s〜%d', (ratio, flat, limit, touching) => {
    const json = (compressionRatio: number) => shaped({ eccentricity: 60 / ratio, radius: 60, compressionRatio });
    const size = rotarySizeOf({ eccentricity: 60 / ratio, radius: 60, width: 46.5 });
    const limits = compressionLimits(size);
    expect(limits.touching).toBeCloseTo(limit, 2);
    if (flat !== null) expect(limits.flat).toBeCloseTo(flat, 2);
    // 上限と下限の、手前・先
    expect([-1e-9, 1e-9].map((gap) => flankFault(size, limits.touching + gap))).toEqual([null, 'touching']);
    expect([-1e-9, 1e-9].map((gap) => flankFault(size, limits.flat + gap))).toEqual(['flat', null]);
    // 平らに近くても、壁の面積は有限
    const { wallArea } = roomShape(size, flankOf(size, limits.flat + 1e-9)!, limits.flat + 1e-9)(0);
    expect(wallArea).toBeGreaterThan(0);
    expect(wallArea).toBeLessThan(0.1);
    // 知らせに書いた数を入れると、通る。0.01 先は断る
    const [high] = diagnosticsOf(json(24));
    expect([writePath(high!.where), numberBefore(high, ' まで')]).toEqual(['rotor.compressionRatio', touching]);
    expect([touching, touching + 0.01].map((value) => problems(json(value)))).toEqual([[], ['error rotor.compressionRatio']]);
    if (flat === null || flat < 4) return expect(problems(json(4))).toEqual([]);
    const [low] = diagnosticsOf(json(4));
    expect([writePath(low!.where), numberBefore(low, ' から')]).toEqual(['rotor.compressionRatio', flat]);
    expect([flat, flat - 0.01].map((value) => problems(json(value)))).toEqual([[], ['error rotor.compressionRatio']]);
  });

  it('下限ちょうどでは断る。丸めで通っても、壁の面積は有限', () => {
    for (let ratio = 5; ratio <= 11; ratio += 0.25) {
      const size = rotarySizeOf({ eccentricity: 60 / ratio, radius: 60, width: 46.5 });
      const { flat } = compressionLimits(size);
      const flank = flankOf(size, flat);
      if (flank !== null) expect(roomShape(size, flank, flat)(0).wallArea).toBeLessThan(0.1);
    }
  });

  it('いろいろな形で、知らせに書いた数を入れると、いつも通る', () => {
    for (let ratio = 5; ratio <= 11; ratio += 0.1) {
      const json = (compressionRatio: number) => shaped({ eccentricity: 60 / ratio, radius: 60, compressionRatio });
      const [high] = diagnosticsOf(json(25));
      expect(problems(json(numberBefore(high, ' まで'))), `${ratio}`).toEqual([]);
      const [low] = diagnosticsOf(json(4));
      if (low !== undefined) expect(problems(json(numberBefore(low, ' から'))), `${ratio}`).toEqual([]);
    }
  });

  it('4〜25 の外なら、知らせは 1 つだけ', () => {
    for (const value of [3.99, 25.01]) expect(found(put('rotor.compressionRatio', value))).toEqual(['error rotor.compressionRatio']);
  });
});

describe('まだ動かせないロータリー（DEF-08・DEF-12・DEF-16、PHY-19）', () => {
  const toDiesel = (json: Json): void => {
    Object.assign(json, { fuel: 'diesel', wallTemperature: 147 });
    delete json.intake.throttleArea;
    json.start = { from: 'running', rpm: 1000, amount: 0.3, load: 0, advance: 10, injection: true };
  };
  it.each<[string, string, (json: Json) => void]>([
    ['軽油', 'fuel', toDiesel],
    ['水素', 'fuel', (json) => Object.assign(json, { fuel: 'hydrogen', supply: 'port', hotSpot: 400 })],
    ['オクタン価', 'octane', (json) => (json.octane = 90)],
    ['ベルトのずれ', 'belt', (json) => (json.belt = { slip: 1, lift: 9 })],
    ['キック', 'start.from', (json) => (json.start.from = 'kick')],
    ['バランサー軸', 'balancer.shaft', (json) => (json.balancer.shaft = 0.5)],
  ])('%s は「未対応」で、場所は %s', (_, where, change) => {
    expect(found(change)).toEqual([`unsupported ${where}`]);
  });

  it('いくつもあれば、まとめて知らせる', () => {
    expect(found((json) => {
      Object.assign(json, { octane: 90, belt: { slip: 0, lift: 9 } });
      json.start.from = 'kick';
      json.balancer.shaft = 1;
    })).toEqual(['unsupported octane', 'unsupported belt', 'unsupported start.from', 'unsupported balancer.shaft']);
  });
});
