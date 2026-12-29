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
      ['Choose [Standard idle] under [Experiment] and press [10 cycles]', 'The engine goes 10 cycles ahead, still with one cylinder. When you rebuild it next, these results become the [Before] column of [Before/after].'],
      ['Set [Cylinder layout] in [Rebuild] to [Inline four], press [Restart with these values], then press [10 cycles] again', 'The same displacement is now divided among four cylinders. Choose [Before/after]: the [Speed fluctuation (range ÷ average)] is about one third of that with one cylinder. While one cylinder compresses its gas, another is expanding and adds energy.'],
      ['Choose [Knocking] under [Experiment] and press [10 cycles]', 'Every time the gas burns, the mixture that the flame has not reached ignites by itself. Choose [Values]: the [Knock strength] is the share that was still unburned at that moment.'],
      ['Press [Restore and restart] for the [Octane number] in [Changed from the standard], then press [10 cycles] again', 'This gasoline does not ignite by itself so easily, and the engine no longer knocks. Choose [Before/after] and compare the [Knock] row. In the [After] column, it is [None].'],
      ['Choose [Cold start, low compression] under [Experiment] and press [10 cycles]', 'This is a cold diesel engine. Even when it is compressed, the air does not get hot enough, and the injected fuel never ignites. That is why [Ignition] under [Just before] stays grayed out.'],
      ['Press [Restore and restart] for the [Compression ratio] in [Changed from the standard], then press [10 cycles] again', 'The compression ratio goes up from 10 to 18. The first injection ignites just after top dead center, and the engine keeps running. The [Ignition delay] row in [Before/after] shows the angles of the injection and the ignition.'],
      ['Choose [Backfire] under [Experiment] and press [10 cycles]', 'This engine burns hydrogen. While the intake valve is still open, the mixture touching the hot spot ignites, and burning gas goes back into the intake. Press [Backfire] next to [Just before] three times, then [Step], to see this happen. The mixture ignites at 122.5°, and 8.8 mg of gas goes back.'],
      ['Set [Fuel delivery] in [Rebuild] to [Direct injection], press [Restart with these values], then press [10 cycles] again', 'The engine now draws in only air, and the hydrogen is injected into the cylinder after the intake valve has closed. There is nothing to burn in the air it draws in, so nothing ignites during the intake as long as the spark is on. Choose [Before/after] and compare the [Backfire] row. In the [After] column, it is [None].'],
      ['Press [Restore and restart] for the [Fuel delivery] and then for the [Hot spot temperature] in [Changed from the standard], then press [10 cycles] again', 'The engine is back to [Port injection], but the hot spot goes down from 600 ℃ to 400 ℃, so the mixture no longer ignites during the intake. In [Before/after], the [Air at intake closing] is less than with [Direct injection]. The hydrogen takes up space and keeps that much air out.'],
      ['Choose [Belt slip] under [Experiment] and press [Next stroke]', 'This is a gasoline engine again. The belt that drives the valves has slipped, and they run 5 teeth late. At 704.98° in the exhaust stroke, the rising piston hits the exhaust valve, which has not closed yet, and the run ends there. In the [Cutaway], a red × marks the valve that was hit.'],
      ['Press [Restore and restart] for the [Belt slip] in [Changed from the standard], then press [100 cycles]', 'The engine is back to [No slip]. The valves do not hit the piston, and the engine keeps running. Choose [Before/after]: the [Valves and piston] row shows the angle of the hit next to the smallest clearance, 7.00 mm.'],
      ['Set [Belt slip] in [Rebuild] to [1 tooth late], press [Restart with these values], then press [100 cycles] again. Go on to [2 teeth late] and [3 teeth late] in the same way', 'In [Before/after], 1 tooth only takes the [Average speed] from 1,560 rpm to 1,556 rpm, but 2 teeth bring it down to 1,207 rpm. With 3 teeth, the crank is pushed back in the compression of cycle 53 and reverses. The clearance shrinks with each tooth, too: 0.73 mm is left at 4 teeth, and at 5 teeth the valve hits.'],
    ],
    experiments: {
      heading: 'What to look for in the fourteen experiments',
      rows: [
        ['[Standard idle]', 'A single-cylinder engine turning slowly with the throttle almost closed. The other gasoline experiments change some of its values.', 'Look for: from the start to the end of a stroke, the energy rises only in the expansion stroke and falls in the other three. The table in [Values] shows it for each stroke.'],
        ['[Light flywheel]', 'The flywheel has one tenth of the standard inertia.', 'Look for: in the first compression, the crank gets only as far as 327.8° before it is pushed back, and the spark has not fired yet.'],
        ['[Kick start]', 'A kick sets a stopped engine moving. It passes the start of compression at 700 rpm, with the throttle fully open.', 'Look for: whether it gets over the first compression. Set [Starting speed] to 500 in [Rebuild], and it does not: it reverses.'],
        ['[Spark too early]', 'The same as [Kick start], but with a spark advance of 40° instead of 10°.', 'Look for: the gas burns while the piston is still moving up, so the crank is pushed back hard and turns backward.'],
        ['[Balancer shaft]', 'An engine turning at 3,000 rpm, with a balancer shaft to reduce the shaking.', 'Look for: choose [Vibration], and you see that the first-order shaking is gone while the second order remains. Restore the balancer shaft in [Changed from the standard] and run again to see the shaking without it.'],
        ['[Knocking]', 'An engine with the compression ratio raised to 13, the throttle fully open and a load on the crank. The octane number of the gasoline is 90.', 'Look for: at 379.8° in cycle 1, the 8.5% of the mixture that the flame has not reached ignites by itself. The pressure jumps from 5.80 MPa to 6.01 MPa. Set [Octane number] to 100 in [Rebuild], and this does not happen.'],
        ['[Belt slip]', 'An engine whose timing belt, which drives the valves, has slipped by 5 teeth, so the valves run late. It passes the start of the exhaust stroke at 1,500 rpm, with the throttle fully open and a load on the crank.', 'Look for: right after the start, at 704.98° in cycle 1, the exhaust valve hits the piston. How many teeth it takes depends on the compression ratio. Set [Compression ratio] to 16 in [Rebuild], and 3 teeth are enough. Set it to 8, and not even the largest slip of 8 teeth makes them hit.'],
        ['[Inline twin]', 'The displacement of [Standard idle] divided equally between two small cylinders. The two pistons move up and down together, and the cylinders fire in turn, 360° apart.', 'Look for: the pistons move together, so some first-order shaking remains in [Vibration]. Set [Cylinder layout] in [Rebuild] to [Inline twin (180°)], and the first-order shaking is gone, but a [First-order couple] appears instead.'],
        ['[Inline four]', 'The same displacement divided among four cylinders. Every 180°, one of them starts its expansion stroke.', 'Look for: while the selected cylinder compresses its gas, another cylinder is expanding and adds energy. The table in [Values] shows them separately, as [This cyl.] and [Other cyl.].'],
        ['[Inline six]', 'The same displacement divided among six cylinders. They fire every 120°, so the next cylinder starts to expand before the one before it has finished.', 'Look for: choose [Vibration], and you see that the cylinders cancel each other’s shaking, both first and second order.'],
        ['[Diesel idle]', 'An engine that draws in only air, compresses it hard and injects diesel fuel into the hot air. The compression ratio is 18, and there is no spark.', 'Look for: in cycle 1, the fuel injected at 350° ignites 4.8° later, at 354.8°. It takes 0.86 ms. This delay appears in the [Cutaway] and in the [Pressure] of the [Waveform].'],
        ['[Cold start, low compression]', 'A kick sets a cold diesel engine moving. The compression ratio is only 10.', 'Look for: at the injection in cycle 1, the air is at 318 ℃. The injected fuel never ignites, and in time the engine stops. Set [Compression ratio] to 18 in [Rebuild], and the fuel ignites from the very first time.'],
        ['[Hydrogen idle]', 'An engine that burns hydrogen and turns slowly. The hydrogen mixes with the air in the intake pipe before it is drawn in. The spark fires 5° before top dead center.', 'Look for: in cycle 1, the [Air at intake closing] in [Values] is 42.3 mg. Set [Fuel delivery] to [Direct injection] in [Rebuild], and it goes up to 51.2 mg, because the hydrogen no longer takes up space that the air could fill.'],
        ['[Backfire]', 'A hydrogen engine with the throttle fully open and a load on the crank. The hot spot is at 600 ℃, hotter than the 400 ℃ of [Hydrogen idle].', 'Look for: at 31.2° in cycle 1, the mixture ignites although the intake valve is open, and 7.8 mg of gas goes back into the intake by 45°. This keeps happening, the engine gives no power, and it stops in cycle 13. Set [Fuel delivery] to [Direct injection], and it does not happen as long as the spark is on.'],
      ],
      note: 'The dimensions, the friction and other values, and the spacing of the cylinders, are placeholders of a realistic order of magnitude. How easily the engine knocks is set with a placeholder too. So are the burning speed of hydrogen and the temperature of the hot spot. The angle of a belt tooth, the valve lift and the shapes of the valves and the piston are assumed as well. They do not reproduce a real engine.',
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
        ['[Cutaway]', 'The piston, the crank and the rest are drawn at the calculated angle. The color of the gas changes with each stroke, and [Burning] appears while it burns. In the section where the spark fires, a mark appears at the tip of the spark plug. With two or more cylinders, the selected one is enlarged to the size of the single cylinder.'],
        ['[Waveform]', 'Across is the crank angle: one cycle, from 0° at the left end to 720° at the right end. With two or more cylinders, it is the angle of the selected one. Up is the [Net torque], [Pressure], [Temperature] or [Speed], as you choose. The bold line covers the last 720°, and the faint line the 720° before that. The marks along the top show when the valves are open and the angle of the spark. With two or more cylinders, a thin blue line over the [Net torque] shows the gas torque of the selected one.'],
        ['[All cylinders]', 'Appears with two or more cylinders. The upper part shows all of them from the side, with the height of each piston and its current stroke. The lower part lists one cycle for each cylinder. Across is the crank angle, the vertical line is the current angle, and ▼ marks the spark. Click a cylinder to select it.'],
        ['[PV diagram]', 'Across is the volume of the gas, and up is its pressure. The line goes round once per cycle. The higher the expansion line runs above the compression line, the more work the gas gives. The area between the exhaust and intake lines is the opposite: work used to replace the gas.'],
      ],
      note: 'Choose one figure to see it large. As many of the others as fit appear small (not on a narrow screen). When the waveform is small or not tall enough, the marks along the top are left out. In the cutaway, the thicknesses of the parts, the sizes of the flywheel and the weights, and the position of the balancer shaft are schematic. So is the spacing of the cylinders in [All cylinders], and so is how far the valves move, except in [Belt slip].',
    },
    {
      heading: 'Values',
      rows: [
        ['[Changed from the standard]', 'Lists every value that differs from [Standard idle]. A diesel engine is compared with [Diesel idle], and a hydrogen engine with [Hydrogen idle]. The buttons restore them one by one.'],
        ['[Meters]', '[Angle], [Speed], [Pressure], [Temperature], [Net torque] and [Energy left] at the same moment as the figures. The speed is negative while the crank turns backward. [Energy left] compares the energy now with the start of this cycle, in percent. With two or more cylinders, the values of the selected one have its number in their names.'],
        ['[Values]', 'For each stroke, how much energy the gas added and how much friction and load used. The gas torque, the volume, the masses of gas and fuel and more are shown too. With two or more cylinders, the rows follow the strokes of the selected one, and the energy from the gas is split into [This cyl.] and [Other cyl.].'],
        ['[Rebuild]', 'Change how the engine is built and how it starts.'],
        ['[Before/after]', 'Puts the results from before the last rebuild next to the current ones: the speed, the highest pressure, the speed fluctuation, where the speed reached zero and more. If you rebuild again without moving the engine, the [Before] column keeps the results from the last time you moved it.'],
        ['[Vibration]', 'The force that shakes the mount of the engine. While this is chosen, an arrow in the cutaway shows the force at that moment. With two or more cylinders, the size of the couple is shown too.'],
      ],
    },
    {
      heading: 'In the three auto-ignition experiments',
      rows: [
        ['[Cutaway]', 'For a diesel engine, an injection nozzle is drawn in place of the spark plug. In the section where it injects, a spray mark appears, and you see [Not lit yet] until the fuel ignites. In the section where the fuel ignites, you see small flame marks, and [Lit after] with the angle and the time it took. In the section where the engine knocks, a jagged mark and [Knock] appear on the side away from the spark plug.'],
        ['[Waveform]', 'Marks along the top show the angles where something really ignited. In [Pressure], the time from injection to ignition is shaded and labeled [Ignition delay].'],
        ['[Values]', 'The [Ignition progress] and the [Ignition delay now] appear. In [Knocking], you also see the temperature of the [Unburned mixture] and the [Knock strength]. For a diesel engine, you see the amount of [Fuel injected].'],
        ['[Before/after]', 'A row for [Knock] or [Ignition delay] appears. You can compare whether it happened, and at which angle.'],
      ],
      note: 'The places and the shapes of the marks are schematic. Where ignition starts is not calculated. The other gasoline experiments do not calculate knock.',
    },
    {
      heading: 'In the two hydrogen experiments',
      rows: [
        ['[Cutaway]', 'The red dot on the exhaust valve is the hot spot. The injection nozzle is drawn in the intake pipe for [Port injection], and in the wall of the cylinder for [Direct injection]. In the section where the mixture ignites during the intake, a flame mark appears at the hot spot. In the section where gas goes back into the intake, you see an arrow in the intake pipe and [Backfire] with the amount. In the section where [Direct injection] takes place, you see an injection mark and the amount of [Hydrogen].'],
        ['[Waveform]', 'Marks along the top show the angles where the mixture ignited during the intake and where hydrogen was injected. The newest mark is labeled [Intake ignition] or [Hydrogen injection].'],
        ['[Values]', 'The [Hydrogen share], the [Air at intake closing], the [Hot-spot ignition progress] and the [Gas sent back by fire] appear.'],
        ['[Before/after]', 'Rows for [Air at intake closing] and [Backfire] appear. You can compare the amount of air, how often the mixture ignited and how much gas went back.'],
      ],
      note: 'The places and the shapes of the marks are schematic. [Backfire] appears only when 0.1 mg of gas or more goes back in a single section. Flames spreading through the intake pipe, ignition that comes too early after the intake valve closes, and hydrogen knock are not calculated. In a real engine, ignition that comes too early can happen with [Direct injection] too.',
    },
    {
      heading: 'In the belt slip experiment',
      rows: [
        ['[Cutaway]', 'When it is large, a view to the left shows the space between a valve and the piston, enlarged 3 times. It shows the valve with the smaller clearance. Below it are the lift of the valve and the length of the clearance. The clearance is drawn in yellow, and it becomes a wide band when it is under 3 mm. A red × marks a valve that hit, and you see [Collision] in place of [Clearance].'],
        ['[Waveform]', 'The marks along the top that show when the valves are open move by the amount of the slip. When the waveform is large, a [Collision] mark appears at the angle where a valve hit.'],
        ['[Values]', 'Under [Valves and piston], you see the [Intake lift] and the [Exhaust lift], the [Clearance] and the [Narrowest in this section].'],
        ['[Before/after]', 'A [Valves and piston] row appears. You can compare whether a valve hit, and the angle of the hit or the smallest clearance in the last 720°.'],
      ],
      note: 'The motion of the valves and the clearance follow the calculation. The force of the hit, the bending of the valve, what happens afterward, and a belt that slips while the engine is running are not calculated.',
    },
  ],
  moving: [
    {
      heading: 'Going forward',
      rows: [
        ['[Step]', 'Goes one record forward, to the next 15° mark. If the speed reaches zero on the way, it ends there. While the crank turns backward, the angle goes down.'],
        ['[Next stroke]', 'Goes to the next top or bottom dead center. With two or more cylinders, it is that of the selected one. If the speed reaches zero on the way, it ends there.'],
        ['[Run], [Pause]', 'One keeps the engine moving, and the other stops it. They take turns in the same place.'],
        ['[Speed]', 'How fast [Run] goes: 1/10, 1/50 or 1/200 of real speed.'],
        ['[10 cycles], [100 cycles]', 'Calculates them all at once and shows only the result. If the speed reaches zero, it ends there. Press [Stop] to end it earlier.'],
      ],
      note: 'In [Belt slip], it also ends where a valve hits the piston. The engine cannot go past that point, even if you change a control. Go back with [Step Back], or change the slip in [Rebuild] and begin from the start.',
    },
    {
      heading: 'Going back',
      rows: [
        ['[Step Back]', 'Undoes the last move or the last change of a control.'],
        ['[History]', 'Move the slider to go to an earlier record.'],
        ['[Just before]', 'Press [Stop], [Reversal] or [Spark] to go back to just before the section where it happened. Then press [Step] to see that moment again. With two or more cylinders, [Spark] means the spark of the selected one. The knocking experiment also has [Knock], which finds auto-ignition before the spark too. The hydrogen experiments also have [Backfire], which finds ignition during the intake even when no gas went back. The belt slip experiment also has [Collision]. Diesel engines have [Ignition] in place of [Spark].'],
        ['After going back', '[Step] and [Run] follow the records that are still there. At a record where you changed a control, the angle stays the same and only the control changes. If you change a control after going back, the later records are lost and the engine goes on from that point.'],
      ],
      note: 'The newest 100,000 records are kept. That is about 2,000 cycles.',
    },
    {
      heading: 'Controls and rebuilding',
      rows: [
        ['[Throttle], [Load], [Spark advance], [Spark on]', 'Controls you can change even while the engine is moving. A slider takes effect where you let it go. No time passes, and [Step Back] undoes it.'],
        ['[Fuel], [Injection timing], [Injection]', 'The controls a diesel engine has in place of [Throttle], [Spark advance] and [Spark on]. The [Injection timing] is how many degrees before top dead center the fuel is injected. With a negative value, it is injected after top dead center.'],
        ['[Rebuild]', 'Things you cannot swap while the engine is moving, such as the flywheel inertia and the compression ratio. Enter the values and press [Restart with these values] to begin from the start with the new engine. The current throttle, load and other controls carry over.'],
        ['[Restore], [Restore and restart]', 'Buttons in [Changed from the standard]. [Restore] puts a control back on the spot. [Restore and restart] puts back a part of the build or a starting value, and begins from the start.'],
        ['[Reset]', 'Returns the same engine to its initial state. The history is lost. If you opened a shared URL, you also go to the initial state, not to the state in the URL.'],
      ],
    },
    {
      heading: 'With two or more cylinders',
      rows: [
        ['[Cylinder]', 'Choose the cylinder to look at with the numbers above the figure. You can also click a cylinder in [All cylinders]. The state, the motion and the history of the engine stay as they are.'],
        ['What follows the selected cylinder', 'The stroke and the angle in [What is happening], the [Cutaway], the [PV diagram], the [Pressure] and the [Temperature], and the angle across the [Waveform]. [Next stroke] and [Spark] next to [Just before] go by the selected cylinder too.'],
        ['What belongs to the whole engine', 'The [Speed], the [Net torque], the [Energy left] and the [Vibration]. The number of the cycle and the angle across the list in [All cylinders] go by the crank. The angle of cylinder 1 is the same as the crank angle.'],
        ['Comparing layouts', 'In [Standard idle] and the three experiments with multiple cylinders, you can change the [Cylinder layout] in [Rebuild]. The results from before the change stay in [Before/after], next to the new ones. If you choose another [Experiment], the [Before] results are lost. The cylinders after the first start from assumed states and take dozens of cycles to settle, so press [100 cycles] before you compare.'],
        ['Layout and speed', 'At the standard idle, the speed drops as the engine is divided into smaller cylinders. Together, they have more wall touching the gas, and more heat escapes. With the throttle fully open, the speed does not drop in the same way, because together they also have more valve area and breathe better.'],
      ],
      note: 'The [Balancer shaft] and starting with a kick are for a single cylinder only.',
    },
    {
      heading: 'Showing someone else',
      rows: [['[Copy URL]', 'Copies a URL that opens the current state. On a narrow screen, it is the button with a chain link. The other person sees the same engine at the same angle, with the same figure and the same cylinder chosen. The language and the speed of [Run] stay as they have them.']],
    },
    {
      heading: 'What is lost when you reload',
      rows: [
        ['When you reload', 'If you close or reload the page, you return to the start of [Standard idle]. If you opened a shared URL and have not chosen an experiment or rebuilt the engine since, you return to the state in that URL. To keep a state, make a URL with [Copy URL].'],
        ['Kept in the URL', 'The experiment, the rebuilt values, the current state and the view of the figures. If there is an earlier record when you copy the URL, the one just before is kept too, and you can go back only once with [Step Back] after opening the URL. If there is none, as at the initial state, you cannot go back. The record just before is also left out when the URL would be too long.'],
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
        ['[Intake] valve', 'Lets in the gas, a mixture of air and fuel. In a diesel engine, it lets in only air. The same goes for direct injection of hydrogen. It is at the upper left of the cutaway.'],
        ['Spark plug', 'Sets fire to the gas with a spark. It is between the two valves in the cutaway.'],
        ['Injection nozzle', 'In a diesel engine, sprays the fuel into the cylinder as a fine mist. Like the spark plug, it is between the two valves in the cutaway. In the hydrogen experiments, it injects hydrogen. In the intake pipe, it lets the hydrogen in together with the air. In the cylinder, it adds the hydrogen after the intake valve has closed.'],
        ['[Exhaust] valve', 'Lets out the burnt gas. It is at the upper right of the cutaway. Hot gas flows past it, so it tends to get hot.'],
        ['Cam', 'A turning part with a bump on it. The bump pushes the valve down to open it, and after it has passed, a spring closes the valve. A cam turns once while the crank turns twice. It is not drawn in the cutaway.'],
        ['Timing belt', 'A belt with teeth that passes the rotation of the crank on to the cams. The teeth stay in mesh, so the valves always open at the same angles. It is not drawn in the cutaway.'],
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
        ['Cylinder angle', 'The angle counted from 0° at the start of intake of that cylinder. For cylinder 1, it is the same as the crank angle. The others run behind it: cylinder 3 of the inline four is 180° behind.'],
        ['Firing order', 'The order in which the cylinders reach the expansion stroke. In the inline four, it is 1, 3, 4, 2, every 180°. In the inline six, it is 1, 5, 3, 6, 2, 4, every 120°.'],
        ['Top and bottom dead center', 'The points where the piston is at the very top and at the very bottom.'],
        ['Reversal', 'The crank starts to turn backward, pushed back by the compressed gas, for example. On an engine with a kick starter, the pedal kicks back.'],
      ],
    },
    {
      heading: 'Controls and build',
      rows: [
        ['[Spark advance]', 'How many degrees before top dead center the spark fires. At 10°, it fires at 350°. Burning takes time, so the gas is lit a little early. With a negative value, it fires after top dead center.'],
        ['[Throttle]', 'How far the intake passage is open. The more it opens, the more gas gets in and the harder it pushes.'],
        ['[Load]', 'The torque on the crank from whatever the engine drives. It works against the rotation.'],
        ['[Compression ratio]', 'The volume at bottom dead center divided by the volume at top dead center. At 10, the gas is squeezed into one tenth of the space.'],
      ],
    },
    {
      heading: 'Auto-ignition',
      rows: [
        ['Auto-ignition', 'Hot gas at high pressure catches fire by itself, without a spark. A diesel engine lights its fuel this way. In a gasoline engine, it is what causes knock.'],
        ['[Ignition delay]', 'The time from when the gas gets hot and its pressure rises until it ignites by itself. The hotter the gas and the higher the pressure, the shorter it is. Both keep changing, so the progress is added up bit by bit, and the gas ignites when the [Ignition progress] reaches 100%.'],
        ['[Knock]', 'While the flame from the spark is still spreading, the mixture it has not reached ignites by itself. What is left burns all at once. The more is left, the more sharply the pressure jumps. In a real engine, continued knock can cause damage. This teaching tool does not calculate the pressure waves, the sound or the damage.'],
        ['[Octane number]', 'How well the gasoline resists auto-ignition. The higher it is, the less easily the engine knocks. In the knocking experiment, you can set it from 80 to 100.'],
        ['[Injection]', 'A diesel engine injects its fuel into air that compression has made hot. The standard timing is 10° before top dead center. In a real engine, the injection nozzle turns the fuel into a fine mist that mixes easily with the air. This teaching tool does not calculate how long the injection takes, how fine the mist is or how it mixes.'],
        ['Governor', 'A device in a real diesel engine that adjusts the amount of fuel to hold the speed. This teaching tool has none, so the speed drops under load.'],
      ],
      note: 'The ignition delay comes from formulas based on experiments. The one for gasoline is multiplied by 5, a placeholder that sets how easily the engine knocks.',
    },
    {
      heading: 'Hydrogen',
      rows: [
        ['Hydrogen', 'The lightest gas, which can also be used as a fuel. It burns faster than gasoline, and even a thin mixture ignites, with as little as 4% hydrogen in the air by volume. This teaching tool assumes that anything thinner does not ignite, even at the hot spot.'],
        ['Stoichiometric mixture', 'A mixture with just enough air to burn all the fuel, and none to spare. Hydrogen needs 34.3 times its mass in air, and it then takes up 29.5% of the volume. Here, hydrogen is always mixed at this strength. Real engines often use a leaner mixture.'],
        ['[Port injection]', 'Hydrogen is injected into the intake pipe and mixes with the air before it is drawn in. It takes up space, so less air gets in.'],
        ['[Direct injection]', 'Hydrogen is injected straight into the cylinder. Here, that happens all at once, at the moment the intake valve closes. It does not reduce the air, and nothing ignites during the intake as long as the spark burns the hydrogen every time. If the hydrogen is left unburned, for example because the spark is off or the crank reverses before the spark, it may ignite while the intake valve is open.'],
        ['[Backfire]', 'The mixture ignites while the intake valve is open, and gas goes back into the intake. Burning before compression pushes the crank only slightly. It also leaves less mixture for the strong push of the expansion stroke.'],
        ['Hot spot', 'A place in the cylinder that is hot enough to ignite the mixture. Here, it is only on the exhaust valve, and running the engine does not change its temperature. You can set the [Hot spot temperature] from 200 ℃ to 900 ℃. While the mixture touches it, the [Hot-spot ignition progress] goes up, and at 100% the mixture ignites.'],
      ],
      note: 'The ignition delay at the hot spot comes from a formula fitted to experiments. It depends only on the temperature. The measured values scatter around it by a factor of about 2.4.',
    },
    {
      heading: 'Belt slip',
      rows: [
        ['[Belt slip]', 'The teeth of the timing belt jump out of place. All the angles where the valves open and close become later, or earlier, by the same amount. Here, the angle of the spark does not change.'],
        ['Tooth', 'The slip is counted in teeth of the belt. Here, 1 tooth is 15° of crank angle. You can choose from 8 teeth early to 8 teeth late.'],
        ['Valve lift', 'How far a valve has moved down from where it is closed. Here, it is 9 mm when the valve is open the widest.'],
        ['[Clearance]', 'The distance between the bottom of a valve and the top of the piston. The higher the compression ratio, the closer the piston comes to the roof at top dead center, and the smaller the clearance.'],
        ['[Collision]', 'The piston, close to top dead center, hits an open valve. In a real engine, this often bends the valve. Some engines have pockets in the piston or a larger combustion chamber, so that they cannot hit.'],
        ['Slip and power', 'At a low speed with the throttle wide open, the engine loses more and more power as the slip grows to 2 or 3 teeth. When the valves are late, some of the gas that was drawn in is pushed back into the intake at the start of compression. When they are early, the exhaust valve opens while the gas could still push the piston. In the [Belt slip] experiment with only the [Throttle] and the [Load] set back to the standard, the opposite happens: up to 4 teeth, the later the valves, the higher the speed.'],
      ],
      note: 'The angle of 1 tooth, the valve lift and the shapes (closed valves flush with the roof and a flat piston) are assumed. How many teeth it takes to hit is the answer for these shapes only. Do not use it to inspect or repair a real engine. Gas that comes back from the exhaust side is assumed to hold no fuel and to be at 27 ℃. Valves that lag behind the cam, the tilt of the valves, the air that collects in the intake pipe and its pressure, and how a lot of burnt gas slows the burning are not calculated.',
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
        ['First order', 'Shaking that comes once per turn, because the piston moves up and down. It is gone when the [Counterweight] and the [Balancer shaft] are both at 50%. In the inline four and the inline six, the cylinders cancel each other’s.'],
        ['Second order', 'A smaller shaking that comes twice per turn, because the connecting rod tilts. Weights that turn at the speed of the crank cannot cancel it.'],
        ['Couple', 'Shaking that tilts the mount, as if one end of the cylinder row were pushed up and the other end down. Even when the forces add up to zero, it can remain, like the [First-order couple] of the [Inline twin (180°)]. It is measured in N·m.'],
        ['Speed fluctuation', 'Not shaking of the mount, but unevenness of the rotation: the difference between the fastest and the slowest moment of a cycle, divided by the average speed.'],
      ],
    },
  ],
};
