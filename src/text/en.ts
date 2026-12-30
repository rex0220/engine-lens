import type { Stroke, ValveName } from '../engine';
import type { Cost, Gain, Seat } from '../explain';
import type { Text } from './index';
import type { AccountWords, DelayWords, HitWords, SectionWords, StrokeWords, Work, WorksWords } from './story';

// 英語の文。形は ja.ts と同じで、抜けは型検査で見つかる（docs/architecture.md 5.9）。

const STROKES: Readonly<Record<Stroke, string>> = { intake: 'intake', compression: 'compression', expansion: 'expansion', exhaust: 'exhaust' };
const strokeName = ({ stroke, isBackward }: StrokeWords): string => `${isBackward ? 'backward ' : ''}${STROKES[stroke]} stroke`;
/** 両方の弁なら「exhaust and intake valves」 */
const valveNames = (valves: readonly ValveName[]): string => `${valves.join(' and ')} ${valves.length > 1 ? 'valves' : 'valve'}`;
const COSTS: Readonly<Record<Cost, string>> = {
  compress: 'compressing the gas',
  'push-out': 'pushing the gas out',
  'push-against': 'pushing against gas above atmospheric pressure',
  stretch: 'stretching gas below atmospheric pressure',
  'draw-in': 'drawing gas in',
  pull: 'pulling against gas below atmospheric pressure',
};
const GAINS: Readonly<Record<Gain, string>> = { expand: 'the expanding gas', atmosphere: 'atmospheric pressure' };
/** 1 つの気筒の仕事。ちょうど 0 なら、`added` や `used` とは書かない（2aR-06） */
const did = ({ type, amount }: Work): string => ({ gain: `added ${amount}`, cost: `used ${amount}`, none: `did ${amount} of work` })[type];
/** ずれの大きさ。向きは、後ろに書く */
const teeth = (slip: number): string => `${Math.abs(slip)} ${Math.abs(slip) === 1 ? 'tooth' : 'teeth'}`;
/** 作動室と、ガスに押される部品と、軸の呼び方。ロータリー（rotary-en.ts）では、部屋・ローター・出力軸（10.6） */
export interface SeatNames {
  readonly one: (n: number) => string;
  readonly others: (seat: Seat) => string;
  readonly all: string;
  readonly moving: string;
  readonly shaft: string;
  /** 大気圧より低いガスの入った所が縮んで、勢いを渡したとき（3aD-01） */
  readonly shrunk: string;
}
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * 行程の収支。速さが 0 になったときは、「Nothing is left」で終える。
 * 勢いは全体に 1 つなので、2 気筒以上では、この気筒とほかの気筒の仕事を分けて書く（6.6）
 */
function account(names: SeatNames, { extent, isPrevious, start, end, before, after, gas, others, resistance, ...words }: AccountWords): string {
  const name = `the ${isPrevious ? 'previous ' : ''}${strokeName(words)}`;
  const shared = ({ seat, work }: NonNullable<AccountWords['others']>): string => {
    const own = (): string => {
      if (gas.type === 'none') return did(gas);
      const amount = `${gas.isNet ? 'a net ' : ''}${gas.amount}`;
      return gas.type === 'gain' ? `added ${amount} ${{ expand: 'as its gas expanded', atmosphere: names.shrunk }[gas.way]}` : `used ${amount} ${COSTS[gas.way]}`;
    };
    return `${names.one(seat.number)} ${own()}, ${names.others(seat)} ${did(work)}, and friction and load used ${resistance}.`;
  };
  const alone = (): string => {
    if (gas.type === 'none') return `the gas ${did(gas)}`;
    return `${gas.type === 'gain' ? `${GAINS[gas.way]} added` : `${COSTS[gas.way]} used`}${gas.isNet ? ' a net' : ''} ${gas.amount}`;
  };
  const spent = others !== null ? shared(others) : `${alone()}, and friction and load used ${resistance}.`;
  if (before === null) return `Starting from zero speed${isPrevious ? ` in ${name}` : ''}, ${spent} ${after === null ? 'The speed is zero again.' : `The energy is now ${after}.`}`;
  if (after === null) return `The moving parts had ${before} at ${extent === 'part' ? start : `the start of ${name}`}. ${capital(spent)} Nothing is left.`;
  const scope = { whole: `During ${name}`, 'so-far': `So far in ${name}`, part: `From ${start} to ${end}` }[extent];
  return `${scope}, ${spent} The energy went from ${before} to ${after}.`;
}

/** 呼び方の入る文 */
export function seated(names: SeatNames) {
  /** 書くトルクが全気筒の合計なら、そう書く */
  const theGas = (isTotal: boolean): string => (isTotal ? `the gas in ${names.all}` : 'the gas');
  const { moving } = names;
  return {
    held: (gas: string, limit: string, isTotal: boolean) => `The engine has stopped. ${capital(theGas(isTotal))} turns the ${names.shaft} with ${gas}, which does not exceed the ${limit} that friction and load can hold.`,
    account: (words: AccountWords) => account(names, words),
    doing: {
      compress: (gas: string) => `The ${moving} compressed the ${gas}`,
      'push-out': (gas: string) => `The ${moving} pushed the ${gas} out`,
      'push-against': (gas: string) => `The ${moving} pushed against ${gas} above atmospheric pressure`,
      stretch: (gas: string) => `The ${moving} stretched ${gas} below atmospheric pressure`,
      'draw-in': (gas: string) => `The ${moving} drew ${gas} in`,
      pull: (gas: string) => `The ${moving} pulled against ${gas} below atmospheric pressure`,
      expand: (gas: string) => `The ${gas} expanded and pushed the ${moving}`,
      atmosphere: () => `Atmospheric pressure pushed the ${moving}`,
    },
    torque: {
      'far-above': (gas: string, resistance: string, isTotal: boolean) => `Now ${theGas(isTotal)} helps the rotation with ${gas}, far more than the ${resistance} of friction and load.`,
      above: (gas: string, resistance: string, isTotal: boolean) => `Now ${theGas(isTotal)} helps the rotation with ${gas}, more than the ${resistance} of friction and load.`,
      even: (gas: string, _: string, isTotal: boolean) => `Now ${theGas(isTotal)} helps the rotation with ${gas}, almost the same as friction and load.`,
      below: (gas: string, resistance: string, isTotal: boolean) => `Now ${theGas(isTotal)} helps the rotation with ${gas}, less than the ${resistance} of friction and load.`,
      against: (gas: string, resistance: string, isTotal: boolean) => `Now ${theGas(isTotal)} works against the rotation with ${gas}, together with the ${resistance} of friction and load.`,
      none: (_: string, resistance: string, isTotal: boolean) => `Now the ${isTotal ? 'total ' : ''}gas torque is almost zero, and the ${resistance} of friction and load works against the rotation.`,
      net: (net: string, isBackward: boolean) => `The net torque is ${net}${isBackward ? ' (negative is backward)' : ''}.`,
    },
    /** 1 区間の、気筒ごとの仕事 */
    works: ({ seat, degrees, own, others, resistance }: WorksWords) => `Over these ${degrees}, ${names.one(seat.number)} ${did(own)}, ${names.others(seat)} ${did(others)}, and friction and load used ${resistance}.`,
  };
}
const CYLINDERS = seated({ one: (n) => `cylinder ${n}`, others: ({ count }) => (count === 2 ? 'the other cylinder' : 'the other cylinders'), all: 'all the cylinders', moving: 'piston', shaft: 'crank', shrunk: 'as atmospheric pressure pushed it' });

const waited = (injected: string, delay: DelayWords): string => `It was injected at ${injected}${delay.angle === null ? '' : `, ${delay.angle} earlier`}, and took ${delay.time} to ignite.`;

function section({ place, start, end, isBackward, isBurning, isWaiting, ending, stroke }: SectionWords): string {
  const range = `(${start} → ${end})`;
  const name = STROKES[stroke];
  if (ending === 'stopped') return `${place}stopped during ${isBackward ? 'backward ' : ''}${name} ${range}`;
  if (ending === 'reversed') return `${place}${isBackward ? `turned forward again during backward ${name}` : `reversed during ${name}`} ${range}`;
  if (ending === 'collided') return `${place}valve hit the piston during ${isBackward ? 'backward ' : ''}${name} ${range}`;
  return `${place}${isBackward ? 'turning backward through ' : ''}${name}${isBurning ? ', burning' : isWaiting ? ', not lit yet' : ''} ${range}`;
}

/** 弁がピストンに当たったこと（9.6） */
function hit({ angle, valves, isBackward, lift, depth, isTop, slip, why }: HitWords): string {
  const name = valveNames(valves);
  const shifted = `The belt is ${teeth(slip)} ${slip > 0 ? 'late' : 'early'}, so the ${name}`;
  const reason = { 'still-open': 'had not closed yet', 'open-early': 'opened that much earlier', open: `${valves.length > 1 ? 'are' : 'is'} open while the piston is near top dead center` };
  return [
    `At ${angle}, the ${name} hit the piston${isBackward ? ' while the crank was turning backward' : ''}.`,
    `The valve${valves.length > 1 ? 's were' : ' was'} ${lift} open, and the piston was ${depth !== null ? `${depth} below` : isTop ? 'at' : 'almost at'} top dead center.`,
    ...(why === null ? [] : [`${shifted} ${reason[why]}.`]),
  ].join(' ');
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
    'twin-1': 'Inline twin',
    'four-1': 'Inline four',
    'six-1': 'Inline six',
    'knock-1': 'Knocking',
    'diesel-idle-1': 'Diesel idle',
    'diesel-cold-1': 'Cold start, low compression',
    'hydrogen-idle-1': 'Hydrogen idle',
    'backfire-1': 'Backfire',
    'belt-1': 'Belt slip',
    'rotary-1': 'Rotary idle',
  },
  models: { single: 'Single cylinder', multi: 'Multiple cylinders', diesel: 'Diesel', hydrogen: 'Hydrogen', rotary: 'Rotary' },
  share: {
    copy: 'Copy URL',
    copyNote: 'Copies a URL that opens this state with the same view.',
    copied: 'Copied',
    manual: 'The URL could not be copied automatically. Select it here and copy it.',
    address: 'URL to copy',
    tooFar: 'This state cannot be made into a URL. The time, the number of cycles, the temperature or another value is beyond the range a URL can hold.',
    tooLong: 'This state cannot be made into a URL. The name of the engine or the cylinder IDs are long, and it would go over the 2,000 characters a URL can hold. To pass the engine on, save it to a file on the Build screen.',
    short: 'The previous record was left out, because the URL would be too long. Whoever opens it cannot step back.',
    checking: 'Checking the shared engine.',
    problems: {
      unreadable: 'The shared URL could not be read. It was cut short or altered.',
      newer: 'This shared URL was made by a newer version of Engine Lens. Reloading the page may help.',
      'unknown-sample': 'This version of Engine Lens does not have the experiment in the shared URL.',
      'out-of-range': 'The shared URL was not opened, because one of its rebuild values is out of range.',
      unfit: 'The shared URL was not opened, because the values of its engine did not pass the checks.',
      impossible: 'The shared URL was not opened, because it points to a state that cannot exist.',
    },
    instead: { start: 'Showing the standard idle instead.', same: 'The screen stays as it was.' },
    dropped: 'The previous record in the shared URL does not lead to this state, so it was left out. Only this state was opened.',
    close: 'Close',
  },
  strokes: { intake: 'Intake', compression: 'Compression', expansion: 'Expansion', exhaust: 'Exhaust' },
  burning: 'Burning',
  waiting: 'Not lit yet',
  cylinder: { title: 'Cylinder', name: (n) => `Cyl. ${n}`, short: (n) => String(n), detail: (n, detail) => `Cyl. ${n}, ${detail}` },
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
    landmarks: { stopped: 'Stop', reversed: 'Reversal', spark: 'Spark', knock: 'Knock', ignition: 'Ignition', backfire: 'Backfire', collision: 'Collision' },
    beforeNotes: {
      stopped: 'Returns to just before the section where it stopped.',
      reversed: 'Returns to just before the section where it reversed.',
      spark: 'Returns to just before the section where the spark fired.',
      knock: 'Returns to just before the section where the engine knocked. It also finds auto-ignition before the spark.',
      ignition: 'Returns to just before the section where the fuel ignited.',
      backfire: 'Returns to just before the section where the mixture ignited during the intake. It also finds ignitions that sent no gas back.',
      collision: 'Returns to just before the section where a valve hit the piston.',
    },
    beforeSpark: (n) => `Returns to just before the section where the spark fired in cylinder ${n}.`,
    history: 'History',
    historyText: (at, latest, oldest) => `${at} / ${latest}${oldest === null ? '' : ` (from ${oldest})`}`,
    throttle: 'Throttle',
    amount: 'Fuel',
    load: 'Load',
    advance: 'Spark advance',
    timing: 'Injection timing',
    timingNote: 'How many degrees before top dead center the fuel is injected',
    spark: 'Spark on',
    injection: 'Injection',
  },
  story: {
    title: 'What is happening',
    skipping: (done, whole) => `Moving ahead: ${done} / ${whole} cycles`,
    working: 'Calculating',
    cycle: { nth: (count) => `Cycle ${count}`, before: (count) => `${count} ${count === '1' ? 'cycle' : 'cycles'} before the start` },
    place: (cycle, n) => (n === null ? `${cycle}, ` : `${cycle}, cylinder ${n}, `),
    angleOf: (n, angle) => `cylinder ${n} at ${angle}`,
    headline: {
      start: (angle) => `Start (${angle})`,
      opened: (angle) => `Opened from a shared URL (${angle})`,
      oldest: (angle) => `Oldest record still kept (${angle})`,
      control: (place, angle) => `${place}control changed at ${angle}`,
      section,
      stroke: (place, { stroke, isBackward }) => `${place}${isBackward ? 'turning backward through ' : ''}${STROKES[stroke]}`,
    },
    failed: {
      'step-limit': 'The crank is now moving so slowly that the calculation would need too many steps, so it ends here.',
      'out-of-range': 'The speed or another value has left the range this calculation can handle, so it ends here.',
    },
    held: CYLINDERS.held,
    account: CYLINDERS.account,
    partial: 'To see the whole stroke, press “Reset” and run from the start. If a control was changed on the way, the motion will differ.',
    only: 'This covers only the last section.',
    first: 'The run started partway through this stroke.',
    ignition: {
      off: 'The spark is switched off.',
      before: 'The spark had not fired yet.',
      missed: (angle) => `The spark did not fire in this compression. The crank had already passed the current spark angle, ${angle}.`,
      after: (angle, highest, lately = '') => `The spark had already fired${angle === null ? '' : ` at ${angle}`}. ${lately === '' ? '' : `${lately} `}The pressure rose to ${highest}.`,
      'injection-off': 'The injection is switched off.',
      'injection-none': 'The fuel amount is 0%, so nothing was injected.',
      'injection-before': 'The fuel had not been injected yet.',
      'injection-missed': (angle) => `No fuel was injected in this compression. The crank had already passed the current injection angle, ${angle}.`,
      waiting: (angle) => `The fuel had been injected at ${angle}, but had not ignited yet.`,
      unlit: 'The injected fuel did not ignite.',
      lit: (angle, highest, lately = '') => `The fuel had already ignited${angle === null ? '' : ` at ${angle}`}. ${lately === '' ? '' : `${lately} `}The pressure rose to ${highest}.`,
    },
    worst: (words, ago, among, before, lost) =>
      `Of the last ${among} strokes, the ${strokeName(words)} ${ago === '1' ? 'just before this one' : `${ago} strokes ago`} lost the most: ${lost === null ? `all of its ${before}` : `${lost} out of ${before}`}.`,
    changed: {
      names: { throttle: 'throttle', amount: 'fuel amount', load: 'load', advance: 'spark advance', spark: 'spark', injection: 'injection' },
      timing: 'injection timing',
      spark: { on: 'on', off: 'off' },
      one: (name, from, to) => `${name}${from === null ? '' : ` from ${from}`} to ${to}`,
      all: (changes) => `Changed ${changes.join(', ')}. No time has passed.`,
    },
    spark: (angle, duration, mayKnock) =>
      duration === null ? `The spark fired at ${angle}, but there is almost no fuel to burn.` : `The spark fired at ${angle}. ${mayKnock ? 'Without knock, the' : 'The'} burn takes ${duration}.`,
    burnt: (angle, duration, isLit) => `The burn ended at ${angle}${duration === null ? '' : `, ${duration} after ${isLit ? 'the fuel ignited' : 'the spark'}`}.`,
    knock: {
      lit: (angle, left) => `At ${angle}, the ${left} of the mixture that the flame had not reached ignited by itself (knock).`,
      jumped: (from, to) => `The pressure jumped from ${from} to ${to}.`,
      level: 'The expansion lowered the pressure faster, so the pressure did not rise.',
      rising: (from, to) => `The pressure rose from ${from} to ${to} by the end of this section. The rest is still burning.`,
      burning: 'The rest is still burning.',
    },
    early: (angle, isBeforeSpark) => `${isBeforeSpark ? 'Before' : 'Without'} the spark, all of the mixture ignited by itself at ${angle}.`,
    injected: (angle, mass, air, lit) =>
      lit === null
        ? `At ${angle}, ${mass} of diesel fuel was injected into air at ${air}. The fuel is not burning yet.`
        : `At ${angle}, ${mass} of diesel fuel was injected. It ignited ${lit.angle === null ? '' : `${lit.angle} later, `}at ${lit.at}, after ${lit.time}. The air was at ${air} when the fuel was injected.`,
    lit: (angle, injected, delay, isBackward) =>
      `The fuel ignited at ${angle}${isBackward ? ', while the crank was turning backward' : ''}. ${waited(injected, delay)}`,
    lately: {
      lit: waited,
      early: (isBeforeSpark) => `${isBeforeSpark ? 'Before' : 'Without'} the spark, all of the mixture ignited by itself.`,
    },
    faint: 'There is almost no fuel to burn.',
    hydrogen: {
      lit: (angle, count) =>
        count === null ? `At ${angle}, the mixture touching the hot spot ignited.` : `The mixture touching the hot spot ignited ${count} times in this section, the last time at ${angle}.`,
      valve: { open: 'The intake valve is still open.', closing: 'The intake valve had not closed yet.', back: 'The intake valve is open.' },
      backfire: (from, to, mass) => `The pressure rose from ${from} to ${to}, and ${mass} of gas went back into the intake (backfire).`,
      jumped: (from, to) => `The pressure rose from ${from} to ${to}.`,
      rising: (to) => `The pressure rose to ${to} by the end of this section.`,
      faint: (mass) => `The gas that went back into the intake was ${mass}.`,
      low: (highest) => `The pressure reached only ${highest}, below atmospheric pressure, so no gas went back into the intake.`,
      kept: 'No gas went back into the intake.',
      returned: (mass) => `In this section, ${mass} of gas went back into the intake (backfire).`,
      injected: (angle, mass, from, to, air) => `The intake valve closed at ${angle}, and ${mass} of hydrogen was injected. The pressure rose from ${from} to ${to}. The ${air} of air was already in.`,
      closed: {
        port: (angle, air, share) => `The intake valve closed at ${angle}, with ${air} of air inside. Hydrogen takes up ${share} of the volume, which keeps that much air out.`,
        lit: (angle, air, share) => `The intake valve closed at ${angle}. The mixture had ignited during the intake and used up air, so ${air} of air is left. Hydrogen is ${share} of the volume.`,
        plain: (angle, air, share) => `The intake valve closed at ${angle}, with ${air} of air inside. Hydrogen is ${share} of the volume.`,
      },
      empty: (angle) => `The spark fired at ${angle}, but there is almost no hydrogen to burn.`,
      spent: 'It had already burned during the intake.',
      assumed: 'The temperature of the hot spot is an assumed value.',
      omitted: 'Flames spreading through the intake pipe, and ignition that comes too early after the intake valve closes, are not calculated.',
    },
    belt: {
      slip: (slip) => (slip === 0 ? 'The belt has not slipped.' : `The belt is ${teeth(slip)} ${slip > 0 ? 'late' : 'early'}.`),
      tooth: (angle) => `1 tooth is ${angle} of crank rotation.`,
      assumed: 'The angle of a tooth, the valve lift, and the shapes (closed valves flush with the roof, a flat piston) are assumed.',
      omitted: { start: 'The force of a collision and the motion after it are not calculated.', hit: 'The force of the collision and the motion after it are not calculated.' },
      hit,
      blocked: (canGoBack) => `A valve is touching the piston, so the crank cannot move. Changing the controls does not help. ${canGoBack ? 'Press “◀ Step Back”, or change' : 'Change'} the belt slip under “Rebuild” and start again.`,
      narrow: (angle, valve, clearance) => `At ${angle} in this section, the clearance between the ${valve} valve and the piston narrowed to ${clearance}.`,
      flow: {
        'drawn-back': (mass) => `The intake valve has not opened yet, so a net ${mass} of gas was drawn back in through the exhaust valve, which is still open.`,
        'pushed-back': (mass) => `The intake valve has not closed yet, so a net ${mass} of gas was pushed back into the intake.`,
        'let-out': (mass) => `The exhaust valve has already closed, and a net ${mass} of gas left through the intake valve, which has begun to open.`,
      },
      openedEarly: (angle, lead, pressure) => `At ${angle}, the exhaust valve opened partway through the expansion, ${lead} earlier than it would without the slip. The pressure is still ${pressure}. From here, gas that could still push the piston escapes.`,
    },
    unlit: {
      exhausted: (progress) => `The injected fuel never ignited. The ignition progress reached only ${progress}, and the fuel leaves unburned with the exhaust.`,
      turned: 'The crank turned back to 180°, where the compression begins, so the wait for ignition is over. The injected fuel remains unburned.',
    },
    passed: {
      'top-dead-center': (angle) => `The piston reached top dead center at ${angle}.`,
      'bottom-dead-center': (angle) => `The piston reached bottom dead center at ${angle}.`,
      'intake-open': (angle) => `The intake valve opened at ${angle}.`,
      'intake-close': (angle) => `The intake valve closed at ${angle}.`,
      'exhaust-open': (angle) => `The exhaust valve opened at ${angle}.`,
      'exhaust-close': (angle) => `The exhaust valve closed at ${angle}.`,
    },
    pressure: {
      doing: CYLINDERS.doing,
      gas: 'gas',
      burningGas: 'burning gas',
      up: (doing, from, to) => `${doing}, and the pressure rose from ${from} to ${to}.`,
      down: (doing, from, to) => `${doing}, and the pressure fell from ${from} to ${to}.`,
      same: (doing, at) => `${doing}, and the pressure stayed near ${at}.`,
    },
    torque: CYLINDERS.torque,
    energy: {
      alone: (angle, changed) => `Over these ${angle}, the energy of all the moving parts ${changed}.`,
      works: CYLINDERS.works,
      whole: (changed) => `The energy of all the moving parts ${changed}.`,
      gained: (amount, after) => `rose by ${amount}, to ${after}`,
      paid: (amount, after) => `fell by ${amount}, to ${after}`,
      same: (_, after) => `stayed at ${after}`,
    },
    standing: (speed, energy) => `The speed is ${speed}, and the energy (kinetic energy) is ${energy}.`,
    provisional: 'The cylinders from number 2 on start from assumed states. It takes dozens of cycles to settle.',
    knocking: { real: 'In a real engine, continued knock can cause damage.', omitted: 'This teaching tool does not calculate the pressure waves, the sound or the damage.' },
    governor: 'A real diesel has a governor that adjusts the fuel to hold the speed. This one has none, so the speed drops under load.',
    guide: 'Press “Step ▶” to turn the crank by 15°.',
    latest: {
      spark: (place, angle) => `Latest spark: ${place}at ${angle}.`,
      injection: (place, angle) => `Latest injection: ${place}at ${angle}.`,
      ignition: (place, angle) => `Latest ignition: ${place}at ${angle}.`,
      early: (place, angle) => `Latest auto-ignition: ${place}at ${angle}.`,
      knock: (place, angle) => `Latest knock: ${place}at ${angle}.`,
      unlit: (place, angle) => `Latest injection, which never ignited: ${place}at ${angle}.`,
      reversed: (place, angle) => `Latest reversal: ${place}at ${angle}.`,
      stopped: (place, angle) => `Latest stop: ${place}at ${angle}.`,
      'intake-ignition': (place, angle) => `Latest ignition during intake: ${place}at ${angle}.`,
      'hydrogen-injection': (place, angle) => `Latest hydrogen injection: ${place}at ${angle}.`,
      collision: (place, angle) => `Latest collision: ${place}at ${angle}.`,
    },
    firstStroke: 'This is the first stroke since you set it moving.',
    less: (amount) => `less than ${amount}`,
    events: (list) => `Events: ${list.join(', ')}`,
    event: (angle, name) => `${name} at ${angle}`,
    otherSpark: (n) => `spark in cylinder ${n}`,
    nextSpark: {
      after: (room) => `The 3 chambers are 360° of shaft rotation apart. ${room} fires next, 360° after this spark, if the shaft keeps turning with the same spark settings.`,
      beside: (spark, room) => `${spark} (next: ${room}, 360° later if it keeps turning)`,
    },
    eventNames: {
      'top-dead-center': 'top dead center',
      'bottom-dead-center': 'bottom dead center',
      'intake-open': 'intake valve opens',
      'intake-close': 'intake valve closes',
      'exhaust-open': 'exhaust valve opens',
      'exhaust-close': 'exhaust valve closes',
      spark: 'spark',
      'burn-end': 'burn ends',
      injection: 'fuel injection',
      'hydrogen-injection': 'hydrogen injection',
      ignition: 'auto-ignition',
      knock: 'knock',
      'intake-ignition': 'ignition during intake',
      reversed: 'reversal',
      stopped: 'stop',
      collision: 'collision',
    },
  },
  figures: {
    title: 'Large figure',
    names: { section: 'Cutaway', wave: 'Waveform', row: 'All cylinders', pv: 'PV diagram' },
    named: (figure, detail) => `${figure}: ${detail}`,
  },
  wave: {
    quantity: 'Vertical axis of the waveform',
    quantities: { torque: 'Net torque', pressure: 'Pressure', temperature: 'Temperature', speed: 'Speed' },
    withUnit: (name, unit) => `${name} (${unit})`,
    marks: { intake: 'Intake', exhaust: 'Exhaust', spark: 'Spark', injection: 'Injection' },
    ignitions: { ignition: 'Ignition', early: 'Auto-ignition', knock: 'Knock', intake: 'Intake ignition', injection: 'Hydrogen injection', collision: 'Collision' },
    shortIgnitions: { intake: 'Lit', injection: 'Injection' },
    waits: { lit: 'Ignition delay', waiting: 'Not lit yet', unlit: 'Never lit' },
    mark: (name, angle, isPast) => `${name} at ${angle}${isPast ? ' in the previous 720°' : ''}`,
    describe: (name, news) => [name, ...news].join(', '),
    shortStrokes: { intake: 'Int.', compression: 'Comp.', expansion: 'Exp.', exhaust: 'Exh.' },
    note: 'Bold line: the last 720°. Faint line: the 720° before that. ',
    torqueNote: 'Green torque turns the crank forward. Red torque turns it backward.',
    cylinderNote: (n) => `Thin blue line: the gas torque of cylinder ${n}.`,
  },
  row: {
    axis: 'Crank angle',
    shortStrokes: { intake: 'Int.', compression: 'Comp.', expansion: 'Exp.', exhaust: 'Exh.' },
    note: 'Click a cylinder to select it. ▼ marks the spark, and a flame marks burning. Heights follow the calculation. The spacing is schematic.',
    item: (n, stroke, isBurning, angle, spark) => `Cylinder ${n}: ${stroke}${isBurning ? ', burning' : ''}, cylinder angle ${angle}${spark === null ? '' : `, spark at crank angle ${spark}`}`,
  },
  pv: { atmosphere: 'Atmospheric pressure', note: 'Bold line: the last 720°. Faint line: the 720° before that.' },
  cutaway: {
    describe: (gas, news) => `Cutaway: ${[gas, ...news].join(', ')}`,
    intake: 'Intake',
    exhaust: 'Exhaust',
    shaft: 'Balancer',
    shake: 'Shake',
    reversed: 'Reversed',
    still: 'Speed 0',
    stopped: 'Stopped',
    delay: { title: 'Lit after', text: (angle, time) => (angle === null ? time : `${angle}, ${time}`) },
    knock: 'Knock',
    note: 'Lengths and motion follow the calculation. Thicknesses, valve motion, and the sizes of the flywheel and the weight are schematic.',
    enlarged: (isMulti) => (isMulti ? 'The small cylinder is enlarged to the size of the single cylinder.' : null),
    marks: 'So are the spray, flame and knock marks. Where ignition starts is not calculated.',
    hydrogenMarks: 'So are the nozzle, flame, injection and backflow marks. The red dot on the exhaust valve is the hot spot.',
    backfire: 'Backfire',
    hydrogen: 'Hydrogen',
    amount: (name, mass) => `${name} ${mass}`,
    belt: {
      note: 'Lengths and motion, including the valves, follow the calculation. A flat piston and closed valves flush with the roof are assumed. Thicknesses and the sizes of the flywheel and the weight are schematic. A very small clearance is drawn thicker, so read the numbers.',
      gap: (valve, clearance) => `${valve} valve clearance ${clearance}`,
      hit: (valves) => `${valveNames(valves)} hit the piston`,
    },
  },
  rotary: {
    describe: (rooms) => `Cutaway: ${rooms.join(' ')}`,
    room: (name, stroke, isBurning) => `${name}: ${stroke}${isBurning ? ', burning' : ''}.`,
    shortStrokes: { intake: 'Int.', compression: 'Comp.', expansion: 'Exp.', exhaust: 'Exh.' },
    intake: 'Intake port',
    exhaust: 'Exhaust port',
    note: 'The housing, the rotor, and the place and width of the exhaust port follow the calculation. The intake port is in the side wall. Its dotted edge is hidden behind the rotor. Its opening uses an assumed formula, so it does not match the area you see. The wall thickness, the number of teeth, and the plug are schematic. The flywheel and the weight are not drawn.',
  },
  valves: {
    title: 'Valves and piston',
    names: valveNames,
    lifts: { intake: 'Intake lift', exhaust: 'Exhaust lift' },
    clearance: 'Clearance',
    under: (amount) => `under ${amount}`,
    collision: 'Collision',
    collided: '(collision)',
  },
  settings: {
    names: {
      layout: 'Cylinder layout',
      inertia: 'Flywheel inertia',
      ratio: 'Compression ratio',
      octane: 'Octane number',
      wall: 'Wall temperature',
      supply: 'Fuel delivery',
      spot: 'Hot spot temperature',
      slip: 'Belt slip',
      mass: 'Reciprocating mass',
      weight: 'Counterweight',
      shaft: 'Balancer shaft',
      from: 'How it starts',
      rpm: 'Starting speed',
      throttle: 'Throttle',
      amount: 'Fuel amount',
      load: 'Load',
      advance: 'Spark advance',
      spark: 'Spark',
      injection: 'Injection',
    },
    timing: 'Injection timing',
    total: (name) => `${name} (total)`,
    rotorMass: 'Rotor mass',
    eitherMass: 'Reciprocating or rotor mass',
    layouts: { '1': 'Single', '2-360': 'Inline twin (360°)', '2-180': 'Inline twin (180°)', '4': 'Inline four', '6': 'Inline six', rotary: 'Rotary' },
    from: { running: 'Running', kick: 'Kick' },
    supplies: { port: 'Port injection', direct: 'Direct injection' },
    slip: (slip) => (slip === 0 ? 'No slip' : `${teeth(slip)} ${slip > 0 ? 'late' : 'early'}`),
    fromChoices: { running: 'Running (top of intake)', kick: 'Kick (start of compression)' },
    fromExhaust: 'Running (start of exhaust)',
    fromIntake: 'Running (start of intake)',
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
    of: { angle: (n) => `Cyl. ${n} angle`, pressure: (n) => `Cyl. ${n} pressure`, temperature: (n) => `Cyl. ${n} temp.` },
    flywheel: 'Energy left',
    flywheelNote: 'The kinetic energy of all the moving parts, including the piston, as a percentage of its value at the start of this cycle',
  },
  tabs: { title: 'Values', names: { values: 'Values', rebuild: 'Rebuild', compare: 'Before/after', vibration: 'Vibration' } },
  values: {
    accounts: 'Energy by stroke (J)',
    columns: ['Start', 'Gas', 'Friction, load', 'End'],
    columnsOf: ['Start', 'This cyl.', 'Other cyl.', 'Friction, load', 'End'],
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
    rotary: {
      title: 'Rotary',
      swept: 'Volume change of 1 chamber',
      sweptNote: 'The difference between its largest and smallest volume. 1 cc is 1 cm³.',
      drawn: 'Drawn in over 2 shaft turns',
      drawnNote: 'Found from the volumes, counting 1 chamber for each turn. The amount of gas actually drawn in depends on the throttle and the speed. In a four-stroke piston engine, the same count over 2 turns equals the displacement.',
      displacement: 'Displacement, as usually stated',
      displacementNote: 'Volume change of 1 chamber × number of rotors (1)',
    },
    totalGasTorque: 'Gas torque (total)',
    of: {
      gasTorque: (n) => `Cyl. ${n} gas torque`,
      volume: (n) => `Cyl. ${n} volume`,
      gasMass: (n) => `Cyl. ${n} gas mass`,
      fuelMass: (n) => `Cyl. ${n} fuel mass`,
    },
    ignition: {
      title: 'Auto-ignition',
      progress: 'Ignition progress',
      progressNote: 'At 100%, it ignites by itself.',
      delay: 'Ignition delay now',
      delayNote: 'Time for the ignition progress to go from 0% to 100% at the current pressure and temperature',
      long: '1 s or more',
      endGas: 'Unburned mixture',
      endGasNote: 'Temperature of the mixture the flame has not reached. Shown only while the flame is spreading.',
      knock: 'Knock strength',
      knockNote: 'The share left unburned at the latest knock in the last 720°',
      injected: 'Fuel injected',
      injectedNote: 'The actual amount of the latest injection in the last 720°',
      nothing: '—',
    },
    hydrogen: {
      title: 'Hydrogen',
      share: 'Hydrogen share',
      shareNote: 'The share of the gas volume in the chamber that is hydrogen',
      charge: 'Air at intake closing',
      chargeNote: 'The air in the chamber when the intake valve last closed in the last 720°',
      injected: (mass) => `hydrogen ${mass}`,
      lit: 'lit during intake',
      progress: 'Hot-spot ignition progress',
      progressNote: 'At 100%, it ignites. It advances only while the intake valve is open.',
      returned: 'Gas sent back by fire',
      returnedNote: 'Total gas that went back into the intake in the last 720° because of ignition during the intake',
    },
    valves: {
      clearanceNote: 'Between the piston and whichever valve is closer to it',
      narrowest: 'Narrowest in this section',
      narrowestNote: 'Where the clearance was narrowest in the latest section shown to its end',
    },
    omitted: {
      gasoline: 'This experiment does not calculate knock, or the clearance between the valves and the piston.',
      ignition: 'This experiment does not calculate the clearance between the valves and the piston.',
      hydrogen: 'This experiment does not calculate hydrogen knock, ignition that comes too early after the intake valve closes, or the clearance between the valves and the piston.',
      belt: 'This experiment does not calculate knock.',
      rotary:
        'This experiment does not calculate leaks past the apex and side seals, the slow spread of the flame through the long chamber, a second spark plug, changes in heat transfer caused by the gas flow, the recess in the rotor, or knock.',
    },
  },
  rebuild: {
    apply: 'Restart with these values',
    note: 'Nothing changes until you press this. The current controls carry over, and the current results stay under “Before/after”.',
    singleOnly: 'single cylinder only',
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
      seats: { piston: 'cylinder 1', rotary: 'chamber A' },
      at: (cycle, seat, words, angle, isReversed, ignition) =>
        `${cycle}, ${isReversed ? 'reversed' : 'stopped'} at ${angle} in the ${strokeName(words)}${seat === null ? '' : ` of ${seat}`}${ignition === null ? '' : ` (${ignition})`}`,
      collided: (cycle, words, angle) => `${cycle}, reached zero at ${angle} in the ${strokeName(words)}, just as a valve hit the piston`,
      ignition: {
        off: 'spark switched off',
        before: 'before the spark',
        missed: 'no spark, its angle had passed',
        after: 'after the spark',
        'injection-off': 'injection switched off',
        'injection-none': 'fuel amount 0%',
        'injection-before': 'before the injection',
        'injection-missed': 'no injection, its angle had passed',
        waiting: 'injected, not lit yet',
        unlit: 'never lit',
        lit: 'after ignition',
      },
    },
    knock: { name: 'Knock', knock: (angle, left) => `At ${angle} (${left} left)`, early: (angle) => `Auto-ignition at ${angle}`, none: 'None' },
    delay: {
      name: 'Ignition delay',
      lit: (injected, angle, delay) => `${injected} → ${angle} (${delay.angle === null ? '' : `${delay.angle}, `}${delay.time})`,
      exhausted: (progress) => `Never lit (progress ${progress})`,
      turned: 'Reversed before ignition',
      waiting: (injected) => `Not lit yet (injected at ${injected})`,
      none: 'No injection',
    },
    charge: {
      name: 'Air at intake closing',
      closed: (mass, rate, isLit) => `${mass} each time${isLit ? ' (ignited during intake)' : rate === null ? '' : ` (${rate} per second)`}`,
      open: 'Not closed',
    },
    backfire: {
      name: 'Backfire',
      returned: (count, highest, mass) => `${count === null ? 'Ignited before this range' : `Ignited ${count === '1' ? 'once' : `${count} times`}`}. Highest ${highest}, ${mass} sent back`,
      lit: (count, least) => `Ignited ${count === '1' ? 'once' : `${count} times`}. ${least === null ? 'No gas went back' : `No section sent back ${least} or more`}`,
      none: 'None',
    },
    valves: {
      hit: (cycle, words, angle, valves) => `${cycle}, ${valveNames(valves)} hit the piston at ${angle} in the ${strokeName(words)}`,
      apart: (clearance, valves) => `No collision. Narrowest in the last 720°: ${clearance} (${valveNames(valves)})`,
    },
    speed: 'Average speed',
    heat: {
      work: 'Burned heat turned into work',
      wall: 'Burned heat lost to the walls',
      little: 'Almost no heat was burned',
      note: 'Work here is what the gas does on the piston or the rotor, before it reaches friction and load. It includes the part that friction takes. The 2 shares do not add up to 100%. The rest is the energy carried in and out by the intake and exhaust, and the change in the energy left inside.',
    },
    pressure: 'Highest pressure',
    shake: 'Strongest shaking force',
    swing: 'Speed fluctuation (range ÷ average)',
    couples: { first: 'First-order couple', second: 'Second-order couple' },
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
    couples: 'Size of the couple',
    coupleNote: 'The couple shakes the mount by tilting it around the middle of the cylinder row. The cylinder spacing is an assumed value.',
    now: { vertical: 'Force now (up is positive)', horizontal: 'Force now (right is positive)', size: 'Size of the force now' },
    note: 'The arrow in the cutaway shows the force now. Its length is relative to the strongest force in the last 2 cycles. The torque reaction, which twists the mount, is not calculated.',
  },
};
