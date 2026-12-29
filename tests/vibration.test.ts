import { describe, expect, it } from 'vitest';
import { type Engine, initialState, inspect, shake, shakeOrders, type State } from '../src/engine';
import { advance } from '../src/engine/section';
import { changed, engineOf, integrate, type Json, type Moment, move, rateOf, sample, untilZero, withState, ZERO } from './helpers';

const withBalancer = (counterweight: number, shaft: number, change: (json: Json) => void = () => {}): Engine =>
  engineOf(
    changed('idle-1', (json) => {
      json.balancer = { counterweight, shaft };
      change(json);
    }),
  );

/** 部品の位置を、時間で 2 回数値微分して求めた、台を揺らす力。エンジンの式は使わない。 */
function numericShake(engine: Engine, state: State): { vertical: number; horizontal: number } {
  const { definition } = engine;
  const cylinder = 'cylinders' in definition ? definition.cylinders[0] : undefined;
  if (cylinder === undefined) throw new Error('気筒が無い');
  const { balancer } = definition;
  const radius = cylinder.stroke / 2000;
  const rod = cylinder.rod / 1000;
  /** 質量 × 位置の合計。上と、ピンが動き出す側が正 */
  const placeOf = (degrees: number) => {
    const theta = (degrees * Math.PI) / 180;
    const [up, side] = [radius * Math.cos(theta), radius * Math.sin(theta)];
    const piston = up + Math.sqrt(rod ** 2 - side ** 2);
    const { counterweight, shaft } = balancer;
    return [piston - counterweight * up - shaft * up, -counterweight * side + shaft * side].map((place) => place * cylinder.reciprocatingMass) as [number, number];
  };
  const [content] = state.chambers;
  const from: Moment = { ...ZERO, angle: state.angle, omega: state.omega, mass: content.mass, energy: content.energy, fuel: content.fuel };
  const direction = (state.omega !== 0 ? state.omega : inspect(engine, state).torque.gas) > 0 ? 1 : -1;
  const rate = rateOf(engine, state.controls, direction, content.burn);
  const h = 2e-5;
  const [before, now, after] = [-h, 0, h].map((time) => placeOf(integrate(rate, from, time, 4).angle)) as [[number, number], [number, number], [number, number]];
  const forceOf = (axis: 0 | 1): number => -(before[axis] - 2 * now[axis] + after[axis]) / h ** 2;
  return { vertical: forceOf(0), horizontal: forceOf(1) };
}

describe('いまの瞬間に、台を揺らす力（PHY-08）', () => {
  it.each([
    [0, 0],
    [0.5, 0],
    [0.5, 0.5],
    [1, 0],
    [0.3, 0.8],
  ])('おもり %d・軸 %d: 部品の位置を数値微分した力と合う', (counterweight, shaft) => {
    const engines = [
      withBalancer(counterweight, shaft),
      withBalancer(counterweight, shaft, (json) => (json.crankshaft.inertia = 0.005)), // 逆転して止まる
      withBalancer(counterweight, shaft, (json) => Object.assign(json.start, { from: 'kick', rpm: 700, throttle: 1, advance: 40 })), // 逆向きに回る
    ];
    let compared = 0;
    let turned = 0;
    for (const engine of engines) {
      const scale = 0.25 * 0.0325 * 50 ** 2;
      let state = initialState(engine);
      for (let i = 0; i < 60; i += 1) {
        const expected = numericShake(engine, state);
        const actual = shake(engine, state);
        expect(Math.abs(actual.vertical - expected.vertical), `${state.angle}° の上下`).toBeLessThan(1e-3 * scale);
        expect(Math.abs(actual.horizontal - expected.horizontal), `${state.angle}° の横`).toBeLessThan(1e-3 * scale);
        compared += 1;
        if (state.omega === 0 && !inspect(engine, state).stopped) turned += 1;
        const result = advance(engine, state);
        if (result.type !== 'moved' || inspect(engine, result.next).stopped) break;
        state = result.next;
      }
    }
    expect(compared).toBeGreaterThan(100);
    expect(turned).toBeGreaterThan(1); // 逆転の瞬間も比べている
  });

  it('逆転の瞬間は、速さが 0 でも揺れる。止まっているときは 0', () => {
    const engine = engineOf(sample('light-flywheel-1'));
    const turning = untilZero(engine);
    expect(Math.abs(shake(engine, turning).vertical)).toBeGreaterThan(1);
    const stopped = withState(initialState(engine), { omega: 0 });
    expect(shake(engine, stopped)).toEqual({ vertical: 0, horizontal: 0, couple: { vertical: 0, horizontal: 0 } });
  });

  it('おもりと軸を変えても、回転の結果はビットまで同じ（AD-21）', () => {
    const results = [withBalancer(0, 0), withBalancer(1, 1)].map((engine) => {
      let state = initialState(engine);
      for (let i = 0; i < 200; i += 1) state = move(engine, state).next;
      return JSON.stringify(state);
    });
    expect(results[0]).toBe(results[1]);
  });
});

describe('一次と二次の大きさ（PHY-08）', () => {
  /** 往復する部品の質量 × クランクの半径 × 速さの 2 乗 */
  const unit = (rpm: number): number => 0.25 * 0.0325 * ((rpm * Math.PI) / 30) ** 2;

  it.each([1, 2, 5])('コンロッドが行程の %d 倍のとき、式の展開の値と合う', (ratio) => {
    const { plain } = shakeOrders(withBalancer(0.5, 0, (json) => (json.cylinders[0].rod = 65 * ratio)), 3000);
    const lambda = 0.5 / ratio;
    // 二次の係数の展開。λ⁹ より先は省く
    const second = lambda + lambda ** 3 / 4 + (15 * lambda ** 5) / 128 + (35 * lambda ** 7) / 512;
    expect(plain.first.vertical / unit(3000)).toBeCloseTo(1, 10);
    expect(Math.abs(plain.second.vertical / unit(3000) / second - 1)).toBeLessThan(ratio === 1 ? 5e-4 : 1e-6);
    expect(plain.first.horizontal + plain.second.horizontal).toBeCloseTo(0, 9);
  });

  it('おもりと軸が半分ずつなら一次が消え、二次は残る', () => {
    const { plain, balanced } = shakeOrders(withBalancer(0.5, 0.5), 3000);
    expect(balanced.first.vertical).toBeCloseTo(0, 9);
    expect(balanced.first.horizontal).toBeCloseTo(0, 9);
    expect(balanced.second.vertical).toBeCloseTo(plain.second.vertical, 9);
    expect(plain.first.vertical / unit(3000)).toBeCloseTo(1, 10); // 「おもり無し」は、軸も無いとき
    expect(plain.first.horizontal).toBeCloseTo(0, 9);
  });

  it('おもりだけなら、一次の上下が減ったぶんだけ、横に出る', () => {
    const half = shakeOrders(withBalancer(0.5, 0), 3000).balanced;
    expect(half.first.vertical / unit(3000)).toBeCloseTo(0.5, 10);
    expect(half.first.horizontal / unit(3000)).toBeCloseTo(0.5, 10);
    const full = shakeOrders(withBalancer(1, 0), 3000).balanced;
    expect(full.first.vertical).toBeCloseTo(0, 9);
    expect(full.first.horizontal / unit(3000)).toBeCloseTo(1, 10);
  });

  it('標準の値での大きさ（設計書 付録 C.1）', () => {
    const engine = engineOf(sample('idle-1'));
    const sizes = [955, 3000, 6000].map((rpm) => {
      const { first, second } = shakeOrders(engine, rpm).plain;
      return [Math.round(first.vertical), Math.round(second.vertical)];
    });
    expect(sizes).toEqual([[81, 22], [802, 221], [3208, 885]]);
    // 逆向きに回っていても、大きさは同じ。止まっていれば 0
    expect(shakeOrders(engine, -3000)).toEqual(shakeOrders(engine, 3000));
    expect(shakeOrders(engine, 0).balanced.first).toEqual({ vertical: 0, horizontal: 0, couple: { vertical: 0, horizontal: 0 } });
  });
});
