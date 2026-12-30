import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { type Engine, parseEngine, valveAreaAt } from '../../src/engine';
import type { SampleId } from '../../src/samples';
import { build, sampleEngine, settingsOf } from '../../src/share/experiment';
import { type Field, FIELDS, fieldsIn, PARTS, type PartKey, pathOf } from '../../src/share/fields';
import { layoutOf } from '../../src/share/layout';
import { TEXTS } from '../../src/text';
import { partAt } from '../../src/ui/panels/pick';
import { RowFigure } from '../../src/ui/panels/RowFigure';
import { TIMING_HEIGHT } from '../../src/ui/panels/TimingChart';
import { belted, changed, diesel, engineOf, hydrogen, type Json, repeated, rotary } from '../helpers';
import { cycleOf, rotorShaped, shaped } from '../own-shapes';
import { drawn, figureOf, LANGUAGES, numbers, shownAt, timingOf } from './drawn';

// 「作る」の図: 押した所の部品、欄と図の変わる所、時期の図（docs/architecture.md 11.5、BLD-02、AD-63）。
// 本物の画面で押した所は、Chrome で確かめる（付録 I.10）。

type Case = readonly [name: string, engine: Engine];

describe('大きさの違うロータリーの図（AD-63、UI-20、11.5）', () => {
  it('歯車が文字に重なる形だけ、部屋の文字に縁取りを付ける', () => {
    const outlined = (engine: Engine): readonly boolean[] => [...drawn(figureOf(engine, 270)).querySelectorAll('[data-part="letter"]')].map((each) => each.hasAttribute('stroke') || /stroke-/.test(each.getAttribute('class') ?? ''));
    expect(outlined(sampleEngine('rotary-1'))).toEqual([false, false, false]);
    expect(outlined(rotorShaped(150, 25))).toEqual([true, true, true]);
  });
});

describe('端の寸法の、部品の厚み（AD-63、11.5）', () => {
  it('コンロッドが短い形では、断面図でも並びの図でも、クランク・コンロッド・ピストンを同じ割合で縮める', () => {
    const widths = (svg: SVGSVGElement): readonly number[] => ['crank', 'web', 'rod'].flatMap((name) => [...svg.querySelectorAll(`[data-part="${name}"]`)].slice(0, 1).map((each) => numbers(each, 'stroke-width')[0]!)).concat(numbers(svg.querySelector('[data-part="piston"]')!, 'height'));
    const both = (engine: Engine): readonly number[] => [figureOf(engine, 60), <RowFigure key="row" engine={engine} layout="2-180" shown={shownAt(engine, 60)} cylinder={0} onChoose={() => {}} size={{ width: 420, height: 400 }} isSmall={false} text={TEXTS.ja} />].flatMap((each) => widths(drawn(each)));
    // コンロッドの長さが 65 mm では、下死点で、クランクの中心から上の軸まで 32.5 mm しか空かない
    const [usual, tight] = [both(shaped([70, 65, 120 / 65, 10], '2-180')), both(shaped([70, 65, 1, 10], '2-180'))];
    expect(usual.length).toBe(6);
    for (const [i, each] of tight.entries()) expect(each).toBeCloseTo((usual[i]! * 32.5) / 60, 9);
  });
});

describe('図で押した所の部品（BLD-02、11.5）', () => {
  /** 6 つの形と、水素の直噴、ベルトのずれ、バランサー軸 */
  const FORMS: readonly Case[] = [
    ['ガソリン', sampleEngine('idle-1')],
    ['バランサー軸', engineOf(changed('idle-1', (json) => (json.balancer.shaft = 0.5)))],
    ['ベルト', engineOf(belted(5))],
    ['軽油', engineOf(diesel())],
    ['水素・吸気管', engineOf(hydrogen())],
    ['水素・直噴', engineOf(hydrogen((json) => (json.supply = 'direct')))],
    ['2 気筒', engineOf(repeated(changed('idle-1', () => {}), '2-180'))],
    ['ロータリー', engineOf(rotary())],
  ];
  /** 描いた形。切り取りの形は、見えない */
  const shapesIn = (svg: SVGSVGElement): readonly Element[] => [...svg.querySelectorAll('path, rect, circle, text')].filter((each) => each.closest('clipPath, defs') === null);
  const namesOf = (elements: readonly Element[]): ReadonlySet<PartKey | null> => new Set(elements.map(partAt));

  it.each(FORMS)('%s: 断面図のどの形も、その形に出る部品になる', (_, engine) => {
    const isRotary = engine.rotor !== null;
    for (const angle of [15, 105, 285, 555, 700]) for (const omega of [100, -100]) {
      const shapes = shapesIn(drawn(figureOf(engine, angle, { omega })));
      expect(shapes.length).toBeGreaterThan(15);
      const found = namesOf(shapes);
      expect([...found].filter((part) => part === null)).toEqual([]);
      const isExtra = 'octane' in engine.definition || 'belt' in engine.definition || 'supply' in engine.definition;
      expect([...found].sort()).toEqual([isRotary ? 'rotor' : 'cylinder', 'crank', 'exhaust', 'intake', 'start', ...(isExtra ? ['extra'] : [])].sort());
    }
  });

  it('11.5 の表のとおり: 部品の名前の付いた形ごとに', () => {
    const TABLE: Partial<Record<PartKey, readonly string[]>> = {
      cylinder: ['gas', 'gas-name', 'piston', 'rod'],
      rotor: ['chosen', 'housing', 'letter', 'room-name', 'rotor'],
      crank: ['arm', 'arrow', 'crank', 'eccentric', 'flywheel', 'mark', 'shaft', 'turning'],
      intake: ['hidden-port', 'intake', 'intake-port', 'open-intake', 'port-name'],
      exhaust: ['exhaust', 'exhausting', 'open-exhaust', 'port-name'],
      extra: ['closeup', 'direct-nozzle', 'hot-spot', 'port-nozzle'],
      start: ['nozzle', 'plug', 'spark-angle'],
    };
    const found = new Map<PartKey, Set<string>>();
    for (const [, engine] of FORMS) for (const angle of [15, 105, 285, 555, 700, 900]) for (const omega of [100, -100]) {
      if (angle >= engine.period) continue;
      for (const svg of [drawn(figureOf(engine, angle, { omega })), drawn(timingOf(engine))]) for (const each of svg.querySelectorAll('[data-part]')) {
        const [part, name] = [partAt(each), each.getAttribute('data-part')!];
        if (part !== null) found.set(part, (found.get(part) ?? new Set()).add(name));
      }
    }
    for (const [part, names] of found) expect([...names].filter((name) => !name.startsWith('closeup-')).sort(), part).toEqual(TABLE[part]);
    expect([...found.keys()].sort()).toEqual(Object.keys(TABLE).sort());
  });

  it('名前の無い形の、見えない印は、どれも部品の名前', () => {
    for (const [, engine] of FORMS) for (const each of drawn(figureOf(engine, 105)).querySelectorAll('[data-pick]')) expect(Object.keys(PARTS)).toContain(each.getAttribute('data-pick'));
  });

  it('何も描いていない所と、時期の図の行程の帯・目盛りでは、部品にならない', () => {
    const [figure, chart] = [drawn(figureOf(sampleEngine('idle-1'), 105)), drawn(timingOf(sampleEngine('idle-1')))];
    expect([partAt(figure), partAt(chart)]).toEqual([null, null]);
    const missed = shapesIn(chart).filter((each) => partAt(each) === null);
    expect(new Set(missed.map((each) => each.getAttribute('data-part') ?? each.tagName))).toEqual(new Set(['bar', 'text']));
    expect(missed.filter((each) => each.tagName === 'text').map(({ textContent }) => textContent)).toEqual(['行程', '吸気', '圧縮', '膨張', '排気', '0°', '180°', '360°', '540°', '720°']);
  });
});

describe('欄と、図の変わる所（BLD-02、11.5 の表）', () => {
  type Change = 'both' | 'cutaway' | 'timing' | 'none';
  /** 表のとおりの、変わる所。書いていない欄は、どちらも変わらない */
  const TABLE = new Map<string, Change>([
    ...['cylinders.bore', 'cylinders.stroke', 'cylinders.rod', 'cylinders.compressionRatio', 'rotor.eccentricity', 'rotor.radius', 'rotor.compressionRatio', 'belt.lift', 'supply'].map((place) => [place, 'cutaway'] as const),
    ...['crankshaft.inertia', 'balancer.counterweight', 'balancer.shaft'].map((place) => [place, 'cutaway'] as const),
    ...['intake.open', 'intake.close', 'exhaust.open', 'exhaust.close', 'belt.slip'].map((place) => [place, 'both'] as const),
    ...['start.advance', 'start.spark', 'start.injection'].map((place) => [place, 'timing'] as const),
  ]);
  /** はずみ車の円は、慣性が 0.0013〜0.19 kg·m² の間だけで大きさが変わる */
  const wheel = (inertia: number): number => Math.min(Math.max(inertia, 0.05 * 0.4 ** 4), 0.05 * 1.4 ** 4);
  const expected = ({ place }: Field, isRotary: boolean, from: unknown, to: unknown): Change => {
    // ロータリーの正面の図には、はずみ車もおもりも無い
    if (isRotary && (place === 'crankshaft.inertia' || place.startsWith('balancer.'))) return 'none';
    if (place === 'crankshaft.inertia' && wheel(from as number) === wheel(to as number)) return 'none';
    return TABLE.get(place) ?? 'none';
  };
  const BASES: readonly SampleId[] = ['idle-1', 'knock-1', 'belt-1', 'diesel-idle-1', 'hydrogen-idle-1', 'twin-1', 'rotary-1'];

  const put = (json: Json, field: Field, value: unknown): void => {
    const cylinders: number = json.cylinders?.length ?? 1;
    for (let cylinder = 0; cylinder < (field.place.startsWith('cylinders.') ? cylinders : 1); cylinder += 1) {
      const path = pathOf(field.place as never, cylinder);
      const last = path.at(-1)!;
      path.slice(0, -1).reduce((each: Json, key) => each[key], json)[last] = value;
    }
  };
  /** 欄に書ける、いまと違う値。数は少し変えたもの、選ぶ欄はほかのもの。検査を通るものだけを使う */
  function* others(field: Field, value: Json): Generator<unknown> {
    if (field.kind === 'text') yield `${value} 2`;
    else if (field.place === 'belt.slip') yield* [-5, 0, 2]; // コマの数
    else if (field.kind === 'choice') yield* field.choices!.filter((each) => each !== value);
    else if (field.kind === 'switch') yield !value;
    else for (const share of field.place === 'crankshaft.inertia' ? [1.1, 0.9, 0.5] : [1.1, 0.9, 1.02, 0.98]) yield value === 0 ? share - 1 + 0.1 : value * share;
  }
  /** 図の文字。計算の順による、最後の桁（1e-15 mm ほど）の違いは除く */
  const picture = (engine: Engine, angles: readonly number[]): readonly string[] => angles.map((angle) => renderToStaticMarkup(figureOf(engine, angle)).replace(/-?\d+\.\d+(e-\d+)?/g, (each) => String(Math.round(Number(each) * 1e6) / 1e6 + 0)));

  it.each(BASES)('%s: 欄を 1 つずつ変えると、表のとおりの図だけが変わる', (id) => {
    const json = (): Json => structuredClone(build(id, settingsOf(id)).engine.definition);
    const base = engineOf({ format: 'engine-lens-engine', version: 1, ...json() });
    const angles = cycleOf(base);
    const [figure, chart] = [picture(base, angles), renderToStaticMarkup(timingOf(base))];
    let tested = 0;
    for (const field of fieldsIn(json())) {
      // 燃料と並びは、ほかの項目も替わる（11.3）。並びは、下で確かめる
      if (field.place === 'fuel' || field.place === 'layout' || field.place === 'cylinders.id') continue;
      const now = pathOf(field.place as never).reduce((each: Json, key) => each?.[key], json());
      if (now === undefined) continue;
      let count = 0;
      for (const value of others(field, now)) {
        const next = { format: 'engine-lens-engine', version: 1, ...json() };
        put(next, field, value);
        const result = parseEngine(next);
        if (!result.ok) continue;
        count += 1;
        // 比べるのは図の形。初めの状態は、同じにする
        const isFigure = JSON.stringify(picture(result.engine, angles)) !== JSON.stringify(figure);
        const isChart = renderToStaticMarkup(timingOf(result.engine)) !== chart;
        expect(isFigure ? (isChart ? 'both' : 'cutaway') : isChart ? 'timing' : 'none', `${field.place}: ${String(now)} → ${String(value)}`).toBe(expected(field, id === 'rotary-1', now, value));
      }
      // バランサー軸とキックは、1 気筒だけで使える
      if (['twin-1', 'rotary-1'].includes(id) && ['balancer.shaft', 'start.from'].includes(field.place)) expect(count).toBe(0);
      else expect(count, field.place).toBeGreaterThan(0);
      tested += 1;
    }
    expect(tested).toBeGreaterThan(15);
  });

  it('表の欄は、どれも、定義の欄の表にある', () => {
    for (const place of TABLE.keys()) expect(FIELDS.map((field): string => field.place)).toContain(place);
  });

  it('気筒の数だけを替えても、1 番の気筒の図は変わらない。ロータリーに替えると、どちらも変わる', () => {
    const one = sampleEngine('idle-1');
    for (const layout of ['2-360', '2-180', '4', '6'] as const) {
      const many = engineOf(repeated(changed('idle-1', () => {}), layout));
      expect(layoutOf(many.definition as Json)).toBe(layout);
      expect(renderToStaticMarkup(timingOf(many))).toBe(renderToStaticMarkup(timingOf(one)));
      for (const angle of cycleOf(one)) {
        const [a, b] = [one, many].map((engine) => drawn(figureOf(engine, angle)));
        // 読み上げの名前にだけ、気筒の番号が付く
        expect(b!.innerHTML).toBe(a!.innerHTML);
      }
    }
    expect(renderToStaticMarkup(timingOf(engineOf(rotary())))).not.toBe(renderToStaticMarkup(timingOf(one)));
  });
});

describe('時期の図（BLD-02、11.5）', () => {
  const CASES: readonly Case[] = [['idle-1', sampleEngine('idle-1')], ['belt', engineOf(belted(-5))], ['diesel', engineOf(diesel())], ['rotary', engineOf(rotary())]];
  /** 0° と、1 サイクルの終わりの場所。目盛りの文字から。終わりの目盛りは、右の端に 6 ピクセルはみ出して、右をそろえてある */
  const endsOf = (svg: SVGSVGElement): readonly [left: number, right: number] => {
    const ticks = [...svg.querySelectorAll('text')].filter(({ textContent }) => /^[\d,]+°$/.test(textContent)).map((each) => numbers(each, 'x')[0]!);
    return [ticks[0]!, ticks.at(-1)! - 6];
  };

  it.each(CASES)('%s: 帯の場所が、弁か口の開いている角度と合い、図の中に入る。どの幅でも', (_, engine) => {
    for (const width of [282, 420, 1160]) for (const language of LANGUAGES) {
      const svg = drawn(timingOf(engine, width, language));
      expect(numbers(svg, 'width', 'height')).toEqual([width, TIMING_HEIGHT]);
      const [left, right] = endsOf(svg);
      const angleAt = (x: number): number => ((x - left) / (right - left)) * engine.period;
      expect([left > 0, right <= width]).toEqual([true, true]);
      for (const valve of ['intake', 'exhaust'] as const) {
        const bars = [...svg.querySelectorAll(`[data-part="open-${valve}"]`)].map((each) => numbers(each, 'x', 'width') as [number, number]);
        for (let angle = 0.7503; angle < engine.period; angle += 5) expect(bars.some(([x, wide]) => angleAt(x) < angle && angle < angleAt(x + wide)), `${valve} ${angle}`).toBe(valveAreaAt(engine.chambers[0][valve], angle, engine.period) > 0);
        for (const [x, wide] of bars) expect([wide >= 1, x >= left - 1e-9, x + wide <= right + 1e-9]).toEqual([true, true, true]);
      }
      const spark = Number(/translate\((\S+) /.exec(svg.querySelector('[data-part="spark-angle"]')!.getAttribute('transform')!)![1]);
      const { advance } = engine.definition.start;
      expect(angleAt(spark)).toBeCloseTo((engine.period === 1080 ? 540 : 360) - advance, 6);
    }
  });

  it('点火か噴射を切ると、印も、読み上げの名前からも消える', () => {
    const off = [changed('idle-1', (json) => (json.start.spark = false)), diesel((json) => (json.start.injection = false))].map(engineOf);
    for (const engine of off) {
      const svg = drawn(timingOf(engine));
      expect([svg.querySelector('[data-part="spark-angle"]'), /点火|噴射/.test(svg.getAttribute('aria-label')!)]).toEqual([null, false]);
    }
  });

  it('読み上げの名前に、開く・閉じる角度と、点火か噴射の角度がある', () => {
    const labels = (engine: Engine): readonly string[] => LANGUAGES.map((language) => drawn(timingOf(engine, 420, language)).getAttribute('aria-label')!);
    expect(labels(sampleEngine('idle-1'))).toEqual(['時期の図: 吸気 -10°〜220°、排気 500°〜730°、点火 350°', 'Timing chart: intake -10° to 220°, exhaust 500° to 730°, spark at 350°']);
    expect(labels(engineOf(diesel()))[0]).toContain('噴射 350°');
    expect(labels(engineOf(rotary()))[0]).toBe('時期の図: 吸気 32°〜310°、排気 735°〜1,118°、点火 530°');
  });

  it('行程の名前は、帯に入らなければ、短い名前にする。左の名前と帯は重ならない', () => {
    for (const language of LANGUAGES) for (const width of [200, 282, 420, 1160]) {
      const svg = drawn(timingOf(sampleEngine('idle-1'), width, language));
      const [left, right] = endsOf(svg);
      const [strokes, short] = [Object.values(TEXTS[language].strokes), Object.values(TEXTS[language].row.shortStrokes)] as [string[], string[]];
      const names = [...svg.querySelectorAll('text')].map(({ textContent }) => textContent);
      const inBars = names.filter((name) => strokes.includes(name) || short.includes(name));
      expect(inBars.length, `${language} ${width}`).toBeGreaterThanOrEqual(4);
      for (const each of svg.querySelectorAll('text[text-anchor="end"]')) if (numbers(each, 'y')[0]! < 51) expect(numbers(each, 'x')[0]!).toBeLessThan(left);
      expect(right - left).toBeGreaterThan(width * 0.5);
    }
  });
});
