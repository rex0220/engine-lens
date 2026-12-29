import type { ReactNode } from 'react';
import { degrees, tick } from '../../text/format';
import type { Size } from '../hooks/use-size';
import type { Ticks } from '../model/plot';

// 波形と PV 線図で使う、目盛りと印（docs/architecture.md 5.8）。1 目盛りの単位を付けた値を、画面のピクセルに直して描く。

/** 図の中の文字の大きさ（ピクセル）と、1 文字のおよその幅 */
export const FONT = 12;
const LETTER = 6.8;

/** 線を描く範囲（ピクセル） */
export interface Area {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** 文字を目盛りだけにするか。大きい図でも、低くて入り切らなければ（文字を大きくした狭い窓など）、小さい図と同じにする */
export const isPlain = ({ height }: Size, isSmall: boolean): boolean => isSmall || height < 150;

/** `low`〜`high` の値を、`from`〜`to` のピクセルに直す。 */
export const scale = (low: number, high: number, from: number, to: number) => (value: number): number => from + ((to - from) * (value - low)) / (high - low);

/** 縦の区切りの数。高さから決める */
export const rowsIn = (height: number): number => Math.min(Math.max(Math.floor(height / 45), 4), 6);
/** 文字の幅の見積もり（ピクセル）。漢字とかなは文字の大きさ、英字はその 6 割弱 */
export const widthOf = (text: string): number => [...text].reduce((sum, letter) => sum + (letter > '\u2e80' ? FONT : FONT * 0.57), 0);
/** 横軸の、角度の目盛り。1 行程ごとで、幅 `width`（1 行程ぶん）が足りなければ、間を抜く。「1,080°」は「720°」より長いので、そのぶん広い幅が要る */
export const ticksIn = (period: number, width: number): readonly number[] => {
  const least = 36 + widthOf(degrees(period)) - widthOf(degrees(720));
  return [0, 1, 2, 3, 4].filter((i) => width > least || i % 2 === 0).map((i) => (i * period) / 4);
};
/** 縦の目盛りの文字が入る、左の余白 */
export const gutterFor = ({ values, step }: Ticks): number => Math.max(...values.map((value) => tick(value, step).length)) * LETTER + 8;

/** 図の外枠。大きさは、置いた場所のピクセルのまま */
export function Chart({ size, label, children }: { readonly size: Size; readonly label: string; readonly children: ReactNode }) {
  return (
    <svg viewBox={`0 0 ${size.width} ${size.height}`} role="img" aria-label={label} fontSize={FONT} className="block size-full fill-muted">
      {children}
    </svg>
  );
}

/** 縦の目盛り。文字が重なる高さなら、0 から数えて間を抜く。0 の線は濃くする */
export function Levels({ ticks: { values, step }, y, area: { left, right, top, bottom } }: { readonly ticks: Ticks; readonly y: (value: number) => number; readonly area: Area }) {
  const every = Math.ceil((FONT + 3) / ((bottom - top) / (values.length - 1)));
  return values.map((value) => (
    <g key={value}>
      <path d={`M${left} ${y(value)}H${right}`} className={value === 0 ? 'stroke-faint' : 'stroke-raised'} />
      {Math.round(value / step) % every === 0 ? (
        <text x={left - 4} y={y(value) + FONT * 0.35} textAnchor="end">
          {tick(value, step)}
        </text>
      ) : null}
    </g>
  ));
}

/** いまの位置の点。線に重なっても見えるように、地の色で縁を取る */
export const Here = ({ x, y }: { readonly x: number; readonly y: number }) => <circle data-part="here" cx={x} cy={y} r={5} strokeWidth={2} className="fill-here stroke-panel" />;
