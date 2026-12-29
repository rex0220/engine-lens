// 断面図と、1,080° の一覧の見本（設計書 10.5）。使い方: node --import ./hooks.mjs cutaway.mjs 書き出す先.html
// 長さは mm。原点は出力軸の中心で、x は右、y は下が正。形はどれも shape.mjs の計算のとおりで、壁の厚み・歯の数・プラグの形は模式
import { writeFileSync } from 'node:fs';
import { centerAt, flankAt, housingAt, insideBy, isInRotor, middleOf, roomOf, rotaryShape } from './shape.mjs';
import { PORTS, ROTOR } from './model.mjs';

const MM = 1e-3;
const shape = rotaryShape({ e: ROTOR.eccentricity * MM, R: ROTOR.radius * MM, b: ROTOR.width * MM, ratio: ROTOR.compressionRatio });
const [e, R] = [ROTOR.eccentricity, ROTOR.radius];
const WALL = 9;
const COLORS = { intake: '#8be9fd', compression: '#bd93f9', expansion: '#ffb86c', exhaust: '#7fb08a', burning: '#ff7a4d' };
const STROKES = ['intake', 'compression', 'expansion', 'exhaust'];
const WORDS = {
  ja: { intake: '吸気', compression: '圧縮', expansion: '膨張', exhaust: '排気', in: '吸気口', out: '排気口' },
  en: { intake: 'Intake', compression: 'Compression', expansion: 'Expansion', exhaust: 'Exhaust', in: 'Intake port', out: 'Exhaust port' },
};
const at = ({ x, y }) => `${(x / MM).toFixed(2)} ${(-y / MM).toFixed(2)}`;
const list = (points) => points.map(at).join('L');
const range = (from, to, n) => Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
/** 壁の外の線。壁の点から、法線の向きに離す */
const outside = (t, by) => { const [p, q] = [housingAt(shape, t - 0.01), housingAt(shape, t + 0.01)]; const [dx, dy] = [q.x - p.x, q.y - p.y]; const l = Math.hypot(dx, dy); const m = housingAt(shape, t); return { x: m.x - (dy / l) * by * MM, y: m.y + (dx / l) * by * MM }; };
const housing = `M${list(range(0, 360, 180).map((t) => housingAt(shape, t)))}z`;
const shell = `M${list(range(0, 360, 180).map((t) => outside(t, WALL)))}z`;
export const strokeOf = (theta, i) => STROKES[Math.floor((((theta - i * 360) % 1080) + 1080) % 1080 / 270)];

/** 吸気口の形。開いている間だけ A 室に見える所を、中の 1 点から見た向きごとに、二分法で縁を探す */
export function intakeOutline() {
  // 1 サイクルぶんを 6° おきに見る。見えている間は続いているので、開く・閉じる角度ちょうどで見えなければ、その外でも見えない
  const { open, close } = PORTS.intake; const angles = [open, close, ...range(-240, 834, 179)];
  const fits = (point) => { if (Math.hypot(point.x, point.y) > shape.R + shape.e || insideBy(shape, point) < 1 * MM) return false; let seen = false; for (const a of angles) if (!isInRotor(shape, a, point) && roomOf(shape, a, point) === 0) { if (a <= open || a >= close) return false; seen = true; } return seen; };
  const inside = []; for (let x = -60; x <= 20; x += 5) for (let y = -10; y <= 60; y += 5) if (fits({ x: x * MM, y: y * MM })) inside.push({ x: x * MM, y: y * MM });
  const middle = { x: inside.reduce((s, p) => s + p.x, 0) / inside.length, y: inside.reduce((s, p) => s + p.y, 0) / inside.length };
  return range(0, 350, 35).map((a) => { let [low, high] = [0, 80 * MM]; const along = (d) => ({ x: middle.x + d * Math.sin((a * Math.PI) / 180), y: middle.y + d * Math.cos((a * Math.PI) / 180) }); for (let i = 0; i < 12; i += 1) { const d = (low + high) / 2; if (fits(along(d))) low = d; else high = d; } return along(low); });
}
const begun = performance.now(); const port = `M${list(intakeOutline())}z`; console.log(`吸気口の縁 ${(performance.now() - begun).toFixed(0)} ms`);

const gear = (radius, teeth, turn, depth) => { const points = []; for (let i = 0; i < teeth * 4; i += 1) { const a = ((i + 0.5) / (teeth * 4)) * 2 * Math.PI + (turn * Math.PI) / 180; const r = radius + (i % 4 < 2 ? depth : -depth); points.push(`${(r * Math.sin(a)).toFixed(2)} ${(-r * Math.cos(a)).toFixed(2)}`); } return `M${points.join('L')}z`; };

const SHORT = { ja: {}, en: { intake: 'Int.', compression: 'Comp.', expansion: 'Exp.', exhaust: 'Exh.' } };
/** 製品の炎の印（src/ui/panels/marks.tsx）と同じ形。12 px の文字の横に置く */
const FLAME = 'M0.5 -7C3.5 -4 5 -1.5 5 1.5A5 5 0 0 1 -5 1.5C-5 -0.5 -4 -2 -3 -3C-2.6 -2 -2 -1.4 -1.2 -1.2C-1.6 -3.4 -1 -5.4 0.5 -7z';
const widthOf = (text) => [...text].reduce((sum, c) => sum + (c > '⺀' ? 12 : 6.8), 0) * 1.08;
/** 名前の列に要る幅（ピクセル）。引き出し線のぶんを足す */
const sideOf = (names) => Math.max(...names.map(widthOf)) + 14;
/** 炎の印の幅。右の列にだけ空ける。燃えるのは、プラグのある右側にいる間だけなので（10.5） */
const FLAME_WIDTH = 14;
/** ハウジングの、いちばん狭い所の外（mm） */
const half = R - e + WALL + 3;
const fitsLong = ({ width, height, w, tall }) => ((width - FLAME_WIDTH - 2 * sideOf(STROKES.map((key) => `A ${w[key]}`))) / (2 * (half + 2))) * tall >= 0.7 * height;

export function section({ theta, width, height, chosen = 0, lang = 'ja', small = false, burning = null, spark = false, shake = null }) {
  const w = { ...WORDS[lang] }; const tall = 2 * (R + e + WALL) + 6;
  // いつもの名前では、ハウジングの高さが図の 7 割に届かなければ、短い名前にする
  if (!small && !fitsLong({ width, height, w, tall })) Object.assign(w, SHORT[lang]);
  const names = STROKES.map((s) => `A ${w[s]}`);
  const side = small ? 0 : sideOf(names); // 名前に要る幅（ピクセル、12 px のとき）
  // 縦に合わせた倍率で名前が入らなければ、図を縮める
  const extra = small ? 0 : FLAME_WIDTH; const k = Math.min(height / tall, (width - extra - 2 * side) / (2 * (half + 2)), width / (2 * half));
  const [W, H] = [width / k, height / k]; const x0 = -W / 2 + extra / 2 / k; const font = Math.max(12, Math.min(15, (((width - extra) / 2 - half * k - 10) * 12) / (side - 10))) / k;
  const center = centerAt(shape, theta); const turn = theta / 3 - 90; const [cx, cy] = [center.x / MM, -center.y / MM];
  const rotor = `M${[0, 1, 2].map((i) => list(range(-1, 1, 24).map((s) => flankAt(shape, theta, i === 0 ? 0 : i === 1 ? 2 : 1, s)))).join('L')}z`;
  const rooms = [0, 1, 2].map((i) => { const m = middleOf(theta, i * 360); return `M${list(range(m - 60, m + 60, 60).map((t) => housingAt(shape, t)))}L${list(range(1, -1, 40).map((s) => flankAt(shape, theta, i, s)))}z`; });
  const out = [middleOf(PORTS.exhaust.open) + 60, middleOf(PORTS.exhaust.close) - 60];
  const outPort = `M${list([housingAt(shape, out[0]), outside(out[0], WALL + 7), outside(out[1], WALL + 7), housingAt(shape, out[1])])}z`;
  const colorOf = (i) => (burning === i ? COLORS.burning : COLORS[strokeOf(theta, i)]);
  const parts = [`<path d="${shell}" fill="#5b607a"/>`, `<path d="${outPort}" fill="#3c3f52"/>`, `<path d="${housing}" fill="#282a36"/>`];
  rooms.forEach((d, i) => parts.push(`<path data-room="${'ABC'[i]}" d="${d}" fill="${colorOf(i)}" opacity="${i === chosen ? 0.9 : 0.55}"/>`));
  // 排気口は、つながっている部屋の色を付ける
  const linked = [0, 1, 2].filter((i) => { const local = (((theta - i * 360) % 1080) + 1080) % 1080; return local > PORTS.exhaust.open || local < PORTS.exhaust.close - 1080; });
  if (linked.length > 0) parts.push(`<path d="${outPort}" fill="${COLORS.exhaust}" opacity="0.75"/>`);
  parts.push(`<path d="${port}" fill="#21222c" stroke="${COLORS.intake}" stroke-width="1.4" stroke-dasharray="3 2"/>`);
  parts.push(`<path d="${rotor}" fill="#c3c8dc"/>`);
  // 吸気口は横の壁にあるので、ローターの後ろに隠れる。隠れた縁も、細い点線で見せる（3aB-06）
  parts.push(`<path data-part="hidden-port" d="${port}" fill="none" stroke="#1f6f86" stroke-width="1.2" stroke-dasharray="2.4 2.4" opacity="0.75"/>`);
  parts.push(`<path d="${rooms[chosen]}" fill="none" stroke="#f1fa8c" stroke-width="${2 / k}" stroke-linejoin="round"/>`);
  // 歯車。ローターの内歯は半径 3e で 36 枚、動かない歯車は 2e で 24 枚
  parts.push(`<g transform="translate(${cx.toFixed(2)} ${cy.toFixed(2)})"><path d="${gear(3 * e, 36, turn + 90, 0.9)}" fill="#30323f"/><circle r="${(2.35 * e).toFixed(2)}" fill="#7d84a5"/></g>`);
  parts.push(`<path d="${gear(2 * e, 24, 0, 0.9)}" fill="none" stroke="#d0d4e8" stroke-width="1.2"/>`);
  parts.push(`<path d="M0 0L${cx.toFixed(2)} ${cy.toFixed(2)}" stroke="#ffb3e0" stroke-width="4" stroke-linecap="round"/><circle r="4" fill="#282a36" stroke="#ffb3e0" stroke-width="2"/><circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="2.2" fill="#ffb3e0"/>`);
  // 点火プラグ。右のくびれ
  const plug = housingAt(shape, 90).x / MM; parts.push(`<path d="M${plug + 14} -3h-10l-4 1.5v3l4 1.5h10z" fill="#f8f8f2"/>`);
  if (spark) parts.push(`<path transform="translate(${plug - 1} 0) scale(0.8)" d="M0 -11L2.6 -3.6L10.5 -3.4L4.2 1.4L6.5 9L0 4.4L-6.5 9L-4.2 1.4L-10.5 -3.4L-2.6 -3.6z" fill="#f8f8f2" stroke="#ff7a4d" stroke-width="1.5"/>`);
  // 部屋の名前。ローターの、その部屋に向いた面に
  [0, 1, 2].forEach((i) => { const m = (middleOf(theta, i * 360) * Math.PI) / 180; const d = (R / 2 + shape.height / MM + 3 * e) / 2 + 0.5; parts.push(`<text x="${(cx + d * Math.sin(m)).toFixed(2)}" y="${(cy - d * Math.cos(m)).toFixed(2)}" dy="0.35em" text-anchor="middle" font-size="${(small ? 13 : 9.5)}" font-weight="700" fill="#21222c">${'ABC'[i]}</text>`); });
  if (shake !== null) parts.push(`<path transform="rotate(${theta - 90})" d="M-2 0V-40H-7L0 -54L7 -40H2V0z" fill="#ff79c6" stroke="#282a36" stroke-width="1.5"/>`);
  if (!small) {
    const edge = half + 5 / k;
    [0, 1, 2].forEach((i) => {
      const m = ((middleOf(theta, i * 360) % 360) + 360) % 360; const isRight = m < 180; const wall = housingAt(shape, m); const [wallX, wallY] = [wall.x / MM, -wall.y / MM];
      // 左の列の上と下の端は、口の名前に空ける
      const most = H / 2 - font * (isRight ? 0.9 : 2.4); const y = Math.max(-most, Math.min(most, wallY * 1.02)); const x = isRight ? edge : -edge;
      const name = w[strokeOf(theta, i)];
      parts.push(`<path d="M${(wallX * 0.985).toFixed(2)} ${(wallY * 0.985).toFixed(2)}L${x.toFixed(2)} ${y.toFixed(2)}" stroke="#f8f8f2" stroke-width="${1 / k}" fill="none"/>`);
      parts.push(`<text data-name="${'ABC'[i]}" x="${(x + (isRight ? 3 : -3) / k).toFixed(2)}" y="${y.toFixed(2)}" dy="0.35em" text-anchor="${isRight ? 'start' : 'end'}" font-size="${font.toFixed(2)}" font-weight="700" fill="${i === chosen ? '#f1fa8c' : '#f8f8f2'}">${'ABC'[i]} ${name}</text>`);
      // 燃えている間も、行程の名前は残し、炎の印を添える（3aB-03）
      if (burning === i) { const past = (widthOf(`A ${name}`) * font * k) / 12 + 10; parts.push(`<path data-part="flame" transform="translate(${(isRight ? x + past / k : x - 10 / k).toFixed(2)} ${(isRight ? y : y + font * 1.1).toFixed(2)}) scale(${(1 / k).toFixed(3)})" d="${FLAME}" fill="#ff7a4d" stroke="#282a36" stroke-width="1"/>`); }
    });
    const corner = (y, text, color) => `<text x="${(x0 + 4 / k).toFixed(2)}" y="${y.toFixed(2)}" font-size="${(12 / k).toFixed(2)}" fill="${color}">${text}</text>`;
    parts.push(corner(-H / 2 + 13 / k, w.in, COLORS.intake), corner(H / 2 - 5 / k, w.out, COLORS.exhaust));
  }
  return `<svg width="${width}" height="${height}" viewBox="${x0} ${-H / 2} ${W} ${H}" style="background:#282a36">${parts.join('')}</svg>`;
}
/** 1,080° の一覧だけの図 */
export function strokesChart({ theta, width, height, chosen = 0, lang = 'ja' }) {
  const w = WORDS[lang]; const [left, right, top] = [34, width - 14, 12]; const rows = Math.min((height - top - 40) / 3, 46); const x = (a) => left + ((right - left) * a) / 1080;
  const parts = [];
  [0, 1, 2].forEach((i) => { const y = top + i * rows; parts.push(`<text x="${left - 10}" y="${y + rows / 2 + 4}" text-anchor="end" font-size="12" font-weight="${i === chosen ? 700 : 400}" fill="#f8f8f2">${'ABC'[i]}</text>`);
    const edges = [0, ...Array.from({ length: 5 }, (_, n) => ((i * 360) % 270) + n * 270).filter((a) => a > 0 && a < 1080), 1080];
    const spark = (530 + i * 360) % 1080;
    edges.slice(0, -1).forEach((from, n) => { const to = edges[n + 1]; const clear = spark > from && spark < to ? x(spark) - 6 : x(to); // 名前は、点火の印の手前に置く
      const s = strokeOf(from + 1, i); const width1 = x(to) - x(from) - 1; const pixels = (text) => [...text].reduce((sum, c) => sum + (c > '⺀' ? 12 : 6.8), 0); const name = pixels(w[s]) < clear - x(from) - 5 ? w[s] : SHORT[lang][s] ?? w[s]; const wide = pixels(name); parts.push(`<rect x="${x(from)}" y="${y + 1}" width="${width1}" height="${rows - 2}" fill="${COLORS[s]}" opacity="0.36"/>`); if (wide < clear - x(from) - 5) parts.push(`<text x="${(x(from) + clear) / 2}" y="${y + rows / 2 + 4}" text-anchor="middle" font-size="12" fill="#f8f8f2">${name}</text>`); });
    parts.push(`<path transform="translate(${x(spark)} ${y + rows / 2})" d="M-5 -4H5L0 5z" fill="#ff7a4d"/>`);
    if (i === chosen) parts.push(`<rect x="${left - 26}" y="${y}" width="${x(1080) - left + 26}" height="${rows}" rx="2" fill="none" stroke="#f1fa8c" stroke-width="1.5"/>`); });
  const floor = top + 3 * rows; parts.push(`<path d="M${x(theta)} ${top - 4}V${floor + 4}" stroke="#f1fa8c" stroke-width="2"/>`);
  for (const a of [0, 270, 540, 810, 1080]) parts.push(`<text x="${a === 1080 ? right + 8 : x(a)}" y="${floor + 15}" text-anchor="${a === 1080 ? 'end' : 'middle'}" font-size="12" fill="#a4afd6">${a.toLocaleString('en')}°</text>`);
  parts.push(`<text x="${(left + right) / 2}" y="${floor + 31}" text-anchor="middle" font-size="12" fill="#a4afd6">${lang === 'ja' ? '出力軸の角度' : 'Output shaft angle'}</text>`);
  return `<svg width="${width}" height="${height}" style="background:#282a36">${parts.join('')}</svg>`;
}
const big = [0, 45, 105, 180, 270, 345, 400, 460].map((theta) => section({ theta, width: 480, height: 360 }));
const cases = [
  section({ theta: 530, width: 480, height: 360, spark: true }), section({ theta: 535, width: 480, height: 360, burning: 0, spark: true }), section({ theta: 540, width: 480, height: 360, burning: 0 }), section({ theta: 555, width: 480, height: 360, burning: 0, lang: 'en' }),
  section({ theta: 780, width: 480, height: 360, chosen: 1 }), section({ theta: 600, width: 480, height: 360, chosen: 2, shake: 1 }),
  section({ theta: 105, width: 352, height: 250, lang: 'en' }), section({ theta: 535, width: 292, height: 260, lang: 'en', burning: 0 }), section({ theta: 555, width: 292, height: 260, lang: 'en', burning: 0 }), section({ theta: 555, width: 292, height: 260, burning: 0 }), section({ theta: 105, width: 180, height: 120, small: true }), section({ theta: 180, width: 620, height: 230, lang: 'en' }),
  strokesChart({ theta: 105, width: 480, height: 200 }), strokesChart({ theta: 105, width: 480, height: 200, lang: 'en' }), strokesChart({ theta: 600, width: 292, height: 180, chosen: 1, lang: 'en' }),
];
const kept = process.argv[3] === 'cases' ? [cases] : [big, cases];
const page = (svgs) => `<div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:8px">${svgs.join('')}</div>`;
if (process.argv[2] !== undefined) writeFileSync(process.argv[2], `<!doctype html><html lang="ja"><meta charset="utf-8"><title>ロータリーの断面図の案（Phase 3a の試作）</title><body style="margin:8px;background:#21222c;font-family:system-ui,sans-serif">${kept.map(page).join('')}</body></html>`);
