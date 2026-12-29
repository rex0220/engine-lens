import { useMemo } from 'react';
import { AMBIENT, type Engine, type State } from '../../engine';
import { cylinderCycle } from '../../explain';
import type { Text } from '../../text';
import { tick, UNITS } from '../../text/format';
import type { Size } from '../hooks/use-size';
import { lineOf, partOf, strandsOf, ticksOf } from '../model/plot';
import { type Sample, sampleOf, type Span } from '../model/recent';
import type { Shown } from '../model/reel';
import { type Area, Chart, FONT, gutterFor, Here, isPlain, Levels, rowsIn, scale } from './chart';
import { GAS } from './Cutaway';

/** 縦の目盛りの幅の下限（MPa） */
const LEAST_SPAN = 0.01;

/** 目盛りと、値を画面の場所に直す決まり。`lone` は、まだ区間が無いときの、1 点だけの状態 */
function planOf(engine: Engine, span: Span, lone: State | null, cylinder: number, { width, height }: Size, plain: boolean) {
  const [volume, pressure] = [UNITS.volume.convert, UNITS.pressure.convert];
  const samples = lone === null ? [...span.far, ...span.near].flatMap((section) => section.samples) : [sampleOf(engine, lone.cycle, lone, 0, cylinder)];
  const highest = Math.max(AMBIENT.pressure, ...samples.map((sample) => sample.pressure));
  const [top, bottom] = [plain ? 7 : FONT + 10, height - (plain ? 17 : 31)];
  const rows = ticksOf(0, pressure(highest), rowsIn(bottom - top), LEAST_SPAN);
  const area: Area = { left: gutterFor(rows), right: width - 14, top, bottom };
  // いちばん大きい容積は、下死点（1 行程の終わり）のもの。どの気筒も同じ
  const columns = ticksOf(0, volume(engine.chambers[0].shapeAt(engine.period / 4).volume), Math.min(Math.max(Math.floor((area.right - area.left) / 60), 3), 8), 1);
  const [x, y] = [scale(0, columns.high, area.left, area.right), scale(0, rows.high, bottom, top)];
  const draw = (samples: readonly Sample[]): string => lineOf(samples, (sample) => x(volume(sample.volume)), (sample) => y(pressure(sample.pressure)));
  return {
    area,
    columns,
    rows,
    x,
    y,
    draw,
    past: strandsOf(span.near.slice(0, -1), ({ stroke }) => stroke).map(({ key, samples }) => ({ stroke: key, line: draw(samples) })),
    far: strandsOf(span.far, () => null).map(({ samples }) => draw(samples)),
  };
}

/** 図の名前。2 気筒以上なら、選んだ気筒の番号を添える */
const pvName = ({ chambers }: Engine, cylinder: number, { figures: { names, named }, cylinder: t }: Text): string => (chambers.length > 1 ? named(names.pv, t.name(cylinder + 1)) : names.pv);

interface PvChartProps {
  readonly engine: Engine;
  readonly shown: Shown;
  readonly span: Span;
  /** 選んだ気筒（0 から数える）。`span` も、この気筒のもの */
  readonly cylinder: number;
  readonly size: Size;
  /** 小さい図か。単位を省く */
  readonly isSmall: boolean;
  readonly text: Text;
}

/** PV 線図（UI-05）。横が容積、縦が圧力。 */
export function PvChart({ engine, shown: { state, elapsed }, span, cylinder, size, isSmall, text }: PvChartProps) {
  const last = span.near.at(-1);
  const now = sampleOf(engine, last?.cycle ?? cylinderCycle(engine, state, cylinder), state, elapsed ?? 0, cylinder);
  const lone = last === undefined ? state : null;
  const plain = isPlain(size, isSmall);
  // いま見せている区間のほかは、区間が替わるまで変わらない
  const { area, columns, rows, x, y, draw, past, far } = useMemo(() => planOf(engine, span, lone, cylinder, size, plain), [engine, span, lone, cylinder, size, plain]);
  const lines = last === undefined ? past : [...past, { stroke: last.stroke, line: draw(partOf(last, elapsed, now).samples) }];
  const ambient = y(UNITS.pressure.convert(AMBIENT.pressure));
  return (
    <Chart size={size} label={pvName(engine, cylinder, text)}>
      <Levels ticks={rows} y={y} area={area} />
      {columns.values.map((value) => (
        <text key={value} x={x(value)} y={area.bottom + FONT + 2} textAnchor="middle">
          {tick(value, columns.step)}
        </text>
      ))}
      {plain ? null : (
        <>
          <text x={2} y={FONT}>
            {UNITS.pressure.unit}
          </text>
          <text x={area.right + 6} y={area.bottom + 2 * FONT + 4} textAnchor="end">
            {UNITS.volume.unit}
          </text>
        </>
      )}
      <path data-part="ambient" d={`M${area.left} ${ambient}H${area.right}`} className="stroke-muted" strokeWidth={1.5} strokeDasharray="6 4" />
      <g data-part="far" className="fill-none stroke-muted" strokeWidth={1.5} opacity={0.5}>
        {far.map((line, i) => (
          <path key={i} d={line} />
        ))}
      </g>
      <g data-part="near" className="fill-none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        {lines.map(({ stroke, line }, i) => (
          <path key={i} d={line} stroke={GAS[stroke]} />
        ))}
      </g>
      <Here x={x(UNITS.volume.convert(now.volume))} y={y(UNITS.pressure.convert(now.pressure))} />
    </Chart>
  );
}
