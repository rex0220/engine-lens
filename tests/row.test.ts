import { describe, expect, it } from 'vitest';
import { cylinderAngle, type Engine, initialState, inspect, type State, trace } from '../src/engine';
import { advance } from '../src/engine/section';
import { cylinderCycle } from '../src/explain';
import { LAYOUTS } from '../src/share/layout';
import { bodyOf, poseOf } from '../src/ui/model/cutaway';
import { createPlayer, type Player } from '../src/ui/model/player';
import { createRecent } from '../src/ui/model/recent';
import { stateAt } from '../src/ui/model/reel';
import { barsOf, membersOf, rowPlan } from '../src/ui/model/row';
import { arranged, CYCLE, engineOf, MULTI, withState } from './helpers';

// 2 気筒以上の図（UI-11〜13、設計書 6.5）。画面の動きは ui/cylinders.test.tsx。

const single = engineOf(arranged('1'));
const engines = new Map(MULTI.map((name) => [name, engineOf(arranged(name))]));
const engine = (name: (typeof MULTI)[number]): Engine => engines.get(name)!;
const statesOf = (target: Engine, count: number): State[] => {
  const states = [initialState(target)];
  while (states.length <= count) {
    const result = advance(target, states.at(-1)!);
    if (result.type !== 'moved') throw new Error(result.type);
    states.push(result.next);
  }
  return states;
};

describe('選んだ気筒の断面図（UI-11）', () => {
  it.each(MULTI)('並び %s: 1 気筒のときと同じ大きさに拡大し、部品は、気筒の角度のところにある', (name) => {
    const target = engine(name);
    const [body, plain] = [bodyOf(target), bodyOf(single)];
    for (const key of ['halfBore', 'head', 'skirt', 'highest', 'top', 'flywheel'] as const) expect(body[key], key).toBeCloseTo(plain[key], 9);
    for (const state of statesOf(target, 48)) {
      LAYOUTS[name].delays.forEach((delay, i) => {
        const pose = poseOf(target, state, i);
        const other = poseOf(single, withState(initialState(single), { angle: cylinderAngle(state.angle, delay, CYCLE) }));
        expect(pose.angle).toBe(cylinderAngle(state.angle, delay, CYCLE));
        for (const [a, b] of [[pose.crown, other.crown], [pose.wrist, other.wrist], [pose.pin[0], other.pin[0]], [pose.pin[1], other.pin[1]]] as const) expect(a).toBeCloseTo(b, 9);
      });
    }
  });
});

describe('並びの図（UI-12）', () => {
  it.each(MULTI)('並び %s: どの記録でも、気筒ごとの行程・燃焼・点火の角度が、計算のとおり', (name) => {
    const target = engine(name);
    let early = 0;
    for (const state of statesOf(target, 60)) {
      membersOf(target, state).forEach(({ stroke, burning, spark, pose }, i) => {
        const { delay } = target.chambers[i]!;
        const seen = inspect(target, state, i);
        expect([stroke, burning, pose!.angle]).toEqual([seen.stroke, seen.burning, cylinderAngle(state.angle, delay, CYCLE)]);
        expect(spark).toBe((350 + delay) % 720);
        if (burning && stroke === 'compression') early += 1;
      });
    }
    // 点火の 350° から上死点までは、燃えながらの圧縮行程（2aB-06）。15° の目盛りの記録には、上死点の 360° だけが残る
    const sparking = trace(target, statesOf(target, 60).find((state) => state.angle === 345)!)!;
    early += sparking.points.filter(({ state }) => membersOf(target, state).some(({ stroke, burning }) => burning && stroke === 'compression')).length;
    expect(early).toBeGreaterThan(0);
    const off = statesOf(target, 1).map((state) => withState(state, { controls: { ...state.controls, spark: false } }));
    expect(membersOf(target, off[0]!).map(({ spark }) => spark)).toEqual(LAYOUTS[name].delays.map(() => null));
  });

  it.each(MULTI)('並び %s: 一覧の帯は、0〜720° を切れ目なく覆い、どの角度でも、その気筒の行程になる', (name) => {
    for (const chamber of engine(name).chambers) {
      const bars = barsOf(chamber, CYCLE);
      expect([bars[0]!.from, bars.at(-1)!.to]).toEqual([0, 720]);
      bars.slice(1).forEach(({ from, stroke }, i) => expect([from, stroke !== bars[i]!.stroke]).toEqual([bars[i]!.to, true]));
      for (let angle = 0.5; angle < 720; angle += 1) {
        const bar = bars.find(({ from, to }) => from <= angle && angle < to)!;
        const names = ['intake', 'compression', 'expansion', 'exhaust'];
        expect(bar.stroke).toBe(names[Math.floor(((angle - chamber.delay + 720) % 720) / 180)]);
      }
    }
  });

  it.each(MULTI)('並び %s: 大きい図でも小さい図でも、気筒と一覧は図の中に入り、重ならない', (name) => {
    const target = engine(name);
    const body = bodyOf(target);
    for (const [width, height] of [[248, 73], [180, 150], [246, 149], [342, 711], [288, 193], [840, 423], [1100, 700], [500, 219], [500, 220]] as const) {
      for (const isSmall of [false, true]) {
        const { centers, pitch, top, bottom, axis, scale, chart, lines } = rowPlan(target, body, { width, height }, isSmall);
        const label = `${width}×${height} ${isSmall}`;
        expect(centers, label).toHaveLength(target.chambers.length);
        expect([centers[0]! - pitch / 2 >= -1e-9, centers.at(-1)! + pitch / 2 <= width + 1e-9, top >= 0, axis > top, bottom > axis], label).toEqual(Array(5).fill(true));
        expect(2 * body.halfBore * scale, label).toBeLessThan(pitch);
        // 天井は、名前を書く所の下
        expect(axis + body.highest * scale, label).toBeGreaterThanOrEqual(top + lines * 15 - 1e-9);
        expect(chart === null, label).toBe(isSmall);
        if (chart === null) expect(bottom, label).toBeLessThanOrEqual(height + 1e-9);
        else expect([bottom <= chart.top + 1e-9 || height < 100, chart.top + centers.length * chart.rowHeight < height, chart.rowHeight >= 12], label).toEqual([true, true, true]);
      }
    }
  });
});

describe('選んだ気筒の、途中の値（UI-11・UI-13）', () => {
  const played = (name: (typeof MULTI)[number], count: number): Player => {
    const player = createPlayer(engine(name));
    for (let i = 0; i < count; i += 1) player.step();
    return player;
  };

  it.each(MULTI)('並び %s: 気筒ごとに読む。角度は気筒のもので、0° をまたがず、行程とサイクルが 1 つに決まる', (name) => {
    const player = played(name, 100);
    const recent = createRecent(player);
    LAYOUTS[name].delays.forEach((delay, i) => {
      const { near, far } = recent.at(player.latest, i);
      expect(recent.at(player.latest, i)).toBe(recent.at(player.latest, i)); // 控えを使う
      for (const { from, next, cycle, stroke, samples } of [...far, ...near]) {
        expect(cycle).toBe(Math.min(cylinderCycle(player.engine, from, i), cylinderCycle(player.engine, next, i)));
        const first = ['intake', 'compression', 'expansion', 'exhaust'].indexOf(stroke) * 180;
        const traced = trace(player.engine, from)!;
        samples.forEach(({ angle, pressure, cylinderTorque, torque, speed }, k) => {
          const seen = inspect(player.engine, traced.points[k]!.state, i);
          expect([pressure, cylinderTorque, torque, speed]).toEqual([seen.pressure, seen.torque.cylinderGas, seen.torque.net, seen.rpm]);
          expect(angle >= first && angle <= first + 180).toBe(true);
          // 気筒の角度に遅れを足すと、クランクの角度に戻る
          const { cycle: crank, angle: at } = traced.points[k]!.state;
          expect(Math.abs(cycle * 720 + angle + delay - (crank * 720 + at))).toBeLessThan(1e-6);
        });
      }
    });
  });

  it('気筒を替えても、計算し直さない。気筒ごとのガスのトルクを足すと、全体のガスのトルクになる', () => {
    const player = played('4', 60);
    const recent = createRecent(player);
    const spans = [0, 1, 2, 3].map((i) => recent.at(player.latest, i));
    const start = spans[0]!.near.at(-1)!;
    for (const { near } of spans) expect(near.at(-1)!.balance).toBe(start.balance);
    spans[0]!.near.forEach((section, n) => section.samples.forEach(({ torque }, k) => {
      const { torque: whole } = inspect(player.engine, trace(player.engine, section.from)!.points[k]!.state);
      const total = spans.reduce((sum, { near }) => sum + near[n]!.samples[k]!.cylinderTorque, 0);
      expect(Math.abs(total - whole.gas)).toBeLessThan(1e-9 * Math.max(1, Math.abs(whole.gas)));
      expect(torque).toBe(whole.net);
    }));
  });

  it('区間の途中の瞬間も、どの気筒も、前後の点の間の値になる（5.5）', () => {
    for (const name of MULTI) {
      const from = statesOf(engine(name), 30).at(-1)!;
      const { points } = trace(engine(name), from)!;
      points.slice(1).forEach(({ elapsed, state: after }, k) => {
        const { state: before, elapsed: since } = points[k]!;
        const { chambers } = stateAt(points, (since + elapsed) / 2, CYCLE);
        chambers.forEach(({ mass, energy }, i) => {
          const [a, b] = [before.chambers[i]!, after.chambers[i]!];
          expect([mass >= Math.min(a.mass, b.mass) - 1e-15, mass <= Math.max(a.mass, b.mass) + 1e-15]).toEqual([true, true]);
          expect(energy).toBeCloseTo((a.energy + b.energy) / 2, 9);
        });
      });
    }
  });
});
