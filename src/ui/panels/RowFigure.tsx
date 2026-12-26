import { CYCLE, type Engine } from '../../engine';
import type { LayoutId } from '../../share/layout';
import type { Text } from '../../text';
import { degrees } from '../../text/format';
import type { Size } from '../hooks/use-size';
import { bodyOf } from '../model/cutaway';
import type { Shown } from '../model/reel';
import { type Bar, barsOf, type Chart, type Member, membersOf, type RowPlan, rowPlan } from '../model/row';
import { FONT, scale as scaleOf, widthOf } from './chart';
import { GAS } from './Cutaway';

/** 部品の、断面図での大きさ（mm） */
const PART = { piston: 44, rod: 12, web: 22, shaft: 10, wall: 5 } as const;
/** 点火の印の、真ん中から端まで（ピクセル） */
const MARK = 6;
const FLAME = 'M0.5 -7C3.5 -4 5 -1.5 5 1.5A5 5 0 0 1 -5 1.5C-5 -0.5 -4 -2 -3 -3C-2.6 -2 -2 -1.4 -1.2 -1.2C-1.6 -3.4 -1 -5.4 0.5 -7z';

interface CylinderProps {
  readonly member: Member;
  readonly number: number;
  readonly halfBore: number;
  readonly head: number;
  readonly skirt: number;
  readonly center: number;
  readonly plan: RowPlan;
  readonly text: Text;
}

/** 横から見た気筒 1 つ。 */
function Cylinder({ member: { stroke, burning, pose: { pin: [, pin], wrist, crown } }, number, halfBore, head, skirt, center, plan: { scale, pitch, top, lines, axis }, text }: CylinderProps) {
  const color = burning ? 'var(--color-burning)' : GAS[stroke];
  const name = widthOf(text.strokes[stroke]) < pitch - 4 ? text.strokes[stroke] : text.row.shortStrokes[stroke];
  const wall = Math.max(PART.wall * scale, 1.5);
  return (
    <>
      <text x={center} y={top + FONT + 1} textAnchor="middle" fontWeight={700} className="fill-ink">
        {number}
      </text>
      {/* 燃えていることは、行程の名前と別に、印でも示す（2aB-06） */}
      {burning ? <path data-part="flame" transform={`translate(${center + 10} ${top + FONT - 3})`} d={FLAME} className="fill-burning" /> : null}
      {lines === 1 ? null : (
        <text data-part="stroke" x={center} y={top + 2 * FONT + 4} textAnchor="middle" className="fill-ink">
          {name}
        </text>
      )}
      <g transform={`translate(${center} ${axis}) scale(${scale})`}>
        <rect data-part="gas" x={-halfBore} y={head} width={2 * halfBore} height={crown - head} fill={color} opacity={0.78} />
        <path d={`M${-halfBore} ${skirt}V${head}H${halfBore}V${skirt}`} className="fill-none stroke-block" strokeWidth={wall / scale} />
        <rect data-part="piston" x={-halfBore + 3} y={crown} width={2 * halfBore - 6} height={PART.piston} rx={3} className="fill-piston" />
        <path data-part="web" d={`M0 0V${pin}`} className="stroke-crank" strokeWidth={PART.web} strokeLinecap="round" />
        <path data-part="rod" d={`M0 ${pin}V${wrist}`} className="stroke-rod" strokeWidth={PART.rod} strokeLinecap="round" />
      </g>
    </>
  );
}

/** 一覧の 1 行: 行程の帯と、点火の印。 */
function PhaseRow({ bars, spark, number, isChosen, y, chart: { left, rowHeight }, x, text }: { readonly bars: readonly Bar[]; readonly spark: number | null; readonly number: number; readonly isChosen: boolean; readonly y: number; readonly chart: Chart; readonly x: (angle: number) => number; readonly text: Text }) {
  const middle = y + rowHeight / 2;
  return (
    <>
      <text x={left - 8} y={middle + FONT * 0.35} textAnchor="end" fontWeight={isChosen ? 700 : 400} className="fill-ink">
        {number}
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
      {isChosen ? <rect x={left - 20} y={y} width={x(CYCLE) - left + 20} height={rowHeight} rx={2} className="fill-none stroke-here" strokeWidth={1.5} /> : null}
    </>
  );
}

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
 * 全部の気筒の図（UI-12）。上は横から見た気筒、下は 720° の一覧。押すと、その気筒を選ぶ。
 * キーボードでは、同じことを、上の「気筒」のボタンで行う。
 */
export function RowFigure({ engine, layout, shown: { state }, cylinder: chosen, onChoose, size, isSmall, text }: RowFigureProps) {
  const { figures: { names, named }, row: t, settings: { layouts } } = text;
  const body = bodyOf(engine);
  const plan = rowPlan(engine, body, size, isSmall);
  const { centers, pitch, top, axis, bottom, chart, scale } = plan;
  const members = membersOf(engine, state);
  const x = scaleOf(0, CYCLE, chart?.left ?? 0, chart?.right ?? 0);
  const floor = chart === null ? 0 : chart.top + members.length * chart.rowHeight;
  return (
    <>
      <svg viewBox={`0 0 ${size.width} ${size.height}`} role="img" aria-label={named(names.row, layouts[layout])} fontSize={FONT} className="block size-full fill-muted">
        <path d={`M${(centers[0] ?? 0) - pitch / 2} ${axis}H${(centers.at(-1) ?? 0) + pitch / 2}`} className="stroke-crank" strokeWidth={PART.shaft * scale} opacity={0.6} />
        {members.map((member, i) => (
          <g key={i} data-cylinder={i + 1} onClick={() => onChoose(i)} className="cursor-pointer">
            <rect x={(centers[i] ?? 0) - pitch / 2 + 1} y={top} width={pitch - 2} height={bottom - top} rx={4} className={i === chosen ? 'fill-here/12 stroke-here' : 'fill-transparent'} strokeWidth={1.5} />
            <Cylinder member={member} number={i + 1} {...body} center={centers[i] ?? 0} plan={plan} text={text} />
          </g>
        ))}
        {chart === null ? null : (
          <>
            {members.map(({ spark }, i) => (
              <g key={i} data-row={i + 1} onClick={() => onChoose(i)} className="cursor-pointer">
                <rect x={0} y={chart.top + i * chart.rowHeight} width={size.width} height={chart.rowHeight} className="fill-transparent" />
                <PhaseRow bars={barsOf(engine.chambers[i] ?? engine.chambers[0])} spark={spark} number={i + 1} isChosen={i === chosen} y={chart.top + i * chart.rowHeight} chart={chart} x={x} text={text} />
              </g>
            ))}
            <path data-part="now" d={`M${x(state.angle)} ${chart.top - 3}V${floor + 3}`} className="stroke-here" strokeWidth={2} pointerEvents="none" />
            {[0, 180, 360, 540, 720].map((angle) => (
              <text key={angle} x={angle === CYCLE ? chart.right + 6 : x(angle)} y={floor + FONT + 2} textAnchor={angle === CYCLE ? 'end' : 'middle'}>
                {degrees(angle)}
              </text>
            ))}
            {chart.hasTitle ? (
              <text x={(chart.left + chart.right) / 2} y={floor + 2 * FONT + 4} textAnchor="middle">
                {t.axis}
              </text>
            ) : null}
          </>
        )}
      </svg>
      <ul className="sr-only">
        {members.map(({ stroke, burning, pose, spark }, i) => (
          <li key={i}>{t.item(i + 1, text.strokes[stroke], burning, degrees(pose.angle), spark === null ? null : degrees(spark))}</li>
        ))}
      </ul>
    </>
  );
}
