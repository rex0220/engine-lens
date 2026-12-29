import { RADIANS_PER_DEGREE } from './units';

// ロータリーの図形（docs/architecture.md 10.3、付録 H.2）。長さは m、角度は度。`theta` は出力軸の角度で、部屋の遅れを引いたものは、その部屋の角度。
//
// 絵の上を 0°、時計回りを正とする。ハウジング（ペリトロコイド）は縦長で、長い軸が上下。点は、x が右、y が上。
//   ハウジングの点   t の向きへ R、3t の向きへ e を足したもの。t は、そこへ来る頂点の向き
//   偏心の向き       θ − 90°。A 室の吸気の始まりが 0°
//   部屋の真ん中     θ/3 − 90°。両端の頂点は、その ±60°

/** 1 サイクルの長さ（出力軸の角度、度）。ローターは、その間に 1 回転する（PHY-18） */
export const ROTARY_CYCLE = 1080;
/** 部屋の遅れ（度）。A・B・C の順（DEF-16） */
export const ROOM_DELAYS = [0, 360, 720] as const;

const ROOT3 = Math.sqrt(3);
const sin = (degrees: number): number => Math.sin(degrees * RADIANS_PER_DEGREE);
const cos = (degrees: number): number => Math.cos(degrees * RADIANS_PER_DEGREE);

/** ハウジングとローターの大きさ（m）。 */
export interface RotarySize {
  /** 偏心量。出力軸の中心から、ローターの中心まで */
  readonly eccentricity: number;
  /** ローターの中心から、頂点まで */
  readonly radius: number;
  readonly width: number;
}
/** ローターの横腹。頂点から頂点までの、1 つの円弧（AD-54）。 */
export interface Flank {
  /** 頂点を結ぶ直線から、いちばん高い所まで（m） */
  readonly height: number;
  /** 円弧の半径（m）と、中心角の半分（ラジアン） */
  readonly radius: number;
  readonly half: number;
}
/** 絵の上の点（m） */
export interface PlanePoint {
  readonly x: number;
  readonly y: number;
}

/** 頂点を結ぶ直線の長さ（m） */
const chordOf = ({ radius }: RotarySize): number => ROOT3 * radius;
/** 部屋 1 つの容積の増減（m³）。ピストンの 1 気筒の排気量にあたる（DEF-17） */
export const sweptOf = ({ eccentricity, radius, width }: RotarySize): number => 3 * ROOT3 * eccentricity * radius * width;
/** 1 室の壁の、弦 × 幅（m²）。ポートと絞りの面積を、これに対する割合で調べる（DEF-16） */
export const wallFaceOf = (size: RotarySize): number => chordOf(size) * size.width;

/** 弦と高さから、円弧を求める */
function arcOver(chord: number, height: number): Flank {
  return { height, radius: (chord * chord / 4 + height * height) / (2 * height), half: 2 * Math.atan((2 * height) / chord) };
}
/** 弦と円弧の間（弓形）の面積（m²）。`x − sin x` は、x が小さいと桁が落ちるので、級数で求める */
function bowArea({ radius, half }: Flank): number {
  const x = 2 * half;
  const square = x * x;
  const rest = x < 0.1 ? (x * square / 6) * (1 - (square / 20) * (1 - (square / 42) * (1 - square / 72))) : x - Math.sin(x);
  return (radius * radius * rest) / 2;
}
/** 容積がいちばん小さいときの、ハウジングと、頂点を結ぶ直線の間の面積（m²） */
const smallestOver = ({ eccentricity: e, radius: R }: RotarySize): number => Math.PI * (e * e + (R * R) / 3) - (ROOT3 / 4) * R * R - 1.5 * ROOT3 * e * R;
/** 横腹がハウジングに当たらない、いちばん高いふくらみ（m）。容積がいちばん小さいときに、弧の真ん中が、短い軸の壁に触れる（付録 H.2） */
const highestOf = ({ eccentricity, radius }: RotarySize): number => radius / 2 - 2 * eccentricity;

/** 容積がいちばん小さいときの面積が、圧縮比のとおりになる横腹。へこむか、ちょうど平らになるなら null（3aR-02） */
export function flankOf(size: RotarySize, compressionRatio: number): Flank | null {
  const chord = chordOf(size);
  const area = smallestOver(size) - sweptOf(size) / (compressionRatio - 1) / size.width;
  if (!(area > 0)) return null;
  // 面積は、高さとともに増えるので、二分法で探す
  let [low, high] = [0, chord / 2];
  for (;;) {
    const middle = low + (high - low) / 2;
    if (middle <= low || middle >= high) return arcOver(chord, high);
    if (bowArea(arcOver(chord, middle)) < area) low = middle;
    else high = middle;
  }
}
/** その圧縮比の横腹を作れるか（AD-54）。`flat` は、へこむか、ちょうど平らになる。`touching` は、ハウジングに当たる。ちょうど触れるものは、当たらないとする */
export function flankFault(size: RotarySize, compressionRatio: number): 'flat' | 'touching' | null {
  const flank = flankOf(size, compressionRatio);
  if (flank === null) return 'flat';
  return flank.height > highestOf(size) ? 'touching' : null;
}
/** 作れる圧縮比の、下限（平らになる）と上限（触れる）。`radius ÷ eccentricity` だけで決まる。知らせに書く */
export function compressionLimits(size: RotarySize): Readonly<Record<'flat' | 'touching', number>> {
  const swept = sweptOf(size) / size.width;
  const whole = smallestOver(size);
  return { flat: 1 + swept / whole, touching: 1 + swept / (whole - bowArea(arcOver(chordOf(size), highestOf(size)))) };
}

/** ハウジングに沿って、頂点の向きが 1 ラジアン進む間の長さ（m）。`turn` は、頂点の向きの 2 倍の余弦 */
const paceOf = ({ eccentricity: e, radius: R }: RotarySize, turn: number): number => Math.sqrt(9 * e * e + R * R + 6 * e * R * turn);
/** ハウジングの弧の長さ（m）。`from`・`to` は、頂点の向き（度）。シンプソンの公式で、`PARTS` に分ける */
function housingLength(size: RotarySize, from: number, to: number): number {
  const PARTS = 64;
  const step = (to - from) / PARTS;
  const paceAt = (i: number): number => paceOf(size, cos(2 * (from + i * step)));
  let sum = paceAt(0) + paceAt(PARTS);
  for (let i = 1; i < PARTS; i += 1) sum += paceAt(i) * (i % 2 === 0 ? 2 : 4);
  return (sum * step * RADIANS_PER_DEGREE) / 3;
}
/** 1 室が触れるハウジングの弧の長さを、`cos(2kθ/3)` の足し算（8 項）に直したもの（AD-56）。0 番目は、変わらない項 */
function arcTerms(size: RotarySize): readonly number[] {
  const [TERMS, POINTS] = [8, 64];
  return Array.from({ length: TERMS + 1 }, (_, k) => {
    let sum = 0;
    for (let i = 0; i < POINTS; i += 1) sum += paceOf(size, Math.cos((2 * Math.PI * i) / POINTS)) * Math.cos((2 * k * Math.PI * i) / POINTS);
    if (k === 0) return (sum / POINTS) * ((2 * Math.PI) / 3);
    // 頂点から頂点まで（120°）足す。真ん中は θ/3 − 90° なので、項ごとに符号が入れ替わる
    return (((2 * sum) / POINTS) * Math.sin((2 * k * Math.PI) / 3) * (k % 2 === 0 ? 1 : -1)) / k;
  });
}

/** 部屋の形。`theta` は、その部屋の角度（度）。容積の変わり方は、出力軸の角度（ラジアン）での微分 */
export interface Room {
  readonly volume: number;
  readonly volumeSlope: number;
  readonly wallArea: number;
}
export function roomShape(size: RotarySize, flank: Flank, compressionRatio: number): (theta: number) => Room {
  const { width } = size;
  const swept = sweptOf(size);
  const clearance = swept / (compressionRatio - 1);
  const flankLength = 2 * flank.radius * flank.half;
  const terms = arcTerms(size);
  return (theta) => {
    const turn = (2 * theta * RADIANS_PER_DEGREE) / 3;
    const once = Math.cos(turn);
    const volume = clearance + (swept / 2) * (1 - once);
    // 余弦 1 つから、2 倍・3 倍…の角度の余弦を順に作る。項ごとに計算すると、はっきり遅い
    let arc = terms[0] as number;
    let [before, now] = [1, once];
    for (let k = 1; k < terms.length; k += 1) {
      arc += (terms[k] as number) * now;
      const next = 2 * once * now - before;
      before = now;
      now = next;
    }
    return { volume, volumeSlope: (swept / 3) * Math.sin(turn), wallArea: (2 * volume) / width + width * (flankLength + arc) };
  };
}

/** 頂点が口の幅を通り過ぎる間の、出力軸の角度（度）。次の部屋との間を、頂点 1 つが仕切るので、360° を引いた残りになる（AD-55） */
export const crossingOf = (open: number, close: number): number => close - open - 360;
/** 外周の排気口の両端（頂点の向き、度）。開くときに頂点が着く所から、閉じるときに次の頂点が離れる所まで */
export const mouthOf = (open: number, close: number): readonly [from: number, to: number] => [open / 3 - 30, close / 3 - 150];
/** 排気口の広さ（m²） */
export const mouthAreaOf = (size: RotarySize, open: number, close: number): number => size.width * housingLength(size, ...mouthOf(open, close));

/** ローター（PHY-19）。組み立てたエンジンに、ロータリーのときだけ付ける。 */
export interface Rotor extends RotarySize {
  readonly flank: Flank;
  /** 部屋 1 つの容積の増減（m³） */
  readonly swept: number;
  /** 質量（kg） */
  readonly mass: number;
  /** 釣り合いおもりの割合。「ローターの質量 × 偏心量」を 1 とする */
  readonly counterweight: number;
}
/** ローターの慣性を、出力軸から見た値（kg·m²）。一様な正三角形とみなした仮の式で、2 つ目の項は、3 分の 1 の速さの自転のぶん */
export const rotorInertia = ({ eccentricity, radius }: RotarySize, mass: number): number => mass * (eccentricity * eccentricity + (radius * radius) / 36);

// 図のための点（UI-20）。中心は、出力軸の中心。

/** 部屋の真ん中の向き（度）。`theta` は、その部屋の角度 */
export const middleOf = (theta: number): number => theta / 3 - 90;
/** 偏心の向き（度）。ローターの重心も、この向きにある。`theta` は、出力軸の角度 */
export const eccentricAt = (theta: number): number => theta - 90;
/** ローターの中心。重心でもある */
export const rotorCenterAt = ({ eccentricity }: RotarySize, theta: number): PlanePoint => ({ x: eccentricity * sin(eccentricAt(theta)), y: eccentricity * cos(eccentricAt(theta)) });
/** ハウジングの内側の点。`toward` は、そこへ来る頂点の向き（度） */
export const housingAt = ({ eccentricity, radius }: RotarySize, toward: number): PlanePoint => ({
  x: radius * sin(toward) + eccentricity * sin(3 * toward),
  y: radius * cos(toward) + eccentricity * cos(3 * toward),
});
/** ある部屋の側の、ローターの横腹の点。`theta` は、その部屋の角度。`along` は、頂点から頂点までを −1〜1 とした場所で、両端は頂点 */
export function flankAt(rotor: Pick<Rotor, 'flank' | keyof RotarySize>, theta: number, along: number): PlanePoint {
  const { radius, flank } = rotor;
  const center = rotorCenterAt(rotor, theta); // 遅れは 360° の倍数なので、どの部屋の角度でも、偏心の向きは同じ
  const middle = middleOf(theta);
  const bend = flank.half * along;
  const out = radius / 2 + flank.height - 2 * flank.radius * Math.sin(bend / 2) ** 2;
  const side = flank.radius * Math.sin(bend);
  return { x: center.x + out * sin(middle) + side * cos(middle), y: center.y + out * cos(middle) - side * sin(middle) };
}
