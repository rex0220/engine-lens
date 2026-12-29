import { cylinderAngle } from './cylinders';
import type { Engine } from './definition/compile';
import { airOf, isBurning, pressureOf, propertiesOf, temperatureOf, volumeShareOf } from './gas';
import { endGasTemperature, gatheringOf } from './ignition';
import { cylinderOf, cylinderTorque, gasTorque, isStopped, kineticEnergy, type State } from './state';
import { RADIANS_PER_SECOND_PER_RPM } from './units';
import { type Hit, hitOf, type ValveName } from './valves';

export type Stroke = 'intake' | 'compression' | 'expansion' | 'exhaust';
const STROKES: readonly Stroke[] = ['intake', 'compression', 'expansion', 'exhaust'];

/** 気筒の角度（度。0 以上 `period` 未満）の行程。1 行程は、1 サイクルの 4 分の 1。境目ちょうどは、後の行程とする。 */
export const strokeAt = (angle: number, period: number): Stroke => STROKES[Math.floor(angle / (period / 4))] as Stroke;
/**
 * 1 区間の行程。`start` と `end` は、区間の両端の気筒の角度（度。0 以上 `period` 以下）。区間は、行程の境目をまたがない。
 * 両端の平均で決めると、境目のごく手前から始まる区間では、丸めで境目そのものになる（2aC-02）。
 */
export const strokeBetween = (start: number, end: number, period: number): Stroke => strokeAt(Math.min(start, end), period);

/** 弁の、いまの揚程と、ピストンとのすき間（m）。当たっていれば、すき間はちょうど 0 */
export interface ValveReading {
  readonly lift: number;
  readonly clearance: number;
}
/**
 * 弁がピストンに当たったこと（STP-15）。角度・行程・サイクルは、着く手前のもの。
 * 正転で 0° に着いて当たったなら、状態の角度と番号は、もう次のサイクルのものだが、ここでは、前のサイクルの 720°（排気行程）とする。
 */
export interface Collision extends Hit {
  /** 0 以上 720 以下 */
  readonly angle: number;
  readonly stroke: Stroke;
  readonly cycle: number;
}
function collisionOf(engine: Engine, state: State): Collision | null {
  const hit = hitOf(engine, state);
  if (hit === null) return null;
  const { period } = engine;
  const { angle, cycle } = state;
  if (hit.isBackward) return Object.freeze({ ...hit, angle, stroke: strokeAt(angle, period), cycle });
  const isWrapped = angle === 0;
  const end = isWrapped ? period : angle;
  const stroke = period / 4;
  // 正転で行程の境目ちょうどに着いたなら、終わったほうの行程
  return Object.freeze({ ...hit, angle: end, stroke: strokeAt(Math.ceil(end / stroke) * stroke - stroke, period), cycle: isWrapped ? cycle - 1 : cycle });
}

/** 状態から読み取った値。SI 単位で、回転数だけ rpm。行程・圧力・温度・容積・燃えているか・自然着火・水素は、選んだ気筒のもの。 */
export interface Reading {
  readonly stroke: Stroke;
  readonly pressure: number;
  readonly temperature: number;
  readonly volume: number;
  readonly rpm: number;
  /** クランクに働くトルク（N·m）。正転の向きが正 */
  readonly torque: {
    /** すべての気筒のガスの合計と、そのうちの、選んだ気筒のぶん */
    readonly gas: number;
    readonly cylinderGas: number;
    /** 摩擦と負荷の合計 */
    readonly resistance: number;
    /** 正味トルク。ガスと抵抗の合計 */
    readonly net: number;
    /** 往復する部品を加速・減速するぶん。正味トルクには含めない */
    readonly reciprocating: number;
  };
  readonly kineticEnergy: number;
  /** 止まっていて、もう動き出さないか。弁がピストンに当たっているときは偽 */
  readonly stopped: boolean;
  /** 燃えているか。点火しても、燃える燃料がほとんど無ければ偽 */
  readonly burning: boolean;
  /** 自然着火の途中のようす（PHY-11）。水素では、熱い所での着火のようす（PHY-15）。計算しない定義なら null */
  readonly autoignition: {
    /** 着火の進み。0〜1 */
    readonly progress: number;
    /** いまの圧力と温度が続くとしたときの、着火の遅れ τ（秒）。進みが 0 から 1 になるまでの時間で、残り時間ではない（2bD-01）。進みを足し上げている間だけ */
    readonly delay: number | null;
    /** 炎がまだ届いていない混合気の温度（K）。炎が広がっている間だけ */
    readonly endGas: number | null;
  } | null;
  /** 作動室の水素（PHY-14）。水素でない定義なら null */
  readonly hydrogen: {
    /** 水素が、作動室のガスの体積に占める割合。0〜1 */
    readonly share: number;
    /** 空気の質量（kg）。燃えた後のガスは含めない */
    readonly air: number;
  } | null;
  /** 弁とピストン（PHY-17・STP-15）。定義に `belt` が無ければ null */
  readonly valves: (Readonly<Record<ValveName, ValveReading>> & {
    /** 当たっていなければ null */
    readonly collision: Collision | null;
  }) | null;
}

/** いまの状態を読む。状態は変えない。`cylinder` は、読む気筒の番号（0 から数える）。無い番号なら例外 */
export function inspect(engine: Engine, state: State, cylinder = 0): Reading {
  const { period } = engine;
  const { angle, omega, controls } = state;
  const [chamber, content] = cylinderOf(engine, state, cylinder);
  const local = cylinderAngle(angle, chamber.delay, period);
  const { volume } = chamber.shapeAt(local);
  const inertiaHalfSlope = engine.chambers.reduce((sum, { delay, shapeAt }) => sum + shapeAt(cylinderAngle(angle, delay, period)).inertiaHalfSlope, 0);
  const gas = gasTorque(engine, state);
  const collision = collisionOf(engine, state);
  // 止まっている間は、抵抗がガスのトルクをちょうど打ち消す。当たるのと同時に速さが 0 になったときも、弁がピストンを止めているので、
  // ガスのトルクが摩擦と負荷を越えていても同じ（2dC-01）
  const isHeld = isStopped(engine, state) || (omega === 0 && collision !== null);
  const direction = Math.sign(omega !== 0 ? omega : gas);
  const resistance = isHeld ? -gas : -direction * (engine.friction + controls.load + engine.frictionPerSpeed * Math.abs(omega));
  const [pressure, temperature] = [pressureOf(engine.gas, content.energy, volume), temperatureOf(propertiesOf(engine.gas, engine.fuel, content), content)];
  const { ignitionDelay } = engine;
  const autoignitionNow = (): Reading['autoignition'] => {
    if (content.autoignition === null || ignitionDelay === null) return null;
    const { progress, reference } = content.autoignition;
    const endGas = reference === null ? null : endGasTemperature(engine.gas, reference, pressure);
    const isGathering = gatheringOf(engine, chamber, local, direction < 0 ? -1 : 1, content) !== null;
    return Object.freeze({ progress, delay: isGathering ? ignitionDelay(pressure, endGas ?? temperature) : null, endGas });
  };
  const { valveTrain } = engine;
  const valvesNow = (): Reading['valves'] => {
    if (valveTrain === null) return null;
    const read = (valve: ValveName): ValveReading =>
      Object.freeze({ lift: valveTrain.liftAt(valve, local), clearance: collision?.valves.includes(valve) ? 0 : valveTrain.clearanceAt(valve, local) });
    return Object.freeze({ exhaust: read('exhaust'), intake: read('intake'), collision });
  };
  return Object.freeze({
    stroke: collision?.stroke ?? strokeAt(local, period),
    pressure,
    temperature,
    volume,
    rpm: omega / RADIANS_PER_SECOND_PER_RPM,
    torque: Object.freeze({
      gas: gas + 0,
      cylinderGas: cylinderTorque(engine, state, cylinder) + 0,
      resistance: resistance + 0,
      net: gas + resistance + 0,
      reciprocating: -inertiaHalfSlope * omega * omega + 0,
    }),
    kineticEnergy: kineticEnergy(engine, angle, omega),
    stopped: isHeld && collision === null,
    burning: isBurning(engine.fuel, content, content.burn),
    autoignition: autoignitionNow(),
    hydrogen: content.hydrogen === null ? null : Object.freeze({ share: volumeShareOf(engine.gas, engine.fuel, content), air: airOf(content) }),
    valves: valvesNow(),
  });
}
