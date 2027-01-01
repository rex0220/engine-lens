import type { EnginesText } from './engines';

export const enginesEn: EnginesText = {
  tab: 'Engines',
  intro: 'How the fuels differ, the strong and weak points of the five kinds of engine, what to look for in the fifteen experiments, and why it happens. Choose an experiment under [Experiment] next to the title.',
  contents: 'Contents',
  back: 'Contents',
  labels: {
    good: 'Strong points',
    weak: 'Weak points',
    real: 'In reality',
    look: 'What to look for',
    why: 'Why',
  },
  fuels: {
    heading: 'Comparing the fuels',
    item: 'Item',
    names: {
      gasoline: 'Gasoline',
      diesel: 'Diesel fuel',
      hydrogen: 'Hydrogen',
    },
    rows: [
      [
        'Drawn in',
        {
          gasoline: 'A mixture of air and gasoline',
          diesel: 'Only air',
          hydrogen: 'A mixture of air and hydrogen. Only air with [Direct injection]',
        },
      ],
      [
        'How it ignites',
        {
          gasoline: 'By a spark',
          diesel: 'By itself, in air heated by compression',
          hydrogen: 'By a spark. It also ignites at a hot spot',
        },
      ],
      [
        'Power set by',
        {
          gasoline: '[Throttle]',
          diesel: '[Fuel amount]',
          hydrogen: '[Throttle]',
        },
      ],
      [
        'Standard compression ratio',
        {
          gasoline: '10',
          diesel: '18',
          hydrogen: '10',
        },
      ],
      [
        'Air to burn 1 kg',
        {
          gasoline: '14.7 kg',
          diesel: '14.5 kg',
          hydrogen: '34.3 kg',
        },
      ],
      [
        'Heat of 1 kg',
        {
          gasoline: '44 MJ',
          diesel: '42.5 MJ',
          hydrogen: '120 MJ',
        },
      ],
      [
        'Burning time (3,000 rpm)',
        {
          gasoline: '50° of crank angle',
          diesel: 'Taken as the same as gasoline',
          hydrogen: '20° of crank angle',
        },
      ],
    ],
    notes: [
      'These are the values this simulator calculates with. For every fuel, the gas receives 0.8 times the heat in the table. This 0.8 and the burning times are placeholders.',
      'Hydrogen gives the most heat per kilogram, but it is light and takes up space. For the same volume of mixture, it gives 12% less heat than gasoline.',
    ],
  },
  features: {
    single: {
      what: 'An engine that burns gasoline in one cylinder.',
      good: 'The simplest build. A smaller share of the heat is lost to the walls than when the same displacement is divided among several cylinders.',
      weak: 'It gets a hard push only once in two turns. The speed fluctuates a lot, and with too little energy it cannot get over the compression ([Light flywheel], [Kick start]).',
      real: 'Gasoline engines in cars have compression ratios of 9 to 13.',
    },
    multi: {
      what: 'Engines with the displacement of [Standard idle] divided equally among several cylinders.',
      good: 'The cylinders fire in turn, so the speed fluctuates less. When the pistons move out of step, they also cancel each other’s shaking ([Inline four], [Inline six]).',
      weak: 'The smaller the cylinders, the larger the share of the heat lost to the walls. In cycle 10 it is 56.3% in [Standard idle] and 65.5% in [Inline six].',
    },
    diesel: {
      what: 'Engines that draw in only air, compress it hard and inject diesel fuel into the hot air.',
      good: 'The power is set by the amount of fuel, so the intake is not throttled. In the intake stroke of cycle 1, pulling the piston down takes only 0.3 J, against 18.5 J in [Standard idle].',
      weak: 'The fuel does not ignite unless compression makes the air hot enough ([Cold start, low compression]).',
      real: 'A compression ratio of about 20 is common. The fuel economy is better than that of gasoline engines.',
    },
    hydrogen: {
      what: 'Engines that burn hydrogen instead of gasoline. A spark ignites it.',
      good: 'Hydrogen burns faster than gasoline. With [Direct injection], it does not reduce the air drawn in ([Hydrogen idle]).',
      weak: 'Mixed in the intake pipe, hydrogen takes up space that air could have used. It can also ignite at a hot spot during the intake ([Backfire]).',
      real: 'Burning hydrogen makes water, but at high temperatures the nitrogen in the air also turns into nitrogen oxides. Hydrogen engines usually run with about twice the air needed to burn the fuel.',
    },
    rotary: {
      what: 'An engine with a three-sided rotor turning inside a wall. The three chambers around it work in turn. It burns gasoline.',
      good: 'It has no piston moving back and forth, and no valves. The counterweight alone can cancel the force with which the rotor shakes the mount.',
      weak: 'More of the heat is lost to the walls than in a piston engine, mainly because the walls of the chambers are large ([Rotary idle]).',
      real: 'Rotary engines are known for a lower efficiency than piston engines. One reason is the heat lost to the large walls of the combustion chamber.',
    },
  },
  experiments: {
    'idle-1': {
      text: 'A single-cylinder engine turning slowly with the throttle almost closed. The other gasoline experiments change some of its values.',
      look: 'From the start to the end of a stroke, the energy rises only in the expansion stroke and falls in the other three. The table in [Values] shows it for each stroke.',
      why: 'The burned gas pushes hard only in the first half of the expansion stroke. In the intake stroke, the throttle is almost closed, so pulling the piston down takes energy.',
    },
    'light-flywheel-1': {
      text: 'The flywheel has one tenth of the standard inertia.',
      look: 'In the first compression, the crank gets only as far as 327.8° before it is pushed back, and the spark has not fired yet.',
      why: 'The energy a flywheel stores is proportional to its inertia. Here the engine starts with only 27.4 J, one tenth of the standard. The intake stroke alone takes 23.1 J, and the rest runs out partway through the compression.',
    },
    'kick-start-1': {
      text: 'A kick sets a stopped engine moving. It passes the start of compression at 700 rpm, with the throttle fully open.',
      look: 'Whether it gets over the first compression. Set [Starting speed] to 500 in [Rebuild], and it does not: it reverses.',
      why: 'The energy is proportional to the square of the speed. At 500 rpm it is 51% of the energy at 700 rpm, which is not enough to get over the compression.',
    },
    'early-spark-1': {
      text: 'The same as [Kick start], but with a spark advance of 40° instead of 10°.',
      look: 'The gas burns while the piston is still moving up, so the crank is pushed back hard and turns backward.',
      why: 'The crank is slow, so the gas has already finished burning at 344.1°, before the piston reaches top dead center. The burned gas pushes back against the rising piston, and the energy from a start at 700 rpm is not enough to get past it.',
    },
    'balancer-1': {
      text: 'An engine turning at 3,000 rpm, with a balancer shaft to reduce the shaking.',
      look: 'Choose [Vibration], and you see that the first-order shaking is gone while the second order remains. Restore the balancer shaft in [Changed from the standard] and run again to see the shaking without it.',
      why: 'First-order shaking repeats once per turn of the crank, so the counterweight and the balancer shaft, which turn at the speed of the crank, can cancel it. Second-order shaking repeats twice per turn, so these two cannot cancel it.',
    },
    'knock-1': {
      text: 'An engine with the compression ratio raised to 13, the throttle fully open and a load on the crank. The octane number of the gasoline is 90.',
      look: 'At 379.8° in cycle 1, the 8.5% of the mixture that the flame has not reached ignites by itself. The pressure jumps from 5.80 MPa to 6.01 MPa. Set [Octane number] to 100 in [Rebuild], and this does not happen.',
      why: 'The gas that burns first squeezes the rest of the mixture and heats it, until its ignition delay runs out before the flame arrives. The higher the compression ratio, the hotter it gets. The higher the octane number, the longer the ignition delay.',
    },
    'belt-1': {
      text: 'An engine whose timing belt, which drives the valves, has slipped by 5 teeth, so the valves run late. It passes the start of the exhaust stroke at 1,500 rpm, with the throttle fully open and a load on the crank.',
      look: 'Right after the start, at 704.98° in cycle 1, the exhaust valve hits the piston. How many teeth it takes depends on the compression ratio. Set [Compression ratio] to 16 in [Rebuild], and 3 teeth are enough. Set it to 8, and not even the largest slip of 8 teeth makes them hit.',
      why: 'The exhaust valve closes 75° late, so it is still wide open as the piston nears top dead center. The higher the compression ratio, the smaller the gap at top dead center, so fewer teeth are enough.',
    },
    'twin-1': {
      text: 'The displacement of [Standard idle] divided equally between two small cylinders. The two pistons move up and down together, and the cylinders fire in turn, 360° apart.',
      look: 'Some first-order shaking remains in [Vibration]. Set [Cylinder layout] in [Rebuild] to [Inline twin (180°)], and the first-order shaking is gone, but a [First-order couple] appears instead.',
      why: 'When the pistons move together, their shaking forces add up. At 180°, one piston goes up while the other goes down, so the first-order forces cancel, but they act at different places, and a couple that tilts the mount appears. The cylinders fire in turn, so the speed fluctuates less than with one.',
    },
    'four-1': {
      text: 'The same displacement divided among four cylinders. Every 180°, one of them starts its expansion stroke.',
      look: 'While the selected cylinder compresses its gas, another cylinder is expanding and adds energy. The table in [Values] shows them separately, as [This cyl.] and [Other cyl.].',
      why: 'The strokes of the four cylinders are 180° apart, so one of them is expanding in every 180°. Energy is added just when it is being used, and the speed fluctuates less.',
    },
    'six-1': {
      text: 'The same displacement divided among six cylinders. They fire every 120°, so the next cylinder starts to expand before the one before it has finished.',
      look: 'Choose [Vibration], and you see that the cylinders cancel each other’s shaking, both first and second order.',
      why: 'The six pistons move in three pairs, 120° apart. The shaking of three evenly spaced pairs adds up to zero, both first and second order. The expansion strokes overlap without a gap, so the speed fluctuates the least of all the layouts here.',
    },
    'diesel-idle-1': {
      text: 'A single-cylinder engine turning slowly with a little diesel fuel injected. The compression ratio is 18, and there is no spark.',
      look: 'In cycle 1, the fuel injected at 350° ignites 4.8° later, at 354.8°. It takes 0.86 ms. This delay appears in the [Cutaway] and in the [Pressure] of the [Waveform].',
      why: 'The higher the compression ratio, the hotter the compressed air. At 345° in cycle 1 it is at 574 ℃, and with a compression ratio of 10 it would be at 459 ℃. The injected fuel ignites once its ignition delay has run out.',
    },
    'diesel-cold-1': {
      text: 'A kick sets a cold diesel engine moving. The compression ratio is only 10.',
      look: 'At the injection in cycle 1, the air is at 318 ℃. The injected fuel never ignites, and in time the engine stops. Set [Compression ratio] to 18 in [Rebuild], and the fuel ignites from the very first time.',
      why: 'The lower the temperature, the longer the ignition delay, and it grows steeply. With a compression ratio of 10, the [Ignition progress] gets only to 21% before the piston moves down and the gas cools, and then it stops rising.',
    },
    'hydrogen-idle-1': {
      text: 'An engine that burns hydrogen and turns slowly. The hydrogen mixes with the air in the intake pipe before it is drawn in. The spark fires 5° before top dead center.',
      look: 'The [Air at intake closing] in [Values] is 42.3 mg in cycle 1. Set [Fuel delivery] in [Rebuild] to [Direct injection], and it rises to 51.2 mg.',
      why: 'Hydrogen is a light gas. It fills 29.5% of the volume of the mixture, where air could have been. With [Direct injection], hydrogen goes in when the intake valve closes, so the amount of air is not reduced.',
    },
    'backfire-1': {
      text: 'A hydrogen engine with the throttle fully open and a load on the crank. The hot spot is at 600 ℃, hotter than the 400 ℃ of [Hydrogen idle].',
      look: 'At 31.2° in cycle 1, the mixture ignites although the intake valve is open, and 7.8 mg of gas goes back into the intake by 45°. This keeps happening, the engine gives no power, and it stops in cycle 13. Set [Fuel delivery] to [Direct injection], and it does not happen as long as the spark is on.',
      why: 'The hotter the hot spot, the shorter the ignition delay. At 600 ℃, it runs out while the intake valve is still open. The mixture burns before it is compressed, so none is left to push hard in the expansion stroke.',
    },
    'rotary-1': {
      text: 'A rotary engine turning slowly with the throttle almost closed. Its volume per two turns is almost the same as that of [Standard idle]. The amount of gas it actually draws in depends on the throttle and the speed.',
      look: 'Choose [Strokes], and you see the three chambers going through different strokes at the same time. Every 360° of the output shaft, one of them fires. Change the [Cylinder layout] in [Rebuild] to compare it with a piston engine.',
      why: 'The three chambers go through the same motion, each 360° of the output shaft behind the one before. So one of them fires in every turn. More of the heat is lost to the walls mainly because the walls of the chambers are large.',
    },
  },
  note: 'The dimensions, the friction and other values, and the spacing of the cylinders, are placeholders of a realistic order of magnitude. How easily the engine knocks is set with a placeholder too. So are the burning speed of hydrogen and the temperature of the hot spot. The angle of a belt tooth, the valve lift and the shapes of the valves and the piston are assumed as well. For the rotary, so are the mass of the rotor, the shape of its sides, the port timing and the way the intake port opens. They do not reproduce a real engine.',
};
