import { useId } from 'react';
import type { Engine } from '../../engine';
import { isNarrow, type ValveGap } from '../../explain';
import { clearanceText, type Text } from '../../text';
import { millimeters } from '../../text/format';
import { type Body, type Pose, VALVE } from '../model/cutaway';
import { type CutawayPlan, FRAME, LINE } from '../model/cutaway-plan';
import { FONT, widthOf } from './chart';

/** 拡大する倍率（9.5） */
const ZOOM = 3;
/** 枠と図の左の端との間に、残すすき間（mm） */
const EDGE = 4;
/** すき間が狭ければ（3 mm 未満）、幅の広い帯で描く。広ければ、まん中の線にする（mm） */
const BAND = { wide: 62, line: 3 } as const;
/** 太字の幅の、ふつうの字に対する割合の見積もり */
const BOLD = 1.06;
/** 弁の下の面から、枠の下の端まで、いつも空けておく長さ（mm） */
const BELOW = 10;
/** 数値の右の端を、枠の右の端から右へ寄せてよい長さ（mm）。シリンダーの壁の手前まで */
const SHIFT = 8;

const COLORS = { intake: 'var(--color-intake)', exhaust: 'var(--color-exhaust)' } as const;

/** 名前と値を 1 行に書いたときの幅（ピクセル。文字の大きさが 12 のとき） */
const widthIn = (name: string, value: string): number => widthOf(`${name} ${value}`) * BOLD;
/** 数値の 2 つの行の、1 サイクルのうちで、いちばん長くなるときの幅。拡大図を出さないエンジンでは null */
export function longestLines({ valveTrain, definition }: Engine, text: Text): readonly number[] | null {
  if (!('cylinders' in definition) || definition.fuel !== 'gasoline') return null;
  const { belt, cylinders: [cylinder] } = definition;
  if (valveTrain === null || belt === undefined || cylinder === undefined) return null;
  const { valves: t } = text;
  const lift = millimeters(belt.lift / 1000);
  // すき間は、下死点で弁が閉じているときが、いちばん広い。弁とピストンが当たりうるときは、当たる直前の「0.01 mm 未満」も書く
  const widest = millimeters((cylinder.stroke * cylinder.compressionRatio) / (cylinder.compressionRatio - 1) / 1000);
  const clearances = [widest, ...(valveTrain.contacts.length > 0 ? [clearanceText({ clearance: 0, isHit: false }, text)] : [])];
  return [Math.max(...[t.lifts.intake, t.lifts.exhaust].map((name) => widthIn(name, lift))), Math.max(...clearances.map((clearance) => widthIn(t.clearance, clearance)), widthIn(t.collision, millimeters(0)))];
}

interface CloseupProps {
  readonly body: Body;
  readonly pose: Pose;
  readonly gap: ValveGap;
  readonly plan: CutawayPlan;
  readonly text: Text;
}

/** すき間の狭いほうの弁の、拡大図と数値（UI-19、9.5）。図の左の、吸気管の下に置く。 */
export function Closeup({ body, pose, gap, plan: { width, scale, font, shaft, closeupRoom: room }, text }: CloseupProps) {
  const clip = useId();
  const { valves: t } = text;
  const { valve, isHit } = gap;
  const lift = pose[valve];
  const { right } = FRAME;
  // 図の左の端を越えないように、幅を狭める（2dB-08）
  const wide = Math.min(FRAME.widest, width / 2 + right - EDGE);
  const [left, top] = [right - wide, body.head + FRAME.drop];
  const middle = left + wide / 2;
  const bandWidth = isNarrow(gap.clearance) ? BAND.wide : BAND.line;

  // 1 行に入らなければ、名前と値を 2 行に分ける
  const linesOf = (name: string, value: string, isAlert: boolean) => {
    const fits = (widthIn(name, value) * font * scale) / FONT <= room;
    return (fits ? [{ name: `${name} `, value }] : [{ name, value: '' }, { name: '', value }]).map((line) => ({ ...line, isAlert }));
  };
  const lines = [...linesOf(t.lifts[valve], millimeters(gap.lift), false), ...linesOf(isHit ? t.collision : t.clearance, clearanceText(gap, text), isHit)];
  /** 分けた行でも図の左の端を越えるときは、右へ寄せる。公開した実験と同じ形なら、寄せない（SHR-05） */
  const over = Math.max(...lines.map(({ name, value, isAlert }) => ((widthOf(name) * (isAlert ? BOLD : 1) + widthOf(value) * BOLD) * font) / FONT)) - (width / 2 + right);
  const edge = right + (body.isUsual ? 0 : Math.min(Math.max(over, 0), SHIFT));
  /** 文字を書ける下の端。バランサー軸があれば、その上まで。低い図では、枠を低くし、それでも足りなければ、行を詰める */
  const lowest = body.shaftWeight > 0 ? shaft - body.shaftWeight - font * 0.3 : Infinity;
  const height = Math.max(Math.min(FRAME.highest, lowest - top - font * LINE * lines.length), FRAME.lowest);
  const bottom = top + height;
  /** 燃焼室の天井。弁が大きく開いて、枠の下の端に近づくときは、中身を上へずらす。天井は枠の外になる（11.5） */
  const ceiling = top + FRAME.roof - Math.max(top + FRAME.roof + lift * ZOOM + BELOW - bottom, 0);
  /** 弁の下の面と、ピストンの上の面 */
  const [face, crown] = [ceiling + lift * ZOOM, ceiling + (pose.crown - body.head) * ZOOM];
  /** 倍率の札。枠の中で弁を隠すほど大きくなる低い図では、枠の左の外に書く。外にも入らなければ、中に書く。公開した実験と同じ形なら、外のまま（SHR-05） */
  const tag = { width: font * 1.7, height: font * 1.25 };
  const isInside = tag.width < wide / 4 || (!body.isUsual && left - tag.width < -width / 2);
  const line = Math.min(font * LINE, (lowest - bottom) / lines.length);
  return (
    <g data-part="closeup">
      <clipPath id={clip}>
        <rect x={left} y={top} width={wide} height={height} rx={4} />
      </clipPath>
      <rect x={left} y={top} width={wide} height={height} rx={4} className="fill-canvas" />
      <g clipPath={`url(#${clip})`}>
        <rect x={left} y={ceiling - FRAME.roof} width={wide} height={FRAME.roof} className="fill-block" />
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
          <text key={i} data-part="closeup-text" x={edge} y={bottom + line * (i + 1)} className={isAlert ? 'fill-changed' : 'fill-muted'} fontWeight={isAlert ? 700 : 400}>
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
