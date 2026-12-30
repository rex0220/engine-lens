import { crankAngle, type Engine, isIgnitionOn, sparkAngle, strokeAt } from '../../../src/engine';
import { FONT, scale as scaleOf, ticksIn, widthOf } from '../../../src/ui/panels/chart';
import { GAS } from '../../../src/ui/panels/Cutaway';
import { barsOf } from '../../../src/ui/model/row';
import type { Text } from '../../../src/text';

/** 時期の図の案（BLD-02、11.5）。1 番の気筒の行程と、弁の開いている間と、点火。時期を変えると、すぐ動く */
export function Timing({ engine, text, language, width, onPick }: { readonly engine: Engine; readonly text: Text; readonly language: 'ja' | 'en'; readonly width: number; readonly onPick: (part: string) => void }) {
  const { period, chambers, definition } = engine;
  const [{ intake, exhaust, delay }] = chambers;
  const [left, right, row] = [language === 'ja' ? 46 : 58, width - 10, 17];
  const x = scaleOf(0, period, left, right);
  const pieces = (open: number, close: number): readonly (readonly [number, number])[] => {
    const fold = (angle: number): number => ((angle % period) + period) % period;
    const [from, to] = [fold(open), fold(close)];
    return from < to ? [[from, to]] : [[from, period], [0, to]];
  };
  const spark = crankAngle(sparkAngle(definition.start as never, period), delay, period);
  const isOn = isIgnitionOn(definition.start as never);
  const rows = (language === 'ja' ? ['行程', '吸気', '排気'] : ['Strokes', 'Intake', 'Exhaust']).map((name, i) => [name, i] as const);
  /** 点火の印の手前に入る名前。長いものが入らなければ、短い名前にする（3bB-17） */
  const nameOf = (stroke: ReturnType<typeof strokeAt>, from: number, to: number) => {
    const end = isOn && from < spark && spark <= to ? x(spark) - 6 : x(to) - 1; const room = end - x(from);
    const name = [text.strokes[stroke], text.row.shortStrokes[stroke]].find((each) => widthOf(each) < room - 4);
    return name === undefined ? null : <text x={x(from) + room / 2} y={row / 2 + FONT * 0.35} textAnchor="middle" className="fill-ink">{name}</text>;
  };
  return (
    <svg viewBox={`0 0 ${width} ${row * 3 + 20}`} width={width} height={row * 3 + 20} fontSize={FONT} className="block fill-muted">
      {rows.map(([name, i]) => <text key={i} x={left - 6} y={i * row + row / 2 + FONT * 0.35} textAnchor="end">{name}</text>)}
      {barsOf(chambers[0], period).map(({ from, to }) => {
        const stroke = strokeAt(from, period);
        return <g key={from}><rect x={x(from)} y={1} width={x(to) - x(from) - 1} height={row - 2} fill={GAS[stroke]} opacity={0.36} />{nameOf(stroke, from, to)}</g>;
      })}
      {([['intake', intake, 1], ['exhaust', exhaust, 2]] as const).map(([key, valve, i]) => pieces(valve.open, valve.close).map(([from, to]) => <rect key={`${key}${from}`} onClick={() => onPick(key)} x={x(from)} y={i * row + 3} width={Math.max(x(to) - x(from), 1)} height={row - 6} rx={2} fill={GAS[key]} className="cursor-pointer" />))}
      {/* 点火（噴射）を切ったら、印も消す（3bB-15） */}
      {!isOn ? null : <path transform={`translate(${x(spark)} ${row / 2})`} d="M-5 -4H5L0 5z" className="fill-burning stroke-panel" strokeWidth={1} onClick={() => onPick('start')} />}
      {ticksIn(period, (right - left) / 4).map((angle) => <text key={angle} x={angle === period ? right + 6 : x(angle)} y={3 * row + FONT + 2} textAnchor={angle === period ? 'end' : 'middle'}>{angle}°</text>)}
    </svg>
  );
}
