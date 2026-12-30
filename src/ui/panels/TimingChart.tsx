import { type Engine, isDiesel } from '../../engine';
import type { BuildText, Text } from '../../text';
import { degrees } from '../../text/format';
import { timingOf } from '../model/timing';
import { FONT, scale, ticksIn, widthOf } from './chart';
import { GAS } from './Cutaway';
import { PhaseRow } from './RowFigure';

/** 1 行の高さ、帯の上下のすき間、目盛りの高さ（ピクセル） */
const [ROW, GAP, FOOTER] = [17, 3, 20];
/** 図の高さ（ピクセル） */
export const TIMING_HEIGHT = 3 * ROW + FOOTER;

interface TimingChartProps {
  readonly engine: Engine;
  /** 図の幅（ピクセル） */
  readonly width: number;
  readonly text: Text;
  readonly names: BuildText['timingChart'];
}

/** 時期の図（BLD-02、11.5）。1 番の気筒か A 室の、行程と、吸気と排気の開いている間と、点火か噴射。帯と印を押したときの部品は、断面図と同じ決め方（pick.ts）。 */
export function TimingChart({ engine, width, text, names }: TimingChartProps) {
  const { period, chambers: [{ intake, exhaust }] } = engine;
  const { strokes, spark, ...open } = timingOf(engine);
  const chart = { left: Math.max(...[names.strokes, names.intake, names.exhaust].map(widthOf)) + 10, right: width - 10, top: 0, rowHeight: ROW, hasTitle: false };
  const x = scale(0, period, chart.left, chart.right);
  const between = ({ open: from, close: to }: { readonly open: number; readonly close: number }): string => names.between(degrees(from), degrees(to));
  const fired = spark === null ? null : (isDiesel(engine) ? names.injection : names.spark)(degrees(spark));
  return (
    <svg viewBox={`0 0 ${width} ${TIMING_HEIGHT}`} width={width} height={TIMING_HEIGHT} role="img" aria-label={names.describe(between(intake), between(exhaust), fired)} fontSize={FONT} className="block fill-muted">
      <PhaseRow bars={strokes} spark={spark} title={names.strokes} isChosen={false} y={0} chart={chart} x={x} text={text} />
      {(['intake', 'exhaust'] as const).map((valve, i) => (
        <g key={valve} data-pick={valve}>
          <text x={chart.left - 8} y={(i + 1.5) * ROW + FONT * 0.35} textAnchor="end" className="fill-ink">
            {names[valve]}
          </text>
          {/* ごく短い間でも、見えて押せる太さにする */}
          {open[valve].map(({ from, to }) => (
            <rect key={from} data-part={`open-${valve}`} x={x(from)} y={(i + 1) * ROW + GAP} width={Math.max(x(to) - x(from), 1)} height={ROW - 2 * GAP} rx={2} fill={GAS[valve]} />
          ))}
        </g>
      ))}
      {ticksIn(period, (chart.right - chart.left) / 4).map((angle) => (
        <text key={angle} x={angle === period ? chart.right + 6 : x(angle)} y={3 * ROW + FONT + 2} textAnchor={angle === period ? 'end' : 'middle'}>
          {degrees(angle)}
        </text>
      ))}
    </svg>
  );
}
