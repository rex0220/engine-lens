import type { Stroke } from '../engine';
import type { Cost, Gain } from '../explain';
import type { Text } from './index';
import type { AccountWords, SectionWords, StrokeWords } from './story';

// 英語の文。形は ja.ts と同じで、抜けは型検査で見つかる（docs/architecture.md 5.9）。

const STROKES: Readonly<Record<Stroke, string>> = { intake: 'intake', compression: 'compression', expansion: 'expansion', exhaust: 'exhaust' };
const strokeName = ({ stroke, isBackward }: StrokeWords): string => `${isBackward ? 'backward ' : ''}${STROKES[stroke]} stroke`;
const COSTS: Readonly<Record<Cost, string>> = {
  compress: 'compressing the gas',
  'push-out': 'pushing the gas out',
  'push-against': 'pushing against gas above atmospheric pressure',
  stretch: 'stretching gas below atmospheric pressure',
  'draw-in': 'drawing gas in',
  pull: 'pulling against gas below atmospheric pressure',
};
const GAINS: Readonly<Record<Gain, string>> = { expand: 'the expanding gas', atmosphere: 'atmospheric pressure' };
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** 行程の収支。速さが 0 になったときは、「Nothing is left」で終える */
function account({ extent, isPrevious, start, end, before, after, gas, resistance, ...words }: AccountWords): string {
  const name = `the ${isPrevious ? 'previous ' : ''}${strokeName(words)}`;
  const spent = `${gas.type === 'gain' ? `${GAINS[gas.way]} added` : `${COSTS[gas.way]} used`}${gas.isNet ? ' a net' : ''} ${gas.amount}, and friction and load used ${resistance}.`;
  if (before === null) return `Starting from zero speed${isPrevious ? ` in ${name}` : ''}, ${spent} ${after === null ? 'The speed is zero again.' : `The energy is now ${after}.`}`;
  if (after === null) return `The crank had ${before} at ${extent === 'part' ? start : `the start of ${name}`}. ${capital(spent)} Nothing is left.`;
  const scope = { whole: `During ${name}`, 'so-far': `So far in ${name}`, part: `From ${start} to ${end}` }[extent];
  return `${scope}, ${spent} The energy went from ${before} to ${after}.`;
}

function section({ cycle, start, end, isBackward, isBurning, ending, stroke }: SectionWords): string {
  const range = `(${start} → ${end})`;
  const name = STROKES[stroke];
  if (ending === 'stopped') return `${cycle}, stopped during ${isBackward ? 'backward ' : ''}${name} ${range}`;
  if (ending === 'reversed') return `${cycle}, ${isBackward ? `turned forward again during backward ${name}` : `reversed during ${name}`} ${range}`;
  return `${cycle}, ${isBackward ? 'turning backward through ' : ''}${name}${isBurning ? ', burning' : ''} ${range}`;
}

export const en: Text = {
  gap: ' ',
  language: 'Language',
  title: 'Engine Lens',
  notYet: 'This panel is not ready yet.',
  sample: 'Experiment',
  samples: {
    'idle-1': 'Standard idle',
    'light-flywheel-1': 'Light flywheel',
    'kick-start-1': 'Kick start',
    'early-spark-1': 'Spark too early',
    'balancer-1': 'With and without a balancer',
  },
  strokes: { intake: 'Intake', compression: 'Compression', expansion: 'Expansion', exhaust: 'Exhaust' },
  burning: 'Burning',
  controls: {
    title: 'Controls',
    run: '▶ Run',
    pause: '⏸ Pause',
    end: '■ Stop',
    step: 'Step ▶',
    stepBack: '◀ Step Back',
    nextStroke: 'Next stroke',
    skip: (cycles) => `${cycles} cycles`,
    skipNote: (cycles) => `Moves ahead ${cycles} cycles at once. It stops where the speed reaches zero.`,
    reset: 'Reset',
    resetNote: 'Returns to the initial state.',
    more: 'More controls',
    speed: 'Speed',
    speedNote: (slowness) => `1/${slowness} of real speed`,
    before: 'Just before',
    landmarks: { stopped: 'Stop', reversed: 'Reversal', spark: 'Spark' },
    beforeNotes: {
      stopped: 'Returns to just before the section where it stopped.',
      reversed: 'Returns to just before the section where it reversed.',
      spark: 'Returns to just before the section where the spark fired.',
    },
    history: 'History',
    historyText: (at, latest) => `${at} / ${latest}`,
    throttle: 'Throttle',
    load: 'Load',
    advance: 'Spark advance',
    spark: 'Spark on',
  },
  story: {
    title: 'What is happening',
    skipping: (done, whole) => `Moving ahead: ${done} / ${whole} cycles`,
    cycle: { nth: (count) => `Cycle ${count}`, before: (count) => `${count} ${count === '1' ? 'cycle' : 'cycles'} before the start` },
    headline: {
      start: (angle) => `Start (${angle})`,
      opened: (angle) => `Opened from a shared URL (${angle})`,
      oldest: (angle) => `Oldest record still kept (${angle})`,
      control: (cycle, angle) => `${cycle}, control changed at ${angle}`,
      section,
      stroke: (cycle, { stroke, isBackward }) => `${cycle}, ${isBackward ? 'turning backward through ' : ''}${STROKES[stroke]}`,
    },
    failed: {
      'step-limit': 'The crank is now moving so slowly that the calculation would need too many steps, so it ends here.',
      'out-of-range': 'The speed or another value has left the range this calculation can handle, so it ends here.',
    },
    held: (gas, limit) => `The engine has stopped. The gas turns the crank with ${gas}, which does not exceed the ${limit} that friction and load can hold.`,
    account,
    partial: 'To see the whole stroke, press “Reset” and run from the start. If a control was changed on the way, the motion will differ.',
    only: 'This covers only the last section.',
    ignition: {
      off: 'The spark is switched off.',
      before: 'The spark had not fired yet.',
      after: (angle, highest) => `The spark had already fired${angle === null ? '' : ` at ${angle}`}. The pressure rose to ${highest}.`,
    },
    worst: (words, ago, among, before, lost) =>
      `Of the last ${among} strokes, the ${strokeName(words)} ${ago === '1' ? 'just before this one' : `${ago} strokes ago`} lost the most: ${lost === null ? `all of its ${before}` : `${lost} out of ${before}`}.`,
    changed: {
      names: { throttle: 'throttle', load: 'load', advance: 'spark advance', spark: 'spark' },
      spark: { on: 'on', off: 'off' },
      one: (name, from, to) => `${name}${from === null ? '' : ` from ${from}`} to ${to}`,
      all: (changes) => `Changed ${changes.join(', ')}. No time has passed.`,
    },
    spark: (angle, duration) => (duration === null ? `The spark fired at ${angle}, but there is almost no fuel to burn.` : `The spark fired at ${angle}. The burn takes ${duration}.`),
    burnt: (angle, duration) => `The burn ended at ${angle}, ${duration} after the spark.`,
    passed: {
      'top-dead-center': (angle) => `The piston reached top dead center at ${angle}.`,
      'bottom-dead-center': (angle) => `The piston reached bottom dead center at ${angle}.`,
      'intake-open': (angle) => `The intake valve opened at ${angle}.`,
      'intake-close': (angle) => `The intake valve closed at ${angle}.`,
      'exhaust-open': (angle) => `The exhaust valve opened at ${angle}.`,
      'exhaust-close': (angle) => `The exhaust valve closed at ${angle}.`,
    },
    pressure: {
      doing: {
        compress: (gas) => `The piston compressed the ${gas}`,
        'push-out': (gas) => `The piston pushed the ${gas} out`,
        'push-against': (gas) => `The piston pushed against ${gas} above atmospheric pressure`,
        stretch: (gas) => `The piston stretched ${gas} below atmospheric pressure`,
        'draw-in': (gas) => `The piston drew ${gas} in`,
        pull: (gas) => `The piston pulled against ${gas} below atmospheric pressure`,
        expand: (gas) => `The ${gas} expanded and pushed the piston`,
        atmosphere: () => 'Atmospheric pressure pushed the piston',
      },
      gas: 'gas',
      burningGas: 'burning gas',
      up: (doing, from, to) => `${doing}, and the pressure rose from ${from} to ${to}.`,
      down: (doing, from, to) => `${doing}, and the pressure fell from ${from} to ${to}.`,
      same: (doing, at) => `${doing}, and the pressure stayed near ${at}.`,
    },
    torque: {
      'far-above': (gas, resistance) => `Now the gas helps the rotation with ${gas}, far more than the ${resistance} of friction and load.`,
      above: (gas, resistance) => `Now the gas helps the rotation with ${gas}, more than the ${resistance} of friction and load.`,
      even: (gas) => `Now the gas helps the rotation with ${gas}, almost the same as friction and load.`,
      below: (gas, resistance) => `Now the gas helps the rotation with ${gas}, less than the ${resistance} of friction and load.`,
      against: (gas, resistance) => `Now the gas works against the rotation with ${gas}, together with the ${resistance} of friction and load.`,
      none: (_, resistance) => `Now the gas torque is almost zero, and the ${resistance} of friction and load works against the rotation.`,
      net: (net, isBackward) => `The net torque is ${net}${isBackward ? ' (negative is backward)' : ''}.`,
    },
    energy: {
      gained: (angle, amount, after) => `Over these ${angle}, the flywheel gained ${amount}, and the energy is now ${after}.`,
      paid: (angle, amount, after) => `Over these ${angle}, the flywheel gave up ${amount}, and the energy is now ${after}.`,
    },
    standing: (speed, energy) => `The speed is ${speed}, and the energy (kinetic energy) is ${energy}.`,
    guide: 'Press “Step ▶” to turn the crank by 15°.',
    latest: {
      spark: (cycle, angle) => `Latest spark: ${cycle}, at ${angle}.`,
      reversed: (cycle, angle) => `Latest reversal: ${cycle}, at ${angle}.`,
      stopped: (cycle, angle) => `Latest stop: ${cycle}, at ${angle}.`,
    },
    firstStroke: 'This is the first stroke since the start.',
    less: (amount) => `less than ${amount}`,
    events: (list) => `Events: ${list.join(', ')}`,
    event: (angle, name) => `${name} at ${angle}`,
    eventNames: {
      'top-dead-center': 'top dead center',
      'bottom-dead-center': 'bottom dead center',
      'intake-open': 'intake valve opens',
      'intake-close': 'intake valve closes',
      'exhaust-open': 'exhaust valve opens',
      'exhaust-close': 'exhaust valve closes',
      spark: 'spark',
      'burn-end': 'burn ends',
      reversed: 'reversal',
      stopped: 'stop',
    },
  },
  figures: {
    title: 'Large figure',
    names: { section: 'Cutaway', wave: 'Waveform', pv: 'PV diagram' },
    named: (figure, detail) => `${figure}: ${detail}`,
  },
  wave: {
    quantity: 'Vertical axis of the waveform',
    quantities: { torque: 'Net torque', pressure: 'Pressure', temperature: 'Temperature', speed: 'Speed' },
    withUnit: (name, unit) => `${name} (${unit})`,
    marks: { intake: 'Intake', exhaust: 'Exhaust', spark: 'Spark' },
    shortStrokes: { intake: 'Int.', compression: 'Comp.', expansion: 'Exp.', exhaust: 'Exh.' },
    note: 'Bold line: the last 720°. Faint line: the 720° before that. ',
    torqueNote: 'Green torque turns the crank forward. Red torque turns it backward.',
  },
  pv: { atmosphere: 'Atmospheric pressure', note: 'Bold line: the last 720°. Faint line: the 720° before that.' },
  cutaway: {
    describe: (gas) => `Cutaway: ${gas}`,
    intake: 'Intake',
    exhaust: 'Exhaust',
    shaft: 'Balancer shaft',
    reversed: 'Reversed',
    still: 'Speed 0',
    stopped: 'Stopped',
    note: 'Lengths and motion follow the calculation. Thicknesses, valve motion, and the sizes of the flywheel and the weight are schematic.',
  },
  changes: 'Changed from the standard',
  meters: {
    title: 'Meters',
    angle: 'Angle',
    speed: 'Speed',
    pressure: 'Pressure',
    temperature: 'Temperature',
    torque: 'Net torque',
    flywheel: 'Energy left',
    flywheelNote: 'The kinetic energy now, as a percentage of its value at the start of this cycle',
  },
  tabs: { title: 'Values', names: { values: 'Values', rebuild: 'Rebuild', compare: 'Before/after', vibration: 'Vibration' } },
  values: {
    accounts: 'Energy by stroke (J)',
    columns: ['Start', 'Gas', 'Friction, load', 'End'],
    noAccounts: 'Not moved yet.',
    between: (start, end) => `${start} → ${end}`,
    gasTorque: 'Gas torque',
    resistance: 'Friction and load',
    net: 'Net torque',
    reciprocating: 'Reciprocating parts',
    reciprocatingNote: 'The torque that speeds up and slows down the piston and other parts. Not included in the net torque.',
    volume: 'Volume',
    gasMass: 'Gas mass',
    fuelMass: 'Fuel mass',
    time: 'Time',
    timeNote: 'Time in the calculation since the start',
  },
};
