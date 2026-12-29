import { useMemo } from 'react';
import { type Chamber, type Controls, type Engine, isDiesel, isHydrogen, isIgnitionOn, type State } from '../../engine';
import { collisionMarksIn, collisionOf, cylinderCycle, happenedIn, hydrogenMarksIn, type IgnitionMark, marksIn, passedIn, type Wait, waitsIn } from '../../explain';
import type { Text } from '../../text';
import { degrees, UNITS } from '../../text/format';
import type { Size } from '../hooks/use-size';
import type { Wave } from '../../share/look';
import { areaOf, besideOf, lineOf, type MarkAt, partOf, strandsOf, ticksOf } from '../model/plot';
import { type Sample, sampleOf, type Span } from '../model/recent';
import type { Shown } from '../model/reel';
import { type Area, Chart, FONT, gutterFor, Here, isPlain, Levels, rowsIn, scale, widthOf } from './chart';
import { GAS, withCylinder } from './Cutaway';
import { Cross, EdgedFlame, Jet, Jolt } from './marks';

/** 縦の目盛りの幅の下限（画面に出す単位） */
const LEAST_SPAN: Readonly<Record<Wave, number>> = { torque: 1, pressure: 0.01, temperature: 10, speed: 10 };
const STROKE_NAMES = ['intake', 'compression', 'expansion', 'exhaust'] as const;
/** 弁と点火の印の、1 行の高さ */
const LANE = 14;
/** 起きたことの印の行があるか。自然着火か、熱い所での着火か、弁とピストンの衝突を計算する実験だけ（7.5・8.5・9.5） */
const hasNews = ({ ignitionDelay, valveTrain }: Engine): boolean => ignitionDelay !== null || valveTrain !== null;
/** 印の行の数 */
const lanesOf = (engine: Engine): number => (hasNews(engine) ? 4 : 3);
const laneAt = (engine: Engine, top: number, row: number): number => top - 9 - LANE * (lanesOf(engine) - 0.5 - row);

/** 行程の区切りと名前、角度の目盛り。 */
function Strokes({ period, area: { left, right, top, bottom }, x, isPlain: plain, text }: { readonly period: number; readonly area: Area; readonly x: (angle: number) => number; readonly isPlain: boolean; readonly text: Text }) {
  const width = (right - left) / 4;
  const stroke = period / 4;
  // 名前が 1 行程の幅に入らなければ、短くする
  const names = STROKE_NAMES.every((name) => widthOf(text.strokes[name]) < width) ? text.strokes : text.wave.shortStrokes;
  const marks = [0, 1, 2, 3, 4].filter((i) => width > 36 || i % 2 === 0).map((i) => i * stroke);
  return (
    <>
      {STROKE_NAMES.map((name, i) => (
        <g key={name}>
          <rect x={x(i * stroke)} y={top} width={width} height={bottom - top} fill={GAS[name]} opacity={i % 2 === 0 ? 0.1 : 0.05} />
          {plain ? null : (
            <text x={x(i * stroke + stroke / 2)} y={bottom + FONT + 2} textAnchor="middle">
              {names[name]}
            </text>
          )}
        </g>
      ))}
      {marks.map((angle) => (
        <text key={angle} x={angle === period ? right + 6 : x(angle)} y={bottom + (plain ? FONT + 2 : 2 * FONT + 4)} textAnchor={angle === period ? 'end' : angle === 0 && plain ? 'start' : 'middle'}>
          {degrees(angle)}
        </text>
      ))}
    </>
  );
}

/** 弁の開いている範囲と、点火か噴射の角度（5.8・7.5）。ベルトがずれていれば、弁の範囲は、ずらした後のもの（9.5）。 */
function Marks({ engine, chamber, controls, area: { left, top }, x, text }: { readonly engine: Engine; readonly chamber: Chamber; readonly controls: Controls; readonly area: Area; readonly x: (angle: number) => number; readonly text: Text }) {
  const t = text.wave.marks;
  const lane = (row: number): number => laneAt(engine, top, row);
  const { period } = engine;
  const at = period / 2 - controls.advance;
  return (
    <>
      {(['intake', 'exhaust'] as const).map((side, row) => (
        <g key={side}>
          <text x={left - 4} y={lane(row) + FONT * 0.35} textAnchor="end">
            {t[side]}
          </text>
          {/* 0° をまたいで開いているものは、両端に分かれる */}
          {[-period, 0, period].map((shift) => {
            const [from, to] = [Math.max(chamber[side].open + shift, 0), Math.min(chamber[side].close + shift, period)];
            return from < to ? <path key={shift} data-part={`${side}-open`} d={`M${x(from)} ${lane(row)}H${x(to)}`} stroke={GAS[side]} strokeWidth={5} /> : null;
          })}
        </g>
      ))}
      <text x={left - 4} y={lane(2) + FONT * 0.35} textAnchor="end">
        {isDiesel(engine) ? t.injection : t.spark}
      </text>
      {isIgnitionOn(controls) ? <path data-part="spark-angle" transform={`translate(${x(at)} ${lane(2)})`} d="M-5 -4H5L0 5z" className="fill-burning" /> : null}
    </>
  );
}

/** 直近の 1 サイクルと、その前の 1 サイクルの印。古い順 */
interface IgnitionMarks {
  readonly near: readonly IgnitionMark[];
  readonly far: readonly IgnitionMark[];
}

/** 印の名前と、書く場所。軽油とガソリンでは、印がどれも近くにあるので、その並びの右か左 */
function nameOf(marks: readonly MarkAt[], isApart: boolean, left: number, right: number, { wave: t }: Text): (ReturnType<typeof besideOf> & { readonly name: string }) | null {
  const latest = marks.at(-1);
  if (latest === undefined) return null;
  const { kind } = latest;
  const name = t.ignitions[kind];
  if (!isApart) {
    const [first, last] = [Math.min(...marks.map(({ x }) => x)) - 9, Math.max(...marks.map(({ x }) => x)) + 9];
    return last + widthOf(name) <= right ? { name, x: last, isAfter: true } : { name, x: first, isAfter: false };
  }
  // 水素では、離れて並ぶ。ほかの印に重なるなら、短い名前にする
  for (const each of [name, ...(kind === 'intake' || kind === 'injection' ? [t.shortIgnitions[kind]] : [])]) {
    const place = besideOf(marks, widthOf(each), left, right);
    if (place !== null) return { name: each, ...place };
  }
  return null;
}
/** 実際に火が付いた角度と、水素を噴いた角度と、弁がピストンに当たった角度（7.5・8.5・9.5）。名前は、いちばん新しいものだけに添える。前の 1 サイクルのものは薄くする。 */
function Ignitions({ near, far, isApart, y, area: { left, right }, x, text }: IgnitionMarks & { readonly isApart: boolean; readonly y: number; readonly area: Area; readonly x: (angle: number) => number; readonly text: Text }) {
  const all = [...far, ...near];
  const named = nameOf(all.map(({ kind, angle }) => ({ kind, x: x(angle) })), isApart, left, right + 6, text);
  return (
    <>
      {all.map(({ kind, angle }, i) => (
        <g key={i} opacity={i < far.length ? 0.45 : 1}>
          {kind === 'knock' ? (
            <Jolt x={x(angle)} y={y} part="knock-angle" />
          ) : kind === 'collision' ? (
            <Cross x={x(angle)} y={y} scale={0.7} part="collision-angle" />
          ) : kind === 'injection' ? (
            <Jet x={x(angle)} y={y} part="injection-angle" />
          ) : (
            <EdgedFlame x={x(angle)} y={y} scale={0.85} part="ignition-angle" />
          )}
        </g>
      ))}
      {named === null ? null : (
        <text data-part="ignition-name" x={named.x} y={y + FONT * 0.35} textAnchor={named.isAfter ? 'start' : 'end'} className="fill-ink">
          {named.name}
        </text>
      )}
    </>
  );
}

/** 噴いた軽油が、火を待っていた間（7.5）。名前は、いちばん新しいものだけに書く。 */
function Waits({ waits, area: { top, bottom }, x, isPlain: plain, text }: { readonly waits: readonly Wait[]; readonly area: Area; readonly x: (angle: number) => number; readonly isPlain: boolean; readonly text: Text }) {
  const latest = waits.at(-1);
  if (latest === undefined) return null;
  const name = text.wave.waits[latest.result];
  // 圧力の線に重ならないように、広ければ帯の中の右の端に、狭ければ帯の左に書く
  const isWide = x(latest.to) - x(latest.from) > widthOf(name) + 8;
  return (
    <>
      {waits.map(({ from, to }, i) => (
        <rect key={i} data-part="wait" x={x(from)} y={top} width={Math.max(x(to) - x(from), 1)} height={bottom - top} className="fill-waiting" opacity={0.45} />
      ))}
      {plain ? null : (
        <text data-part="wait-name" x={isWide ? x(latest.to) - 4 : x(latest.from) - 4} y={top + FONT} textAnchor="end" className="fill-ink">
          {name}
        </text>
      )}
    </>
  );
}

/** 左の欄に書く、印の名前 */
const namesOf = (engine: Engine, { wave: { marks: t } }: Text): readonly string[] => [t.intake, t.exhaust, isDiesel(engine) ? t.injection : t.spark];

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
  const [top, bottom] = [plain ? 7 : lanesOf(engine) * LANE + 14, height - (plain ? 17 : 31)];
  const ticks = ticksOf(Math.min(...values), Math.max(...values), rowsIn(bottom - top), LEAST_SPAN[wave]);
  // 左の欄には、目盛りの数のほかに、上の帯の名前（弁と火花）も入る
  const names = plain ? 0 : Math.max(...namesOf(engine, text).map(widthOf)) + 7;
  const area: Area = { left: Math.max(gutterFor(ticks), names), right: width - 8, top, bottom };
  const [x, y] = [scale(0, engine.period, area.left, area.right), scale(ticks.low, ticks.high, bottom, top)];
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

/** 図に出ている印と塗りの、いちばん新しいもの。読み上げの名前に足す（2bD-06）。付いた塗りのことは、印があれば、そちらに書いてある。印を描かない小さい図では、塗りの名前を書く（2bS-02） */
function newsOf(marks: IgnitionMarks | null, waits: readonly Wait[], { wave: t }: Text): readonly string[] {
  const latest = marks?.near.at(-1) ?? marks?.far.at(-1);
  const result = waits.at(-1)?.result;
  return [
    ...(latest === undefined ? [] : [t.mark(t.ignitions[latest.kind], degrees(latest.angle), marks?.near.length === 0)]),
    ...(result === undefined || (result === 'lit' && latest !== undefined) ? [] : [t.waits[result]]),
  ];
}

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

/** 波形（UI-05・UI-13・UI-17・UI-18・UI-19）。横軸は、選んだ気筒の角度で、いつも 0 から 1 サイクルの終わりまで。 */
export function WaveChart({ engine, shown, span, cylinder, wave, size, isSmall, text }: WaveChartProps) {
  const { state, elapsed } = shown;
  const last = span.near.at(-1);
  const now = sampleOf(engine, last?.cycle ?? collisionOf(engine, state)?.cycle ?? cylinderCycle(engine, state, cylinder), state, elapsed ?? 0, cylinder);
  const still = elapsed === null ? state : null;
  const plain = isPlain(size, isSmall);
  // いま見せている区間のほかは、区間が替わるか、操作するまで変わらない
  const { area, ticks, x, y, draw, past, far } = useMemo(() => planOf(engine, span, wave, still, cylinder, size, plain, text), [engine, span, wave, still, cylinder, size, plain, text]);
  const part = last === undefined ? null : partOf(last, elapsed, now);
  const lines = part === null ? past : [...past, draw(part.samples)];
  const earlier = span.near.slice(0, -1);
  /** 水素では、吸気中の着火と直噴の印が、離れて並ぶことがある */
  const isApart = isHydrogen(engine);
  const marksOf = (): IgnitionMarks => {
    if (engine.valveTrain !== null) return { far: [], near: collisionMarksIn(engine, state) };
    // 見せている途中の区間からは、もう起きたことだけ
    const { ignition, knock } = happenedIn(shown, cylinder);
    const passed = isApart ? passedIn(engine, shown, cylinder) : [ignition, knock].filter((event) => event !== null);
    const latest = elapsed === null ? (last?.events ?? []) : passed;
    const read = isApart ? hydrogenMarksIn : marksIn;
    const eventsIn = (sections: Span['near']) => sections.flatMap(({ events }) => events);
    return { far: read(eventsIn(span.far), cylinder), near: read([...eventsIn(earlier), ...latest], cylinder) };
  };
  const waits = isDiesel(engine) && wave === 'pressure' && part !== null ? waitsIn([...earlier, part].flatMap(({ samples }) => samples)) : [];
  const marks = plain || !hasNews(engine) ? null : marksOf();
  const label = text.figures.named(text.figures.names.wave, waveName(engine, cylinder, wave, text));
  const here = { x: x(now.angle), y: y(UNITS[wave].convert(now[wave])) };
  return (
    <Chart size={size} label={text.wave.describe(label, newsOf(marks, waits, text))}>
      <Strokes period={engine.period} area={area} x={x} isPlain={plain} text={text} />
      <Levels ticks={ticks} y={y} area={area} />
      <Waits waits={waits} area={area} x={x} isPlain={plain} text={text} />
      {marks === null ? null : <Ignitions {...marks} isApart={isApart} y={laneAt(engine, area.top, 3)} area={area} x={x} text={text} />}
      {plain ? null : <Marks engine={engine} chamber={engine.chambers[cylinder] as Chamber} controls={state.controls} area={area} x={x} text={text} />}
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
