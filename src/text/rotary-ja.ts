import type { Text } from './index';
import { ja } from './ja';

// ロータリーのときの文（docs/architecture.md 10.5・10.6）。気筒・クランク・弁を、部屋・出力軸・ポートに置き換える。ここに無い文は、ピストンと同じ。

const LETTERS = ['A', 'B', 'C'] as const;
/** 部屋の文字。`n` は 1 から数えた番号 */
const letter = (n: number): string => LETTERS[n - 1] ?? String(n);
const room = (n: number): string => `${letter(n)} 室`;

export const rotaryJa: Text = {
  ...ja,
  cylinder: { title: '部屋', name: room, short: letter, detail: (n, detail) => `${room(n)}、${detail}` },
  figures: { ...ja.figures, names: { ...ja.figures.names, row: '行程の一覧' } },
  wave: {
    ...ja.wave,
    marks: { ...ja.wave.marks, intake: '吸気口', exhaust: '排気口' },
    note: '濃い線は直近の 1,080°、薄い線はその前の 1,080°。',
    cylinderNote: (n) => `細い青の線は、${room(n)}のガスのトルクです。`,
  },
  row: {
    ...ja.row,
    axis: '出力軸の角度',
    note: '行を押すと、部屋を選べます。▼は点火。1 行程は、出力軸の 270° です。',
    item: (n, stroke, isBurning, angle, spark) => `${room(n)}: ${stroke}行程${isBurning ? '・燃焼中' : ''}、部屋の角度 ${angle}${spark === null ? '' : `、点火は出力軸の ${spark}`}`,
  },
  pv: { ...ja.pv, note: '濃い線は直近の 1,080°、薄い線はその前の 1,080°。' },
  meters: { ...ja.meters, of: { angle: (n) => `${room(n)}の角度`, pressure: (n) => `${room(n)}の圧力`, temperature: (n) => `${room(n)}の温度` } },
};
