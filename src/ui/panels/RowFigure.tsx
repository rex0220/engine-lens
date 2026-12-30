import type { Engine } from '../../engine';
import type { LayoutId } from '../../share/layout';
import type { Text } from '../../text';
import { degrees } from '../../text/format';
import type { Size } from '../hooks/use-size';
import { type Body, bodyOf, type Pose } from '../model/cutaway';
import type { Shown } from '../model/reel';
import { type Bar, barsOf, type Chart, type Member, membersOf, type RowPlan, rowPlan, strokesPlan } from '../model/row';
import { FONT, scale as scaleOf, ticksIn, widthOf } from './chart';
import { GAS } from './Cutaway';
import { Flame } from './marks';

/** 部品の、断面図での大きさ（mm）。壁のほかは、断面図と同じ割合で縮める（11.5） */
const PART = { piston: 44, rod: 12, web: 22, shaft: 10, wall: 5 } as const;
/** 点火の印の、真ん中から端まで（ピクセル） */
const MARK = 6;

interface CylinderProps {
  readonly member: Member;
  readonly pose: Pose;
  /** 番号 */
  readonly title: string;
  readonly body: Body;
  readonly center: number;
  readonly plan: RowPlan;
  readonly text: Text;
}

/** 横から見た気筒 1 つ。 */
function Cylinder({ member: { stroke, burning }, pose: { pin: [, pin], wrist, crown }, title, body: { halfBore, thin, head, skirt }, center, plan: { scale, pitch, top, lines, axis }, text }: CylinderProps) {
  const color = burning ? 'var(--color-burning)' : GAS[stroke];
  const name = widthOf(text.strokes[stroke]) < pitch - 4 ? text.strokes[stroke] : text.row.shortStrokes[stroke];
  const wall = Math.max(PART.wall * scale, 1.5);
  return (
    <>
      <text x={center} y={top + FONT + 1} textAnchor="middle" fontWeight={700} className="fill-ink">
        {title}
      </text>
      {/* 燃えていることは、行程の名前と別に、印でも示す（2aB-06） */}
      {burning ? <Flame x={center + 10} y={top + FONT - 3} /> : null}
      {lines === 1 ? null : (
        <text data-part="stroke" x={center} y={top + 2 * FONT + 4} textAnchor="middle" className="fill-ink">
          {name}
        </text>
      )}
      <g transform={`translate(${center} ${axis}) scale(${scale})`}>
        <rect data-part="gas" x={-halfBore} y={head} width={2 * halfBore} height={crown - head} fill={color} opacity={0.78} />
        <path d={`M${-halfBore} ${skirt}V${head}H${halfBore}V${skirt}`} className="fill-none stroke-block" strokeWidth={wall / scale} />
        <rect data-part="piston" x={-halfBore + 3} y={crown} width={2 * halfBore - 6} height={PART.piston * thin} rx={3 * thin} className="fill-piston" />
        <path data-part="web" d={`M0 0V${pin}`} className="stroke-crank" strokeWidth={PART.web * thin} strokeLinecap="round" />
        <path data-part="rod" d={`M0 ${pin}V${wrist}`} className="stroke-rod" strokeWidth={PART.rod * thin} strokeLinecap="round" />
      </g>
    </>
  );
}

/** 一覧の 1 行: 行程の帯と、点火の印。時期の図でも使う。 */
export function PhaseRow({ bars, spark, title, isChosen, y, chart: { left, right, rowHeight }, x, text }: { readonly bars: readonly Bar[]; readonly spark: number | null; readonly title: string; readonly isChosen: boolean; readonly y: number; readonly chart: Chart; readonly x: (angle: number) => number; readonly text: Text }) {
  const middle = y + rowHeight / 2;
  return (
    <>
      <text x={left - 8} y={middle + FONT * 0.35} textAnchor="end" fontWeight={isChosen ? 700 : 400} className="fill-ink">
        {title}
      </text>
      {bars.map(({ stroke, from, to }) => {
        const [start, width] = [x(from), x(to) - x(from) - 1];
        // 点火の印のある帯では、印の手前の真ん中に書く
        const room = spark !== null && from < spark && spark <= to ? x(spark) - MARK - start : width;
        // 幅が足りなければ短い名前にする。それも入らない切れはしには書かないが、印の下になるだけなら、左に寄せて書く
        const fits = (most: number) => [text.strokes[stroke], text.row.shortStrokes[stroke]].find((each) => widthOf(each) < most - 4);
        const name = fits(room) ?? fits(width);
        const middleOf = (written: string): number => start + Math.max(room / 2, widthOf(written) / 2 + 1);
        return (
          <g key={from}>
            <rect data-part="bar" data-stroke={stroke} x={start} y={y + 0.5} width={Math.max(width, 0)} height={rowHeight - 1} fill={GAS[stroke]} opacity={0.36} />
            {name === undefined ? null : (
              <text x={middleOf(name)} y={middle + FONT * 0.35} textAnchor="middle" className="fill-ink">
                {name}
              </text>
            )}
          </g>
        );
      })}
      {spark === null ? null : <path data-part="spark-angle" transform={`translate(${x(spark)} ${middle})`} d="M-5 -4H5L0 5z" className="fill-burning stroke-panel" strokeWidth={1} style={{ paintOrder: 'stroke' }} />}
      {isChosen ? <rect x={left - 20} y={y} width={right - left + 20} height={rowHeight} rx={2} className="fill-none stroke-here" strokeWidth={1.5} /> : null}
    </>
  );
}

interface PhasesProps extends Pick<RowFigureProps, 'engine' | 'cylinder' | 'onChoose' | 'text'> {
  readonly members: readonly Member[];
  /** クランクの角度 */
  readonly angle: number;
  readonly chart: Chart;
  /** 図の幅（ピクセル）。行のどこを押しても選べるようにする */
  readonly width: number;
}
/** 1 サイクルの一覧: 気筒ごとの行と、いまの角度の縦線と、目盛り。 */
function Phases({ engine: { chambers, period }, members, angle: now, cylinder: chosen, onChoose, chart, width, text }: PhasesProps) {
  const { row: t, cylinder: { short } } = text;
  const x = scaleOf(0, period, chart.left, chart.right);
  const floor = chart.top + members.length * chart.rowHeight;
  const ticks = ticksIn(period, (chart.right - chart.left) / 4);
  return (
    <>
      {members.map(({ spark }, i) => (
        <g key={i} data-row={i + 1} onClick={() => onChoose(i)} className="cursor-pointer">
          <rect x={0} y={chart.top + i * chart.rowHeight} width={width} height={chart.rowHeight} className="fill-transparent" />
          <PhaseRow bars={barsOf(chambers[i] ?? chambers[0], period)} spark={spark} title={short(i + 1)} isChosen={i === chosen} y={chart.top + i * chart.rowHeight} chart={chart} x={x} text={text} />
        </g>
      ))}
      <path data-part="now" d={`M${x(now)} ${chart.top - 3}V${floor + 3}`} className="stroke-here" strokeWidth={2} pointerEvents="none" />
      {ticks.map((angle) => (
        <text key={angle} x={angle === period ? chart.right + 6 : x(angle)} y={floor + FONT + 2} textAnchor={angle === period ? 'end' : 'middle'}>
          {degrees(angle)}
        </text>
      ))}
      {chart.hasTitle ? (
        <text x={(chart.left + chart.right) / 2} y={floor + 2 * FONT + 4} textAnchor="middle">
          {t.axis}
        </text>
      ) : null}
    </>
  );
}
/** 図の中身の、読み上げの一覧 */
const Items = ({ members, text }: { readonly members: readonly Member[]; readonly text: Text }) => (
  <ul className="sr-only">
    {members.map(({ stroke, burning, angle, spark }, i) => (
      <li key={i}>{text.row.item(i + 1, text.strokes[stroke], burning, degrees(angle), spark === null ? null : degrees(spark))}</li>
    ))}
  </ul>
);

interface RowFigureProps {
  readonly engine: Engine;
  readonly layout: LayoutId;
  readonly shown: Shown;
  /** 選んだ気筒（0 から数える） */
  readonly cylinder: number;
  readonly onChoose: (cylinder: number) => void;
  readonly size: Size;
  /** 小さい図か。一覧と行程の名前を省く */
  readonly isSmall: boolean;
  readonly text: Text;
}

/**
 * 全部の気筒の図（UI-12）。上は横から見た気筒、下は 1 サイクルの一覧。押すと、その気筒を選ぶ。
 * キーボードでは、同じことを、上の「気筒」のボタンで行う。
 */
export function RowFigure({ engine, layout, shown: { state }, cylinder: chosen, onChoose, size, isSmall, text }: RowFigureProps) {
  const { figures: { names, named }, settings: { layouts }, cylinder: { short } } = text;
  const body = bodyOf(engine);
  const plan = rowPlan(engine, body, size, isSmall);
  const { centers, pitch, top, axis, bottom, chart, scale } = plan;
  const members = membersOf(engine, state);
  return (
    <>
      <svg viewBox={`0 0 ${size.width} ${size.height}`} role="img" aria-label={named(names.row, layouts[layout])} fontSize={FONT} className="block size-full fill-muted">
        <path d={`M${(centers[0] ?? 0) - pitch / 2} ${axis}H${(centers.at(-1) ?? 0) + pitch / 2}`} className="stroke-crank" strokeWidth={PART.shaft * body.thin * scale} opacity={0.6} />
        {members.map((member, i) => (
          <g key={i} data-cylinder={i + 1} onClick={() => onChoose(i)} className="cursor-pointer">
            <rect x={(centers[i] ?? 0) - pitch / 2 + 1} y={top} width={pitch - 2} height={bottom - top} rx={4} className={i === chosen ? 'fill-here/12 stroke-here' : 'fill-transparent'} strokeWidth={1.5} />
            {member.pose === null ? null : <Cylinder member={member} pose={member.pose} title={short(i + 1)} body={body} center={centers[i] ?? 0} plan={plan} text={text} />}
          </g>
        ))}
        {chart === null ? null : <Phases engine={engine} members={members} angle={state.angle} cylinder={chosen} onChoose={onChoose} chart={chart} width={size.width} text={text} />}
      </svg>
      <Items members={members} text={text} />
    </>
  );
}

/** ロータリーの、行程の一覧だけの図（UI-20、10.5）。3 つの部屋のようすは、断面図に出ている。 */
export function StrokesFigure({ engine, layout, shown: { state }, cylinder, onChoose, size, isSmall, text }: RowFigureProps) {
  const { figures: { names, named }, settings: { layouts } } = text;
  const members = membersOf(engine, state);
  return (
    <>
      <svg viewBox={`0 0 ${size.width} ${size.height}`} role="img" aria-label={named(names.row, layouts[layout])} fontSize={FONT} className="block size-full fill-muted">
        <Phases engine={engine} members={members} angle={state.angle} cylinder={cylinder} onChoose={onChoose} chart={strokesPlan(members.length, size, isSmall)} width={size.width} text={text} />
      </svg>
      <Items members={members} text={text} />
    </>
  );
}
