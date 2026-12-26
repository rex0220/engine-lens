# Engine Lens

**See inside every stroke.** — [日本語](README.ja.md)

Engine Lens is a gasoline engine that runs in your browser. Step the crank forward 15 degrees at a time, step it back, and see how the pressure of the gas pushes the piston and turns the crank. It is a sibling of [Z80 Lens](https://github.com/rex0220/z80-lens), which steps through a Z80 CPU one instruction at a time, and [Watch Lens](https://github.com/rex0220/watch-lens), which steps through a mechanical watch one beat at a time.

**Try it:** <https://rex0220.github.io/engine-lens/>

![The standard idle: on the left a cutaway with burning gas pushing the piston down, on the right an explanation of what just happened, the net torque waveform, the PV diagram and a table of the energy of each stroke](docs/images/idle-en.png)

## What you can do

- **Go forward and back.** `Step` turns the crank to the next 15° mark and `Step Back` returns it, with every value exactly as it was. `Next stroke` goes to the next top or bottom dead center, and `Run` keeps the engine moving at 1/10 to 1/200 of real speed. `Step` and `Next stroke` end early if the crank stops or reverses on the way. The history slider jumps to any of the last 100,000 records.
- **Read what happened.** With each move, a short text built from the calculated values tells you how the pressure changed, how much the gas pushed, and how much friction and load used up. When the crank reverses or stops, it also says which stroke lost the energy.
- **Compare four figures.** The cutaway, the waveform (net torque, pressure, temperature or speed), the view of all cylinders and the PV diagram always show the same moment. `All cylinders` appears with two or more cylinders and shows which stroke each one is in.
- **Divide it into cylinders.** Run the same displacement as one cylinder or as an inline two, four or six. Select a cylinder, and the explanation, the cutaway and the PV diagram follow it. Change the `Cylinder layout` to see what happens to the speed fluctuation and to the force that shakes the mount.
- **Change things on the way.** Adjust the throttle, the load and the spark advance, or switch the spark off.
- **Rebuild and compare.** Change the flywheel inertia, the compression ratio, the counterweight and more, restart, and see the results before and after side by side. Values that differ from the standard are always listed, and you can restore them one by one.
- **Return to the moment that matters.** `Just before` takes you back to the record right before the engine stopped, reversed or fired its spark.
- **Share a moment.** `Copy URL` makes a link that opens the same engine at the same angle, in the same view. If there is an earlier record when you copy it, the link includes the one just before, so you can press `Step Back` once. When the link would be too long, it holds only the current state.
- **Read the guide.** `?` in the top right opens a guide with first steps, an explanation of the screen, what the parts do and engine terms. The engine keeps running while you read.

The interface is in English and Japanese.

## Eight experiments

| Experiment | What to look for |
|---|---|
| Standard idle | From the start to the end of a stroke, the energy rises only in the expansion stroke. The other three run mostly on what the flywheel has stored |
| Light flywheel | With one tenth of the flywheel inertia, the crank is pushed back during compression, before the spark |
| Kick start | A kick sets a stopped engine moving. Will it get over the first compression? |
| Spark too early | The gas burns before the piston reaches the top, and the crank turns backward |
| Balancer shaft | The shaft cancels the first-order shaking. The second order remains |
| Inline twin | The two pistons move up and down together and fire in turn, 360° apart. Some first-order shaking remains |
| Inline four | While the selected cylinder compresses its gas, another cylinder is expanding and adds energy |
| Inline six | An expansion stroke starts every 120°, so they overlap. The cylinders cancel each other’s shaking, both first and second order |

![The light flywheel: on the left a net torque waveform that ends at 327.8° during compression, on the right an explanation of how the energy ran out and the crank reversed, the cutaway, the PV diagram and a table of the energy of each stroke](docs/images/reversed-en.png)

![The inline four: on the left all four cylinders from the side and a list of the strokes of each one, with the selected cylinder 2 burning, on the right an explanation of what just happened, the cutaway, the net torque waveform, the PV diagram and a table of the energy of each stroke, split into this cylinder and the other cylinders](docs/images/four-en.png)

## What is real and what is not

- The motion and the numbers on screen are calculated from the mass and energy of the gas in the cylinder and the torques on the crank.
- The dimensions, the spacing of the cylinders, the friction, the burning speed and other values are **placeholders** of a realistic order of magnitude. They are not measurements, and they do not reproduce a real engine.
- The gas in the cylinder is assumed to have the same pressure and temperature everywhere. The flow inside the intake and exhaust pipes is not calculated. With two or more cylinders, the shared intake is not calculated either: each cylinder is treated as having its own throttle.
- In the cutaway, the thicknesses of the parts, how far the valves move, the sizes of the flywheel and the weights, and the position of the balancer shaft are schematic. So is the spacing of the cylinders in the view of all cylinders.
- Shaking is shown only as an arrow and numbers for the force on the mount. The engine itself does not shake.
- For now, there are only four-stroke gasoline engines, with one cylinder or an inline two, four or six. Knocking is not calculated yet.

Everything runs in your browser. The state and settings of the engine are never sent to a server. The browser remembers only your choice of language. It has been tested with Chrome on macOS.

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
