import { mapCylinders, type PerCylinder } from './cylinders';
import type { Chamber, Engine } from './definition/compile';
import { AMBIENT, RESIDUAL_TEMPERATURE } from './gas';
import { advance } from './section';
import { type ChamberState, freezeState, kineticEnergy, type State } from './state';
import { CYCLE, RADIANS_PER_SECOND_PER_RPM } from './units';

/** 1 気筒だけを、ほとんど同じ速さで回すための、ごく重いはずみ車（kg·m²） */
const HEAVY = 1e9;

/** 大気圧のガスで満たした作動室。`fuelShare` は、燃料の質量の割合 */
function filled({ gas, ignitionDelay }: Engine, { shapeAt }: Chamber, angle: number, temperature: number, fuelShare: number): ChamberState {
  const mass = (AMBIENT.pressure * shapeAt(angle).volume) / (gas.constant * temperature);
  const autoignition = ignitionDelay === null ? null : { progress: 0, reference: null, injected: null };
  return { mass, energy: mass * gas.heatAtVolume * temperature, fuel: mass * fuelShare, fired: false, burn: null, autoignition };
}

/**
 * 1 番より後の気筒の、初めの中身（AD-27）。自分の吸気の上死点に、1 番と同じガスが入ったところから、
 * 初めの回転数のまま、いまの角度まで回してきたものとする。刻みの上限までに計算できなければ null。
 */
function turned(engine: Engine, chamber: Chamber, from: State): ChamberState | null {
  const alone: Engine = { ...engine, inertia: HEAVY, chambers: [{ ...chamber, delay: 0 }], valveStops: engine.valveStops.filter(({ cylinder }) => cylinder === 0) };
  let state = from;
  while (state.angle !== CYCLE - chamber.delay) {
    const result = advance(alone, state);
    if (result.type !== 'moved') return null;
    state = result.next;
  }
  return state.chambers[0];
}

function start(engine: Engine): State | null {
  const { from, rpm, ...controls } = engine.definition.start;
  const isRunning = from === 'running';
  const angle = isRunning ? 0 : 180;
  const omega = rpm * RADIANS_PER_SECOND_PER_RPM;
  const first = isRunning
    ? filled(engine, engine.chambers[0], angle, RESIDUAL_TEMPERATURE, 0)
    : filled(engine, engine.chambers[0], angle, AMBIENT.temperature, engine.fuel.share);
  const state: State = {
    cycle: 0,
    angle,
    omega,
    time: 0,
    cycleEnergy: kineticEnergy(engine, angle, omega),
    chambers: [first],
    controls,
  };
  const chambers = mapCylinders(engine.chambers, (chamber, i) => (i === 0 ? first : turned(engine, chamber, state)));
  return chambers.includes(null) ? null : freezeState({ ...state, chambers: chambers as PerCylinder<ChamberState> });
}

/** 前に作った、初めの状態。6 気筒では 20 ミリ秒ほどかかり、共有 URL を書くたびに要る（6.3） */
const made = new WeakMap<Engine, State | null>();

/** 初めの状態。2 番から後の気筒のものを計算できなければ null。定義の検査（parse.ts）が、先に調べて断る（2aC-01） */
export function firstState(engine: Engine): State | null {
  const known = made.get(engine);
  if (known !== undefined) return known;
  const state = start(engine);
  made.set(engine, state);
  return state;
}

/** 初めの状態（DEF-06・DEF-11）。中まで凍結してあり、同じエンジンには、いつも同じものを返す。 */
export function initialState(engine: Engine): State {
  const state = firstState(engine);
  if (state === null) throw new Error('初めの状態を作れません。エンジンは parseEngine() で作ってください');
  return state;
}
