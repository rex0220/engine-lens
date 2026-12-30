import { describe, expect, it } from 'vitest';
import { type Engine, initialState, limitsOf, type State } from '../src/engine';
import { build, canDivide, sampleEngine, settingsOf } from '../src/share/experiment';
import { PISTON_LAYOUTS } from '../src/share/layout';
import { type Body, bodyOf, poseOf } from '../src/ui/model/cutaway';
import { cutawayPlan } from '../src/ui/model/cutaway-plan';
import { rotaryBodyOf, rotaryPoseOf } from '../src/ui/model/rotary';
import { type RowPlan, rowPlan } from '../src/ui/model/row';
import { BELT, cylindersOf, engineOf, MULTI, PISTONS, repeated, sample, withState } from './helpers';
import { beltShaped, cycleOf, nameOf, rotorShaped, shaped, SHAPES } from './own-shapes';

// 自分のエンジンの、端の寸法での図の形（AD-63、docs/architecture.md 11.5）。描いた文字と、押した所の部品は、ui/own-figures.test.tsx。

const at = (engine: Engine, angle: number): State => withState(initialState(engine), { angle });
/** 図の大きさ。広い窓、並べた窓、狭い窓、低い窓、文字を 200% にした狭い窓 */
const SIZES = [[1162, 782], [587, 394], [470, 350], [300, 330], [282, 208], [282, 135], [340, 132], [316, 100]].map(([width, height]) => ({ width: width!, height: height! }));

describe('端の寸法の断面図（AD-63、11.5）', () => {
  it.each(SHAPES.map((shape) => [nameOf(shape), shape] as const))('%s: 1 サイクルのどこでも、部品が描く範囲に入り、互いにめり込まない', (_, shape) => {
    for (const inertia of [0.001, 10]) {
      const engine = shaped(shape, '1', (json) => {
        json.crankshaft.inertia = inertia;
        json.balancer = { counterweight: 1, shaft: 1 };
      });
      const body = bodyOf(engine);
      expect([body.halfBore, body.isUsual, body.thin > 0, body.thin <= 1]).toEqual([35, false, true, true]);
      for (const angle of cycleOf(engine)) {
        const { pin, wrist, crown, intake, exhaust } = poseOf(engine, at(engine, angle));
        const { head, thin, top, bottom, flywheel, counterweight } = body;
        // 上から: 弁の上の端、天井、弁の下の面、ピストンの上の面、ピストンの下の端、クランクの円
        expect(top).toBeLessThanOrEqual(Math.min(head - 52, -flywheel));
        expect(head + Math.max(intake, exhaust)).toBeLessThanOrEqual(crown + 1e-9);
        expect([wrist - crown, wrist + 20 * thin <= -20 * thin * 2 + 1e-9]).toEqual([expect.closeTo(28 * thin, 9), true]);
        expect(bottom).toBeGreaterThanOrEqual(Math.max(flywheel, counterweight * thin, pin[1] + 13 * thin));
      }
    }
  });

  it('寸法を同じ割合で変えても、図は同じ。弁の模式の動きと、ベルトの揚程も', () => {
    const plain = [70, 65, 120 / 65, 10] as const;
    for (const share of [20 / 65, 0.5, 200 / 70]) {
      const scaled = [70 * share, 65 * share, 120 / 65, 10] as const;
      for (const [one, other] of [[shaped(plain), shaped(scaled)], [beltShaped(plain, 5), beltShaped(scaled, 5 * share)]] as const) {
        if (share < 0.5 && one.valveTrain !== null) continue; // 揚程の範囲の外
        const [a, b] = [bodyOf(one), bodyOf(other)];
        for (const key of ['halfBore', 'thin', 'reach', 'head', 'skirt', 'highest', 'top', 'bottom'] as const) expect(b[key], key).toBeCloseTo(a[key], 9);
        expect([a.isUsual, b.isUsual]).toEqual([true, true]);
        for (const angle of cycleOf(one)) for (const key of ['wrist', 'crown', 'intake', 'exhaust'] as const) expect(poseOf(other, at(other, angle))[key]).toBeCloseTo(poseOf(one, at(one, angle))[key], 6);
      }
    }
  });

  it('コンロッドが短いときだけ、部品の厚みを縮める。境目は、下死点のコンロッドの上の軸が、クランクの中心から 60 mm', () => {
    const thinOf = (rod: number): number => bodyOf(shaped([70, 65, rod / 65, 10])).thin;
    expect([thinOf(92.5), thinOf(120), thinOf(325)]).toEqual([1, 1, 1]);
    expect(thinOf(80)).toBeCloseTo(47.5 / 60, 9);
  });
});

describe('公開済みの実験の断面図の、文字の場所（SHR-05、AD-63）', () => {
  /** 公開した実験と、そこから組める並び */
  const published: readonly (readonly [string, Engine])[] = PISTONS.flatMap((id) => (canDivide(id) ? PISTON_LAYOUTS : [settingsOf(id).layout]).map((layout) => [`${id} ${layout}`, build(id, { ...settingsOf(id), layout }).engine] as const));

  it('どれも、いつもの形で、厚みも大きさも変えない', () => {
    expect(published.length).toBeGreaterThan(PISTONS.length);
    for (const [name, engine] of published) {
      const { isUsual, thin, reach, head, skirt, top, bottom, highest } = bodyOf(engine);
      expect([isUsual, thin], name).toEqual([true, 1]);
      for (const [value, right] of [[reach, 32.5], [skirt, -(120 - 32.5 - 18)], [highest, -(32.5 + 120 + 28 + 65 / 3)], [top, highest - 52 - 4], [bottom, 78 * 1.4 + 4], [head, -180.5 - 65 / (cylindersOf(engine)[0]!.compressionRatio - 1)]] as const) expect(value, name).toBeCloseTo(right, 9);
    }
  });

  it('どの大きさの図でも、軸を動かさず、図の下も広げず、管の名前を消さない。拡大図・バランサー軸・揺らす力があっても', () => {
    const { shaft: _, ...others } = settingsOf(BELT);
    for (const ratio of [4, 10, 25]) for (const shaft of [0, 0.5, 1]) {
      const body = bodyOf(build(BELT, { ...others, ratio, shaft }).engine);
      for (let height = 20; height <= 820; height += 40) for (const width of [282, 420, 1200]) for (const hasShake of [false, true]) for (const closeup of [null, [90, 150], [160, 170]]) {
        const plan = cutawayPlan(body, { width, height }, { longest: 72, shaftName: 72, closeup, hasShake });
        expect([plan.shaft, plan.height, plan.hasPortNames]).toEqual([0, body.bottom - body.top, true]);
        expect(plan.shaftName.x).toBeLessThanOrEqual(-72);
      }
    }
  });

  it('寸法が少しでも違えば、公開した形とは扱わない', () => {
    for (const shape of [[70, 65.01, 120 / 65.01, 10], [70, 65, 120.01 / 65, 10], [70.01, 65, 120 / 65, 10]] as const) expect(bodyOf(shaped(shape)).isUsual, nameOf(shape)).toBe(false);
  });
});

describe('端の寸法の並びの図（AD-63、UI-12、11.5）', () => {
  /** 気筒と気筒の間隔 */
  const pitchOf = ({ centers: [first, second] }: RowPlan): number => second! - first!;

  it.each(MULTI)('並び %s: どの大きさの図でも、クランクが下の一覧に重ならず、番号は隣の番号に重ならない', (layout) => {
    const standard = engineOf(repeated(sample('idle-1'), layout));
    for (const shape of SHAPES) {
      const engine = shaped(shape, layout);
      const body: Body = bodyOf(engine);
      for (const size of SIZES) for (const isSmall of [false, true]) {
        const usual = rowPlan(standard, bodyOf(standard), size, isSmall);
        if (usual.chart !== null && usual.bottom > usual.chart.top) {
          // 6 気筒の一覧だけで図の高さを使い切る、とても低い図。公開した形でも、気筒は入らない
          expect([layout, size.height]).toEqual(['6', 100]);
          continue;
        }
        const plan = rowPlan(engine, body, size, isSmall);
        const place = `${nameOf(shape)} ${size.width}×${size.height}`;
        // クランクの腕の先は、いちばん下で、クランクの半径と、腕の太さの半分（11 mm）のところ
        expect(plan.axis + (body.reach + 11 * body.thin) * plan.scale, place).toBeLessThanOrEqual(plan.bottom + 1e-9);
        if (plan.chart !== null) expect(plan.bottom, place).toBeLessThanOrEqual(plan.chart.top + 1e-9);
        // 番号の幅は 26 ピクセル。低い図では、公開した形のときの間隔まで（SHR-05）。その形の高さは、切り上げて 250 mm とみなす
        expect(pitchOf(plan), place).toBeGreaterThanOrEqual(Math.min(26, size.width / engine.chambers.length, pitchOf(usual) * 0.99) - 1e-9);
        expect([plan.centers[0]! - pitchOf(plan) / 2 >= -1e-9, plan.centers.at(-1)! + pitchOf(plan) / 2 <= size.width + 1e-9], place).toEqual([true, true]);
      }
    }
  });
});

it.each(MULTI)('並び %s: 公開した形の並びの図では、低い図でも、気筒の間隔とクランクの下を広げない（SHR-05、AD-63）', (layout) => {
  const engine = engineOf(repeated(sample('idle-1'), layout));
  for (let height = 40; height <= 800; height += 5) for (const width of [282, 420, 1160]) {
    const { centers: [first, second], scale, axis, bottom } = rowPlan(engine, bodyOf(engine), { width, height }, false);
    expect(second! - first!, `${width}×${height}`).toBeCloseTo(Math.min(width / engine.chambers.length, 120 * scale), 9);
    expect(bottom - axis).toBeCloseTo(46 * scale, 9);
  }
});

describe('大きさの違うロータリーの図（AD-63、UI-20、11.5）', () => {
  const plain = sampleEngine('rotary-1');

  it('寸法を同じ割合で変えても、図は同じ大きさ。どの角度でも、ローターの頂点は同じ所', () => {
    const [own, other] = [rotorShaped(60.2, 8.6), rotorShaped(25, (8.6 * 25) / 60.2)];
    const [a, b] = [rotaryBodyOf(own), rotaryBodyOf(other)];
    for (const key of ['halfWidth', 'halfHeight', 'plug', 'eccentricity', 'letter'] as const) expect(b[key], key).toBeCloseTo(a[key], 9);
    expect([a.housing, a.shell, a.isCrowded]).toEqual([b.housing, b.shell, b.isCrowded]);
    expect(a.housing).toBe(rotaryBodyOf(plain).housing);
    for (const angle of cycleOf(plain)) expect(rotaryPoseOf(other, at(other, angle)).rotor).toBe(rotaryPoseOf(own, at(own, angle)).rotor);
  });

  it('文字に縁取りを付けるのは、頂点までの長さが偏心量の 6.5 倍より短い形だけ。公開した実験では付けない', () => {
    const isCrowded = (radius: number, eccentricity: number): boolean => rotaryBodyOf(rotorShaped(radius, eccentricity)).isCrowded;
    expect([isCrowded(60.2, 8.6), isCrowded(65, 10), isCrowded(64.9, 10), isCrowded(250, 25), isCrowded(150, 25)]).toEqual([false, false, true, false, true]);
    expect(rotaryBodyOf(plain).isCrowded).toBe(false);
  });
});

it('調べる寸法は、内径も行程も、検査を通る両端を含む', () => {
  const limits = limitsOf(sample('idle-1'));
  for (const [i, place] of ['cylinders.bore', 'cylinders.stroke'].entries()) {
    const sizes = SHAPES.map((shape) => shape[i]!);
    expect(limits.get(place)).toMatchObject({ least: Math.min(...sizes), most: Math.max(...sizes) });
  }
});
