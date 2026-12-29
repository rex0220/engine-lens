// ロータリーの図形（設計書 10.3）。長さは m、角度は度。
//
// 絵の上を 0°、時計回りを正とする。ハウジング（ペリトロコイド）は縦長で、長い軸が上下。
//   ハウジングの点   t の向きへ R、3t の向きへ e を足したもの。t は、そこへ来る頂点の向き
//   偏心の向き       θ − 90°（θ は出力軸の角度。A 室の吸気の始まりが 0°）
//   A 室の真ん中     θ/3 − 90°。頂点は、その ±60°
export const DEGREE = Math.PI / 180;
const S3 = Math.sqrt(3);

/** ハウジングの点。x は右、y は上 */
export const housingAt = ({ e, R }, t) => ({ x: R * Math.sin(t * DEGREE) + e * Math.sin(3 * t * DEGREE), y: R * Math.cos(t * DEGREE) + e * Math.cos(3 * t * DEGREE) });
export const middleOf = (theta, delay = 0) => (theta - delay) / 3 - 90;
export const centerAt = ({ e }, theta) => ({ x: e * Math.sin((theta - 90) * DEGREE), y: e * Math.cos((theta - 90) * DEGREE) });

/** 横腹の弓形の面積と、弧の長さ。弦 c、高さ h */
const bow = (c, h) => {
  const r = (c * c / 4 + h * h) / (2 * h);
  const half = 2 * Math.atan((2 * h) / c); // 弧の中心角の半分
  return { r, half, area: r * r * (half - Math.sin(half) * Math.cos(half)), length: 2 * r * half };
};
/** 弓形の面積から高さを求める。面積は高さとともに増えるので、二分法 */
function heightOf(c, area) {
  let [low, high] = [0, c / 2];
  for (let i = 0; i < 200; i += 1) {
    const middle = (low + high) / 2;
    if (middle === low || middle === high) break;
    if (bow(c, middle).area < area) low = middle;
    else high = middle;
  }
  return low;
}

/** 横腹がハウジングに当たらない、いちばん高いふくらみ（AD-54）。容積がいちばん小さいときに、弧の真ん中が、短い軸の壁（中心から R − e）に触れる */
export const highestOf = ({ e, R }) => R / 2 - 2 * e;
/** ハウジングの弧の長さ（m）。`from` から `to`（度）まで。シンプソンの公式 */
export function arcBetween({ e, R }, from, to, parts = 64) {
  const speed = (t) => Math.sqrt(9 * e * e + R * R + 6 * e * R * Math.cos(2 * t * DEGREE));
  const step = (to - from) / parts; let sum = speed(from) + speed(to);
  for (let i = 1; i < parts; i += 1) sum += speed(from + i * step) * (i % 2 === 0 ? 2 : 4);
  return (sum * step * DEGREE) / 3;
}
/** 外周の排気口の両端（ハウジングの角度）。開くときに頂点が着く所から、閉じるときに次の頂点が離れる所まで（AD-55） */
export const mouthOf = ({ open, close }) => [middleOf(open) + 60, middleOf(close) - 60];
/** 排気口の広さ（m²） */
export const mouthAreaOf = (shape, exhaust) => shape.b * arcBetween(shape, ...mouthOf(exhaust));
/** 排気の有効な面積の上限（m²）。1 室の壁の弦 × 幅の 15% と、口の広さの、小さいほう（3aA-02・3aR-04） */
export const mostExhaustOf = (shape, exhaust) => Math.min(0.15 * S3 * shape.R * shape.b, mouthAreaOf(shape, exhaust));
/** 横腹の形の誤り。へこむか、ちょうど平らなら `low`（3aR-02）、ハウジングに当たるなら `high`。上限ちょうどは通す */
export const flawOf = (shape) => (!(shape.height > 0) ? 'low' : shape.height > highestOf(shape) ? 'high' : null);

/** ハウジングの弧の長さの、角度による変わり方。∫√(9e² + R² + 6eR·cos2t) dt を、cos2kt の足し算にしたもの */
function arcTerms({ e, R }, terms = 8, points = 64) {
  const speed = (t) => Math.sqrt(9 * e * e + R * R + 6 * e * R * Math.cos(2 * t));
  const list = [];
  for (let k = 0; k <= terms; k += 1) {
    let sum = 0;
    for (let i = 0; i < points; i += 1) sum += speed((Math.PI * i) / points) * Math.cos((2 * k * Math.PI * i) / points);
    const a = (sum * (k === 0 ? 1 : 2)) / points;
    // 真ん中が長い軸から m の向きの 120° ぶん。m = 90° + θ/3 なので、cos2km = (−1)^k·cos(2kθ/3)
    list.push(k === 0 ? a * ((2 * Math.PI) / 3) : ((a * Math.sin((2 * k * Math.PI) / 3)) / k) * (k % 2 === 0 ? 1 : -1));
  }
  return list;
}

/** 形。`e` 偏心量、`R` 中心から頂点まで、`b` 幅、`ratio` 圧縮比 */
export function rotaryShape({ e, R, b, ratio, terms = 8 }) {
  const swept = 3 * S3 * e * R * b;
  const clearance = swept / (ratio - 1);
  const chord = S3 * R;
  /** 容積がいちばん小さいときの、ハウジングと弦の間の面積 */
  const smallest = Math.PI * (e * e + (R * R) / 3) - (S3 / 4) * R * R - 1.5 * S3 * e * R;
  const flankArea = smallest - clearance / b;
  const height = flankArea > 0 ? heightOf(chord, flankArea) : NaN;
  const flank = bow(chord, height);
  const arc = arcTerms({ e, R }, terms);
  /** 余弦 1 つから、2 倍・3 倍…の角度の余弦を順に作る。cos(k+1)x = 2·cos x·cos kx − cos(k−1)x */
  const arcOf = (cos) => {
    let [before, now, sum] = [1, cos, arc[0]];
    for (let k = 1; k < arc.length; k += 1) { sum += arc[k] * now; [before, now] = [now, 2 * cos * now - before]; }
    return sum;
  };
  const arcAt = (theta) => arcOf(Math.cos((2 * theta * DEGREE) / 3));
  const shapeAt = (theta) => {
    const turn = (2 * theta * DEGREE) / 3;
    const cos = Math.cos(turn);
    const volume = clearance + (swept / 2) * (1 - cos);
    return { volume, volumeSlope: (swept / 3) * Math.sin(turn), wallArea: (2 * volume) / b + b * (flank.length + arcOf(cos)), inertia: 0, inertiaHalfSlope: 0 };
  };
  return { e, R, b, ratio, swept, clearance, chord, height, flank, smallest, arc, arcAt, shapeAt };
}
/** 作動室 1 つの容積の増減（cc）と、2 つの比から、寸法を決める */
export function sizedShape({ cc = 125, K = 7, width = 80 / 105, ratio = 10, ...rest } = {}) {
  const R = Math.cbrt((cc * 1e-6 * K) / (3 * S3 * width));
  return rotaryShape({ e: R / K, R, b: R * width, ratio, ...rest });
}

/** ローターの横腹の点。`s` は −1〜1（頂点から頂点）、`which` は 0〜2（A・B・C 室の側） */
export function flankAt(shape, theta, which, s) {
  const { R, height, flank } = shape;
  const center = centerAt(shape, theta);
  const m = middleOf(theta, which * 360) * DEGREE;
  const u = R / 2 + height - flank.r + flank.r * Math.cos(flank.half * s);
  const v = flank.r * Math.sin(flank.half * s);
  return { x: center.x + u * Math.sin(m) + v * Math.cos(m), y: center.y + u * Math.cos(m) - v * Math.sin(m) };
}
/** 点がハウジングの中で、どれだけ壁から離れているか（m）。中心から見た向きの、壁までの長さとの差 */
export function insideBy(shape, { x, y }) {
  const g = Math.atan2(x, y) / DEGREE;
  // 点の向きと同じ向きにある壁の点を、二分法で探す。t と向きのずれは、単調に変わる
  let [low, high] = [g - 30, g + 30];
  const turnOf = (t) => { const p = housingAt(shape, t); return ((((Math.atan2(p.x, p.y) / DEGREE - g) % 360) + 540) % 360) - 180; };
  for (let i = 0; i < 60; i += 1) { const middle = (low + high) / 2; if (turnOf(middle) < 0) low = middle; else high = middle; }
  const wall = housingAt(shape, (low + high) / 2);
  return Math.hypot(wall.x, wall.y) - Math.hypot(x, y);
}
/** 点がローターの中にあるか */
export function isInRotor(shape, theta, { x, y }) {
  const center = centerAt(shape, theta);
  const [dx, dy] = [x - center.x, y - center.y];
  const from = shape.R / 2 + shape.height - shape.flank.r;
  for (let k = 0; k < 3; k += 1) {
    const m = middleOf(theta, k * 360) * DEGREE;
    const u = dx * Math.sin(m) + dy * Math.cos(m);
    const v = dx * Math.cos(m) - dy * Math.sin(m);
    if (Math.hypot(u - from, v) > shape.flank.r) return false;
  }
  return true;
}
/** ローターの外の点が、どの部屋にあるか（0〜2） */
export function roomOf(shape, theta, { x, y }) {
  const center = centerAt(shape, theta);
  const g = Math.atan2(x - center.x, y - center.y) / DEGREE;
  const turn = (((g - middleOf(theta) + 60) % 360) + 360) % 360;
  return [0, 2, 1][Math.floor(turn / 120) % 3];
}
/** 図形から求めた、部屋の横の面積（m²）。ハウジングの弧と横腹を、細かい折れ線にして足す */
export function areaBetween(shape, theta, which = 0, N = 4000) {
  const m = middleOf(theta, which * 360);
  const points = [];
  for (let i = 0; i <= N; i += 1) points.push(housingAt(shape, m - 60 + (120 * i) / N));
  for (let i = 0; i <= N; i += 1) points.push(flankAt(shape, theta, which, 1 - (2 * i) / N));
  return Math.abs(points.reduce((sum, p, i) => { const q = points[(i + 1) % points.length]; return sum + p.x * q.y - q.x * p.y; }, 0)) / 2;
}
/** 吸気口の縁（35 点）。横の壁の、開いている間だけ A 室に見える所を、中の 1 点から見た向きごとに、二分法で探す。口を置けなければ null */
export function intakeOutline(shape, { open, close }) {
  const MM = 1e-3; const range = (from, to, n) => Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
  // 1 サイクルぶんを 6° おきに見る。開く・閉じる角度ちょうどで見える点も、入れない。離れた時期に 2〜4° だけ見える点があるので、求めた縁は、1° おきでも確かめる
  const [coarse, fine] = [[open, close, ...range(-240, 834, 179)], [open, close, ...range(-240, 839, 1079)]];
  const fits = (point, angles = coarse) => { if (Math.hypot(point.x, point.y) > shape.R + shape.e || insideBy(shape, point) < 1 * MM) return false; let seen = false; for (const a of angles) if (!isInRotor(shape, a, point) && roomOf(shape, a, point) === 0) { if (a <= open || a >= close) return false; seen = true; } return seen; };
  const inside = []; for (let x = -60; x <= 20; x += 5) for (let y = -10; y <= 60; y += 5) if (fits({ x: x * MM, y: y * MM })) inside.push({ x: x * MM, y: y * MM });
  if (inside.length === 0) return null;
  const middle = { x: inside.reduce((s, p) => s + p.x, 0) / inside.length, y: inside.reduce((s, p) => s + p.y, 0) / inside.length };
  return range(0, 350, 35).map((a) => { let [low, high] = [0, 80 * MM]; const along = (d) => ({ x: middle.x + d * Math.sin((a * Math.PI) / 180), y: middle.y + d * Math.cos((a * Math.PI) / 180) }); const search = (angles) => { for (let i = 0; i < 12; i += 1) { const d = (low + high) / 2; if (fits(along(d), angles)) low = d; else high = d; } }; search(coarse); if (!fits(along(low), fine)) { [low, high] = [0, low]; search(fine); } return along(low); });
}
