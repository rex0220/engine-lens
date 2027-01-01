# Engine Lens

**See inside every stroke.** — [日本語](README.ja.md)

Engine Lens is a set of gasoline, diesel and hydrogen engines that run in your browser. Step the crank forward 15 degrees at a time, step it back, and see how the pressure of the gas pushes the piston and turns the crank. There is also a rotary engine, with a three-sided rotor instead of pistons. Engine Lens is a sibling of [Z80 Lens](https://github.com/rex0220/z80-lens), which steps through a Z80 CPU one instruction at a time, and [Watch Lens](https://github.com/rex0220/watch-lens), which steps through a mechanical watch one beat at a time.

**Try it:** <https://rex0220.github.io/engine-lens/>

![The standard idle: on the left a cutaway with burning gas pushing the piston down, on the right an explanation of what just happened, the net torque waveform, the PV diagram and a table of the energy of each stroke](docs/images/idle-en.png)

## What you can do

- **Go forward and back.** `Step` turns the crank to the next 15° mark and `Step Back` returns it, with every value exactly as it was. `Next stroke` goes to the next top or bottom dead center, and `▶ Run` keeps the engine moving at 1/10 to 1/200 of real speed. `Step` and `Next stroke` end early if the crank stops or reverses, or if a valve hits the piston, on the way. The history slider jumps to any of the last 100,000 records.
- **Read what happened.** With each move, a short text built from the calculated values tells you how the pressure changed, how much the gas pushed, and how much friction and load used up. When the crank reverses or stops, it also says which stroke lost the energy.
- **Compare four figures.** The cutaway, the waveform (net torque, pressure, temperature or speed), the view of all cylinders and the PV diagram always show the same moment. `All cylinders` appears with two or more cylinders and shows which stroke each one is in. In the rotary engine, `Strokes` takes its place.
- **Divide it into cylinders.** Run the same displacement as one cylinder or as an inline two, four or six. Select a cylinder, and the explanation, the cutaway and the PV diagram follow it. Change the `Cylinder layout` to see what happens to the speed fluctuation and to the force that shakes the mount.
- **See fuel ignite by itself.** In the `Knocking` experiment, the mixture that the flame has not reached ignites by itself. In the two diesel experiments, the cutaway and the waveform show the delay from the injection of the fuel to its ignition. Change the octane number or the compression ratio, and it may not happen at all.
- **Burn hydrogen.** In the two hydrogen experiments, choose whether the hydrogen mixes with the air in the intake pipe or is injected straight into the cylinder. That changes how much air gets in, and whether the mixture ignites during the intake and causes a `Backfire`.
- **Let the belt slip.** In the `Belt slip` experiment, move the timing belt that drives the valves one tooth at a time. The cutaway enlarges the clearance between the valves and the piston. With a large slip, a valve hits the piston. Even when no valve hits the piston, a slip can change the engine's speed and power.
- **Turn a rotor.** In the `Rotary idle` experiment, the three chambers between the three-sided rotor and the wall around it go through different strokes at the same time. Select a chamber, and the explanation, the cutaway and the PV diagram follow it. Change the `Cylinder layout` to a piston engine to compare the speed fluctuation and the share of heat lost to the walls.
- **Change things on the way.** Adjust the throttle, the load and the spark advance, or switch the spark off. On a diesel engine, change how much fuel is injected and when.
- **Rebuild and compare.** Change the flywheel inertia, the compression ratio, the counterweight and more, restart, and see the results before and after side by side. Values that differ from the standard are always listed, and you can restore them one by one.
- **Build your own engine.** On the `Build` screen, copy the engine of an experiment and change its bore, stroke, valve timing, friction and more. Then run it just like an experiment, and compare it with the original.
- **Return to the moment that matters.** `Just before` takes you back to the record right before the engine stopped, reversed, fired its spark, knocked, ignited during the intake, hit a valve with the piston and so on.
- **Share a moment.** `Copy URL` makes a link that opens the same engine at the same angle, in the same view. If there is an earlier record when you copy it, the link includes the one just before, so you can press `Step Back` once. When the link would be too long, it holds only the current state.
- **Read the guide.** `?` in the top right opens a guide with first steps, the features of each fuel and kind of engine, what to look for in each experiment and why it happens, an explanation of the screen, what the parts do and engine terms. The engine keeps running while you read.

The interface is in English and Japanese.

## Fifteen experiments

| Experiment | What to look for |
|---|---|
| Standard idle | From the start to the end of a stroke, the energy rises only in the expansion stroke. The other three run mostly on what the flywheel has stored |
| Light flywheel | With one tenth of the flywheel inertia, the crank is pushed back during compression, before the spark |
| Kick start | A kick sets a stopped engine moving. Will it get over the first compression? |
| Spark too early | The gas burns before the piston reaches the top, and the crank turns backward |
| Balancer shaft | The shaft cancels the first-order shaking. The second order remains |
| Knocking | At a compression ratio of 13 with the throttle fully open, the 8.5% that the flame has not reached ignites by itself at 379.8°, and the pressure jumps. With an octane number of 100, it does not happen |
| Belt slip | With the belt that drives the valves 5 teeth late, the piston hits the exhaust valve, which is still open, at 704.98°, right after the start. With no slip, they do not hit, and the engine keeps running. At a compression ratio of 8, not even 8 teeth make them hit |
| Inline twin | The two pistons move up and down together and fire in turn, 360° apart. Some first-order shaking remains |
| Inline four | While the selected cylinder compresses its gas, another cylinder is expanding and adds energy |
| Inline six | An expansion stroke starts every 120°, so they overlap. The cylinders cancel each other’s shaking, both first and second order |
| Diesel idle | Fuel is injected at 350° into air made hot by compression. It ignites 4.8° later without a spark |
| Cold start, low compression | In a cold engine with a compression ratio of 10, the air does not get hot enough, and the engine stops without the fuel ever igniting. At 18, it ignites |
| Hydrogen idle | Hydrogen mixed in the intake pipe takes up space and keeps that much air out. In cycle 1, 42.3 mg of air gets in. With direct injection, it goes up to 51.2 mg |
| Backfire | At 31.2°, with the intake valve open, the mixture touching the 600 ℃ hot spot ignites, and gas goes back into the intake. With direct injection, it does not happen as long as the spark is on |
| Rotary idle | The three chambers are always in different strokes, and one of them fires every 360° of the output shaft. After 10 cycles, 73.8% of the burned heat is lost to the walls. That is more than the 60.1% of an inline twin with almost the same volume per two turns |

![The light flywheel: on the left a net torque waveform that ends at 327.8° during compression, on the right an explanation of how the energy ran out and the crank reversed, the cutaway, the PV diagram and a table of the energy of each stroke](docs/images/reversed-en.png)

![The inline four: on the left all four cylinders from the side and a list of the strokes of each one, with the selected cylinder 2 burning, on the right an explanation of what just happened, the cutaway, the net torque waveform, the PV diagram and a table of the energy of each stroke, split into this cylinder and the other cylinders](docs/images/four-en.png)

![Knocking: on the left a pressure waveform with a small jump on its way down and a knock mark, on the right an explanation of how the mixture that the flame had not reached ignited by itself, the cutaway, the PV diagram, and a table with the energy of each stroke and the knock strength](docs/images/knock-en.png)

![The cold diesel start with a compression ratio of 18: on the left a cutaway where the fuel under the injection nozzle has ignited, with the 12.9° and 3.42 ms it took, on the right an explanation of the ignition, a pressure waveform with the ignition delay shaded, the PV diagram and a before-and-after table next to the compression ratio of 10, where the fuel never ignited](docs/images/diesel-en.png)

![Backfire: on the left a cutaway where the mixture has ignited at the hot spot with the intake valve open, and 7.8 mg of gas goes back into the intake pipe, on the right an explanation of the ignition and the rise in pressure, a pressure waveform that jumps partway through the intake, the PV diagram, and a table with the energy of each stroke, the share of hydrogen and the gas that went back](docs/images/backfire-en.png)

![Belt slip: on the left a cutaway where the piston has hit the open exhaust valve, marked with a ×, and an enlarged view of the hit, on the right an explanation of why it hit, the net torque waveform, the PV diagram, and a table with the energy of each stroke, the valve lift and the clearance](docs/images/collision-en.png)

![Rotary idle: on the left a cutaway of the three-sided rotor and the three chambers, with chamber A burning, on the right an explanation of what just happened, the net torque waveform, a list of the strokes of each chamber, the PV diagram and a table of the energy of each stroke](docs/images/rotary-en.png)

## Build your own engine

Choose `Build` next to the title to open the screen where you build engines. Choose `Run` to go back.

- **Start from a copy.** Choose one of the fifteen experiments or the engine now running, and press `Copy`.
- **Change the values.** The fields are grouped by part, each with its unit and the range you can enter. When you change a number that the original also has, the original value and `Restore` appear next to it. You choose the cylinder layout and the fuel from lists, and choose again to go back. Any values that came with the new layout or fuel then disappear. The cutaway and the valve timing chart are redrawn after every change.
- **Check it.** If a value or a combination cannot run, `Checks` tells you why. Click the message to go to the place to fix.
- **Run it.** Press `Run this engine`, and the screen changes to your engine, ready to run. If you have run the original first, `Before/after` puts the results side by side.
- **Keep it and share it.** The browser keeps one engine that you are building. To keep more, save them as JSON files. A link made with `Copy URL` holds your engine too.

![The Build screen: on the left a cutaway of the standard idle engine with a longer stroke, the valve timing chart and the displacement of 307.9 cc, on the right the cylinder fields, with the stroke set to 80 mm, the original value of 65 and a Restore button next to it, and below them the checks and notes](docs/images/build-en.png)

The picture shows a copy of `Standard idle` with the stroke lengthened from 65 mm to 80 mm. The displacement goes up from 250.1 cc to 307.9 cc, but if you run both for 10 cycles, `Before/after` shows that the average speed over the tenth cycle goes down from 955 rpm to 903 rpm. The guide (`?` in the top right) has the steps to try this yourself, and explains why the speed goes down.

## What is real and what is not

- The motion and the numbers on screen are calculated from the mass and energy of the gas in the cylinder and the torques on the crank.
- The dimensions, the spacing of the cylinders, the friction, the burning speed and other values are **placeholders** of a realistic order of magnitude. They are not measurements, and they do not reproduce a real engine.
- The gas in the cylinder is assumed to have the same pressure and temperature everywhere. The flow inside the intake and exhaust pipes is not calculated. With two or more cylinders, the shared intake is not calculated either: each cylinder is treated as having its own throttle.
- Knock and diesel ignition are calculated from formulas for the ignition delay, by Douaud and Eyzat for gasoline and by Wolfer for diesel fuel. The gasoline formula is multiplied by 5. That is a **placeholder** that sets how easily the engine knocks.
- The part that knocks is assumed to burn up in 0.1 milliseconds. The pressure waves, the sound and the damage are not calculated. In a real engine, continued knock can cause damage.
- Diesel fuel is assumed to be injected in an instant and to mix evenly with the air. How long the injection takes, how fine the mist is and how it mixes are not calculated. The mass of the injected fuel is not added to the gas, and the heat the fuel takes to evaporate is not calculated.
- Burning diesel fuel completely is assumed to take 14.5 times its mass in air. Even at a fuel amount of 100%, there is 1.4 times that much air. The fuel holds 42.5 MJ of heat per kilogram, and 0.8 of it is assumed to reach the gas. All of these are **placeholders**.
- The cylinder walls of the diesel engines are fixed at 147 ℃ when the engine is warm and at 27 ℃ in the cold start, and running the engine does not change them. These are **placeholders** too.
- Hydrogen is assumed to ignite when it makes up 4% or more of the volume and stays in contact with the hot spot. How long that takes is calculated from a formula fitted to 105 shock tube measurements in a report by Schultz and Shepherd. The measured values scatter around it by a factor of about 2.4. The hot spot is only on the exhaust valve. Its temperature is a **placeholder**, and running the engine does not change it.
- Hydrogen is assumed to burn within 20° of crank angle at 3,000 rpm (50° for gasoline). It holds 120 MJ of heat per kilogram, and 0.8 of it is assumed to reach the gas. The burning time and the 0.8 are **placeholders**.
- Hydrogen is always mixed with just enough air to burn it, 34.3 times its mass, with none to spare. Real engines often use a leaner mixture. A leaner mixture also burns at a different speed, which would need more placeholders, so you cannot change it here.
- With direct injection, all the hydrogen is assumed to be injected at once, at the moment the intake valve closes.
- The hydrogen experiments do not calculate flames spreading through the intake pipe, ignition that comes too early after the intake valve closes, hydrogen knock, the hot spot getting hotter each time the mixture burns, or the low pressure in the intake pipe when the throttle is partly closed. In a real engine, ignition that comes too early can happen with direct injection too.
- In the belt slip experiment, 1 tooth of the belt is assumed to be 15° of crank angle, and a valve moves down by 9 mm when it is open the widest. Closed valves are flush with the roof of the combustion chamber, and the top of the piston is flat. These values and shapes are all **placeholders**.
- Some real engines have pockets in the piston or a larger combustion chamber, so that the valves cannot hit. Here, only the slip and the compression ratio decide whether they do. How many teeth it takes is the answer for these assumed shapes only, so do not use it to inspect or repair a real engine.
- The force of the hit, the bending of the valve, what happens afterward, a belt that slips while the engine is running, valves that lag behind the cam at high speed, and the tilt of the valves are not calculated.
- Gas that comes back from the exhaust side because the valves are out of time is assumed to hold no fuel and to be at 27 ℃ (300 K). The mixture is assumed to burn at the same speed even when a lot of burnt gas remains, and the air that collects in the intake pipe and its pressure are not calculated. In the `Belt slip` experiment with the throttle at 12.4% and the load at 0, the later the valves, the higher the speed, up to 4 teeth. Because of these assumptions, the engine may run better there than a real one would.
- For the rotary engine, the mass of the rotor, the times when the intake and exhaust ports open and close, and the formula for how the intake port opens are **placeholders**. Each side of the rotor is a single arc, without the recess that real rotors have.
- For the rotary engine, leaks past the apex and side seals, the slow spread of the flame through the long chamber, a second spark plug, changes in heat transfer caused by the gas flow, and knock are not calculated. The rotor and the counterweight are treated as if they were in the same plane.
- The wall temperature, the heat transfer and the burning speed of the rotary engine use the same formulas and values as for pistons. For pistons, however, the side of the combustion chamber is not counted as wall. After both engines have settled, the share of heat lost to the walls is 14.3 points higher for the rotary than for the inline twin, and 2.8 of those points come from this difference in counting. This calculation alone cannot explain the difference in fuel economy between real engines.
- There is no governor, which holds the speed of a real diesel engine. The speed drops under load.
- In the cutaway, the thicknesses of the parts, the sizes of the flywheel and the weights, and the position of the balancer shaft are schematic. So is the spacing of the cylinders in the view of all cylinders, and so is how far the valves move, except in the belt slip experiment. For the rotary engine, the wall thickness, the number of gear teeth and the shape of the spark plug are schematic, and the flywheel and the weight are not drawn. The spray, flame, knock and backflow marks and the places of the hot spot and the injection nozzle are schematic too, and where ignition starts is not calculated.
- Shaking is shown only as an arrow and numbers for the force on the mount. The engine itself does not shake.
- For now, there are only four-stroke piston engines that burn gasoline, diesel fuel or hydrogen, and a gasoline rotary engine with one rotor. The gasoline piston engines come with one cylinder or an inline two, four or six. The diesel engines, the hydrogen engines and the knocking and belt slip experiments have a single cylinder only. Of the gasoline experiments, only `Knocking` calculates knock. Only `Belt slip` calculates the clearance between the valves and the piston.
- Your own engines stay within this range too. To a gasoline piston engine with one cylinder, you can add the calculation of either knock or the clearance between the valves and the piston. How your engine ends up has not been checked. The strength of the parts and the limits of the speed are not calculated either. An engine that could not be built, or that would break, may still run here. In the cutaway, sizes and timings follow your values, but the bore (for a rotary, the distance from the center to the apex) is always drawn at the same size.

Everything runs in your browser. The state and settings of the engine, and the engines you build, are never sent to a server. The browser remembers only your choice of language and the one engine you are building. It has been tested with Chrome on macOS.

## Development

You need Node.js 22.12 or later (except 23 and 25).

```sh
npm install
npm run dev        # development server
npm run typecheck
npm run lint
npm test
npm run build
```

The engine in `src/engine/` is TypeScript that does not use the DOM, so it also runs in Node.js. Engines are defined in JSON ([`src/samples/`](src/samples/)).

The [requirements](docs/requirements.md) and the [design](docs/architecture.md) are written in Japanese.

## License

[MIT](LICENSE). The licenses of the bundled libraries are on the site: [React](https://rex0220.github.io/engine-lens/third-party-licenses.md) and [Tailwind CSS](https://rex0220.github.io/engine-lens/tailwindcss-license.txt).
