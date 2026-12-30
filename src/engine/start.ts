import type { PerCylinder } from './cylinders';
import type { Chamber, Engine } from './definition/compile';
import { AMBIENT, propertiesOf, RESIDUAL_TEMPERATURE } from './gas';
import { isOpenToward } from './ignition';
import { directInjection } from './injection';
import { advance } from './section';
import { type ChamberState, freezeState, kineticEnergy, type State } from './state';
import { RADIANS_PER_SECOND_PER_RPM } from './units';

/** 1 気筒だけを、ほとんど同じ速さで回すための、ごく重いはずみ車（kg·m²） */
const HEAVY = 1e9;

/** 大気圧のガスで満たした作動室。`fuelShare` と `burnedShare` は、燃料と、燃えた後のガスの、質量の割合 */
function filled({ gas, fuel, ignitionDelay }: Engine, { shapeAt }: Chamber, angle: number, temperature: number, fuelShare: number, burnedShare: number): ChamberState {
  const { constant, heatAtVolume } = propertiesOf(gas, fuel, { mass: 1, fuel: fuelShare, hydrogen: { burned: burnedShare } });
  const mass = (AMBIENT.pressure * shapeAt(angle).volume) / (constant * temperature);
  const autoignition = ignitionDelay === null ? null : { progress: 0, reference: null, injected: null };
  const hydrogen = fuel.composition === null ? null : { burned: mass * burnedShare, lit: 'none' as const };
  return { mass, energy: mass * heatAtVolume * temperature, fuel: mass * fuelShare, fired: false, burn: null, autoignition, hydrogen };
}
/** キックで始めるときの、吸い込んだばかりのガス。直噴で、吸気弁がもう閉じていれば、噴いた後にする（DEF-14、2cA-02） */
function fresh(engine: Engine, chamber: Chamber, angle: number): ChamberState {
  const { gas, fuel, definition, period } = engine;
  const content = filled(engine, chamber, angle, AMBIENT.temperature, fuel.share, 0);
  if (definition.fuel !== 'hydrogen' || definition.supply !== 'direct' || isOpenToward(chamber.intake, angle, 1, period)) return content;
  const { injected, enthalpy } = directInjection(gas, fuel, content) ?? { injected: 0, enthalpy: 0 };
  return { ...content, mass: content.mass + injected, energy: content.energy + enthalpy, fuel: content.fuel + injected };
}

/**
 * 1 番より後の気筒の、初めの中身（AD-27）。自分の吸気の上死点に、1 番と同じガスが入ったところから、
 * 初めの回転数のまま、いまの角度まで回してきたものとする。刻みの上限までに計算できなければ null。15° の 1 区間を進める前に、1 回ずつ区切る。
 */
function* turned(engine: Engine, chamber: Chamber, from: State): Generator<void, ChamberState | null> {
  const alone: Engine = { ...engine, inertia: HEAVY, chambers: [{ ...chamber, delay: 0 }], valveStops: engine.valveStops.filter(({ cylinder }) => cylinder === 0) };
  let state = from;
  while (state.angle !== engine.period - chamber.delay) {
    yield;
    const result = advance(alone, state);
    if (result.type !== 'moved') return null;
    state = result.next;
  }
  return state.chambers[0];
}

function* start(engine: Engine): Generator<void, State | null> {
  const { from, rpm, ...controls } = engine.definition.start;
  const isRunning = from === 'running';
  // 弁とピストンの当たる範囲は、ほとんどが 0° を含む。下死点なら、どの定義でも範囲の外（AD-50）。ロータリーには、弁とピストンも、キックも無い
  const angle = isRunning ? (engine.valveTrain === null ? 0 : 540) : 180;
  const omega = rpm * RADIANS_PER_SECOND_PER_RPM;
  const [chamber, ...others] = engine.chambers;
  const first = isRunning ? filled(engine, chamber, angle, RESIDUAL_TEMPERATURE, 0, 1) : fresh(engine, chamber, angle);
  const state: State = {
    cycle: 0,
    angle,
    omega,
    time: 0,
    cycleEnergy: kineticEnergy(engine, angle, omega),
    chambers: [first],
    controls,
  };
  const chambers: [ChamberState, ...ChamberState[]] = [first];
  for (const each of others) {
    const content = yield* turned(engine, each, state);
    if (content === null) return null;
    chambers.push(content);
  }
  return freezeState({ ...state, chambers: chambers satisfies PerCylinder<ChamberState> });
}

/** 前に作った、初めの状態。6 気筒では 20 ミリ秒ほどかかり、共有 URL を書くたびに要る（6.3） */
const made = new WeakMap<Engine, State | null>();

/**
 * 初めの状態を、15° の 1 区間ずつ進めて作る（AD-66）。`next()` の 1 回が、長くて 1 区間。1 気筒なら、1 回で終わる。続けて進めても、間を置いても、結果は同じ。
 * 2 番から後の気筒のものを計算できなければ null。定義の検査（parse.ts）が、先に調べて断る（2aC-01）
 */
export function* prepareFirstState(engine: Engine): Generator<void, State | null> {
  const known = made.get(engine);
  if (known !== undefined) return known;
  const state = yield* start(engine);
  made.set(engine, state);
  return state;
}
/** 区切りながら進める計算を、終わりまで続ける */
export function finish<T>(steps: Generator<void, T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done === true) return step.value;
  }
}

/** 初めの状態（DEF-06・DEF-11）。中まで凍結してあり、同じエンジンには、いつも同じものを返す。 */
export function initialState(engine: Engine): State {
  const state = finish(prepareFirstState(engine));
  if (state === null) throw new Error('初めの状態を作れません。エンジンは parseEngine() で作ってください');
  return state;
}
