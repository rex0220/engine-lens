import type { Engine } from './definition/compile';
import { inspect } from './inspect';
import { kineticEnergy, type State } from './state';
import { RADIANS_PER_DEGREE, RADIANS_PER_SECOND_PER_RPM } from './units';

/** 台を揺らす力（N）。上と、正転でピンが上死点から動き出す側が正（PHY-08）。 */
export interface Shake {
  readonly vertical: number;
  readonly horizontal: number;
}

/**
 * 部品が動くことで、台を揺らす力。`speed` は角度の速さ（rad/s）、`acceleration` はその変わる速さ（rad/s²）。
 * 気筒の中のガスは、シリンダーヘッドとクランクを反対向きに押すので、台を上下に揺らさない（設計書 5.3）。
 */
function shakeAt({ reciprocating }: Engine, angle: number, speed: number, acceleration: number): Shake {
  const { mass, radius, pistonAt, counterweight, shaft } = reciprocating;
  const { slope, curve } = pistonAt(angle);
  const theta = angle * RADIANS_PER_DEGREE;
  const sin = Math.sin(theta);
  const cos = Math.cos(theta);
  const square = speed * speed;
  return Object.freeze({
    vertical: mass * (curve * square + slope * acceleration - (counterweight + shaft) * radius * (cos * square + sin * acceleration)) + 0,
    horizontal: (shaft - counterweight) * mass * radius * (sin * square - cos * acceleration) + 0,
  });
}

/** いまの瞬間に、台を揺らす力。速さの変わり方も入れる。止まっているときは 0。 */
export function shake(engine: Engine, state: State): Shake {
  const { net, reciprocating } = inspect(engine, state).torque;
  const inertia = 2 * kineticEnergy(engine, state.angle, 1); // 往復する部品のぶんを含む
  return shakeAt(engine, state.angle, state.omega, (net + reciprocating) / inertia);
}

/** 一定の速さで回るときの、1 回転に 1 回と 2 回の揺れの大きさ（N）。 */
export interface ShakeOrders {
  readonly first: Shake;
  readonly second: Shake;
}

/** 1 回転を分ける数。八次より上の揺れは、ごく小さい */
const DIVISIONS = 360;

/** 一定の回転数で回っているときの、一次と二次の大きさ。`plain` は、おもりもバランサー軸も無いとき。 */
export function shakeOrders(engine: Engine, rpm: number): { readonly plain: ShakeOrders; readonly balanced: ShakeOrders } {
  const speed = rpm * RADIANS_PER_SECOND_PER_RPM;
  const ordersOf = (each: Engine): ShakeOrders => {
    /** 1 回転に `order` 回の揺れの大きさ。余弦と正弦のぶんを、足し合わせて取り出す */
    const sizeOf = (order: number, pick: (shaking: Shake) => number): number => {
      let cos = 0;
      let sin = 0;
      for (let i = 0; i < DIVISIONS; i += 1) {
        const angle = (360 * i) / DIVISIONS;
        const value = pick(shakeAt(each, angle, speed, 0));
        cos += value * Math.cos(order * angle * RADIANS_PER_DEGREE);
        sin += value * Math.sin(order * angle * RADIANS_PER_DEGREE);
      }
      return (2 / DIVISIONS) * Math.hypot(cos, sin);
    };
    const shakeOf = (order: number): Shake =>
      Object.freeze({ vertical: sizeOf(order, ({ vertical }) => vertical), horizontal: sizeOf(order, ({ horizontal }) => horizontal) });
    return Object.freeze({ first: shakeOf(1), second: shakeOf(2) });
  };
  const plain: Engine = { ...engine, reciprocating: { ...engine.reciprocating, counterweight: 0, shaft: 0 } };
  return Object.freeze({ plain: ordersOf(plain), balanced: ordersOf(engine) });
}
