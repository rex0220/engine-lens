import type { HelpTexts } from './help';

// 使い方の案内の文の英語。鍵の意味と、文の中の印は help.ts と help-ja.ts にある。

export const helpEn: HelpTexts = {
  open: 'Help',
  title: 'Help',
  close: 'Close',
  tabList: 'Help topics',
  tabs: { start: 'Getting started', screen: 'The screen', moving: 'Controls', parts: 'Parts', words: 'Terms' },
  readme: 'More details (README)',
  newTab: '(opens in a new tab)',
  start: {
    intro: 'See how the push of the gas on the piston becomes rotation, 15° of crank angle at a time. Try these steps in order.',
    before: 'If you have just opened the page, you are ready to start. If the engine has already moved, or if you opened a shared URL, choose any other experiment under [Experiment] next to the title, and then choose [Standard idle] again. The [Speed] and your choice of figure stay as they are.',
    steps: [
      ['Press [Step]', 'The crank turns by 15° and the piston starts to move down. [What is happening] tells you what went on in between.'],
      ['Press [Next stroke] four times', 'You go to the end of each stroke in turn: [Intake], [Compression], [Expansion] and [Exhaust]. The crank has now turned twice, which makes one cycle. The color and the name of the gas change with each stroke.'],
      ['Press [Spark] next to [Just before], then [Step]', 'You go back to just before the spark, at 345°, and see it fire at 350°. Press [Step] again, and the burning gas pushes the piston down.'],
      ['Press [Step Back]', 'You return to the record before this one. You can go all the way back to the start.'],
      ['Press [Run], wait a little, then press [Pause]', 'The engine keeps moving until you stop it. Change how fast with [Speed].'],
      ['Choose [Waveform]', 'You see a line of the [Net torque]. If you see another line, choose [Net torque]. The only strong push in the direction of rotation comes in the first half of the expansion stroke. The rest of the time, the crank turns mostly on the energy stored in the flywheel.'],
      ['Choose [Light flywheel] under [Experiment] and press [Run]', 'There is not enough energy. The crank is pushed back partway through the first compression and turns backward. After rocking to and fro, it stops in about 15 seconds if the [Speed] is 1/50.'],
      ['Press [Restore and restart] in [Changed from the standard], then [Run]', 'The flywheel inertia is back to the standard. This time the crank gets over compression and keeps turning. Choose [Before/after] to see the results next to those of the light flywheel.'],
    ],
    experiments: {
      heading: 'What to look for in the five experiments',
      rows: [
        ['[Standard idle]', 'An engine turning slowly with the throttle almost closed. The other experiments change some of its values.', 'Look for: from the start to the end of a stroke, the energy rises only in the expansion stroke and falls in the other three. The table in [Values] shows it for each stroke.'],
        ['[Light flywheel]', 'The flywheel has one tenth of the standard inertia.', 'Look for: in the first compression, the crank gets only as far as 327.8° before it is pushed back, and the spark has not fired yet.'],
        ['[Kick start]', 'A kick sets a stopped engine moving. It passes the start of compression at 700 rpm, with the throttle fully open.', 'Look for: whether it gets over the first compression. Set [Starting speed] to 500 in [Rebuild], and it does not: it reverses.'],
        ['[Spark too early]', 'The same as [Kick start], but with a spark advance of 40° instead of 10°.', 'Look for: the gas burns while the piston is still moving up, so the crank is pushed back hard and turns backward.'],
        ['[Balancer shaft]', 'An engine turning at 3,000 rpm, with a balancer shaft to reduce the shaking.', 'Look for: choose [Vibration], and you see that the first-order shaking is gone while the second order remains. Restore the balancer shaft in [Changed from the standard] and run again to see the shaking without it.'],
      ],
      note: 'The dimensions, the friction and other values are placeholders of a realistic order of magnitude. They do not reproduce a real engine.',
    },
    notes: [
      'The engine does not stop while this help is open. Close it to try a step, then open it again to go on from where you were.',
      'On a narrow screen, all controls except [Run], [Step Back], [Step] and [Next stroke] appear when you press [More controls].',
      'If your device is set to reduce motion, you see only the results, not the motion in between.',
    ],
  },
  screen: [
    {
      heading: 'Explanation and figures',
      rows: [
        ['[What is happening]', 'The heading gives the cycle, the stroke and the angles. The text says what happened in between, or what you changed with a control. It is at the upper right on a wide screen, and above the figure on a narrow one.'],
        ['[Cutaway]', 'The piston, the crank and the rest are drawn at the calculated angle. The color of the gas changes with each stroke, and [Burning] appears while it burns. In the section where the spark fires, a mark appears at the tip of the spark plug.'],
        ['[Waveform]', 'Across is the crank angle: one cycle, from 0° at the left end to 720° at the right end. Up is the [Net torque], [Pressure], [Temperature] or [Speed], as you choose. The bold line covers the last 720°, and the faint line the 720° before that. The marks along the top show when the valves are open and the angle of the spark.'],
        ['[PV diagram]', 'Across is the volume of the gas, and up is its pressure. The line goes round once per cycle. The higher the expansion line runs above the compression line, the more work the gas gives. The area between the exhaust and intake lines is the opposite: work used to replace the gas.'],
      ],
      note: 'Choose one figure to see it large. The other two appear small (not on a narrow screen). In the cutaway, the thicknesses of the parts, how far the valves move, the sizes of the flywheel and the weights, and the position of the balancer shaft are schematic.',
    },
    {
      heading: 'Values',
      rows: [
        ['[Changed from the standard]', 'Lists every value that differs from [Standard idle]. The buttons restore them one by one.'],
        ['[Meters]', '[Angle], [Speed], [Pressure], [Temperature], [Net torque] and [Energy left] at the same moment as the figures. The speed is negative while the crank turns backward. [Energy left] compares the energy now with the start of this cycle, in percent.'],
        ['[Values]', 'For each stroke, how much energy the gas added and how much friction and load used. The gas torque, the volume, the masses of gas and fuel and more are shown too.'],
        ['[Rebuild]', 'Change how the engine is built and how it starts.'],
        ['[Before/after]', 'Puts the results from before the last rebuild next to the current ones: the speed, the highest pressure, where the speed reached zero and more.'],
        ['[Vibration]', 'The force that shakes the mount of the engine. While this is chosen, an arrow in the cutaway shows the force at that moment.'],
      ],
    },
  ],
  moving: [
    {
      heading: 'Going forward',
      rows: [
        ['[Step]', 'Goes one record forward, to the next 15° mark. If the speed reaches zero on the way, it ends there. While the crank turns backward, the angle goes down.'],
        ['[Next stroke]', 'Goes to the next top or bottom dead center. If the speed reaches zero on the way, it ends there.'],
        ['[Run], [Pause]', 'One keeps the engine moving, and the other stops it. They take turns in the same place.'],
        ['[Speed]', 'How fast [Run] goes: 1/10, 1/50 or 1/200 of real speed.'],
        ['[10 cycles], [100 cycles]', 'Calculates them all at once and shows only the result. If the speed reaches zero, it ends there. Press [Stop] to end it earlier.'],
      ],
    },
    {
      heading: 'Going back',
      rows: [
        ['[Step Back]', 'Undoes the last move or the last change of a control.'],
        ['[History]', 'Move the slider to go to an earlier record.'],
        ['[Just before]', 'Press [Stop], [Reversal] or [Spark] to go back to just before the section where it happened. Then press [Step] to see that moment again.'],
        ['After going back', '[Step] and [Run] follow the records that are still there. At a record where you changed a control, the angle stays the same and only the control changes. If you change a control after going back, the later records are lost and the engine goes on from that point.'],
      ],
      note: 'The newest 100,000 records are kept. That is about 2,000 cycles.',
    },
    {
      heading: 'Controls and rebuilding',
      rows: [
        ['[Throttle], [Load], [Spark advance], [Spark on]', 'Controls you can change even while the engine is moving. A slider takes effect where you let it go. No time passes, and [Step Back] undoes it.'],
        ['[Rebuild]', 'Things you cannot swap while the engine is moving, such as the flywheel inertia and the compression ratio. Enter the values and press [Restart with these values] to begin from the start with the new engine. The current throttle, load and other controls carry over.'],
        ['[Restore], [Restore and restart]', 'Buttons in [Changed from the standard]. [Restore] puts a control back on the spot. [Restore and restart] puts back a part of the build or a starting value, and begins from the start.'],
        ['[Reset]', 'Returns the same engine to its initial state. The history is lost. If you opened a shared URL, you also go to the initial state, not to the state in the URL.'],
      ],
    },
    {
      heading: 'Showing someone else',
      rows: [['[Copy URL]', 'Copies a URL that opens the current state. On a narrow screen, it is the button with a chain link. The other person sees the same engine at the same angle, with the same figure chosen. The language and the speed of [Run] stay as they have them.']],
    },
    {
      heading: 'What is lost when you reload',
      rows: [
        ['When you reload', 'If you close or reload the page, you return to the start of [Standard idle]. If you opened a shared URL and have not chosen an experiment or rebuilt the engine since, you return to the state in that URL. To keep a state, make a URL with [Copy URL].'],
        ['Kept in the URL', 'The experiment, the rebuilt values, the current state and the view of the figures. If there is an earlier record when you copy the URL, the one just before is kept too, and you can go back only once with [Step Back] after opening the URL. If there is none, as at the initial state, you cannot go back.'],
        ['Not kept even in the URL', 'The history before that, and the [Before] results in [Before/after].'],
        ['Kept without a URL', 'Your choice of Japanese or English, if the browser allows the page to store it.'],
      ],
    },
  ],
  parts: [
    {
      heading: 'Taking in the gas and burning it',
      rows: [
        ['Cylinder', 'The tube the piston moves in. The gas burns in the small space left above the piston.'],
        ['[Intake] valve', 'Lets in the gas, a mixture of air and fuel. It is at the upper left of the cutaway.'],
        ['Spark plug', 'Sets fire to the gas with a spark. It is between the two valves in the cutaway.'],
        ['[Exhaust] valve', 'Lets out the burnt gas. It is at the upper right of the cutaway.'],
      ],
    },
    {
      heading: 'Turning the push into rotation',
      rows: [
        ['Piston', 'Moves up and down in the cylinder. The expanding gas pushes it down. In the other strokes, it is the piston that draws in or pushes the gas.'],
        ['Connecting rod', 'The rod between the piston and the crank. It links straight motion with rotation.'],
        ['Crank', 'The shaft that turns. It turns once for each trip of the piston down and up.'],
        ['Flywheel', 'A heavy disk that turns with the crank. It stores the energy received in the expansion stroke and keeps the crank turning through the other three. In the cutaway, it is the large circle behind the crank.'],
      ],
    },
    {
      heading: 'Reducing the shaking',
      rows: [
        ['[Counterweight]', 'A weight on the crank, on the side opposite the connecting rod. It reduces the vertical shaking, but on its own it causes some horizontal shaking instead.'],
        ['[Balancer shaft]', 'A second shaft with a weight on it. It turns as fast as the crank but in the opposite direction. When it is set to the same percentage as the [Counterweight], their horizontal shaking cancels out. With both at 50%, the vertical first-order shaking is gone too. With different percentages, some horizontal shaking remains. In the [Balancer shaft] experiment, it is to the left of the crank in the cutaway.'],
      ],
    },
  ],
  words: [
    {
      heading: 'Motion',
      rows: [
        ['Stroke', 'One trip of the piston from the very top to the very bottom, or back up. The crank makes half a turn, 180°.'],
        ['Cycle', 'One round of the four strokes: intake, compression, expansion and exhaust. The crank turns twice, 720°. The angle counts from 0° at the start of intake.'],
        ['Top and bottom dead center', 'The points where the piston is at the very top and at the very bottom.'],
        ['Reversal', 'The crank starts to turn backward, pushed back by the compressed gas, for example. On an engine with a kick starter, the pedal kicks back.'],
      ],
    },
    {
      heading: 'Controls and build',
      rows: [
        ['[Spark advance]', 'How many degrees before top dead center the spark fires. At 10°, it fires at 350°. Burning takes time, so the gas is lit a little early.'],
        ['[Throttle]', 'How far the intake passage is open. The more it opens, the more gas gets in and the harder it pushes.'],
        ['[Load]', 'The torque on the crank from whatever the engine drives. It works against the rotation.'],
        ['[Compression ratio]', 'The volume at bottom dead center divided by the volume at top dead center. At 10, the gas is squeezed into one tenth of the space.'],
      ],
    },
    {
      heading: 'Torque and energy',
      rows: [
        ['Torque', 'How strongly something turns a shaft, in N·m (newton meters).'],
        ['[Net torque]', 'The torque from the gas plus the torques of friction and load, which work against the rotation. Positive pushes forward, and negative pushes backward.'],
        ['Energy', 'Here, the kinetic energy of the moving parts, in J (joules). Most of it is in the flywheel.'],
        ['Inertia', 'How hard it is to change the speed of a turning part. The larger the inertia of the flywheel, the more energy it stores at the same speed.'],
        ['[PV diagram]', 'A drawing of the pressure (P) and the volume (V) of the gas over a whole cycle. The area inside the line shows the work. Where the line goes round clockwise, it is work the gas does on the piston. Where it goes round counterclockwise, it is work the piston does on the gas, and it is subtracted.'],
      ],
    },
    {
      heading: 'Shaking',
      rows: [
        ['First order', 'Shaking that comes once per turn, because the piston moves up and down. It is gone when the [Counterweight] and the [Balancer shaft] are both at 50%.'],
        ['Second order', 'A smaller shaking that comes twice per turn, because the connecting rod tilts. Weights that turn at the speed of the crank cannot cancel it.'],
      ],
    },
  ],
};
