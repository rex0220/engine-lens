import { useMemo } from 'react';
import { type Controls, CYCLE, type Engine, isIgnitionOn, type State } from '../../engine';
import { cylinderCycle } from '../../explain';
import type { Text } from '../../text';
import { degrees, UNITS } from '../../text/format';
import type { Size } from '../hooks/use-size';
import type { Wave } from '../../share/look';
import { areaOf, lineOf, partOf, strandsOf, ticksOf } from '../model/plot';
import { type Sample, sampleOf, type Span } from '../model/recent';
import type { Shown } from '../model/reel';
import { type Area, Chart, FONT, gutterFor, Here, isPlain, Levels, rowsIn, scale, widthOf } from './chart';
import { GAS, withCylinder } from './Cutaway';

/** 縦の目盛りの幅の下限（画面に出す単位） */
const LEAST_SPAN: Readonly<Record<Wave, number>> = { torque: 1, pressure: 0.01, temperature: 10, speed: 10 };
const STROKE_NAMES = ['intake', 'compression', 'expansion', 'exhaust'] as const;
/** 弁と点火の印の、1 行の高さ */
const LANE = 14;

/** 行程の区切りと名前、角度の目盛り。 */
function Strokes({ area: { left, right, top, bottom }, x, isPlain: plain, text }: { readonly area: Area; readonly x: (angle: number) => number; readonly isPlain: boolean; readonly text: Text }) {
  const width = (right - left) / 4;
  // 名前が 1 行程の幅に入らなければ、短くする
  const names = STROKE_NAMES.every((name) => widthOf(text.strokes[name]) < width) ? text.strokes : text.wave.shortStrokes;
  const marks = [0, 180, 360, 540, 720].filter((angle) => width > 36 || angle % 360 === 0);
  return (
    <>
      {STROKE_NAMES.map((name, i) => (
        <g key={name}>
          <rect x={x(i * 180)} y={top} width={width} height={bottom - top} fill={GAS[name]} opacity={i % 2 === 0 ? 0.1 : 0.05} />
          {plain ? null : (
            <text x={x(i * 180 + 90)} y={bottom + FONT + 2} textAnchor="middle">
              {names[name]}
            </text>
          )}
        </g>
      ))}
      {marks.map((angle) => (
        <text key={angle} x={angle === CYCLE ? right + 6 : x(angle)} y={bottom + (plain ? FONT + 2 : 2 * FONT + 4)} textAnchor={angle === CYCLE ? 'end' : angle === 0 && plain ? 'start' : 'middle'}>
          {degrees(angle)}
        </text>
      ))}
    </>
  );
}

/** 弁の開いている範囲と、点火の角度（5.8）。 */
function Marks({ engine: { definition }, controls, area: { left, top }, x, text }: { readonly engine: Engine; readonly controls: Controls; readonly area: Area; readonly x: (angle: number) => number; readonly text: Text }) {
  const t = text.wave.marks;
  const lane = (row: number): number => top - 9 - LANE * (2.5 - row);
  const at = 360 - controls.advance;
  return (
    <>
      {(['intake', 'exhaust'] as const).map((side, row) => (
        <g key={side}>
          <text x={left - 4} y={lane(row) + FONT * 0.35} textAnchor="end">
            {t[side]}
          </text>
          {/* 0° をまたいで開いているものは、両端に分かれる */}
          {[-CYCLE, 0, CYCLE].map((shift) => {
            const [from, to] = [Math.max(definition[side].open + shift, 0), Math.min(definition[side].close + shift, CYCLE)];
            return from < to ? <path key={shift} data-part={`${side}-open`} d={`M${x(from)} ${lane(row)}H${x(to)}`} stroke={GAS[side]} strokeWidth={5} /> : null;
          })}
        </g>
      ))}
      <text x={left - 4} y={lane(2) + FONT * 0.35} textAnchor="end">
        {t.spark}
      </text>
      {isIgnitionOn(controls) ? <path data-part="spark-angle" transform={`translate(${x(at)} ${lane(2)})`} d="M-5 -4H5L0 5z" className="fill-burning" /> : null}
    </>
  );
}

/** 目盛りと、値を画面の場所に直す決まり。`still` は、記録で止まっているときの状態。動いている間は null */
function planOf(engine: Engine, span: Span, wave: Wave, still: State | null, cylinder: number, { width, height }: Size, plain: boolean, text: Text) {
  const { convert } = UNITS[wave];
  const samples = [...span.far, ...span.near].flatMap((section) => section.samples);
  // 操作だけで、トルクが変わっていることがある（1D-01）。まだ区間が無いときは、この 1 点だけになる
  if (still !== null) samples.push(sampleOf(engine, still.cycle, still, 0, cylinder));
  const values = samples.map((sample) => convert(sample[wave]));
  if (wave === 'torque') values.push(0);
  // 正味トルクは全体のものなので、選んだ気筒のぶんを重ねる（UI-13）
  const isLayered = wave === 'torque' && engine.chambers.length > 1;
  if (isLayered) values.push(...samples.map(({ cylinderTorque }) => cylinderTorque));
  const [top, bottom] = [plain ? 7 : 3 * LANE + 14, height - (plain ? 17 : 31)];
  const ticks = ticksOf(Math.min(...values), Math.max(...values), rowsIn(bottom - top), LEAST_SPAN[wave]);
  // 左の欄には、目盛りの数のほかに、上の帯の名前（弁と火花）も入る
  const names = plain ? 0 : Math.max(...Object.values(text.wave.marks).map(widthOf)) + 7;
  const area: Area = { left: Math.max(gutterFor(ticks), names), right: width - 8, top, bottom };
  const [x, y] = [scale(0, CYCLE, area.left, area.right), scale(ticks.low, ticks.high, bottom, top)];
  const draw = (samples: readonly Sample[]) => {
    const across = ({ angle }: Sample): number => x(angle);
    const fill = (limit: (value: number) => number): string => (wave === 'torque' ? areaOf(samples, across, (sample) => y(limit(sample.torque)), y(0)) : '');
    const own = isLayered ? lineOf(samples, across, (sample) => y(sample.cylinderTorque)) : null;
    return { own, line: lineOf(samples, across, (sample) => y(convert(sample[wave]))), above: fill((value) => Math.max(value, 0)), below: fill((value) => Math.min(value, 0)) };
  };
  const strands = (sections: Span['near']) => strandsOf(sections, ({ cycle }) => cycle).map(({ samples }) => draw(samples));
  return { area, ticks, x, y, draw, past: strands(span.near.slice(0, -1)), far: strands(span.far) };
}

/** 縦軸の名前。圧力と温度は、選んだ気筒のものなので、番号を添える */
const waveName = (engine: Engine, cylinder: number, wave: Wave, text: Text): string => {
  const name = text.wave.quantities[wave];
  return wave === 'pressure' || wave === 'temperature' ? withCylinder(engine, cylinder, name, text) : name;
};

interface WaveChartProps {
  readonly engine: Engine;
  readonly shown: Shown;
  readonly span: Span;
  /** 選んだ気筒（0 から数える）。`span` も、この気筒のもの */
  readonly cylinder: number;
  readonly wave: Wave;
  readonly size: Size;
  /** 小さい図か。文字を目盛りだけにする */
  readonly isSmall: boolean;
  readonly text: Text;
}

/** 波形（UI-05・UI-13）。横軸は、選んだ気筒の角度で、いつも 0〜720°。 */
export function WaveChart({ engine, shown: { state, elapsed }, span, cylinder, wave, size, isSmall, text }: WaveChartProps) {
  const last = span.near.at(-1);
  const now = sampleOf(engine, last?.cycle ?? cylinderCycle(engine, state, cylinder), state, elapsed ?? 0, cylinder);
  const still = elapsed === null ? state : null;
  const plain = isPlain(size, isSmall);
  // いま見せている区間のほかは、区間が替わるか、操作するまで変わらない
  const { area, ticks, x, y, draw, past, far } = useMemo(() => planOf(engine, span, wave, still, cylinder, size, plain, text), [engine, span, wave, still, cylinder, size, plain, text]);
  const lines = last === undefined ? past : [...past, draw(partOf(last, elapsed, now).samples)];
  const here = { x: x(now.angle), y: y(UNITS[wave].convert(now[wave])) };
  return (
    <Chart size={size} label={text.figures.named(text.figures.names.wave, waveName(engine, cylinder, wave, text))}>
      <Strokes area={area} x={x} isPlain={plain} text={text} />
      <Levels ticks={ticks} y={y} area={area} />
      {plain ? null : <Marks engine={engine} controls={state.controls} area={area} x={x} text={text} />}
      <g data-part="fill" opacity={0.3}>
        {lines.map(({ above, below }, i) => (
          <g key={i}>
            <path d={above} className="fill-ok" />
            <path d={below} className="fill-error" />
          </g>
        ))}
      </g>
      <g data-part="far" className="fill-none stroke-muted" strokeWidth={1.5} opacity={0.5}>
        {far.map(({ line }, i) => (
          <path key={i} d={line} />
        ))}
      </g>
      <g data-part="near" className="fill-none stroke-ink" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        {lines.map(({ line }, i) => (
          <path key={i} d={line} />
        ))}
      </g>
      {lines.some(({ own }) => own !== null) ? (
        <g data-part="own" className="fill-none stroke-own" strokeWidth={1.25} strokeLinejoin="round">
          {lines.map(({ own }, i) => (own === null ? null : <path key={i} d={own} />))}
        </g>
      ) : null}
      <path d={`M${here.x} ${area.top}V${area.bottom}`} className="stroke-here" strokeWidth={1.5} />
      <Here {...here} />
    </Chart>
  );
}
