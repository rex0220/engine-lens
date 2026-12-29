import { describe, expect, it } from 'vitest';
import { cylinderAngle, type Engine, flankAt, housingAt, initialState, inspect, mouthOf, type PlanePoint, type Rotor, rotorCenterAt, type State, strokeAt, trace, valveAreaAt } from '../src/engine';
import { advance } from '../src/engine/section';
import { sampleEngine } from '../src/share/experiment';
import { TEXTS, textFor } from '../src/text';
import type { Vector } from '../src/ui/model/cutaway';
import { rotaryBodyOf, rotaryPlan, rotaryPoseOf } from '../src/ui/model/rotary';
import { barsOf, membersOf, strokesPlan } from '../src/ui/model/row';
import { ticksIn, widthOf } from '../src/ui/panels/chart';
import { engineOf, type Json, rotary, ROTARY, withState } from './helpers';

// ロータリーの断面図と、行程の一覧の、形と場所（UI-20・21、docs/architecture.md 10.5・10.9）。画面の動きは ui/rotary.test.tsx。
// 図は mm で、x は右、y は下が正。エンジンの図形の点（m、y は上が正）は、rotary-shape.test.ts で、作り直した図形と比べてある。

const PERIOD = 1080;
const DELAYS = [0, 360, 720] as const;
const sampleRotary = sampleEngine(ROTARY);
const at = (engine: Engine, angle: number): State => withState(initialState(engine), { angle });
const drawn = ({ x, y }: PlanePoint): Vector => [x * 1000, -y * 1000];
const apart = ([a, b]: Vector, [c, d]: Vector): number => Math.hypot(a - c, b - d);
/** 書いた線の点。円弧の半径と向きは除く */
const pointsOf = (path: string): Vector[] => [...path.matchAll(/(?:[ML]|A[\d.]+ [\d.]+ 0 0 [01] )(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]);
const range = (from: number, to: number, step: number): number[] => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);

/** 線の上を細かく分けた点。口の縁が、頂点の間で見えることもあるため */
const along = (points: readonly Vector[], parts = 4): Vector[] => points.flatMap(([x, y], i) => {
  const [toX, toY] = points[(i + 1) % points.length]!;
  return range(0, parts - 1, 1).map((k): Vector => [x + ((toX - x) * k) / parts, y + ((toY - y) * k) / parts]);
});
/**
 * ある角度で、図の点が A 室に見えているか。図を作るほうと別に、両端の頂点と、横腹のまん中を通る円から調べる。
 * 横腹の円の外にあり、ローターの中心から見て、両端の頂点の間の向きにあれば、見えている。
 */
function seenBy(rotor: Rotor, theta: number): (point: Vector) => boolean {
  const [back, top, front, center] = [flankAt(rotor, theta, -1), flankAt(rotor, theta, 0), flankAt(rotor, theta, 1), rotorCenterAt(rotor, theta)].map(drawn) as [Vector, Vector, Vector, Vector];
  const chord: Vector = [(back[0] + front[0]) / 2, (back[1] + front[1]) / 2];
  const [half, height] = [apart(back, front) / 2, apart(top, chord)];
  const round = (half * half + height * height) / (2 * height);
  const hub: Vector = [top[0] + ((chord[0] - top[0]) * round) / height, top[1] + ((chord[1] - top[1]) * round) / height];
  const turn = ([a, b]: Vector, [c, d]: Vector): number => (a - center[0]) * (d - center[1]) - (b - center[1]) * (c - center[0]);
  return (point) => apart(point, hub) > round && turn(back, point) > 0 && turn(point, front) > 0;
}
/** 吸気口が、少しでも A 室に見えている角度。1 サイクルぶんを `step` 度おきに見る */
function seenAngles(engine: Engine, step: number): number[] {
  const { open } = engine.chambers[0].intake;
  const points = along(pointsOf(rotaryBodyOf(engine).intake!));
  return range(open - 200, open - 200 + PERIOD - step, step).filter((theta) => points.some(seenBy(engine.rotor!, theta)));
}

describe('吸気口の場所（UI-20、10.5）', () => {
  it.each([4, 10, 14])('見本の時期で、圧縮比 %d: 開いている間だけ見え、見え始めと見え終わりは、定義の角度から 1° 以内', (ratio) => {
    const engine = engineOf(rotary((json) => (json.rotor.compressionRatio = ratio)));
    const seen = seenAngles(engine, 0.25);
    expect(seen.length).toBeGreaterThan(1000);
    expect([seen[0]! >= 32, seen[0]! <= 33, seen.at(-1)! <= 310, seen.at(-1)! >= 309]).toEqual([true, true, true, true]);
  });

  it('時期の範囲の両端と中ほどと、いろいろな形で、置く所があり、開く前と閉じた後には見えない', () => {
    let count = 0;
    for (const eccentricity of [6, 8.6, 12]) for (const open of [-60, 10, 80]) for (const close of [250, 315, 380]) {
      const engine = engineOf(rotary((json: Json) => {
        json.rotor.eccentricity = eccentricity;
        json.rotor.compressionRatio = 7;
        Object.assign(json.intake, { open, close });
        json.exhaust = { open: 735, close: 1118, area: 100 };
      }));
      const seen = seenAngles(engine, 1);
      const label = `${eccentricity} ${open} ${close}`;
      expect(seen.length, label).toBeGreaterThan(60);
      // 図の点は 0.01 mm に丸めて書くので、開閉の角度ちょうどのまわりの 0.5° は問わない
      expect(seen.filter((angle) => angle < open - 0.5 || angle > close + 0.5), label).toEqual([]);
      count += 1;
    }
    expect(count).toBe(27);
  }, 60_000);

  it('口は、ハウジングの内側に収まる。形は、1 つのエンジンに 1 回だけ求める', () => {
    const body = rotaryBodyOf(sampleRotary);
    const wall = pointsOf(body.housing);
    for (const point of pointsOf(body.intake!)) {
      // ハウジングを囲む向きは同じなので、どの辺から見ても、同じ側にある
      const inside = wall.every(([x, y], i) => {
        const [toX, toY] = wall[(i + 1) % wall.length]!;
        const [middleX, middleY] = [(x + toX) / 2, (y + toY) / 2];
        return apart(point, [middleX, middleY]) > 0.5;
      });
      expect([inside, Math.abs(point[0]) < body.halfWidth, Math.abs(point[1]) < body.halfHeight]).toEqual([true, true, true]);
    }
    expect(rotaryBodyOf(sampleRotary)).toBe(body);
    expect(() => rotaryBodyOf(sampleEngine('idle-1'))).toThrow('ロータリー');
    expect(() => rotaryPoseOf(sampleEngine('idle-1'), initialState(sampleEngine('idle-1')))).toThrow('ロータリー');
  });
});

describe('動く部品（UI-20、PHY-18）', () => {
  it('ローター・部屋の両端・偏心軸・部屋の向きは、計算の図形のまま。3 つの横腹のふくらみも合う', () => {
    const rotor = sampleRotary.rotor!;
    for (let angle = 0; angle < PERIOD; angle += 52.5) {
      const pose = rotaryPoseOf(sampleRotary, at(sampleRotary, angle));
      expect(apart(pose.center, drawn(rotorCenterAt(rotor, angle)))).toBeLessThan(1e-9);
      const corners = pointsOf(pose.rotor);
      expect([corners.length, apart(corners[0]!, corners[3]!)]).toEqual([4, 0]);
      expect(pose.rotor.match(/A[\d.]+ [\d.]+ 0 0 1 /g)).toHaveLength(3);
      const round = Number(/A([\d.]+)/.exec(pose.rotor)![1]);
      const tops = corners.slice(1).map(([x, y], i): Vector => {
        // 右回りの円弧は、進む向きの左へふくらむ
        const [fromX, fromY] = corners[i]!;
        const [dx, dy] = [x - fromX, y - fromY];
        const half = Math.hypot(dx, dy) / 2;
        const height = round - Math.sqrt(round * round - half * half);
        return [(x + fromX) / 2 + (dy / (2 * half)) * height, (y + fromY) / 2 - (dx / (2 * half)) * height];
      });
      DELAYS.forEach((delay, i) => {
        const local = cylinderAngle(angle, delay, PERIOD);
        const { outline, wall, toward } = pose.rooms[i]!;
        const ends = pointsOf(outline);
        // 部屋は、後ろの頂点から、壁に沿って先の頂点まで行き、横腹で戻る
        expect(Math.max(apart(ends[0]!, drawn(flankAt(rotor, local, -1))), apart(ends[48]!, drawn(flankAt(rotor, local, 1))), apart(ends[49]!, ends[0]!))).toBeLessThan(0.02);
        expect(apart(wall, drawn(housingAt(rotor, toward)))).toBeLessThan(1e-6);
        expect([toward >= 0 && toward < 360, Math.min(...tops.map((top) => apart(top, drawn(flankAt(rotor, local, 0))))) < 0.02]).toEqual([true, true]);
      });
    }
  });

  it('A 室の真ん中は、0° で左、270° で上、540° で右、810° で下。燃えるのは、プラグのある右の側（10.5）', () => {
    expect([0, 270, 540, 810].map((angle) => rotaryPoseOf(sampleRotary, at(sampleRotary, angle)).rooms[0]!.toward)).toEqual([270, 0, 90, 180]);
    expect(rotaryBodyOf(sampleRotary).plug).toBeCloseTo(51.6, 1);
    let burned = 0;
    for (const rpm of [100, 1000, 6000]) {
      const engine = engineOf(rotary((json) => Object.assign(json.start, { rpm, throttle: 1 })));
      let state = initialState(engine);
      for (let i = 0; i < 100; i += 1) {
        for (const { burning, toward } of rotaryPoseOf(engine, state).rooms) {
          if (!burning) continue;
          burned += 1;
          expect(toward > 0 && toward < 180, `${rpm} rpm ${state.angle}°`).toBe(true);
        }
        const result = advance(engine, state);
        if (result.type !== 'moved') break;
        state = result.next;
      }
    }
    expect(burned).toBeGreaterThan(10);
  });

  it('排気口は、定義の時期の場所にあり、どれかの部屋につながっている間だけ色が付く', () => {
    const { rotor, chambers: [{ exhaust }] } = sampleRotary;
    const body = rotaryBodyOf(sampleRotary);
    const [from, to] = mouthOf(exhaust.open, exhaust.close);
    const edges = pointsOf(body.exhaust);
    expect(edges).toHaveLength(18);
    expect(apart(edges[0]!, drawn(housingAt(rotor!, from))) + apart(edges[8]!, drawn(housingAt(rotor!, to)))).toBeLessThan(0.02);
    // 管は、壁の外まで出ていて、図の範囲に収まる
    for (const [x, y] of edges.slice(9)) expect([Math.abs(x) < body.halfWidth + 6, Math.abs(y) < body.halfHeight]).toEqual([true, true]);
    for (let angle = 0; angle < PERIOD; angle += 7.5) {
      const isOpen = DELAYS.some((delay) => valveAreaAt(exhaust, cylinderAngle(angle, delay, PERIOD), PERIOD) > 0);
      expect(rotaryPoseOf(sampleRotary, at(sampleRotary, angle)).isExhausting, `${angle}°`).toBe(isOpen);
    }
  });
});

describe('行程と燃焼（UI-20、3aB-03・3aR-03）', () => {
  it('530° は圧縮で燃焼中、540° からは膨張で燃焼中。燃え終わりの直前までは燃焼中、ちょうどでは、もう燃えていない', () => {
    let state = initialState(sampleRotary);
    const seen = new Map<number, readonly [string, boolean]>();
    let end: number | null = null;
    while (state.angle < 645) {
      const { points, next, events } = trace(sampleRotary, state)!;
      for (const { state: each } of points) {
        const { stroke, burning } = rotaryPoseOf(sampleRotary, each).rooms[0]!;
        const read = inspect(sampleRotary, each, 0);
        expect([stroke, burning]).toEqual([read.stroke, read.burning]);
        seen.set(each.angle, [stroke, burning]);
      }
      end ??= events.find(({ kind, cylinder }) => kind === 'burn-end' && cylinder === 0)?.angle ?? null;
      state = next;
    }
    const near = (angle: number): readonly [string, boolean] => [...seen].reduce((best, each) => (Math.abs(each[0] - angle) < Math.abs(best[0] - angle) ? each : best))[1];
    expect([seen.get(525), seen.get(530), near(535), seen.get(540), seen.get(555)]).toEqual([['compression', false], ['compression', true], ['compression', true], ['expansion', true], ['expansion', true]]);
    const before = Math.max(...[...seen.keys()].filter((angle) => angle < end!));
    expect([end! > 555, end! < 645, seen.get(before), seen.get(end!)]).toEqual([true, true, ['expansion', true], ['expansion', false]]);
  });
});

describe('断面図の置き方（UI-20、10.5）', () => {
  const body = rotaryBodyOf(sampleRotary);
  const widthsOf = (language: 'ja' | 'en') => {
    const text = textFor(language, sampleRotary);
    const longest = (strokes: typeof TEXTS.ja.strokes): number => Math.max(...Object.values(strokes).map((stroke) => widthOf(`A ${stroke}`))) * 1.08;
    return { long: longest(text.strokes), short: longest(text.rotary.shortStrokes) };
  };
  const SIZES = [[282, 87], [282, 141], [322, 164], [352, 208], [342, 645], [368, 317], [470, 449], [598, 271], [641, 439], [1162, 783]] as const;

  it.each(['ja', 'en'] as const)('%s: ハウジングも、左右の名前も、炎の印も、図の中に収まる。文字は 12〜15 ピクセル', (language) => {
    const widths = widthsOf(language);
    for (const [width, height] of SIZES) {
      const { scale, x, y, font, isShort } = rotaryPlan(body, { width, height }, false, widths);
      const name = ((isShort ? widths.short : widths.long) * font) / 12;
      const [left, right] = [x - body.halfWidth * scale, x + body.halfWidth * scale];
      const label = `${width}×${height}`;
      expect([left - 14 - name >= -1e-6, right + 14 + name + 14 <= width + 1e-6, y - body.halfHeight * scale >= -1e-6, y + body.halfHeight * scale <= height + 1e-6], label).toEqual([true, true, true, true]);
      expect([font >= 12, font <= 15], label).toEqual([true, true]);
    }
  });

  it('ハウジングの高さが、図の 7 割に届かないときだけ、行程を短い名前にする', () => {
    const { long, short } = widthsOf('en');
    let changed = 0;
    for (const [width, height] of SIZES) {
      const plan = rotaryPlan(body, { width, height }, false, { long, short });
      const asLong = rotaryPlan(body, { width, height }, false, { long, short: long });
      // 壁の外の余白は、上下に 3 mm ずつ
      expect(plan.isShort, `${width}×${height}`).toBe(2 * (body.halfHeight - 3) * asLong.scale < height * 0.7);
      changed += Number(plan.isShort);
    }
    expect([changed > 0, changed < SIZES.length]).toEqual([true, true]);
  });

  it('小さい図は、名前の列を空けず、図いっぱいに描く', () => {
    for (const [width, height] of [[195, 142], [180, 60], [60, 180]] as const) {
      const { scale, x, y } = rotaryPlan(body, { width, height }, true, { long: 100, short: 50 });
      expect([x, y]).toEqual([width / 2, height / 2]);
      expect(Math.max((2 * body.halfWidth * scale) / width, (2 * body.halfHeight * scale) / height)).toBeCloseTo(1, 9);
    }
  });
});

describe('行程の一覧（UI-20・21、10.5）', () => {
  it('1,080° を切れ目なく覆い、どの角度でも、その部屋の行程になる。ほかの部屋は、360° ずつ遅れる', () => {
    for (const chamber of sampleRotary.chambers) {
      const bars = barsOf(chamber, PERIOD);
      expect([bars[0]!.from, bars.at(-1)!.to]).toEqual([0, PERIOD]);
      bars.slice(1).forEach(({ from, stroke }, i) => expect([from, stroke !== bars[i]!.stroke]).toEqual([bars[i]!.to, true]));
      for (let angle = 0.5; angle < PERIOD; angle += 1) expect(bars.find(({ from, to }) => from <= angle && angle < to)!.stroke).toBe(strokeAt(cylinderAngle(angle, chamber.delay, PERIOD), PERIOD));
    }
    // 点火は、部屋の 530°
    expect(membersOf(sampleRotary, at(sampleRotary, 0)).map(({ spark, angle, pose }) => [spark, angle, pose])).toEqual([[530, 0, null], [890, 720, null], [170, 360, null]]);
  });

  it('大きい図でも小さい図でも、3 行と目盛りが、図の中に入る', () => {
    for (const [width, height] of [[205, 128], [190, 70], [282, 87], [352, 208], [641, 480], [1162, 811]] as const) for (const isSmall of [false, true]) {
      const { left, right, top, rowHeight, hasTitle } = strokesPlan(3, { width, height }, isSmall);
      const floor = top + 3 * rowHeight + (hasTitle ? 32 : 19);
      expect([left > 0, right < width, top >= 4, floor <= height + 1e-9, rowHeight >= 12, rowHeight <= 56, hasTitle && isSmall], `${width}×${height}`).toEqual([true, true, true, true, true, true, false]);
    }
  });

  it('横軸の目盛りは、行程の境目。狭ければ、0・540・1,080° だけ。ピストンは、いままでどおり', () => {
    expect([ticksIn(PERIOD, 200), ticksIn(PERIOD, 20), ticksIn(720, 200)]).toEqual([[0, 270, 540, 810, 1080], [0, 540, 1080], [0, 180, 360, 540, 720]]);
  });
});
