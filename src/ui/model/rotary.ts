import { type Chamber, cylinderAngle, type Engine, flankAt, housingAt, inspect, middleOf, mouthOf, type PlanePoint, type Rotor, rotorCenterAt, type State, type Stroke, valveAreaAt } from '../../engine';
import type { Vector } from './cutaway';

// ロータリーの断面図の形（docs/architecture.md 10.5・11.5、UI-20）。長さは mm。原点は出力軸の中心で、x は右、y は下が正。
//
// ハウジング・ローター・排気口は、エンジンの計算と同じ図形。吸気口は、定義の時期に合う形の 1 つ。壁の厚みは模式。
// どのエンジンも、ローターの中心から頂点までが `rotary-1` と同じ長さになる割合で、拡大するか縮めて描く（AD-63）。

/** 描くローターの、中心から頂点まで（m）。エンジンが mm から直すのと同じ式で書き、`rotary-1` の割合をちょうど 1 にする（付録 I.2） */
const RADIUS = 60.2 * 0.001;
/** 頂点までの長さが、偏心量のこの倍数より短いと、歯車が部屋の文字に重なる。見本の絵を見て決めた */
const CROWDED = 6.5;
/** 描く歯車の、歯の高さの半分（mm） */
export const TOOTH_DEPTH = 0.9;

/** ハウジングの壁の厚みと、排気口の管が壁の外へ出る長さ */
const WALL = 9;
const PIPE = 7;
/** 壁の外の余白。横と、上下 */
const MARGIN = { side: 2.5, end: 3 } as const;

/** エンジンの中の点（m）を、図の点（mm）にするもの */
type Placer = (point: PlanePoint) => Vector;
const enlargementOf = ({ radius }: Rotor): number => RADIUS / radius;
function placerFor(rotor: Rotor): Placer {
  const enlargement = enlargementOf(rotor);
  return ({ x, y }) => [x * 1000 * enlargement, -y * 1000 * enlargement];
}
const write = ([x, y]: Vector): string => `${x.toFixed(2)} ${y.toFixed(2)}`;
/** 点を結んだ線。閉じない */
const lineOf = (points: readonly Vector[]): string => `M${points.map(write).join('L')}`;
/** `from` から `to` までを、`count` に分けた数。両端も入れる */
const range = (from: number, to: number, count: number): readonly number[] => Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);

/** ハウジングの壁の外の点。内側の点から、壁に垂直に `by`（mm）離す */
function outside(at: Placer, rotor: Rotor, toward: number, by: number): Vector {
  const [[x, y], before, after] = [at(housingAt(rotor, toward)), at(housingAt(rotor, toward - 0.01)), at(housingAt(rotor, toward + 0.01))];
  const [dx, dy] = [after[0] - before[0], after[1] - before[1]];
  const length = Math.hypot(dx, dy);
  // 壁に沿って時計回りに進む向きの、左が外
  return [x + (dy / length) * by, y - (dx / length) * by];
}

/** ある角度のローター。中心、3 つの横腹の円弧の中心、A 室の真ん中の向き（単位の長さ） */
interface Placed {
  readonly center: PlanePoint;
  readonly arcs: readonly PlanePoint[];
  readonly middle: PlanePoint;
}
const RADIANS = Math.PI / 180;
function placeAt(rotor: Rotor, theta: number): Placed {
  const { radius, flank } = rotor;
  const center = rotorCenterAt(rotor, theta);
  const out = radius / 2 + flank.height - flank.radius;
  const directionOf = (turn: number): PlanePoint => {
    const angle = (middleOf(theta) + turn) * RADIANS;
    return { x: Math.sin(angle), y: Math.cos(angle) };
  };
  const arcs = [0, 120, 240].map(directionOf).map(({ x, y }) => ({ x: center.x + out * x, y: center.y + out * y }));
  return { center, arcs, middle: directionOf(0) };
}
/** ローターに隠れずに、A 室の中に見える点か。点は、ハウジングの中のもの */
function isSeen({ center, arcs, middle }: Placed, { x, y }: PlanePoint, { flank }: Rotor): boolean {
  if (arcs.every((arc) => Math.hypot(x - arc.x, y - arc.y) <= flank.radius)) return false;
  const [dx, dy] = [x - center.x, y - center.y];
  return dx * middle.x + dy * middle.y > Math.hypot(dx, dy) / 2; // 真ん中の向きの、左右 60° の中
}
/** 点が、ハウジングの内側にどれだけ入っているか（m）。出力軸の中心から見た、同じ向きの壁までの長さとの差 */
function depthOf(rotor: Rotor, { x, y }: PlanePoint): number {
  const direction = Math.atan2(x, y) / RADIANS;
  // 頂点の向きと、そこの壁の点の向きは、単調に対応するので、二分法で探す
  let [low, high] = [direction - 30, direction + 30];
  for (let i = 0; i < 50; i += 1) {
    const middle = (low + high) / 2;
    const wall = housingAt(rotor, middle);
    const turn = ((((Math.atan2(wall.x, wall.y) / RADIANS - direction) % 360) + 540) % 360) - 180;
    if (turn < 0) low = middle;
    else high = middle;
  }
  const wall = housingAt(rotor, (low + high) / 2);
  return Math.hypot(wall.x, wall.y) - Math.hypot(x, y);
}
/**
 * 横の壁の吸気口の縁（10.5）。開いている間だけ A 室に見える点を集め、その真ん中から見た 36 の向きごとに、いちばん遠い点を探す。
 * 1 サイクルを 6° おきに見て、開閉の角度ちょうどで見える点も入れない。離れた時期に 2〜4° の間だけ見える点があるので、求めた縁は 1° おきでも確かめ、だめなら内側へ寄せる。
 */
function intakeOf(rotor: Rotor, { intake: { open, close } }: Chamber, period: number): readonly PlanePoint[] | null {
  const placesFor = (step: number) => [open, close, ...range(open, open + period - step, period / step - 1)].map((theta) => ({ isOpen: theta > open && theta < close, placed: placeAt(rotor, theta) }));
  const [coarse, fine] = [placesFor(6), placesFor(1)];
  /** 形の大きさに合わせた刻み（m）。見本で 5 mm と 1 mm */
  const [step, margin] = [rotor.radius / 12, rotor.radius / 60];
  const fits = (point: PlanePoint, places: typeof coarse): boolean => {
    if (depthOf(rotor, point) < margin) return false;
    const seen = places.filter(({ placed }) => isSeen(placed, point, rotor));
    return seen.length > 0 && seen.every(({ isOpen }) => isOpen);
  };
  const inside = range(-12, 4, 16).flatMap((i) => range(-2, 12, 14).map((j) => ({ x: i * step, y: j * step }))).filter((point) => fits(point, coarse));
  if (inside.length === 0) return null;
  const middle = { x: inside.reduce((sum, { x }) => sum + x, 0) / inside.length, y: inside.reduce((sum, { y }) => sum + y, 0) / inside.length };
  return range(0, 350, 35).map((toward) => {
    const [dx, dy] = [Math.sin(toward * RADIANS), Math.cos(toward * RADIANS)];
    const along = (distance: number): PlanePoint => ({ x: middle.x + distance * dx, y: middle.y + distance * dy });
    const farthest = (most: number, places: typeof coarse): number => {
      let [low, high] = [0, most];
      for (let i = 0; i < 12; i += 1) {
        const distance = (low + high) / 2;
        if (fits(along(distance), places)) low = distance;
        else high = distance;
      }
      return low;
    };
    const found = farthest(16 * step, coarse);
    return along(fits(along(found), fine) ? found : farthest(found, fine));
  });
}

/** 動かしている間は変わらない形。 */
export interface RotaryBody {
  /** 中心から、横と上下の、壁の外の端まで */
  readonly halfWidth: number;
  readonly halfHeight: number;
  /** ハウジングの内側と、壁の外側 */
  readonly housing: string;
  readonly shell: string;
  /** 口の縁。吸気口は、置ける所が無ければ null */
  readonly intake: string | null;
  /** 吸気口の縁の点（m） */
  readonly edge: readonly PlanePoint[] | null;
  readonly exhaust: string;
  /** 口の名前から引く線の、口の側の点。吸気口は左上のすみ、排気口は管の先 */
  readonly pointed: { readonly intake: Vector | null; readonly exhaust: Vector };
  /** 点火プラグの先の x。右のくびれ */
  readonly plug: number;
  /** 偏心量。歯車の半径を決める */
  readonly eccentricity: number;
  /** ローターの中心から、部屋の名前まで */
  readonly letter: number;
  /** 歯車が、部屋の名前に重なる形か */
  readonly isCrowded: boolean;
}
function bodyFor({ period, chambers: [chamber] }: Engine, rotor: Rotor): RotaryBody {
  const at = placerFor(rotor);
  const enlargement = enlargementOf(rotor);
  const around = range(0, 358, 179);
  const shell = around.map((toward) => outside(at, rotor, toward, WALL));
  const edge = intakeOf(rotor, chamber, period);
  const intake = edge?.map(at) ?? null;
  const [first, last] = mouthOf(chamber.exhaust.open, chamber.exhaust.close);
  const mouth = range(first, last, 8);
  const eccentricity = rotor.eccentricity * 1000 * enlargement;
  return {
    halfWidth: Math.max(...shell.map(([x]) => x)) + MARGIN.side,
    halfHeight: Math.max(...shell.map(([, y]) => y)) + MARGIN.end,
    housing: `${lineOf(around.map((toward) => at(housingAt(rotor, toward))))}z`,
    shell: `${lineOf(shell)}z`,
    intake: intake === null ? null : `${lineOf(intake)}z`,
    edge,
    exhaust: `${lineOf([...mouth.map((toward) => at(housingAt(rotor, toward))), ...[...mouth].reverse().map((toward) => outside(at, rotor, toward, WALL + PIPE))])}z`,
    pointed: { intake: intake === null ? null : intake.reduce((best, point) => (point[0] + point[1] < best[0] + best[1] ? point : best)), exhaust: outside(at, rotor, (first + last) / 2, WALL + PIPE) },
    plug: at(housingAt(rotor, 90))[0],
    eccentricity,
    // 歯車と、横腹のいちばん高い所の、真ん中
    letter: ((rotor.radius / 2 + rotor.flank.height) * 1000 * enlargement + 3 * eccentricity) / 2 + 0.5,
    isCrowded: rotor.radius / rotor.eccentricity < CROWDED,
  };
}
const BODIES = new WeakMap<Engine, RotaryBody>();
/** ロータリーのエンジンの形。吸気口を探すのに時間がかかるので、1 つのエンジンに 1 回だけ求める */
export function rotaryBodyOf(engine: Engine): RotaryBody {
  const found = BODIES.get(engine);
  if (found !== undefined) return found;
  if (engine.rotor === null) throw new Error('ロータリーのエンジンではありません');
  const body = bodyFor(engine, engine.rotor);
  BODIES.set(engine, body);
  return body;
}

/** 図の吸気口が、開く角度より、何度遅れて見え始めるか。0.25° おきに見る。形と時期によっては、口をどこに置いても遅れる（3aR-01、11.6）。口が無ければ 0 */
export function intakeLagOf(engine: Engine): number {
  const { rotor, chambers: [{ intake: { open, close } }] } = engine;
  if (rotor === null) return 0;
  const { edge } = rotaryBodyOf(engine);
  if (edge === null) return 0;
  let late = 0;
  while (open + late < close) {
    const placed = placeAt(rotor, open + late);
    if (edge.some((point) => isSeen(placed, point, rotor))) break;
    late += 0.25;
  }
  return late;
}
/** 描く歯車の歯の先が、ローターの横腹からはみ出すか（3bA-11） */
export const isGearWide = ({ eccentricity, radius, flank }: Rotor): boolean => 3 * eccentricity + (TOOTH_DEPTH / 1000 / RADIUS) * radius > radius / 2 + flank.height;

/** 1 つの部屋の、いまのようす。 */
export interface RoomView {
  readonly stroke: Stroke;
  readonly burning: boolean;
  /** 真ん中の向き（度）。0 以上 360 未満で、0 が上、時計回り */
  readonly toward: number;
  /** 部屋の形 */
  readonly outline: string;
  /** 真ん中の、壁の点 */
  readonly wall: Vector;
}
/** ある瞬間の、動く部品。 */
export interface RotaryPose {
  /** ローターの中心。偏心の向きも分かる */
  readonly center: Vector;
  /** ローターの向き（度）。A 室の真ん中の向き */
  readonly turn: number;
  readonly rotor: string;
  readonly rooms: readonly RoomView[];
  /** 排気口が、どれかの部屋につながっているか */
  readonly isExhausting: boolean;
}
export function rotaryPoseOf(engine: Engine, state: State): RotaryPose {
  const { rotor, chambers, period } = engine;
  if (rotor === null) throw new Error('ロータリーのエンジンではありません');
  const at = placerFor(rotor);
  const bend = (rotor.flank.radius * 1000 * enlargementOf(rotor)).toFixed(3);
  const rooms = chambers.map(({ delay }, i): RoomView => {
    const angle = cylinderAngle(state.angle, delay, period);
    const middle = middleOf(angle);
    const { stroke, burning } = inspect(engine, state, i);
    return {
      stroke,
      burning,
      toward: (middle + 360) % 360,
      // 壁に沿って頂点から頂点まで。横腹の円弧で戻る
      outline: `${lineOf(range(middle - 60, middle + 60, 48).map((toward) => at(housingAt(rotor, toward))))}A${bend} ${bend} 0 0 0 ${write(at(flankAt(rotor, angle, -1)))}z`,
      wall: at(housingAt(rotor, middle)),
    };
  });
  // A 室の次に、時計回りに並ぶのは、C 室、B 室
  const angle = cylinderAngle(state.angle, chambers[0].delay, period);
  const [start, ...others] = [flankAt(rotor, angle, -1), ...[0, 720, 360].map((delay) => flankAt(rotor, cylinderAngle(state.angle, delay, period), 1))].map((point) => write(at(point)));
  return {
    center: at(rotorCenterAt(rotor, state.angle)),
    turn: middleOf(angle),
    rotor: `M${start}${others.map((point) => `A${bend} ${bend} 0 0 1 ${point}`).join('')}z`,
    rooms,
    isExhausting: chambers.some(({ delay, exhaust }) => valveAreaAt(exhaust, cylinderAngle(state.angle, delay, period), period) > 0),
  };
}

/** 名前の列に、名前のほかに要る幅。引き出し線と余白（ピクセル） */
const LEADER = 14;
/** 炎の印の幅。右の列にだけ空ける。燃えるのは、プラグのある右側にいる間だけ（10.5） */
const FLAME = 14;
/** 図の中の文字の大きさ（ピクセル） */
const LETTERS = { least: 12, most: 15 } as const;
/** 図の大きさから決めた、置き方（ピクセル）。 */
export interface RotaryPlan {
  /** 断面図の 1 mm が、何ピクセルか */
  readonly scale: number;
  /** 出力軸の中心 */
  readonly x: number;
  readonly y: number;
  /** 部屋の名前の、文字の大きさ */
  readonly font: number;
  /** 行程を、短い名前で書くか */
  readonly isShort: boolean;
}
/** `widths` は、部屋の名前と行程の、いちばん長いものの幅（文字の大きさが 12 のとき）。動いている間は変わらない */
export function rotaryPlan({ halfWidth, halfHeight }: RotaryBody, { width, height }: { readonly width: number; readonly height: number }, isSmall: boolean, widths: { readonly long: number; readonly short: number }): RotaryPlan {
  const y = height / 2;
  const highest = height / (2 * halfHeight);
  if (isSmall) return { scale: Math.max(Math.min(highest, width / (2 * halfWidth)), 0.01), x: width / 2, y, font: LETTERS.least, isShort: true };
  const room = width - FLAME;
  const scaleFor = (name: number): number => Math.min(highest, (room - 2 * (name + LEADER)) / (2 * halfWidth));
  // いつもの名前では、ハウジングの高さが、図の 7 割に届かないとき
  const isShort = scaleFor(widths.long) * 2 * (halfHeight - MARGIN.end) < height * 0.7;
  const name = isShort ? widths.short : widths.long;
  const scale = Math.max(scaleFor(name), 0.01);
  const fitting = ((room / 2 - halfWidth * scale - LEADER) / name) * LETTERS.least;
  return { scale, x: room / 2, y, font: Math.max(Math.min(fitting, LETTERS.most), LETTERS.least), isShort };
}
