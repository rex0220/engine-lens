import { en, seated } from './en';
import type { Text } from './index';

// ロータリーのときの英語の文（docs/architecture.md 10.5・10.6）。形は rotary-ja.ts と同じ。

const LETTERS = ['A', 'B', 'C'] as const;
const letter = (n: number): string => LETTERS[n - 1] ?? String(n);
const room = (n: number): string => `Chamber ${letter(n)}`;
/** 文の途中に書くとき */
const inside = (n: number): string => `chamber ${letter(n)}`;

const ROOMS = seated({ one: inside, others: () => 'the other chambers', all: 'all 3 chambers', moving: 'rotor', shaft: 'output shaft', shrunk: 'as it shrank below atmospheric pressure' });

export const rotaryEn: Text = {
  ...en,
  cylinder: { title: 'Chamber', name: room, short: letter, detail: (n, detail) => `${room(n)}, ${detail}` },
  controls: { ...en.controls, beforeSpark: (n) => `Returns to just before the section where the spark fired in ${inside(n)}.` },
  story: {
    ...en.story,
    place: (cycle, n) => (n === null ? `${cycle}, ` : `${cycle}, ${inside(n)}, `),
    angleOf: (n, angle) => `${inside(n)} at ${angle}`,
    failed: { ...en.story.failed, 'step-limit': 'The output shaft is now moving so slowly that the calculation would need too many steps, so it ends here.' },
    held: ROOMS.held,
    account: ROOMS.account,
    ignition: { ...en.story.ignition, missed: (angle) => `The spark did not fire in this compression. The chamber had already passed the current spark angle, ${angle}.` },
    pressure: { ...en.story.pressure, doing: { ...ROOMS.doing, atmosphere: () => 'The rotor pushed against gas below atmospheric pressure' } },
    torque: { ...ROOMS.torque, none: (_, resistance) => `Now the total gas torque of all 3 chambers is almost zero, and the ${resistance} of friction and load works against the rotation.` },
    energy: { ...en.story.energy, works: ROOMS.works },
    passed: {
      'top-dead-center': (angle) => `The volume was smallest at ${angle}.`,
      'bottom-dead-center': (angle) => `The volume was largest at ${angle}.`,
      'intake-open': (angle) => `The intake port opened at ${angle}.`,
      'intake-close': (angle) => `The intake port closed at ${angle}.`,
      'exhaust-open': (angle) => `The exhaust port opened at ${angle}.`,
      'exhaust-close': (angle) => `The exhaust port closed at ${angle}.`,
    },
    provisional: 'The 3 chambers go through different strokes at the same time. One stroke takes 270° of the output shaft. The rotor turns at one third of the speed of the output shaft. Chambers B and C start from assumed states. It takes dozens of cycles to settle.',
    guide: 'Press “Step ▶” to turn the output shaft by 15°. The rotor turns 5° in that time.',
    otherSpark: (n) => `spark in ${inside(n)}`,
    eventNames: {
      ...en.story.eventNames,
      'top-dead-center': 'smallest volume',
      'bottom-dead-center': 'largest volume',
      'intake-open': 'intake port opens',
      'intake-close': 'intake port closes',
      'exhaust-open': 'exhaust port opens',
      'exhaust-close': 'exhaust port closes',
    },
  },
  figures: { ...en.figures, names: { ...en.figures.names, row: 'Strokes' } },
  wave: {
    ...en.wave,
    note: 'Bold line: the last 1,080°. Faint line: the 1,080° before that. ',
    torqueNote: 'Green torque turns the shaft forward. Red torque turns it backward.',
    cylinderNote: (n) => `Thin blue line: the gas torque of ${inside(n)}.`,
  },
  row: {
    ...en.row,
    axis: 'Output shaft angle',
    note: 'Click a row to select a chamber. ▼ marks the spark. One stroke takes 270° of the output shaft.',
    item: (n, stroke, isBurning, angle, spark) => `${room(n)}: ${stroke}${isBurning ? ', burning' : ''}, chamber angle ${angle}${spark === null ? '' : `, spark at shaft angle ${spark}`}`,
  },
  pv: { ...en.pv, note: 'Bold line: the last 1,080°. Faint line: the 1,080° before that.' },
  meters: {
    ...en.meters,
    of: { angle: (n) => `Ch. ${letter(n)} angle`, pressure: (n) => `Ch. ${letter(n)} pressure`, temperature: (n) => `Ch. ${letter(n)} temp.` },
    flywheelNote: 'The kinetic energy of all the moving parts, including the rotor, as a percentage of its value at the start of this cycle',
  },
  values: {
    ...en.values,
    columnsOf: ['Start', 'This ch.', 'Other ch.', 'Friction, load', 'End'],
    of: {
      gasTorque: (n) => `Ch. ${letter(n)} gas torque`,
      volume: (n) => `Ch. ${letter(n)} volume`,
      gasMass: (n) => `Ch. ${letter(n)} gas mass`,
      fuelMass: (n) => `Ch. ${letter(n)} fuel mass`,
    },
  },
  vibration: { ...en.vibration, unknown: 'Not known yet. Once the output shaft moves, this is found from the average speed.' },
};
