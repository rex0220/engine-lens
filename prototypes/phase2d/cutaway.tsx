// 弁とピストンのすき間の見せ方の案（設計書 9.5）。本物の断面図に、拡大図を重ねる。使い捨て。
// 開き方: npx vite の後、/prototypes/phase2d/cutaway.html?w=620&h=480&slip=5&angle=704.98&hit=1
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import '../../src/ui/theme.css';
import { type Engine, initialState, parseEngine, type State } from '../../src/engine';
import belt from '../../src/samples/idle-1.json';
import { ja } from '../../src/text/ja';
import { Cutaway } from '../../src/ui/panels/Cutaway';
import { bodyOf, poseOf } from '../../src/ui/model/cutaway';

const query = new URLSearchParams(location.search);
const number = (key: string, usual: number): number => Number(query.get(key) ?? usual);
const [width, height, slip, angle, ratio, zoom] = [number('w', 620), number('h', 480), number('slip', 5), number('angle', 704.98), number('ratio', 10), number('zoom', 3)];
const isHit = query.get('hit') === '1';

const parsed = parseEngine({ ...belt, cylinders: [{ ...belt.cylinders[0], compressionRatio: ratio }], crankshaft: { ...belt.crankshaft, inertia: 0.2 } });
if (!parsed.ok) throw new Error('値が違う');
const by = slip * 15;
const [chamber] = parsed.engine.chambers;
const engine = { ...parsed.engine, chambers: [{ ...chamber, intake: { ...chamber.intake, open: chamber.intake.open + by, close: chamber.intake.close + by }, exhaust: { ...chamber.exhaust, open: chamber.exhaust.open + by, close: chamber.exhaust.close + by } }] } as unknown as Engine;
const state: State = { ...initialState(parsed.engine), angle, omega: 155 };

/** 拡大図。狭いほうの弁と、ピストンの上の面。図の左の、吸気管の下に置く */
function Inset() {
  const body = bodyOf(engine);
  const pose = poseOf(engine, state);
  const tall = body.bottom - body.top;
  const wide = Math.max(280, (tall * width) / height);
  const scale = Math.min(width / wide, height / tall);
  const font = Math.max(Math.min(11 * scale, 16), 12) / scale;
  const [gapIn, gapEx] = [pose.crown - body.head - pose.intake, pose.crown - body.head - pose.exhaust];
  const isIntake = gapIn < gapEx || (gapIn === gapEx && angle < 360);
  const [lift, gap] = isIntake ? [pose.intake, gapIn] : [pose.exhaust, gapEx];
  // 枠: 左の端から、シリンダーの手前まで
  const box = { x: -wide / 2 + 4, y: body.head + 6, w: Math.min(92, wide / 2 - 54), h: 62 };
  const right = Math.max(box.x + box.w, -56);
  box.x = Math.min(right, -56) - box.w;
  const ceiling = box.y + 6;
  const face = ceiling + lift * zoom;
  const crown = Math.min(ceiling + (lift + gap) * zoom, box.y + box.h + 5);
  const middle = box.x + box.w / 2;
  const name = isIntake ? '吸気弁の揚程' : '排気弁の揚程';
  // 1 行に入らなければ、弁の名前を省く。どちらの弁かは、点線と縁の色でも分かる
  const room = (box.x + box.w + wide / 2) * scale;
  const label = (name.length + 4.6) * font * scale * 1.05 <= room ? name : '揚程';
  const color = isIntake ? 'var(--color-intake)' : 'var(--color-exhaust)';
  return (
    <svg viewBox={`${-wide / 2} ${body.top} ${wide} ${tall}`} style={{ position: 'absolute', inset: 0, width, height }}>
      <clipPath id="box"><rect x={box.x} y={box.y} width={box.w} height={box.h} rx={4} /></clipPath>
      <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={4} fill="var(--color-canvas)" />
      <g clipPath="url(#box)">
        <rect x={box.x} y={box.y} width={box.w} height={6} fill="var(--color-block)" />
        <rect x={box.x} y={crown} width={box.w} height={80} fill="var(--color-piston)" />
        {/* すき間 */}
        <rect x={gap < 3 ? middle - 31 : middle - 1.5} y={face} width={gap < 3 ? 62 : 3} height={Math.max(crown - face, 0)} fill={isHit ? 'var(--color-error)' : 'var(--color-here)'} />
        <path transform={`translate(${middle} ${face}) scale(${zoom})`} d="M-13 0h26l-9 -6h-3v-46h-2v46h-3z" fill="var(--color-valve)" stroke={color} strokeWidth={0.7} />
      </g>
      <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={4} fill="none" stroke={isHit ? 'var(--color-error)' : 'var(--color-muted)'} strokeWidth={isHit ? 2.5 : 1.2} />
      {/* どこを拡大したか */}
      <path d={`M${box.x + box.w} ${box.y + 14}L${isIntake ? -32 : 4} ${body.head + lift}`} stroke="var(--color-muted)" strokeWidth={1} strokeDasharray="3 3" fill="none" />
      {isHit ? (
        <g transform={`translate(${isIntake ? -18 : 18} ${body.head + lift})`} fill="none" strokeLinecap="round">
          <path d="M-7 -7L7 7M7 -7L-7 7" stroke="var(--color-ink)" strokeWidth={7} />
          <path d="M-7 -7L7 7M7 -7L-7 7" stroke="var(--color-error)" strokeWidth={4} />
        </g>
      ) : null}
      <g fontSize={font} fill="var(--color-ink)" textAnchor="end">
        <text x={box.x + box.w} y={box.y + box.h + font * 1.2} fill="var(--color-muted)">{label} <tspan fill="var(--color-ink)" fontWeight={700}>{lift.toFixed(2)} mm</tspan></text>
        <text x={box.x + box.w} y={box.y + box.h + font * 2.45} fill={isHit ? 'var(--color-changed)' : 'var(--color-muted)'} fontWeight={isHit ? 700 : 400}>{isHit ? '衝突' : 'すき間'} <tspan fill={isHit ? 'var(--color-changed)' : 'var(--color-ink)'} fontWeight={700}>{Math.max(gap, 0).toFixed(2)} mm</tspan></text>
      </g>
    </svg>
  );
}

const root = createRoot(document.getElementById('root') as HTMLElement);
flushSync(() => root.render(
  <div className="bg-panel" style={{ position: 'relative', width, height }}>
    <Cutaway engine={engine} shown={{ state, events: [], position: 1, elapsed: null }} cylinder={0} size={{ width, height }} isSmall={false} strongest={null} returned={null} text={ja} />
    <Inset />
  </div>,
));
