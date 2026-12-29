import { crankAngle, type Engine, sparkAngle, strokeAt } from '../../../src/engine';
import { FONT, scale as scaleOf, ticksIn, widthOf } from '../../../src/ui/panels/chart';
import { GAS } from '../../../src/ui/panels/Cutaway';
import { barsOf } from '../../../src/ui/model/row';
import type { Text } from '../../../src/text';

/** 時期の図の案（BLD-02、11.5）。1 番の気筒の行程と、弁の開いている間と、点火。時期を変えると、すぐ動く */
export function Timing({ engine, text, width, onPick }: { readonly engine: Engine; readonly text: Text; readonly width: number; readonly onPick: (part: string) => void }) {
  const { period, chambers, definition } = engine;
  const [{ intake, exhaust, delay }] = chambers;
  const [left, right, row] = [46, width - 10, 17];
  const x = scaleOf(0, period, left, right);
  const pieces = (open: number, close: number): readonly (readonly [number, number])[] => {
    const fold = (angle: number): number => ((angle % period) + period) % period;
    const [from, to] = [fold(open), fold(close)];
    return from < to ? [[from, to]] : [[from, period], [0, to]];
  };
  const spark = crankAngle(sparkAngle(definition.start as never, period), delay, period);
  const rows = [['行程', 0], [text.row === undefined ? '' : '吸気', 1], ['排気', 2]] as const;
  return (
    <svg viewBox={`0 0 ${width} ${row * 3 + 20}`} width={width} height={row * 3 + 20} fontSize={FONT} className="block fill-muted">
      {rows.map(([name, i]) => <text key={i} x={left - 6} y={i * row + row / 2 + FONT * 0.35} textAnchor="end">{name}</text>)}
      {barsOf(chambers[0], period).map(({ from, to }) => {
        const stroke = strokeAt(from, period);
        return <g key={from}><rect x={x(from)} y={1} width={x(to) - x(from) - 1} height={row - 2} fill={GAS[stroke]} opacity={0.36} />{widthOf(text.strokes[stroke]) < x(to) - x(from) ? <text x={(x(from) + x(to)) / 2} y={row / 2 + FONT * 0.35} textAnchor="middle" className="fill-ink">{text.strokes[stroke]}</text> : null}</g>;
      })}
      {([['intake', intake, 1], ['exhaust', exhaust, 2]] as const).map(([key, valve, i]) => pieces(valve.open, valve.close).map(([from, to]) => <rect key={`${key}${from}`} onClick={() => onPick(key)} x={x(from)} y={i * row + 3} width={Math.max(x(to) - x(from), 1)} height={row - 6} rx={2} fill={GAS[key]} className="cursor-pointer" />))}
      <path transform={`translate(${x(spark)} ${row / 2})`} d="M-5 -4H5L0 5z" className="fill-burning stroke-panel" strokeWidth={1} onClick={() => onPick('start')} />
      {ticksIn(period, (right - left) / 4).map((angle) => <text key={angle} x={angle === period ? right + 6 : x(angle)} y={3 * row + FONT + 2} textAnchor={angle === period ? 'end' : 'middle'}>{angle}°</text>)}
    </svg>
  );
}
