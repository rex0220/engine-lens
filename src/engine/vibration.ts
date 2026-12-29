import { cylinderAngle } from './cylinders';
import type { Engine } from './definition/compile';
import { inspect } from './inspect';
import { eccentricAt, type Rotor } from './rotary';
import { kineticEnergy, type State } from './state';
import { RADIANS_PER_DEGREE, RADIANS_PER_SECOND_PER_RPM } from './units';

/** 上下と横の成分。上と、正転でピンが上死点から動き出す側が正（PHY-08）。ロータリーでも、時計回りに回る軸の、上から動き出す側（右）が正。 */
export interface Sway {
  readonly vertical: number;
  readonly horizontal: number;
}
/** 台を揺らす力（N。全気筒の合計）と、偶力。 */
export interface Shake extends Sway {
  /**
   * 並びの真ん中から見た、力 × 位置の合計（N·m）（PHY-10）。台を傾けるように揺らす。上下の力によるものと、横の力によるもの。
   * 位置は、1 番から最後の気筒へ向かう向きが正。間隔は仮の値（AD-30）。1 ローターでは 0 とする（AD-58）
   */
  readonly couple: Sway;
}

const NONE: Sway = Object.freeze({ vertical: 0, horizontal: 0 });
/**
 * ローターが台を揺らす力（PHY-19）。重心は、出力軸のまわりを、軸と同じ速さで回る。自転は、台を揺らさない。
 * おもりが 100% なら、速さが変わっている間も、ちょうど 0。
 */
function rotorShakeAt({ mass, eccentricity, counterweight }: Rotor, angle: number, speed: number, acceleration: number): Shake {
  const swung = mass * eccentricity * (1 - counterweight);
  const toward = eccentricAt(angle) * RADIANS_PER_DEGREE;
  const [sin, cos, square] = [Math.sin(toward), Math.cos(toward), speed * speed];
  return Object.freeze({
    vertical: swung * (square * cos + acceleration * sin) + 0, // −0 にしない
    horizontal: swung * (square * sin - acceleration * cos) + 0,
    couple: NONE,
  });
}

/**
 * 部品が動くことで、台を揺らす力。`speed` は角度の速さ（rad/s）、`acceleration` はその変わる速さ（rad/s²）。
 * 気筒の中のガスは、シリンダーヘッドとクランクを反対向きに押すので、台を上下に揺らさない（設計書 5.3）。
 */
function shakeAt({ period, chambers, reciprocating, rotor }: Engine, angle: number, speed: number, acceleration: number): Shake {
  if (rotor !== null) return rotorShakeAt(rotor, angle, speed, acceleration);
  if (reciprocating === null) return Object.freeze({ ...NONE, couple: NONE });
  const { mass, radius, pistonAt, counterweight, shaft, spacing } = reciprocating;
  const square = speed * speed;
  const force = { vertical: 0, horizontal: 0 };
  const couple = { vertical: 0, horizontal: 0 };
  chambers.forEach(({ delay }, i) => {
    const local = cylinderAngle(angle, delay, period);
    const { slope, curve } = pistonAt(local);
    const theta = local * RADIANS_PER_DEGREE;
    const sin = Math.sin(theta);
    const cos = Math.cos(theta);
    const vertical = mass * (curve * square + slope * acceleration - (counterweight + shaft) * radius * (cos * square + sin * acceleration));
    const horizontal = (shaft - counterweight) * mass * radius * (sin * square - cos * acceleration);
    const place = (i - (chambers.length - 1) / 2) * spacing;
    force.vertical += vertical;
    force.horizontal += horizontal;
    couple.vertical += place * vertical;
    couple.horizontal += place * horizontal;
  });
  return Object.freeze({ ...force, couple: Object.freeze(couple) });
}

/** いまの瞬間に、台を揺らす力と偶力。速さの変わり方も入れる。止まっているときは 0。 */
export function shake(engine: Engine, state: State): Shake {
  const { net, reciprocating } = inspect(engine, state).torque;
  const inertia = 2 * kineticEnergy(engine, state.angle, 1); // 往復する部品のぶんを含む
  return shakeAt(engine, state.angle, state.omega, (net + reciprocating) / inertia);
}

/** 一定の速さで回るときの、1 回転に 1 回と 2 回の揺れの大きさ（力は N、偶力は N·m）。 */
export interface ShakeOrders {
  readonly first: Shake;
  readonly second: Shake;
}

/** 1 回転を分ける数。八次より上の揺れは、ごく小さい */
const DIVISIONS = 360;

/** 一定の回転数で回っているときの、一次と二次の大きさ。`plain` は、おもりもバランサー軸も無いとき。ロータリーの二次は 0（計算の丸めだけが残る）。 */
export function shakeOrders(engine: Engine, rpm: number): { readonly plain: ShakeOrders; readonly balanced: ShakeOrders } {
  const speed = rpm * RADIANS_PER_SECOND_PER_RPM;
  const ordersOf = (each: Engine): ShakeOrders => {
    const turn = Array.from({ length: DIVISIONS }, (_, i) => shakeAt(each, (360 * i) / DIVISIONS, speed, 0));
    /** 1 回転に `order` 回の揺れの大きさ。余弦と正弦のぶんを、足し合わせて取り出す */
    const sizeOf = (order: number, pick: (shaking: Shake) => number): number => {
      let cos = 0;
      let sin = 0;
      turn.forEach((shaking, i) => {
        const angle = (360 * i) / DIVISIONS;
        const value = pick(shaking);
        cos += value * Math.cos(order * angle * RADIANS_PER_DEGREE);
        sin += value * Math.sin(order * angle * RADIANS_PER_DEGREE);
      });
      return (2 / DIVISIONS) * Math.hypot(cos, sin);
    };
    const swayOf = (order: number, pick: (shaking: Shake) => Sway): Sway => ({
      vertical: sizeOf(order, (shaking) => pick(shaking).vertical),
      horizontal: sizeOf(order, (shaking) => pick(shaking).horizontal),
    });
    const shakeOf = (order: number): Shake => Object.freeze({ ...swayOf(order, (shaking) => shaking), couple: Object.freeze(swayOf(order, ({ couple }) => couple)) });
    return Object.freeze({ first: shakeOf(1), second: shakeOf(2) });
  };
  const { reciprocating, rotor } = engine;
  const plain: Engine = {
    ...engine,
    reciprocating: reciprocating === null ? null : { ...reciprocating, counterweight: 0, shaft: 0 },
    rotor: rotor === null ? null : { ...rotor, counterweight: 0 },
  };
  return Object.freeze({ plain: ordersOf(plain), balanced: ordersOf(engine) });
}
