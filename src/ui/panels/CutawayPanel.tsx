import { memo } from 'react';
import { type Engine, inspect, type Stroke } from '../../engine';
import type { Text } from '../../text';
import { type PlayerHandle, useShown } from '../hooks/use-player';
import { type Size, useSize } from '../hooks/use-size';
import { type Body, bodyOf, type Pose, poseOf, polar, type Vector } from '../model/cutaway';
import type { Shown } from '../model/reel';
import { Panel } from './Panel';

/** 描く範囲の幅の下限（mm）。狭いところでは、縦のほうを余らせる */
const LEAST_WIDTH = 280;
/** シリンダーの壁の厚み */
const WALL = 11;
/** 釣り合いおもりの、広がりの半分（度） */
const SPREAD = 65;
/** 回る向きの矢印の、半径と、両端の角度 */
const ARROW = { radius: 66, from: 100, to: 150 } as const;
const SHAFT: Vector = [-92, 0];

const GAS: Readonly<Record<Stroke, string>> = {
  intake: 'var(--color-intake)',
  compression: 'var(--color-compression)',
  expansion: 'var(--color-expansion)',
  exhaust: 'var(--color-exhaust)',
};

const point = ([x, y]: Vector): string => `${x} ${y}`;
/** 中心から、`angle` の向きへ左右に `spread` ずつ広がる扇形 */
const sector = (angle: number, spread: number, radius: number): string => `M0 0L${point(polar(angle - spread, radius))}A${radius} ${radius} 0 0 1 ${point(polar(angle + spread, radius))}z`;

/** 動かないところ: シリンダーと、上のふた。 */
const Block = memo(function Block({ head, skirt, halfBore }: Body) {
  const outer = halfBore + WALL;
  return (
    <g className="fill-block">
      <path d={`M${-outer} ${head}h${WALL}V${skirt}h${-WALL}zM${halfBore} ${head}h${WALL}V${skirt}h${-WALL}z`} />
      <path d={`M${-outer} ${head}v-34h${2 * outer}v34h${-WALL - 3}v-4h${-2 * (halfBore - 3)}v4z`} />
    </g>
  );
});

/** 弁と、その通り道。開いていれば、通り道に色を付ける。`side` は、左が -1、右が 1 */
function Valve({ side, head, lift, color }: { readonly side: -1 | 1; readonly head: number; readonly lift: number; readonly color: string }) {
  return (
    <>
      <path d={`M${32 * side} ${head - 4}q0 -18 ${34 * side} -18v10q${-12 * side} 0 ${-12 * side} 8z`} fill={lift > 0 ? color : 'var(--color-port)'} opacity={0.85} />
      <path data-part={side < 0 ? 'intake' : 'exhaust'} transform={`translate(${18 * side} ${head + lift})`} d="M-13 0h26l-9 -6h-3v-46h-2v46h-3z" className="fill-valve" />
    </>
  );
}

/** 往復する部品と、回る部品。 */
function Moving({ body, pose: { angle, pin, wrist, crown } }: { readonly body: Body; readonly pose: Pose }) {
  return (
    <>
      <rect data-part="piston" x={-body.halfBore + 0.5} y={crown} width={2 * body.halfBore - 1} height={48} rx={3} className="fill-piston" />
      <path d={`M${-body.halfBore + 1} ${crown + 7}h${2 * body.halfBore - 2}m0 6h${2 - 2 * body.halfBore}`} className="fill-none stroke-line" strokeWidth={2} />
      <g transform={`rotate(${angle})`} className="fill-crank">
        <circle r={20} />
        {body.counterweight > 0 ? <path d={sector(180, SPREAD, body.counterweight)} /> : null}
      </g>
      <path data-part="crank" d={`M0 0L${point(pin)}`} className="stroke-crank" strokeWidth={26} strokeLinecap="round" />
      <path data-part="rod" d={`M${point(pin)}L0 ${wrist}`} className="stroke-rod" strokeWidth={11} strokeLinecap="round" />
      <g className="fill-panel stroke-rod" strokeWidth={3}>
        <circle cy={wrist} r={7} />
        <circle cx={pin[0]} cy={pin[1]} r={9} />
      </g>
      <circle r={6} className="fill-panel" />
    </>
  );
}

/** バランサー軸。クランクと逆の向きに、同じ速さで回る。 */
function Shaft({ weight, angle }: { readonly weight: number; readonly angle: number }) {
  return (
    <g data-part="shaft" transform={`translate(${point(SHAFT)}) rotate(${-angle})`}>
      <circle r={9} className="fill-crank" />
      <path d={sector(180, 90, weight)} className="fill-shaft" />
      <circle r={3.5} className="fill-panel" />
    </g>
  );
}

/** 回っている向き。速さが 0 なら、何も描かない。 */
function TurnArrow({ omega }: { readonly omega: number }) {
  if (omega === 0) return null;
  const [from, to] = omega > 0 ? [ARROW.from, ARROW.to] : [ARROW.to, ARROW.from];
  const tip = polar(to, ARROW.radius);
  return (
    <g className="fill-none stroke-here" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round">
      <path data-part="arrow" d={`M${point(polar(from, ARROW.radius))}A${ARROW.radius} ${ARROW.radius} 0 0 ${omega > 0 ? 1 : 0} ${point(tip)}`} />
      <path transform={`translate(${point(tip)}) rotate(${omega > 0 ? to : to + 180})`} d="M-9 -7L0 0L-9 7" />
    </g>
  );
}

interface CutawayProps {
  readonly engine: Engine;
  readonly shown: Shown;
  /** 置く場所の大きさ。まだ分からなければ null */
  readonly size: Size | null;
  readonly text: Text;
}

/** 断面図（UI-03）。 */
export function Cutaway({ engine, shown: { state, events }, size, text }: CutawayProps) {
  const t = text.cutaway;
  const body = bodyOf(engine);
  const pose = poseOf(engine, state);
  const { stroke, stopped } = inspect(engine, state);
  const { fired, burn } = state.chambers[0];
  const color = burn === null ? GAS[stroke] : 'var(--color-burning)';
  const gas = burn === null ? text.strokes[stroke] : text.burning;
  const { head } = body;

  const height = body.bottom - body.top;
  const { width: across, height: down } = size !== null && size.width > 0 && size.height > 0 ? size : { width: LEAST_WIDTH, height };
  const width = Math.max(LEAST_WIDTH, (height * across) / down);
  /** 図の 1 mm が、画面の何ピクセルか */
  const scale = Math.min(across / width, down / height);
  const font = Math.min(Math.max(11 * scale, 12), 16) / scale;
  const turning = stopped ? t.stopped : state.omega === 0 ? t.still : state.omega < 0 ? t.reversed : null;

  return (
    <svg viewBox={`${-width / 2} ${body.top} ${width} ${height}`} role="img" aria-label={t.describe(gas)} className="block size-full">
      <circle data-part="flywheel" r={body.flywheel} className="fill-flywheel stroke-line" strokeWidth={2} />
      <circle data-part="mark" cx={polar(state.angle + 90, body.flywheel - 8)[0]} cy={polar(state.angle + 90, body.flywheel - 8)[1]} r={3.5} className="fill-muted" />
      <rect data-part="gas" x={-body.halfBore} y={head} width={2 * body.halfBore} height={pose.crown - head} fill={color} opacity={0.78} />
      <Block {...body} />
      <Valve side={-1} head={head} lift={pose.intake} color="var(--color-intake)" />
      <Valve side={1} head={head} lift={pose.exhaust} color="var(--color-exhaust)" />
      <path d={`M-3 ${head - 40}h6v36l-1 5h-4l-1 -5z`} className="fill-ink" />
      <Moving body={body} pose={pose} />
      {body.shaftWeight > 0 ? <Shaft weight={body.shaftWeight} angle={state.angle} /> : null}
      <TurnArrow omega={state.omega} />
      {/* 火花の印。点火した区間の、点火の角度から後にだけ出す */}
      {fired && events.some(({ kind }) => kind === 'spark') ? (
        <path data-part="spark" transform={`translate(0 ${head + 2})`} d="M0 -11L2.6 -3.6L10.5 -3.4L4.2 1.4L6.5 9L0 4.4L-6.5 9L-4.2 1.4L-10.5 -3.4L-2.6 -3.6z" className="fill-spark stroke-burning" strokeWidth={1.5} />
      ) : null}
      <g fontSize={font} className="fill-ink">
        <path d={`M30 ${head + Math.min((pose.crown - head) / 2, 20)}L58 ${head + 24}h6`} className="fill-none stroke-ink" strokeWidth={1} />
        <text data-part="gas-name" x={68} y={head + 24 + font * 0.35} fontWeight={700}>
          {gas}
        </text>
        <g className="fill-muted">
          <text x={-70} y={head - 13} textAnchor="end">
            {t.intake}
          </text>
          <text x={70} y={head - 13}>
            {t.exhaust}
          </text>
          {body.shaftWeight > 0 ? (
            <text x={SHAFT[0] + 20} y={SHAFT[1] - 36} textAnchor="end">
              {t.shaft}
            </text>
          ) : null}
        </g>
        {turning === null ? null : (
          <text data-part="turning" x={62} y={ARROW.radius + font / 2} fontWeight={700} className="fill-changed">
            {turning}
          </text>
        )}
      </g>
    </svg>
  );
}

/** 大きい図の欄。いまは断面図だけを出す（波形と PV 線図は、5.15 の 3 で作る）。 */
export function CutawayPanel({ player, watch, text }: Pick<PlayerHandle, 'player' | 'watch'> & { readonly text: Text }) {
  const shown = useShown({ player, watch });
  const [size, measure] = useSize();
  return (
    <Panel title={text.figures.cutaway} area="figure">
      <div className="flex h-full flex-col">
        <div ref={measure} className="relative min-h-0 flex-1">
          <div className="absolute inset-0">
            <Cutaway engine={player.engine} shown={shown} size={size} text={text} />
          </div>
        </div>
        <p className="text-xs text-muted">{text.cutaway.note}</p>
      </div>
    </Panel>
  );
}
