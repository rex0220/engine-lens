import { describe, expect, it } from 'vitest';
import { inspect, initialState, strokeAt } from '../src/engine';
import { rotarySizeOf } from '../src/engine/definition/compile';
import { openingAt } from '../src/engine/gas';
import { compressionLimits, eccentricAt, flankAt, flankOf, housingAt, middleOf, mouthAreaOf, mouthOf, ROOM_DELAYS, roomShape, rotorCenterAt, type RotarySize } from '../src/engine/rotary';
import { engineOf, rotary, withState } from './helpers';

// ロータリーの部屋の形とポート（TST-08、PHY-18、AD-54〜56、docs/architecture.md 10.3・10.9）。
// 図形は、エンジンの式を使わずに、ここで作り直して比べる。x は右、y は上、向きは上から時計回り。

type Point = readonly [x: number, y: number];
const RAD = Math.PI / 180;
/** `toward` の向きへ `distance` */
const reach = (toward: number, distance: number): Point => [distance * Math.sin(toward * RAD), distance * Math.cos(toward * RAD)];
const add = ([a, b]: Point, [c, d]: Point): Point => [a + c, b + d];

/** 出力軸の角度から、ローターを置く。中心は偏心の向き、自転はその 3 分の 1 */
const centerOf = ({ eccentricity }: RotarySize, theta: number): Point => reach(theta - 90, eccentricity);
/** A 室の両端の頂点。`side` は、−1 が後ろ、1 が先 */
const apexOf = (size: RotarySize, theta: number, side: -1 | 1): Point => add(centerOf(size, theta), reach(theta / 3 - 90 + 60 * side, size.radius));
/** ハウジングの点。頂点が `toward` を向いて通る所を、出力軸の角度から求める。頂点は、出力軸が 3 倍回る間に 1 回りする */
const wallOf = (size: RotarySize, toward: number): Point => apexOf(size, 3 * (toward + 30), 1);
/** A 室の側の横腹。両端の頂点と、まん中のふくらみを通る円から。`along` は −1〜1 */
function sideOf(size: RotarySize, height: number, theta: number, along: number): Point {
  const half = (Math.sqrt(3) * size.radius) / 2;
  const round = (half * half + height * height) / (2 * height);
  const middle = theta / 3 - 90;
  const angle = Math.asin(half / round) * along; // ふくらみは弦の半分より低いので、中心角の半分は 90° より小さい
  const hub = add(centerOf(size, theta), reach(middle, size.radius / 2 + height - round));
  return add(add(hub, reach(middle, round * Math.cos(angle))), reach(middle + 90, round * Math.sin(angle)));
}
const areaOf = (points: readonly Point[]): number => Math.abs(points.reduce((sum, [x, y], i) => sum + x * points[(i + 1) % points.length]![1] - points[(i + 1) % points.length]![0] * y, 0)) / 2;
const lengthOf = (points: readonly Point[]): number => points.reduce((sum, [x, y], i) => (i === 0 ? 0 : sum + Math.hypot(x - points[i - 1]![0], y - points[i - 1]![1])), 0);
const spread = (count: number, from: number, to: number): number[] => Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);

const FINE = 3000;
const wallBetween = (size: RotarySize, from: number, to: number, count = FINE): Point[] => spread(count, from, to).map((toward) => wallOf(size, toward));

const standard = rotarySizeOf({ eccentricity: 8.6, radius: 60.2, width: 46.5 });
const sizeFor = (ratio: number): RotarySize => ({ eccentricity: 0.0602 / ratio, radius: 0.0602, width: 0.0465 });
const roomOf = (size: RotarySize, compressionRatio: number) => {
  const flank = flankOf(size, compressionRatio)!;
  return { flank, room: roomShape(size, flank, compressionRatio) };
};
/** 作れる圧縮比の、低い側と高い側と、その間 */
const ratiosFor = (size: RotarySize): readonly number[] => {
  const { flat, touching } = compressionLimits(size);
  return [Math.max(4, flat + 0.01), (Math.max(4, flat) + touching) / 2, touching];
};

describe('部屋の容積（TST-08、PHY-18）', () => {
  it.each([5, 6, 7, 8.5, 11])('R ÷ e が %d: 図形から求めた面積 × 幅と、100 万分の 1 以内で合う', (ratio) => {
    const size = ratio === 7 ? standard : sizeFor(ratio);
    let worst = 0;
    for (const compressionRatio of ratiosFor(size)) {
      const { flank, room } = roomOf(size, compressionRatio);
      for (let theta = 0; theta < 1080; theta += 45) {
        const middle = theta / 3 - 90;
        const outline = [...wallBetween(size, middle - 60, middle + 60), ...spread(FINE, 1, -1).map((along) => sideOf(size, flank.height, theta, along))];
        worst = Math.max(worst, Math.abs((areaOf(outline) * size.width) / room(theta).volume - 1));
      }
      // いちばん大きい容積と小さい容積の比が、圧縮比
      expect(room(270).volume / room(0).volume).toBeCloseTo(compressionRatio, 9);
      expect(room(540).volume).toBeCloseTo(room(0).volume, 15);
    }
    expect(worst).toBeLessThan(1e-6);
  });

  it('容積の変わり方は、容積の数値微分と合う', () => {
    const { room } = roomOf(standard, 10);
    for (let theta = 0; theta < 1080; theta += 7) {
      const slope = (room(theta + 0.01).volume - room(theta - 0.01).volume) / (0.02 * RAD);
      expect(room(theta).volumeSlope / 1e-4).toBeCloseTo(slope / 1e-4, 6);
    }
  });

  it('図の点（ハウジング・横腹・重心・部屋のまん中）が、作り直した図形と合う', () => {
    const { rotor } = engineOf(rotary());
    const same = ({ x, y }: { x: number; y: number }, [a, b]: Point, name: string) => expect(Math.hypot(x - a, y - b), name).toBeLessThan(1e-12);
    for (const delay of ROOM_DELAYS) {
      for (let theta = delay; theta < delay + 1080; theta += 50) {
        const local = theta - delay;
        same(rotorCenterAt(rotor!, theta), centerOf(standard, theta), `${theta}° の重心`);
        for (const along of [-1, -0.4, 0, 1]) same(flankAt(rotor!, local, along), sideOf(standard, rotor!.flank.height, local, along), `${theta}° の横腹 ${along}`);
        for (const side of [-1, 1] as const) same(housingAt(rotor!, middleOf(local) + 60 * side), apexOf(standard, local, side), `${theta}° の頂点`);
      }
    }
    // A 室の吸気の始まりは、偏心が左を向き、A 室が左にある
    expect([eccentricAt(0), middleOf(0)]).toEqual([-90, -90]);
  });
});

describe('壁の面積（PHY-18、AD-56）', () => {
  // 許す差は、容積とは別に決めてある（3aR-05）
  it.each([[5, 1e-5], [5.5, 1e-5], [6, 1e-5], [6.9, 1e-5], [7, 1e-6], [8, 1e-6], [9.5, 1e-6], [11, 1e-6]])('R ÷ e が %d: 弧の長さと壁の面積が、細かく足した値と %d 以内で合う', (ratio, allowed) => {
    const size = ratio === 7 ? standard : sizeFor(ratio);
    let worst = 0;
    for (const compressionRatio of ratiosFor(size)) {
      const { flank, room } = roomOf(size, compressionRatio);
      const side = lengthOf(spread(FINE, -1, 1).map((along) => sideOf(size, flank.height, 0, along)));
      for (let theta = 0; theta <= 540; theta += 30) {
        const arc = lengthOf(wallBetween(size, theta / 3 - 150, theta / 3 - 30));
        const { volume, wallArea } = room(theta);
        const flat = (2 * volume) / size.width; // 両側の平らな壁
        worst = Math.max(worst, Math.abs((wallArea - flat) / size.width / (side + arc) - 1), Math.abs((flat + size.width * (side + arc)) / wallArea - 1));
      }
    }
    expect(worst).toBeLessThan(allowed);
  });
});

describe('横腹は、ハウジングに当たらない（TST-08、DEF-16、AD-54）', () => {
  it('ふくらみをちょうど上限にして、角度と壁の点を総当たりしても、食い込まない', () => {
    let least = Infinity;
    for (let ratio = 5; ratio <= 11.001; ratio += 0.25) {
      const size = sizeFor(ratio);
      const height = size.radius / 2 - 2 * size.eccentricity;
      const half = (Math.sqrt(3) * size.radius) / 2;
      const round = (half * half + height * height) / (2 * height);
      for (let theta = 0; theta <= 270; theta += 2) {
        const middle = theta / 3 - 90;
        const hub = add(centerOf(size, theta), reach(middle, size.radius / 2 + height - round));
        for (let away = -60; away <= 60; away += 0.5) {
          const [x, y] = wallOf(size, middle + away);
          least = Math.min(least, (Math.hypot(x - hub[0], y - hub[1]) - round) / size.radius);
        }
      }
      // 圧縮比の上限は、ふくらみがその高さになる所
      expect(flankOf(size, compressionLimits(size).touching)!.height / height).toBeCloseTo(1, 9);
    }
    expect(least).toBeGreaterThan(-1e-12);
    expect(least).toBeLessThan(1e-9); // 上限では、触れている
  });
});

describe('3 つの部屋（TST-08、PHY-18）', () => {
  const engine = engineOf(rotary());

  it('同じ形が 360° ずつずれている。容積の変わり方の和は 0 で、容積の和は変わらない', () => {
    const [first] = engine.chambers;
    expect(engine.chambers.map(({ delay }) => delay)).toEqual([0, 360, 720]);
    const total = engine.chambers.reduce((sum, { delay, shapeAt }) => sum + shapeAt(1080 - delay).volume, 0);
    for (let theta = 0; theta < 1080; theta += 7.25) { // 360 を足し引きしても、丸めが出ない角度
      const shapes = engine.chambers.map(({ delay, shapeAt }) => shapeAt((theta - delay + 1080) % 1080));
      expect(shapes[1]).toEqual(first.shapeAt((theta + 720) % 1080));
      expect(Math.abs(shapes.reduce((sum, { volumeSlope }) => sum + volumeSlope, 0)) / 1e-4).toBeLessThan(1e-12);
      expect(shapes.reduce((sum, { volume }) => sum + volume, 0) / total).toBeCloseTo(1, 12);
      expect(shapes.every(({ inertia, inertiaHalfSlope }) => inertia === 0 && inertiaHalfSlope === 0)).toBe(true);
    }
  });

  it('どの瞬間も、行程がすべて違う。境目では、そこに着いた部屋だけが次の行程になる', () => {
    const state = initialState(engine);
    for (let angle = 0; angle < 1080; angle += 15) {
      const at = withState(state, { angle, omega: 0 });
      const strokes = [0, 1, 2].map((room) => inspect(engine, at, room).stroke);
      expect(new Set(strokes).size, `${angle}°`).toBe(3);
      expect(strokes[0]).toBe(['intake', 'compression', 'expansion', 'exhaust'][Math.floor(angle / 270)]);
    }
    expect([0, 269.9, 270, 540, 810, 1079.9].map((angle) => strokeAt(angle, 1080))).toEqual(['intake', 'intake', 'compression', 'expansion', 'exhaust', 'exhaust']);
  });
});

describe('排気口の開き（PHY-18、AD-55）', () => {
  /** 図に描いた口のうち、その部屋に見えている割合。両端の頂点の間にある所の、弧の長さで測る */
  const seenAt = (size: RotarySize, [from, to]: readonly [number, number], theta: number): number => {
    const [back, front] = [theta / 3 - 150, theta / 3 - 30];
    const [start, end] = [Math.max(from, back), Math.min(to, front)];
    return end <= start ? 0 : lengthOf(wallBetween(size, start, end, 200)) / lengthOf(wallBetween(size, from, to, 200));
  };
  const portOf = (open: number, close: number) => ({ open, close, area: 1, crossing: close - open - 360 });
  const worstOf = (size: RotarySize, open: number, close: number): number => {
    let worst = 0;
    for (let theta = open - 5; theta <= close + 5; theta += (close - open - 360) / 20) {
      worst = Math.max(worst, Math.abs(openingAt(portOf(open, close), theta, 1080) - seenAt(size, mouthOf(open, close), theta)));
    }
    return worst;
  };

  it('口の見えている割合と、見本で 0.02 以内、形と時期の範囲の全部で 0.12 以内', () => {
    expect(worstOf(standard, 735, 1118)).toBeLessThan(0.02);
    let worst = 0;
    for (const ratio of [5, 6, 7, 9, 11]) for (let open = 640; open <= 800; open += 20) for (const span of [365, 383, 410, 450]) worst = Math.max(worst, worstOf(sizeFor(ratio), open, open + span));
    expect(worst).toBeLessThan(0.12);
    expect(worst).toBeGreaterThan(0.1); // いちばん違う形と時期も、調べている
  });

  it('頂点が口を通る間に、一定の割合で開き切る。3 室の開きを足すと、いつも口の全部', () => {
    const { chambers: [{ exhaust, intake }], valveStops } = engineOf(rotary());
    expect([exhaust.crossing, intake.crossing]).toEqual([23, null]);
    expect([734, 735, 746.5, 758, 900, 1095, 1106.5, 1118, 20, 38, 39].map((angle) => openingAt(exhaust, angle, 1080))).toEqual([0, 0, 0.5, 1, 1, 1, 0.5, 0, (38 - 20) / 23, 0, 0]);
    for (let theta = 0; theta < 1080; theta += 1.3) {
      expect(ROOM_DELAYS.reduce<number>((sum, delay) => sum + openingAt(exhaust, (theta - delay + 1080) % 1080, 1080), 0)).toBeCloseTo(1, 12);
    }
    // 吸気口は、弁と同じ sin²
    expect(openingAt(intake, 171, 1080)).toBeCloseTo(1, 12);
    expect(openingAt(intake, 101.5, 1080)).toBeCloseTo(0.5, 12);
    expect(valveStops.filter(({ cylinder }) => cylinder === 1).map(({ crank, forward }) => `${crank} ${forward}`)).toEqual(['392 intake-open', '670 intake-close', '15 exhaust-open', '398 exhaust-close']);
  });

  it('口の広さは、図に描いた弧の長さ × 幅', () => {
    for (const [ratio, open, close] of [[7, 735, 1118], [7, 735, 1100], [5, 800, 1250], [11, 640, 1090]] as const) {
      const size = ratio === 7 ? standard : sizeFor(ratio);
      expect(mouthAreaOf(size, open, close) / (lengthOf(wallBetween(size, ...mouthOf(open, close))) * size.width)).toBeCloseTo(1, 7);
    }
    expect(mouthAreaOf(standard, 735, 1118) * 1e6).toBeCloseTo(437.7, 1);
  });
});
