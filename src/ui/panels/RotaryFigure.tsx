import { memo, useId } from 'react';
import { inspect, shake } from '../../engine';
import { happenedIn } from '../../explain';
import { force } from '../../text/format';
import { polar, type Vector } from '../model/cutaway';
import { type RotaryBody, rotaryBodyOf, type RotaryPlan, rotaryPlan, type RotaryPose, rotaryPoseOf, type RoomView } from '../model/rotary';
import { FONT, widthOf } from './chart';
import { BOLD, type CutawayProps, GAS, ShakeArrow } from './Cutaway';
import { Flame, Spark } from './marks';

/** 歯車の、歯の高さの半分（mm）と、歯の数。比の 3:2 は本物と同じで、数は模式 */
const TEETH = { depth: 0.9, rotor: 36, fixed: 24 } as const;
/** 回る向きの矢印の、ローターの中心からの半径（mm）と、A 室の真ん中から見た両端の角度 */
const ARROW = { radius: 40, from: 42, to: 78 } as const;
/** 台を揺らす力の矢印の、いちばん長いときの長さ（mm）。左右の名前に届かないところまで */
const LONGEST = 54;
/** A・B・C の、いちばん小さい大きさ（ピクセル） */
const LEAST = 11;
/** 図の四すみに書く文字と、部屋の名前の間（ピクセル） */
const CORNER = 5;

/** A・B・C の見せ方。歯車に重なる形でだけ、縁取りを付ける（11.5） */
const LETTERED = { className: 'cursor-pointer fill-canvas' } as const;
const OUTLINED = { className: 'cursor-pointer fill-canvas stroke-piston', strokeWidth: 3, style: { paintOrder: 'stroke' } } as const;

const point = ([x, y]: Vector): string => `${x.toFixed(2)} ${y.toFixed(2)}`;
function gear(radius: number, teeth: number): string {
  const edges = Array.from({ length: teeth * 4 }, (_, i) => polar(((i + 0.5) * 90) / teeth, radius + (i % 4 < 2 ? TEETH.depth : -TEETH.depth)));
  return `M${edges.map(point).join('L')}z`;
}

/** 動かないところの、部屋より下に描くもの: ハウジングと、排気口。 */
const Housing = memo(function Housing({ housing, shell, exhaust }: RotaryBody) {
  return (
    <>
      <path data-part="housing" d={shell} className="fill-block" />
      <path data-pick="exhaust" d={exhaust} className="fill-port" />
      <path data-pick="rotor" d={housing} className="fill-panel" />
    </>
  );
});

/** ローターと、その中の歯車と、偏心した軸。 */
function Moving({ body: { eccentricity }, pose: { center, turn, rotor }, isBackward }: { readonly body: RotaryBody; readonly pose: RotaryPose; readonly isBackward: boolean | null }) {
  const [from, to] = isBackward === true ? [ARROW.to, ARROW.from] : [ARROW.from, ARROW.to];
  const tip = polar(to, ARROW.radius);
  return (
    <>
      <path data-part="rotor" d={rotor} className="fill-piston" />
      <g data-part="eccentric" transform={`translate(${point(center)}) rotate(${turn.toFixed(3)})`}>
        <path d={gear(3 * eccentricity, TEETH.rotor)} className="fill-flywheel" />
        <circle r={2.35 * eccentricity} className="fill-crank" />
        {/* 速さが 0 なら、描かない */}
        {isBackward === null ? null : (
          <g className="fill-none stroke-canvas" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
            <path data-part="arrow" d={`M${point(polar(from, ARROW.radius))}A${ARROW.radius} ${ARROW.radius} 0 0 ${isBackward ? 0 : 1} ${point(tip)}`} />
            <path transform={`translate(${point(tip)}) rotate(${isBackward ? to + 180 : to})`} d="M-5.5 -4.5L0 0L-5.5 4.5" />
          </g>
        )}
      </g>
      <path data-pick="crank" d={gear(2 * eccentricity, TEETH.fixed)} className="fill-none stroke-valve" strokeWidth={1.2} />
      <path data-part="arm" d={`M0 0L${point(center)}`} className="stroke-rod" strokeWidth={4} strokeLinecap="round" />
      <circle data-pick="crank" r={4} className="fill-panel stroke-rod" strokeWidth={2} />
      <circle data-pick="crank" cx={center[0]} cy={center[1]} r={2.2} className="fill-rod" />
    </>
  );
}

interface NameProps {
  readonly room: RoomView;
  readonly letter: string;
  readonly stroke: string;
  readonly isChosen: boolean;
  readonly body: RotaryBody;
  readonly plan: RotaryPlan;
  /** 上と下の、四すみの文字に空ける高さ（ピクセル） */
  readonly corners: { readonly top: number; readonly bottom: number };
}
/** ハウジングの外の、引き出し線と、部屋と行程の名前（ピクセル）。燃えている間も行程の名前は残し、炎の印を添える（3aB-03）。 */
function RoomName({ room: { toward, wall, burning }, letter, stroke, isChosen, body: { halfWidth }, plan: { scale, x, y, font }, corners }: NameProps) {
  const side = toward < 180 ? 1 : -1;
  const edge = x + side * (halfWidth * scale + 3);
  const height = Math.min(Math.max(y + wall[1] * scale, corners.top + font / 2), 2 * y - corners.bottom - font / 2);
  const name = `${letter} ${stroke}`;
  const start = edge + side * 3;
  const width = (widthOf(name) * BOLD * font) / FONT;
  return (
    <>
      <path d={`M${point([x + wall[0] * scale * 0.985, y + wall[1] * scale * 0.985])}L${point([edge, height])}`} className="stroke-ink" strokeWidth={1} pointerEvents="none" />
      <text data-part="room-name" x={start} y={height + font * 0.35} textAnchor={side > 0 ? 'start' : 'end'} fontSize={font} fontWeight={700} className={isChosen ? 'fill-here' : 'fill-ink'}>
        {name}
      </text>
      {/* 左で燃えることがあれば、名前の下に置く（10.5） */}
      {burning ? <Flame x={side > 0 ? start + width + 7 : start - 7} y={side > 0 ? height : height + font * 1.1} part="burning" /> : null}
    </>
  );
}

/** 口の名前と、そこから口へ引く線（ピクセル）。上か下の左のすみで、ハウジングにいちばん近い所に置く。 */
function PortName({ name, port, to: [toX, toY], height, body: { halfWidth }, plan: { scale, x, y } }: { readonly name: string; readonly port: 'intake' | 'exhaust'; readonly to: Vector; readonly height: number; readonly body: RotaryBody; readonly plan: RotaryPlan }) {
  const start = Math.max(x - halfWidth * scale - 6 - widthOf(name), 3);
  return (
    <>
      <path data-pick={port} d={`M${point([start + widthOf(name) + 3, height - FONT * 0.35])}L${point([x + toX * scale, y + toY * scale])}`} className="stroke-muted" strokeWidth={1} pointerEvents="none" />
      <text data-part="port-name" data-pick={port} x={start} y={height}>
        {name}
      </text>
    </>
  );
}

interface RotaryFigureProps extends Omit<CutawayProps, 'returned'> {
  readonly onChoose: (room: number) => void;
}

/** ロータリーの断面図（UI-20、10.5）。3 つの部屋を同時に描く。部屋か、その名前を押すと選ぶ。キーボードでは、上の「部屋」のボタンで行う。 */
export function RotaryFigure({ engine, shown, cylinder: chosen, onChoose, size, isSmall, strongest, text }: RotaryFigureProps) {
  const id = useId();
  const { rotary: t, cutaway, cylinder: names } = text;
  const { state } = shown;
  const [body, pose] = [rotaryBodyOf(engine), rotaryPoseOf(engine, state)];
  const { rooms, center } = pose;
  const written = (strokes: typeof text.strokes): number => Math.max(...rooms.flatMap((_, i) => Object.values(strokes).map((stroke) => widthOf(`${names.short(i + 1)} ${stroke}`)))) * BOLD;
  const plan = rotaryPlan(body, size, isSmall, { long: written(text.strokes), short: written(t.shortStrokes) });
  const { scale, x, y } = plan;
  const strokes = plan.isShort ? t.shortStrokes : text.strokes;
  const { vertical, horizontal } = shake(engine, state);
  const shaking = Math.hypot(vertical, horizontal);
  const turning = inspect(engine, state).stopped ? cutaway.stopped : state.omega === 0 ? cutaway.still : state.omega < 0 ? cutaway.reversed : null;
  const label = t.describe(rooms.map(({ stroke, burning }, i) => t.room(names.name(i + 1), text.strokes[stroke], burning)));
  /** ローターの上の A・B・C の大きさ（mm）。小さく描くときも、読める大きさにする */
  const letters = Math.max(isSmall ? 13 : 9.5, LEAST / scale);
  /** 四すみの文字の行の高さと、そのために空ける高さ */
  const line = FONT * 1.2;
  const cornerOf = (lines: number): number => lines * line + CORNER;

  return (
    <svg viewBox={`0 0 ${size.width} ${size.height}`} role="img" aria-label={label} fontSize={FONT} className="block size-full">
      <g transform={`translate(${x} ${y}) scale(${scale})`}>
        <Housing {...body} />
        {rooms.map(({ outline, stroke, burning }, i) => (
          <path key={i} data-room={i + 1} d={outline} onClick={() => onChoose(i)} fill={burning ? 'var(--color-burning)' : GAS[stroke]} opacity={i === chosen ? 0.9 : 0.55} className="cursor-pointer" />
        ))}
        <g pointerEvents="none">
          {pose.isExhausting ? <path data-part="exhausting" d={body.exhaust} fill={GAS.exhaust} opacity={0.75} /> : null}
          {body.intake === null ? null : <path data-part="intake-port" d={body.intake} className="fill-canvas stroke-intake" strokeWidth={1.6} />}
          <Moving body={body} pose={pose} isBackward={state.omega === 0 ? null : state.omega < 0} />
          {/* ローターに隠れた吸気口の縁。ローターの形で切り抜いて、見えている縁に重ねない（3aB-06・3aR-06） */}
          {body.intake === null ? null : (
            <>
              <clipPath id={id}>
                <path d={pose.rotor} />
              </clipPath>
              <path data-part="hidden-port" clipPath={`url(#${id})`} d={body.intake} className="fill-none stroke-hidden" strokeWidth={1.2} strokeDasharray="2.4 2.4" />
            </>
          )}
          <path data-part="chosen" d={rooms[chosen]?.outline} className="fill-none stroke-here" strokeWidth={2 / scale} strokeLinejoin="round" />
          <path data-part="plug" d={`M${body.plug + 12} -3h-8l-4 1.5v3l4 1.5h8z`} className="fill-ink" />
          {/* どの部屋の火花も出す。点火した区間の、点火の角度から後 */}
          {rooms.some((_, i) => happenedIn(shown, i).spark) ? <Spark x={body.plug - 1} y={0} scale={0.8} /> : null}
          {strongest === null || shaking === 0 ? null : <ShakeArrow angle={(Math.atan2(horizontal, vertical) * 180) / Math.PI} share={shaking / Math.max(strongest, shaking)} longest={LONGEST} />}
        </g>
        {rooms.map(({ toward }, i) => {
          const [dx, dy] = polar(toward, body.letter);
          return (
            <text key={i} data-part="letter" x={center[0] + dx} y={center[1] + dy} dy="0.35em" textAnchor="middle" fontSize={letters} fontWeight={700} onClick={() => onChoose(i)} {...(body.isCrowded ? OUTLINED : LETTERED)}>
              {names.short(i + 1)}
            </text>
          );
        })}
      </g>
      {isSmall ? null : (
        <>
          {rooms.map((room, i) => {
            const isRight = room.toward < 180;
            const corners = { top: cornerOf(isRight && turning === null ? 0 : 1), bottom: cornerOf(isRight ? (strongest === null ? 0 : 2) : 1) };
            return (
              <g key={i} data-name={i + 1} onClick={() => onChoose(i)} className="cursor-pointer">
                <RoomName room={room} letter={names.short(i + 1)} stroke={strokes[room.stroke]} isChosen={i === chosen} body={body} plan={plan} corners={corners} />
              </g>
            );
          })}
          <g className="fill-muted">
            {body.pointed.intake === null ? null : <PortName name={t.intake} port="intake" to={body.pointed.intake} height={FONT} body={body} plan={plan} />}
            <PortName name={t.exhaust} port="exhaust" to={body.pointed.exhaust} height={size.height - 4} body={body} plan={plan} />
            {strongest === null ? null : (
              <>
                <text x={size.width - 3} y={size.height - 4 - line} textAnchor="end">
                  {cutaway.shake}
                </text>
                <text data-part="shake-size" x={size.width - 3} y={size.height - 4} textAnchor="end" fontWeight={700} className="fill-ink">
                  {force(shaking)}
                </text>
              </>
            )}
            {turning === null ? null : (
              <text data-part="turning" x={size.width - 3} y={FONT} textAnchor="end" fontWeight={700} className="fill-changed">
                {turning}
              </text>
            )}
          </g>
        </>
      )}
    </svg>
  );
}
