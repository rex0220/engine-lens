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
  if (after === null) return `The moving parts had ${before} at ${extent === 'part' ? start : `the start of ${name}`}. ${capital(spent)} Nothing is left.`;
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
  sample: 'Experiment',
  samples: {
    'idle-1': 'Standard idle',
    'light-flywheel-1': 'Light flywheel',
    'kick-start-1': 'Kick start',
    'early-spark-1': 'Spark too early',
    'balancer-1': 'Balancer shaft',
  },
  share: {
    copy: 'Copy URL',
    copyNote: 'Copies a URL that opens this state with the same view.',
    copied: 'Copied',
    manual: 'The URL could not be copied automatically. Select it here and copy it.',
    address: 'URL to copy',
    tooFar: 'This state cannot be made into a URL. The time, the number of cycles, the temperature or another value is beyond the range a URL can hold.',
    problems: {
      unreadable: 'The shared URL could not be read. It was cut short or altered.',
      newer: 'This shared URL was made by a newer version of Engine Lens. Reloading the page may help.',
      'unknown-sample': 'This version of Engine Lens does not have the experiment in the shared URL.',
      'out-of-range': 'The shared URL was not opened, because one of its rebuild values is out of range.',
      impossible: 'The shared URL was not opened, because it points to a state that cannot exist.',
    },
    instead: { start: 'Showing the standard idle instead.', same: 'The screen stays as it was.' },
    dropped: 'The previous record in the shared URL does not lead to this state, so it was left out. Only this state was opened.',
    close: 'Close',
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
    historyText: (at, latest, oldest) => `${at} / ${latest}${oldest === null ? '' : ` (from ${oldest})`}`,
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
      missed: (angle) => `The spark did not fire in this compression. The crank had already passed the current spark angle, ${angle}.`,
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
      gained: (angle, amount, after) => `Over these ${angle}, the energy of all the moving parts rose by ${amount}, to ${after}.`,
      paid: (angle, amount, after) => `Over these ${angle}, the energy of all the moving parts fell by ${amount}, to ${after}.`,
    },
    standing: (speed, energy) => `The speed is ${speed}, and the energy (kinetic energy) is ${energy}.`,
    guide: 'Press “Step ▶” to turn the crank by 15°.',
    latest: {
      spark: (cycle, angle) => `Latest spark: ${cycle}, at ${angle}.`,
      reversed: (cycle, angle) => `Latest reversal: ${cycle}, at ${angle}.`,
      stopped: (cycle, angle) => `Latest stop: ${cycle}, at ${angle}.`,
    },
    firstStroke: 'This is the first stroke since you set it moving.',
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
    shaft: 'Balancer',
    shake: 'Shake',
    reversed: 'Reversed',
    still: 'Speed 0',
    stopped: 'Stopped',
    note: 'Lengths and motion follow the calculation. Thicknesses, valve motion, and the sizes of the flywheel and the weight are schematic.',
  },
  settings: {
    names: {
      inertia: 'Flywheel inertia',
      ratio: 'Compression ratio',
      mass: 'Reciprocating mass',
      weight: 'Counterweight',
      shaft: 'Balancer shaft',
      from: 'How it starts',
      rpm: 'Starting speed',
      throttle: 'Throttle',
      load: 'Load',
      advance: 'Spark advance',
      spark: 'Spark',
    },
    from: { running: 'Running', kick: 'Kick' },
    fromChoices: { running: 'Running (top of intake)', kick: 'Kick (start of compression)' },
    spark: { on: 'on', off: 'off' },
    start: (name) => `${name} at the start`,
    end: (name) => `${name} at the end`,
  },
  changes: {
    title: 'Changed from the standard',
    none: 'none',
    standard: (value) => ` (standard ${value})`,
    restore: 'Restore',
    restart: 'Restore and restart',
    action: (label, name) => `${label}: ${name}`,
  },
  meters: {
    title: 'Meters',
    angle: 'Angle',
    speed: 'Speed',
    pressure: 'Pressure',
    temperature: 'Temperature',
    torque: 'Net torque',
    flywheel: 'Energy left',
    flywheelNote: 'The kinetic energy of all the moving parts, including the piston, as a percentage of its value at the start of this cycle',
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
  rebuild: {
    apply: 'Restart with these values',
    note: 'Nothing changes until you press this. The current controls carry over, and the current results stay under “Before/after”.',
    range: (min, max) => `${min} to ${max}`,
    wrong: (min, max) => `Enter a number from ${min} to ${max}`,
  },
  compare: {
    title: 'Before and after the rebuild',
    none: 'Nothing has been rebuilt yet. Change a value under “Rebuild”, and the results before and after will appear here.',
    columns: { item: 'Item', before: 'Before', after: 'After' },
    controlled: { name: 'Controls changed on the way', yes: 'Yes', no: 'No', noKept: 'Not in the records still kept' },
    zero: {
      name: 'Speed reached zero',
      none: 'No',
      noneKept: 'Not in the records still kept',
      at: (cycle, words, angle, isReversed, ignition) => `${cycle}, ${isReversed ? 'reversed' : 'stopped'} at ${angle} in the ${strokeName(words)}${ignition === null ? '' : ` (${ignition})`}`,
      ignition: { off: 'spark switched off', before: 'before the spark', missed: 'no spark, its angle had passed', after: 'after the spark' },
    },
    speed: 'Average speed',
    pressure: 'Highest pressure',
    shake: 'Strongest shaking force',
    when: { name: 'Measured over', text: (cycle, degrees) => `The last ${degrees}, through ${cycle}`, start: 'At the start' },
    unknown: 'Not known yet',
    cyclesDiffer: 'The number of cycles differs between before and after.',
  },
  vibration: {
    orders: 'Size of the shaking',
    columns: ['No weights', 'Now', 'Canceled'],
    rows: { first: 'First order', second: 'Second order', vertical: 'vertical', horizontal: 'horizontal', name: (order, direction) => `${order}, ${direction}` },
    basis: (degrees, speed) => `Values for turning steadily at ${speed}, the average over the last ${degrees}. First order shakes once per turn, second order twice.`,
    unknown: 'Not known yet. Once the crank moves, this is found from the average speed.',
    nothing: 'N/A (was 0)',
    now: { vertical: 'Force now (up is positive)', horizontal: 'Force now (right is positive)', size: 'Size of the force now' },
    note: 'The arrow in the cutaway shows the force now. Its length is relative to the strongest force in the last 2 cycles. The torque reaction, which twists the mount, is not calculated.',
  },
};
