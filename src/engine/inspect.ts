import type { Engine } from './definition/compile';
import { isBurning, pressureOf, temperatureOf } from './gas';
import { gasTorque, isStopped, kineticEnergy, type State } from './state';
import { RADIANS_PER_SECOND_PER_RPM } from './units';

export type Stroke = 'intake' | 'compression' | 'expansion' | 'exhaust';
const STROKES: readonly Stroke[] = ['intake', 'compression', 'expansion', 'exhaust'];

/** 角度（度。0 以上 720 未満）の行程。ちょうど 180° は圧縮とする。 */
export const strokeAt = (angle: number): Stroke => STROKES[Math.floor(angle / 180)] as Stroke;

/** 状態から読み取った値。SI 単位で、回転数だけ rpm。 */
export interface Reading {
  readonly stroke: Stroke;
  readonly pressure: number;
  readonly temperature: number;
  readonly volume: number;
  readonly rpm: number;
  /** クランクに働くトルク（N·m）。正転の向きが正 */
  readonly torque: {
    readonly gas: number;
    /** 摩擦と負荷の合計 */
    readonly resistance: number;
    /** 正味トルク。ガスと抵抗の合計 */
    readonly net: number;
    /** 往復する部品を加速・減速するぶん。正味トルクには含めない */
    readonly reciprocating: number;
  };
  readonly kineticEnergy: number;
  readonly stopped: boolean;
  /** 燃えているか。点火しても、燃える燃料がほとんど無ければ偽 */
  readonly burning: boolean;
}

/** いまの状態を読む。状態は変えない。 */
export function inspect(engine: Engine, state: State): Reading {
  const { angle, omega, controls, chambers: [content] } = state;
  const { volume, inertiaHalfSlope } = engine.chambers[0].shapeAt(angle);
  const gas = gasTorque(engine, state);
  const stopped = isStopped(engine, state);
  // 止まっている間は、抵抗がガスのトルクをちょうど打ち消す
  const direction = Math.sign(omega !== 0 ? omega : gas);
  const resistance = stopped ? -gas : -direction * (engine.friction + controls.load + engine.frictionPerSpeed * Math.abs(omega));
  return Object.freeze({
    stroke: strokeAt(angle),
    pressure: pressureOf(engine.gas, content.energy, volume),
    temperature: temperatureOf(engine.gas, content),
    volume,
    rpm: omega / RADIANS_PER_SECOND_PER_RPM,
    torque: Object.freeze({
      gas: gas + 0,
      resistance: resistance + 0,
      net: gas + resistance + 0,
      reciprocating: -inertiaHalfSlope * omega * omega + 0,
    }),
    kineticEnergy: kineticEnergy(engine, angle, omega),
    stopped,
    burning: isBurning(engine.fuel, content, content.burn),
  });
}
