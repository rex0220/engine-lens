import { en } from './en';
import type { Text } from './index';

// ロータリーのときの英語の文（docs/architecture.md 10.5・10.6）。形は rotary-ja.ts と同じ。

const LETTERS = ['A', 'B', 'C'] as const;
const letter = (n: number): string => LETTERS[n - 1] ?? String(n);
const room = (n: number): string => `Chamber ${letter(n)}`;

export const rotaryEn: Text = {
  ...en,
  cylinder: { title: 'Chamber', name: room, short: letter, detail: (n, detail) => `${room(n)}, ${detail}` },
  figures: { ...en.figures, names: { ...en.figures.names, row: 'Strokes' } },
  wave: {
    ...en.wave,
    note: 'Bold line: the last 1,080°. Faint line: the 1,080° before that. ',
    torqueNote: 'Green torque turns the shaft forward. Red torque turns it backward.',
    cylinderNote: (n) => `Thin blue line: the gas torque of chamber ${letter(n)}.`,
  },
  row: {
    ...en.row,
    axis: 'Output shaft angle',
    note: 'Click a row to select a chamber. ▼ marks the spark. One stroke takes 270° of the output shaft.',
    item: (n, stroke, isBurning, angle, spark) => `${room(n)}: ${stroke}${isBurning ? ', burning' : ''}, chamber angle ${angle}${spark === null ? '' : `, spark at shaft angle ${spark}`}`,
  },
  pv: { ...en.pv, note: 'Bold line: the last 1,080°. Faint line: the 1,080° before that.' },
  meters: { ...en.meters, of: { angle: (n) => `Ch. ${letter(n)} angle`, pressure: (n) => `Ch. ${letter(n)} pressure`, temperature: (n) => `Ch. ${letter(n)} temp.` } },
};
