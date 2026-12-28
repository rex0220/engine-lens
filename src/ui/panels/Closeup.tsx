import { useId } from 'react';
import type { ValveGap } from '../../explain';
import { clearanceText, type Text } from '../../text';
import { millimeters } from '../../text/format';
import { type Body, type Pose, VALVE } from '../model/cutaway';
import { FONT, widthOf } from './chart';

/** 拡大する倍率（9.5） */
const ZOOM = 3;
/** 枠の、右の端、いちばん広い幅、高さの範囲、天井からの隔たり、天井の厚み（mm）。右の端は、いつもシリンダーの左の壁の外 */
const FRAME = { right: -56, widest: 92, highest: 62, lowest: 44, drop: 6, roof: 6 } as const;
/** 枠と図の左の端との間に、残すすき間（mm） */
const EDGE = 4;
/** すき間が `narrow` より狭ければ、幅の広い帯で描く。広ければ、まん中の線にする（mm） */
const BAND = { narrow: 3, wide: 62, line: 3 } as const;
/** 太字の幅の、ふつうの字に対する割合の見積もり */
const BOLD = 1.06;
/** 行の高さの、文字の大きさに対する割合 */
const LINE = 1.25;

const COLORS = { intake: 'var(--color-intake)', exhaust: 'var(--color-exhaust)' } as const;

interface CloseupProps {
  readonly body: Body;
  readonly pose: Pose;
  readonly gap: ValveGap;
  /** 図の幅（mm）と、1 mm が何ピクセルか */
  readonly width: number;
  readonly scale: number;
  /** 文字の大きさ（mm） */
  readonly font: number;
  readonly text: Text;
}

/** すき間の狭いほうの弁の、拡大図と数値（UI-19、9.5）。図の左の、吸気管の下に置く。 */
export function Closeup({ body, pose, gap, width, scale, font, text }: CloseupProps) {
  const clip = useId();
  const { valves: t } = text;
  const { valve, isHit } = gap;
  const lift = pose[valve];
  const { right } = FRAME;
  // 図の左の端を越えないように、幅を狭める（2dB-08）
  const wide = Math.min(FRAME.widest, width / 2 + right - EDGE);
  const [left, top] = [right - wide, body.head + FRAME.drop];
  const middle = left + wide / 2;
  const ceiling = top + FRAME.roof;
  /** 弁の下の面と、ピストンの上の面 */
  const [face, crown] = [ceiling + lift * ZOOM, ceiling + (pose.crown - body.head) * ZOOM];
  const bandWidth = gap.clearance * 1000 < BAND.narrow ? BAND.wide : BAND.line;

  // 1 行に入らなければ、名前と値を 2 行に分ける
  const room = (width / 2 + right - 2) * scale;
  const linesOf = (name: string, value: string, isAlert: boolean) => {
    const fits = (widthOf(`${name} ${value}`) * BOLD * font * scale) / FONT <= room;
    return (fits ? [{ name: `${name} `, value }] : [{ name, value: '' }, { name: '', value }]).map((line) => ({ ...line, isAlert }));
  };
  const lines = [...linesOf(t.lifts[valve], millimeters(gap.lift), false), ...linesOf(isHit ? t.collision : t.clearance, clearanceText(gap, text), isHit)];
  /** 文字を書ける下の端。バランサー軸があれば、その上まで。低い図では、枠を低くし、それでも足りなければ、行を詰める */
  const lowest = body.shaftWeight > 0 ? -body.shaftWeight - font * 0.3 : Infinity;
  const height = Math.max(Math.min(FRAME.highest, lowest - top - font * LINE * lines.length), FRAME.lowest);
  const bottom = top + height;
  /** 倍率の札。枠の中で弁を隠すほど大きくなる低い図では、枠の左の外に書く */
  const tag = { width: font * 1.7, height: font * 1.25 };
  const isInside = tag.width < wide / 4;
  const line = Math.min(font * LINE, (lowest - bottom) / lines.length);
  return (
    <g data-part="closeup">
      <clipPath id={clip}>
        <rect x={left} y={top} width={wide} height={height} rx={4} />
      </clipPath>
      <rect x={left} y={top} width={wide} height={height} rx={4} className="fill-canvas" />
      <g clipPath={`url(#${clip})`}>
        <rect x={left} y={top} width={wide} height={FRAME.roof} className="fill-block" />
        <rect data-part="closeup-crown" x={left} y={crown} width={wide} height={height} className="fill-piston" />
        <path data-part="closeup-valve" transform={`translate(${middle} ${face}) scale(${ZOOM})`} d={VALVE} stroke={COLORS[valve]} strokeWidth={0.7} className="fill-valve" />
        {/* 弁の縁に隠れないように、弁より後に描く。当たっていなければ、1 ピクセルより薄くしない。ピストンが枠の外なら、枠の下の端まで */}
        {isHit ? null : <rect data-part="closeup-gap" x={middle - bandWidth / 2} y={face} width={bandWidth} height={Math.max(Math.min(crown, bottom) - face, 1 / scale)} className="fill-here" />}
      </g>
      <rect data-part="closeup-frame" x={left} y={top} width={wide} height={height} rx={4} className={`fill-none ${isHit ? 'stroke-error' : 'stroke-muted'}`} strokeWidth={isHit ? 2.5 : 1.2} />
      {/* どの弁を拡大しているか */}
      <path data-part="closeup-link" d={`M${right} ${top + 14}L${valve === 'intake' ? -32 : 4} ${body.head + lift}`} className="fill-none stroke-muted" strokeWidth={1} strokeDasharray="3 3" />
      {isInside ? <rect x={left + 1} y={bottom - tag.height - 1} width={tag.width} height={tag.height} rx={3} className="fill-panel" /> : null}
      <text data-part="closeup-zoom" x={isInside ? left + 1 + tag.width / 2 : left - tag.width / 2} y={bottom - font * 0.4} fontSize={font} textAnchor="middle" className="fill-ink">
        ×{ZOOM}
      </text>
      <g fontSize={font} textAnchor="end">
        {lines.map(({ name, value, isAlert }, i) => (
          <text key={i} data-part="closeup-text" x={right} y={bottom + line * (i + 1)} className={isAlert ? 'fill-changed' : 'fill-muted'} fontWeight={isAlert ? 700 : 400}>
            {name}
            <tspan className={isAlert ? 'fill-changed' : 'fill-ink'} fontWeight={700}>
              {value}
            </tspan>
          </text>
        ))}
      </g>
    </g>
  );
}
