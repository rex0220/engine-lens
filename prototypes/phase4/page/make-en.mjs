// 英語の「概要」と「見どころ」は、いまの help-en.ts の文をそのまま使い、「なぜ」だけを足す。使い方: node --import ../../phase3b/hooks.mjs make-en.mjs > engines-en.ts
import { helpEn } from '../../../src/text/help-en.ts';
import { SAMPLE_IDS, MODELS } from '../../../src/samples/index.ts';
import { en } from '../../../src/text/en.ts';

const why = {
  'idle-1': 'The burned gas pushes hard only in the first half of the expansion stroke. In the intake stroke, the throttle is almost closed, so pulling the piston down takes energy.',
  'light-flywheel-1': 'The energy a flywheel stores is proportional to its inertia. Here the engine starts with only 27.4 J, one tenth of the standard. The intake stroke alone takes 23.1 J, and the rest runs out partway through the compression.',
  'kick-start-1': 'The energy is proportional to the square of the speed. At 500 rpm it is 51% of the energy at 700 rpm, which is not enough to get over the compression.',
  'early-spark-1': 'The crank is slow, so the gas has already finished burning at 344.1°, before the piston reaches top dead center. The burned gas pushes back against the rising piston, and the energy from a start at 700 rpm is not enough to get past it.',
  'balancer-1': 'First-order shaking repeats once per turn of the crank, so the counterweight and the balancer shaft, which turn at the speed of the crank, can cancel it. Second-order shaking repeats twice per turn, so these two cannot cancel it.',
  'knock-1': 'The gas that burns first squeezes the rest of the mixture and heats it, until its ignition delay runs out before the flame arrives. The higher the compression ratio, the hotter it gets. The higher the octane number, the longer the ignition delay.',
  'belt-1': 'The exhaust valve closes 75° late, so it is still wide open as the piston nears top dead center. The higher the compression ratio, the smaller the gap at top dead center, so fewer teeth are enough.',
  'twin-1': 'When the pistons move together, their shaking forces add up. At 180°, one piston goes up while the other goes down, so the first-order forces cancel, but they act at different places, and a couple that tilts the mount appears. The cylinders fire in turn, so the speed fluctuates less than with one.',
  'four-1': 'The strokes of the four cylinders are 180° apart, so one of them is expanding in every 180°. Energy is added just when it is being used, and the speed fluctuates less.',
  'six-1': 'The six pistons move in three pairs, 120° apart. The shaking of three evenly spaced pairs adds up to zero, both first and second order. The expansion strokes overlap without a gap, so the speed fluctuates the least of all the layouts here.',
  'diesel-idle-1': 'The higher the compression ratio, the hotter the compressed air. At 345° in cycle 1 it is at 574 ℃, and with a compression ratio of 10 it would be at 459 ℃. The injected fuel ignites once its ignition delay has run out.',
  'diesel-cold-1': 'The lower the temperature, the longer the ignition delay, and it grows steeply. With a compression ratio of 10, the [Ignition progress] gets only to 21% before the piston moves down and the gas cools, and then it stops rising.',
  'hydrogen-idle-1': 'Hydrogen is a light gas. It fills 29.5% of the volume of the mixture, where air could have been. With [Direct injection], hydrogen goes in when the intake valve closes, so the amount of air is not reduced.',
  'backfire-1': 'The hotter the hot spot, the shorter the ignition delay. At 600 ℃, it runs out while the intake valve is still open. The mixture burns before it is compressed, so none is left to push hard in the expansion stroke.',
  'rotary-1': 'The three chambers go through the same motion, each 360° of the output shaft behind the one before. So one of them fires in every turn. More of the heat is lost to the walls mainly because the walls of the chambers are large.',
};
// わけを「なぜ」へ移した所だけ、見どころを直す
const look = {
  'early-spark-1': 'the gas burns while the piston is still moving up, so the crank is pushed back hard and turns backward.',
  'twin-1': 'some first-order shaking remains in [Vibration]. Set [Cylinder layout] in [Rebuild] to [Inline twin (180°)], and the first-order shaking is gone, but a [First-order couple] appears instead.',
  'hydrogen-idle-1': 'the [Air at intake closing] in [Values] is 42.3 mg in cycle 1. Set [Fuel delivery] in [Rebuild] to [Direct injection], and it rises to 51.2 mg.',
};
const order = [...Object.values(MODELS)].flat(); const rows = Object.fromEntries(order.map((id) => [id, helpEn.start.experiments.rows.find(([name]) => name === `[${en.samples[id]}]`)]));
const about = {
  'diesel-idle-1': 'A single-cylinder engine turning slowly with a little diesel fuel injected. The compression ratio is 18, and there is no spark.',
  'rotary-1': 'A rotary engine turning slowly with the throttle almost closed. Its volume per two turns is almost the same as that of [Standard idle]. The amount of gas it actually draws in depends on the throttle and the speed.',
};
const told = Object.fromEntries(order.map((id) => { const text = look[id] ?? rows[id][2].replace('Look for: ', ''); return [id, { text: about[id] ?? rows[id][1], look: text[0].toUpperCase() + text.slice(1), why: why[id] }]; }));
if (order.length !== SAMPLE_IDS.length) throw new Error('実験の数が違います');
const all = {
  tab: 'Engines',
  intro: 'How the fuels differ, the strong and weak points of the five kinds of engine, what to look for in the fifteen experiments, and why it happens. Choose an experiment under [Experiment] next to the title.',
  contents: 'Contents', back: 'Contents',
  labels: { good: 'Strong points', weak: 'Weak points', real: 'In reality', look: 'What to look for', why: 'Why' },
  fuels: {
    heading: 'Comparing the fuels', item: 'Item', names: { gasoline: 'Gasoline', diesel: 'Diesel fuel', hydrogen: 'Hydrogen' },
    rows: [
      ['Drawn in', { gasoline: 'A mixture of air and gasoline', diesel: 'Only air', hydrogen: 'A mixture of air and hydrogen. Only air with [Direct injection]' }],
      ['How it ignites', { gasoline: 'By a spark', diesel: 'By itself, in air heated by compression', hydrogen: 'By a spark. It also ignites at a hot spot' }],
      ['Power set by', { gasoline: '[Throttle]', diesel: '[Fuel amount]', hydrogen: '[Throttle]' }],
      ['Standard compression ratio', { gasoline: '10', diesel: '18', hydrogen: '10' }],
      ['Air to burn 1 kg', { gasoline: '14.7 kg', diesel: '14.5 kg', hydrogen: '34.3 kg' }],
      ['Heat of 1 kg', { gasoline: '44 MJ', diesel: '42.5 MJ', hydrogen: '120 MJ' }],
      ['Burning time (3,000 rpm)', { gasoline: '50° of crank angle', diesel: 'Taken as the same as gasoline', hydrogen: '20° of crank angle' }],
    ],
    notes: [
      'These are the values this simulator calculates with. For every fuel, the gas receives 0.8 times the heat in the table. This 0.8 and the burning times are placeholders.',
      'Hydrogen gives the most heat per kilogram, but it is light and takes up space. For the same volume of mixture, it gives 12% less heat than gasoline.',
    ],
  },
  features: {
    single: { what: 'An engine that burns gasoline in one cylinder.', good: 'The simplest build. A smaller share of the heat is lost to the walls than when the same displacement is divided among several cylinders.', weak: 'It gets a hard push only once in two turns. The speed fluctuates a lot, and with too little energy it cannot get over the compression ([Light flywheel], [Kick start]).', real: 'Gasoline engines in cars have compression ratios of 9 to 13.' },
    multi: { what: 'Engines with the displacement of [Standard idle] divided equally among several cylinders.', good: 'The cylinders fire in turn, so the speed fluctuates less. When the pistons move out of step, they also cancel each other’s shaking ([Inline four], [Inline six]).', weak: 'The smaller the cylinders, the larger the share of the heat lost to the walls. In cycle 10 it is 56.3% in [Standard idle] and 65.5% in [Inline six].' },
    diesel: { what: 'Engines that draw in only air, compress it hard and inject diesel fuel into the hot air.', good: 'The power is set by the amount of fuel, so the intake is not throttled. In the intake stroke of cycle 1, pulling the piston down takes only 0.3 J, against 18.5 J in [Standard idle].', weak: 'The fuel does not ignite unless compression makes the air hot enough ([Cold start, low compression]).', real: 'A compression ratio of about 20 is common. The fuel economy is better than that of gasoline engines.' },
    hydrogen: { what: 'Engines that burn hydrogen instead of gasoline. A spark ignites it.', good: 'Hydrogen burns faster than gasoline. With [Direct injection], it does not reduce the air drawn in ([Hydrogen idle]).', weak: 'Mixed in the intake pipe, hydrogen takes up space that air could have used. It can also ignite at a hot spot during the intake ([Backfire]).', real: 'Burning hydrogen makes water, but at high temperatures the nitrogen in the air also turns into nitrogen oxides. Hydrogen engines usually run with about twice the air needed to burn the fuel.' },
    rotary: { what: 'An engine with a three-sided rotor turning inside a wall. The three chambers around it work in turn. It burns gasoline.', good: 'It has no piston moving back and forth, and no valves. The counterweight alone can cancel the force with which the rotor shakes the mount.', weak: 'More of the heat is lost to the walls than in a piston engine, mainly because the walls of the chambers are large ([Rotary idle]).', real: 'Rotary engines are known for a lower efficiency than piston engines. One reason is the heat lost to the large walls of the combustion chamber.' },
  },
  experiments: told, note: helpEn.start.experiments.note,
};
const write = (value, pad) => (typeof value === 'string' ? `'${value}'` : Array.isArray(value) ? `[\n${value.map((each) => `${pad}  ${write(each, `${pad}  `)},\n`).join('')}${pad}]` : `{\n${Object.entries(value).map(([key, each]) => `${pad}  ${/^\w+$/.test(key) ? key : `'${key}'`}: ${write(each, `${pad}  `)},\n`).join('')}${pad}}`);
if (JSON.stringify(all).includes("'")) throw new Error("' があります");
console.log(`import type { EnginesText } from './engines';\n\nexport const enginesEn: EnginesText = ${write(all, '')};`);
