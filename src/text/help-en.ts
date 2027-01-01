import type { HelpTexts } from './help';
import { helpEnginesEn } from './help-engines-en';

// 使い方の案内の文の英語。鍵の意味と、文の中の印は help.ts と help-ja.ts にある。

export const helpEn: HelpTexts = {
  open: 'Help',
  title: 'Help',
  close: 'Close',
  tabList: 'Help topics',
  tabs: { start: 'Getting started', engines: 'Engines', screen: 'The screen', moving: 'Controls', parts: 'Parts', words: 'Terms' },
  readme: 'More details (README)',
  newTab: '(opens in a new tab)',
  start: {
    intro: 'See how the push of the gas on the piston becomes rotation, 15° of crank angle at a time. Try these steps in order. What to look for in each experiment, and why it happens, is under [Engines] above.',
    before: 'If you have just opened the page, you are ready to start. If [Build] is open, choose [Run] next to the title first. If the engine has already moved, or if you opened a shared URL, choose any other experiment under [Experiment] next to the title, and then choose [Standard idle] again. The [Speed] and your choice of figure stay as they are.',
    steps: [
      ['Press [Step]', 'The crank turns by 15° and the piston starts to move down. [What is happening] tells you what went on in between.'],
      ['Press [Next stroke] four times', 'You go to the end of each stroke in turn: [Intake], [Compression], [Expansion] and [Exhaust]. The crank has now turned twice, which makes one cycle. The color and the name of the gas change with each stroke.'],
      ['Press [Spark] next to [Just before], then [Step]', 'You go back to just before the spark, at 345°, and see it fire at 350°. Press [Step] again, and the burning gas pushes the piston down.'],
      ['Press [Step Back]', 'You return to the record before this one. You can go all the way back to the start.'],
      ['Press [▶ Run], wait a little, then press [Pause]', 'The engine keeps moving until you stop it. Change how fast with [Speed].'],
      ['Choose [Waveform]', 'You see a line of the [Net torque]. If you see another line, choose [Net torque]. The only strong push in the direction of rotation comes in the first half of the expansion stroke. The rest of the time, the crank turns mostly on the energy stored in the flywheel.'],
      ['Choose [Light flywheel] under [Experiment] and press [▶ Run]', 'There is not enough energy. The crank is pushed back partway through the first compression and turns backward. After rocking to and fro, it stops in about 15 seconds if the [Speed] is 1/50.'],
      ['Press [Restore and restart] in [Changed from the standard], then [▶ Run]', 'The flywheel inertia is back to the standard. This time the crank gets over compression and keeps turning. Choose [Before/after] to see the results next to those of the light flywheel.'],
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
      ['Choose [Rotary idle] under [Experiment], choose [Cutaway], and press [Next stroke] four times', 'There are three chambers between the three-sided rotor and the wall around it. While chamber A goes through [Intake], [Compression], [Expansion] and [Exhaust], the other two are always in different strokes. One stroke takes 270° of the output shaft. The shaft turns three times in one cycle of chamber A, and each of the three chambers fires once in that time.'],
      ['Press [10 cycles]. In [Rebuild], set [Cylinder layout] to [Inline twin (360°)], press [Restart with these values], and press [10 cycles] again', 'You now have a piston engine with almost the same volume per two turns. In [Before/after], the [Burned heat lost to the walls] is 74.0% for the rotary and 60.1% for the inline twin. The rotary loses more mainly because its chambers have more wall area. Its [Speed fluctuation (range ÷ average)] is larger too.'],
      ['In [Rebuild], set [Cylinder layout] back to [Rotary] and [Counterweight] to 0, press [Restart with these values], and press [10 cycles] again', 'Without the counterweight, the center of mass of the rotor circles the output shaft, and first-order shaking remains both vertically and horizontally. In [Vibration], the values under [Now] are the same as those under [No weights]. The [Rotary idle] you started with had a counterweight of 100%, so this shaking was zero. There is no second-order shaking to begin with.'],
      ['Choose [Standard idle] under [Experiment] and press [10 cycles]. Choose [Build] next to the title. In the list to the left of [Copy], choose [The engine now running (Standard idle)], and press [Copy]. (To keep an engine you were building, press [Save to a file] first.) In [Parts], choose [Cylinder] and set [Stroke] to 80. Press [Run this engine], then press [10 cycles] again', 'This is an engine of your own. Its piston travels 80 mm instead of 65 mm. Choose [Before/after]: the [Total displacement] has gone up from 250.1 cc to 307.9 cc, but the [Average speed] has gone down from 955 rpm to 903 rpm. The throttle is still almost closed, so the mixture that burns grows less than the displacement does, and the work of replacing the gas grows more.'],
      ['Choose [Standard idle] under [Experiment] again and press [10 cycles]. Choose [Build], choose [The engine now running (Standard idle)] in the list to the left of [Copy], and press [Copy]. In [Parts], choose [Engine], set [Next time you change the layout] to [Keep the size of each cylinder], and then set [Cylinder layout] to [Inline four]. Press [Run this engine], then press [10 cycles] again', '[Copy] has put the stroke back to 65 mm. You now have four cylinders, each as large as the original one. In [Before/after], the [Total displacement] goes up from 250.1 cc to 1,000.6 cc, and the [Average speed] from 955 rpm to 1,377 rpm, because more cylinders burn gas while the friction values are still those of one cylinder. The [Inline four] you made in [Rebuild] was different: it divided 250.1 cc among four cylinders, and its speed went down to 877 rpm.'],
    ],
    notes: [
      'The engine does not stop while this help is open. Close it to try a step, then open it again to go on from where you were.',
      'On a narrow screen, all controls except [▶ Run], [Step Back], [Step] and [Next stroke] appear when you press [More controls].',
      'If your device is set to reduce motion, you see only the results, not the motion in between.',
    ],
  },
  engines: helpEnginesEn,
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
        ['[Changed from the standard]', 'Lists every value that differs from [Standard idle]. A diesel engine is compared with [Diesel idle], and a hydrogen engine with [Hydrogen idle]. For the rotary, only the mass of the rotor and the [Counterweight] are compared with [Rotary idle]. The buttons restore them one by one.'],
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
    {
      heading: 'In the rotary experiment',
      rows: [
        ['[Cutaway]', 'The rotor and the wall around it (the housing) are drawn at the calculated angle. The three chambers have the colors of their strokes, with the name and the stroke of each one written beside it. A flame mark appears at a chamber that is burning. Click a chamber to select it. The [Exhaust port] is in the outer wall, and the [Intake port] is in the flat side wall. The rotor can hide part of the intake port. A thin dotted line shows the hidden edge.'],
        ['[Strokes]', 'Appears in place of [All cylinders]. Each row is one chamber. Every 90° of the output shaft, one of them goes on to its next stroke. Across is the angle of the output shaft, the vertical line is the current angle, and ▼ marks the spark. You can also click a row to select its chamber.'],
        ['[Waveform]', 'Across is the angle of the selected chamber: one cycle, up to 1,080° at the right end. The bold line covers the last 1,080°, and the faint line the 1,080° before that. The marks along the top show when the ports are open and the angle of the spark.'],
        ['[Values]', 'Under [Rotary], you see the [Volume change of 1 chamber], the amount [Drawn in over 2 shaft turns] and the [Displacement, as usually stated]. To compare it with the displacement of a piston engine, use the amount [Drawn in over 2 shaft turns]. All three are volumes found from the shape of the chambers.'],
        ['[Before/after]', 'When you change the [Cylinder layout], rows for [Burned heat turned into work] and [Burned heat lost to the walls] appear. They also appear when you go from one piston layout to another.'],
      ],
      note: 'The intake port opens by an assumed formula, so it does not match the area you see in the figure. The wall thickness, the number of teeth and the spark plug are schematic, and the flywheel and the weight are not drawn. Leaks past the apex and side seals, the slow spread of the flame through the long chamber, a second spark plug, changes in heat transfer caused by the gas flow, the recess in the rotor and knock are not calculated.',
    },
    {
      heading: 'The Build screen',
      rows: [
        ['[Figure]', 'On the left (at the top on a narrow screen), you see a cutaway of the engine you are building, a timing chart and the displacement. The bars of the chart show when the [Intake] and [Exhaust] valves are open, and ▼ marks the spark or the injection. With two or more cylinders, cylinder 1 is drawn. Click a part of the figure or a bar of the chart to see the values of that part.'],
        ['[Parts], [JSON]', 'On the right (below the figure on a narrow screen). In [Parts], choose a part from the names at the top and change its values one by one. The unit and the range you can enter are next to each value. When you change a value that the original also has, the original value and [Restore] appear too. For the [Cylinder layout] and the [Fuel], choose the original setting again. In [JSON], you see and edit the same definition as text.'],
        ['[Checks]', 'After every change, Engine Lens checks whether the engine can run. An [Error] is a mistake in the writing or in a value. [Unsupported] means that the values are fine, but Engine Lens cannot calculate that combination yet. The engine cannot run while there is either. Click one to go to the place to fix.'],
        ['[Notes]', 'They appear when the engine can run, and say what is not calculated for it.'],
      ],
      note: 'While the engine does not pass the checks, the figure shows a faded view of the last one that passed. Sizes and timings follow your values, but the bore (for a rotary, the distance from the center to the apex) is always drawn at the same size. Part thicknesses and other details are schematic.',
    },
  ],
  moving: [
    {
      heading: 'Going forward',
      rows: [
        ['[Step]', 'Goes one record forward, to the next 15° mark. If the speed reaches zero on the way, it ends there. While the crank turns backward, the angle goes down.'],
        ['[Next stroke]', 'Goes to the next top or bottom dead center. With two or more cylinders, it is that of the selected one. On the rotary, it goes to the end of the stroke of the selected chamber. If the speed reaches zero on the way, it ends there.'],
        ['[▶ Run], [Pause]', 'One keeps the engine moving, and the other stops it. They take turns in the same place.'],
        ['[Speed]', 'How fast [▶ Run] goes: 1/10, 1/50 or 1/200 of real speed.'],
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
        ['After going back', '[Step] and [▶ Run] follow the records that are still there. At a record where you changed a control, the angle stays the same and only the control changes. If you change a control after going back, the later records are lost and the engine goes on from that point.'],
      ],
      note: 'The newest 100,000 records are kept. That is about 2,000 cycles. The cycles of the rotary are longer, so for it, that is about 1,400.',
    },
    {
      heading: 'Controls and rebuilding',
      rows: [
        ['[Throttle], [Load], [Spark advance], [Spark on]', 'Controls you can change even while the engine is moving. A slider takes effect where you let it go. No time passes, and [Step Back] undoes it.'],
        ['[Fuel], [Injection timing], [Injection]', 'The controls a diesel engine has in place of [Throttle], [Spark advance] and [Spark on]. The [Injection timing] is how many degrees before top dead center the fuel is injected. With a negative value, it is injected after top dead center.'],
        ['[Rebuild]', 'Things you cannot swap while the engine is moving, such as the flywheel inertia and the compression ratio. Enter the values and press [Restart with these values] to begin from the start with the new engine. The current throttle, load and other controls carry over. To change values that are not here, such as the bore, the stroke and the valve timing, use [Build].'],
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
        ['Comparing layouts', 'In [Standard idle], the three experiments with multiple cylinders and [Rotary idle], you can change the [Cylinder layout] in [Rebuild]. The results from before the change stay in [Before/after], next to the new ones. If you choose another [Experiment], the [Before] results are lost. The cylinders after the first start from assumed states and take dozens of cycles to settle, so press [100 cycles] before you compare.'],
        ['Layout and speed', 'At the standard idle, the speed drops as the engine is divided into smaller cylinders. Together, they have more wall touching the gas, and more heat escapes. With the throttle fully open, the speed does not drop in the same way, because together they also have more valve area and breathe better.'],
      ],
      note: 'The [Balancer shaft] and starting with a kick are for a single cylinder only.',
    },
    {
      heading: 'With the rotary',
      rows: [
        ['[Chamber]', 'In place of [Cylinder], choose the chamber to look at with A, B and C above the figure. The stroke and the angle, the [Pressure] and the [Temperature], the [PV diagram] and [Spark] next to [Just before] go by the selected chamber. The [Speed], the [Net torque] and the [Vibration] belong to the whole engine.'],
        ['Going to pistons and back', 'Set [Cylinder layout] in [Rebuild] to [Rotary] to get the rotary, or to any other layout to go back to pistons. Pistons and a rotor are different parts, so the mass and the [Counterweight] change to the standard values of the kind you choose.'],
        ['Possible compression ratios', 'The [Compression ratio] can be from 4 to 14. With this shape, the sides of the rotor would hit the housing at about 14.09.'],
      ],
    },
    {
      heading: 'Building your own engine',
      rows: [
        ['[Run], [Build]', 'These switch between the two screens, next to the title. In [Build], you copy an experiment and change its sizes, its valve timing and more to make an engine of your own. The running engine stops when you switch, but its state and its history stay. Choose [Run] to go back to it and continue.'],
        ['[Copy] and the list to its left', 'In the list (read aloud as [Engine to copy]), choose the engine now running or one of the fifteen experiments, and press the button. The engine now running is copied with the values you changed in [Rebuild] and the current values of the controls. The copy replaces the engine you were building, so to keep that one, press [Save to a file] first. When you choose [Build] for the first time, the engine now running is already copied.'],
        ['Changing values', 'Use the fields in [Parts]. If you change the [Cylinder layout] or the [Fuel], the names of the other values that changed with it appear below the buttons. Before you add cylinders, choose [Keep the size of each cylinder] or [Keep the total displacement] under [Next time you change the layout].'],
        ['[Extra calculations]', 'For a gasoline piston engine with one cylinder, you can add either [Calculate knock] or [Calculate the valve-to-piston clearance]. The wall temperature of a diesel engine, and the fuel delivery and the hot spot temperature of a hydrogen engine, are here too.'],
        ['[JSON]', 'You can copy the whole definition or paste one in. If it cannot be read, [Checks] gives the line and the column.'],
        ['[Undo], [Redo]', 'You can go back through the last 200 changes. Copying, pasting and opening a file each count as one. Once you reload the page, you cannot go back to what was there before.'],
        ['[Run this engine]', 'You can press this when the engine passes the [Checks]. The screen changes, and your engine is there, stopped at its initial state. Move it with [▶ Run] or [10 cycles]. Until you press it, the running engine stays as it is.'],
        ['[Save to a file], [Open a file]', 'The definition is kept as a JSON file. Use this to keep more than one engine, or to give one to someone else.'],
      ],
      note: 'How your engine ends up has not been checked. The strength of the parts and the limits of the speed are not calculated either. An engine that could not be built, or that would break, may still run here.',
    },
    {
      heading: 'Running your own engine',
      rows: [
        ['Figures and controls', 'They work as they do for the experiments. The name of your engine appears under [Experiment]. If you choose an experiment, that name goes away, but the engine you built stays. Choose [Build] and press [Run this engine] to run it again.'],
        ['[Changed from the original]', 'Appears in place of [Changed from the standard]. [Restore] puts a control back on the spot. [Restore on the Build screen] takes you to the field in [Build]. Press [Restore] there, or for the [Cylinder layout] and the [Fuel], choose the original one again. Then run the engine again.'],
        ['After changing the [Cylinder layout] or [Fuel]', 'Some values may be new, and some of the original ones may be gone. Neither kind has [Restore] or [Restore on the Build screen]. When you choose the original layout or fuel again in [Build], the new values disappear. The missing ones either come back as they were or have [Restore] next to them.'],
        ['Without [Restore on the Build screen]', 'This button is not there when the engine you are building is different from the one running: after you change it, or when you open a [Shared engine]. Press [Copy it and open the Build screen] in [Rebuild]. The running engine is copied, and you can restore the values in [Build]. The copy replaces the engine you were building, so to keep that one, press [Save to a file] first.'],
        ['[Before/after]', 'Puts the last results of the original next to the current ones. The displacement and the values you changed are at the top. If you have not run the original yet, there is nothing to compare with.'],
        ['[Rebuild]', 'In place of the fields, there is a button that takes you to [Build].'],
      ],
    },
    {
      heading: 'Showing someone else',
      rows: [
        ['[Copy URL]', 'Copies a URL that opens the current state. On a narrow screen, it is the button with a chain link. The other person sees the same engine at the same angle, with the same figure and the same cylinder chosen. The language and the speed of [▶ Run] stay as they have them.'],
        ['With your own engine', 'The URL holds the whole definition too. It opens as a [Shared engine], and the engine the other person is building stays as it is. If the name of the engine or the cylinder IDs are too long for a URL, you see a message. In that case, pass the engine on with [Save to a file].'],
      ],
    },
    {
      heading: 'What is lost when you reload',
      rows: [
        ['When you reload', 'If you close or reload the page, you return to the start of [Standard idle]. If you opened a shared URL and have not chosen an experiment or rebuilt the engine since, you return to the state in that URL. To keep a state, make a URL with [Copy URL].'],
        ['Kept in the URL', 'The experiment, the rebuilt values, the current state and the view of the figures. For your own engine, its definition is kept too. If there is an earlier record when you copy the URL, the one just before is kept too, and you can go back only once with [Step Back] after opening the URL. If there is none, as at the initial state, you cannot go back. The record just before is also left out when the URL would be too long.'],
        ['Not kept even in the URL', 'The history before that, the [Before] results in [Before/after], and what [Undo] in [Build] could bring back.'],
        ['Kept without a URL', 'Your choice of Japanese or English, and the engine you are building in [Build] (only one), if the browser allows the page to store them. They stay in this browser and are not sent to a server. Choose [Build] to go on with that engine.'],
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
    {
      heading: 'Turning the push into rotation in the rotary',
      rows: [
        ['Eccentric shaft', 'The output shaft of the rotary. It has a round part that sits off the center of the shaft, and the rotor fits around it. Because of this offset, the push of the expanding gas on the rotor turns the shaft. It does the job of the crank in a piston engine.'],
        ['Gears', 'A gear inside the rotor meshes with a smaller gear that does not move, and this sets which way the rotor faces. The numbers of teeth are 3 to 2. That is why the output shaft turns three times while the rotor turns once.'],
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
        ['Displacement', 'The volume that the piston sweeps on its way from bottom dead center to top dead center. It depends on the [Bore] (how wide the cylinder is) and the [Stroke] (how far the piston moves). The [Total displacement] adds up all the cylinders.'],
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
        ['Valve lift', 'How far a valve has moved down from where it is closed. In the experiments, it is 9 mm when the valve is open the widest. You can change it in [Build].'],
        ['[Clearance]', 'The distance between the bottom of a valve and the top of the piston. The higher the compression ratio, the closer the piston comes to the roof at top dead center, and the smaller the clearance.'],
        ['[Collision]', 'The piston, close to top dead center, hits an open valve. In a real engine, this often bends the valve. Some engines have pockets in the piston or a larger combustion chamber, so that they cannot hit.'],
        ['Slip and power', 'At a low speed with the throttle wide open, the engine loses more and more power as the slip grows to 2 or 3 teeth. When the valves are late, some of the gas that was drawn in is pushed back into the intake at the start of compression. When they are early, the exhaust valve opens while the gas could still push the piston. In the [Belt slip] experiment with only the [Throttle] and the [Load] set back to the standard, the opposite happens: up to 4 teeth, the later the valves, the higher the speed.'],
      ],
      note: 'The angle of 1 tooth, the valve lift and the shapes (closed valves flush with the roof and a flat piston) are assumed. How many teeth it takes to hit is the answer for these shapes only. Do not use it to inspect or repair a real engine. Gas that comes back from the exhaust side is assumed to hold no fuel and to be at 27 ℃. Valves that lag behind the cam, the tilt of the valves, the air that collects in the intake pipe and its pressure, and how a lot of burnt gas slows the burning are not calculated.',
    },
    {
      heading: 'Rotary',
      rows: [
        ['Rotor', 'The turning part, close to a triangle in shape. Its center circles the output shaft, and the rotor itself turns at one third of that speed.'],
        ['Housing', 'The wall around the rotor. Its inside is almost round, with a slight waist in the middle. At every angle, the three corners of the rotor follow this wall.'],
        ['Chamber', 'The space for the gas between the rotor and the housing. There are three, A, B and C, and each works like a cylinder. Chamber B goes through the same strokes 360° after chamber A, and chamber C 720° after it.'],
        ['Port', 'An opening in the housing that the gas goes through. There is an [Intake port] and an [Exhaust port]. There are no valves: the moving rotor opens and covers the ports.'],
        ['Eccentricity', 'The distance from the center of the output shaft to the center of the rotor. In this experiment, it is 8.6 mm.'],
        ['Stroke of the rotary', 'From the smallest volume of a chamber to the largest, or back. It takes 270° of the output shaft, and one round of the four strokes takes 1,080°.'],
        ['Displacement of the rotary', 'It is usually stated as the volume change of one chamber times the number of rotors. In this experiment, that is 125 cc. But its volume per two turns is 250 cc, so it corresponds to a piston engine of 250 cc. The amount of gas it actually draws in depends on the throttle and the speed.'],
        ['Compression ratio and heat lost to the walls', 'With a higher compression ratio, a smaller share of the heat is lost to the walls. You can try it like this. Set the [Compression ratio] of [Rotary idle] to 4, press [Restart with these values], and press [10 cycles] three times. Change [Cylinder layout] to [Inline twin (360°)], restart, and press [10 cycles] once. The [Before] column in [Before/after] then shows 83.9% for the rotary. Now set the layout back to [Rotary] and the [Compression ratio] to 14 and do the same, and it shows 72.2%.'],
        ['Shaking of the rotary', 'The center of mass of the rotor only goes round at the speed of the output shaft. So a [Counterweight] of 100% cancels the force that shakes the mount. The unevenness of the rotation is another matter. This engine has one rotor, and at idle its [Speed fluctuation (range ÷ average)] is larger than that of the inline twin.'],
        ['Work of each chamber', 'The gas work and the gas torque of each chamber, in the explanation and in [Values], are counted from the difference between its pressure and atmospheric pressure. So a chamber with gas below atmospheric pressure counts as adding energy while it shrinks, and as using energy while it grows. The total volume of the three chambers never changes, so the share of atmospheric pressure cancels out when you add them up.'],
      ],
      note: 'The mass of the rotor, the shape of its sides, the port timing and the way the intake port opens are assumed. The wall temperature, the heat transfer and the burning speed use the same formulas and values as for pistons. For pistons, the side of the combustion chamber is not counted as wall. After both engines have settled, the share of heat lost to the walls is 14.3 points higher for the rotary, and 2.8 of those points come from this difference in counting. This calculation alone cannot explain the difference in fuel economy between real engines.',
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
