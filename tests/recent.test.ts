import { describe, expect, it } from 'vitest';
import { inspect, trace } from '../src/engine';
import { phaseOf } from '../src/explain';
import { type SampleId } from '../src/samples';
import { sampleEngine } from '../src/share/experiment';
import { createPlayer, type Player, type PlayerOptions } from '../src/ui/model/player';
import { createRecent, type Section, type Span } from '../src/ui/model/recent';
import { ROTARY, SAMPLE_IDS, totalAngle } from './helpers';

const always = (): boolean => true;
function settle(player: Player): void {
  while (player.isBusy) player.advance(1, always);
}
const playerOf = (id: SampleId, options?: PlayerOptions): Player => createPlayer(sampleEngine(id), options);
/** `cycles` サイクルぶん、まとめて進めた再生。 */
function skipped(id: SampleId, cycles: number, options?: PlayerOptions): Player {
  const player = playerOf(id, options);
  player.skip(cycles);
  settle(player);
  return player;
}
const sizeOf = ({ from, next }: Section, period?: number): number => Math.abs(totalAngle(next, period) - totalAngle(from, period));
const sum = (sections: readonly Section[], period?: number): number => sections.reduce((total, section) => total + sizeOf(section, period), 0);
const all = ({ near, far }: Span): readonly Section[] => [...far, ...near];

describe('直近の区間（UI-05・08、5.8 のさかのぼり方）', () => {
  it('ふつうに回っていれば、直近の 720° と、その前の 720° が、48 区間ずつ', () => {
    const player = skipped('idle-1', 10);
    const { near, far } = createRecent(player).at(player.latest);
    expect([near.length, far.length, sum(near), sum(far)]).toEqual([48, 48, 720, 720]);
    expect(near.at(-1)!.next).toEqual(player.record.state);
    expect(near[0]!.from).toBe(player.recordAt(player.latest - 48).state);
    expect(far[0]!.from).toBe(player.recordAt(player.latest - 96).state);
  });

  it.each(SAMPLE_IDS)('%s: どの記録からさかのぼっても、1 サイクルと 2 サイクルに初めて届くところまでの区間が、切れ目なく並ぶ（AD-52）', (id) => {
    const player = playerOf(id);
    for (let count = 0; count < 150 && player.halt === null; count += 1) player.step();
    if (player.halt === null) player.control({ load: 1 });
    player.step();
    settle(player);
    const recent = createRecent(player);
    const { period } = player.engine;
    let isTurned = false;
    for (let position = player.latest; position >= 0; position -= 1) {
      const { near, far } = recent.at(position);
      // 別のやり方で数える: 端の区間を除くと届かず、入れると届く
      for (const [sections, whole] of [[near, period], [all({ near, far }), 2 * period]] as const) {
        if (sections[0] === undefined) continue;
        const reached = sum(sections, period);
        expect(reached - sizeOf(sections[0], period)).toBeLessThan(whole);
        if (reached < whole) expect(sections[0].from).toBe(player.recordAt(0).state);
      }
      const sections = all({ near, far });
      sections.slice(1).forEach(({ from }, i) => expect(totalAngle(from, period)).toBe(totalAngle(sections[i]!.next, period)));
      expect(new Set(sections).size).toBe(sections.length);
      isTurned ||= sections.some(({ from, next }) => totalAngle(next, period) < totalAngle(from, period));
    }
    expect(isTurned).toBe(id === 'light-flywheel-1' || id === 'early-spark-1');
  });

  it('操作の記録は、角度も時間も 0 として、間に挟まっていても続ける', () => {
    const player = playerOf('idle-1');
    player.step();
    player.control({ load: 1 });
    player.control({ load: 2 });
    player.step();
    const { near, far } = createRecent(player).at(4);
    expect([near.length, far.length, near[1]!.from.controls.load]).toEqual([2, 0, 2]);
    expect(createRecent(player).at(3).near).toHaveLength(1);
    expect(createRecent(player).at(0)).toEqual({ near: [], far: [] });
  });

  it('古い記録が捨てられていれば、残っているところまで。始めた記録が消えていても、壊れない', () => {
    const player = skipped('idle-1', 10, { limit: 60 });
    const recent = createRecent(player);
    const { near, far } = recent.at(player.latest);
    expect([near.length, far.length, player.oldest]).toEqual([48, 11, player.latest - 59]);
    // 見せていた記録が、まとめて進めている間に消えても、前の線を保つ。ほかの消えた記録なら、何も無い
    const shown = player.latest;
    const before = recent.at(shown);
    player.skip(10);
    settle(player);
    expect(player.oldest).toBeGreaterThan(shown);
    expect(recent.at(shown)).toBe(before);
    expect(recent.at(shown - 1)).toEqual({ near: [], far: [] });
  });

  it('範囲の中の区間は計算し直さず、外れたものは捨てる', () => {
    const player = skipped('idle-1', 10);
    const recent = createRecent(player);
    const { near } = recent.at(200);
    expect(recent.at(200).near).toBe(near);
    expect(recent.at(201).near.slice(0, -1)).toEqual(near.slice(1));
    recent.at(201).near.slice(0, -1).forEach((section, i) => expect(section).toBe(near[i + 1]));
    recent.at(400);
    expect(recent.at(200).near[0]).not.toBe(near[0]);
    expect(recent.at(200).near[0]).toEqual(near[0]);
  });

  it('過去へ戻って操作し、番号の同じ別の記録になったら、計算し直す', () => {
    const player = skipped('idle-1', 1);
    const recent = createRecent(player);
    const before = recent.at(30).near;
    player.seek(28);
    player.control({ load: 40 });
    player.step();
    const after = recent.at(30).near;
    expect([before.length, after.length]).toEqual([30, 29]);
    expect(after.at(-1)!.next).toEqual(player.record.state);
    expect(after[0]).toBe(before[0]);
    player.reset();
    player.step();
    expect(recent.at(1).near.at(-1)!.from).toBe(player.recordAt(0).state);
  });
});

describe('図に描く値（UI-05）', () => {
  it.each(SAMPLE_IDS)('%s: 途中の値は、trace() の点を読んだもの。角度は 0 以上、1 サイクル以下で、進む向きに並ぶ', (id) => {
    const engine = sampleEngine(id);
    const { period } = engine;
    const player = playerOf(id);
    for (let count = 0; count < 100; count += 1) player.step();
    settle(player);
    const ends = new Set<number>();
    for (const { from, next, cycle, stroke, balance, samples } of all(createRecent(player).at(player.latest))) {
      const traced = trace(engine, from)!;
      expect([next, balance, samples.length]).toEqual([traced.next, traced.balance, traced.points.length]);
      const direction = Math.sign(totalAngle(next, period) - totalAngle(from, period));
      samples.forEach(({ angle, elapsed, ...values }, i) => {
        const { state, elapsed: since } = traced.points[i]!;
        const { volume, pressure, temperature, rpm, torque } = inspect(engine, state);
        expect(values).toEqual({ volume, pressure, temperature, speed: rpm, torque: torque.net, cylinderTorque: torque.cylinderGas, ignition: phaseOf(state.chambers[0]) });
        expect([elapsed, cycle * period + angle]).toEqual([since, totalAngle(state, period)]);
        expect(angle >= 0 && angle <= period).toBe(true);
        if (i > 0) expect(direction * (angle - samples[i - 1]!.angle)).toBeGreaterThanOrEqual(0);
      });
      // 行程は、区間のどの点も入っている 180°（ロータリーは 270°）の範囲で決まる
      const first = ['intake', 'compression', 'expansion', 'exhaust'].indexOf(stroke) * (period / 4);
      for (const { angle } of samples) expect(angle >= first && angle <= first + period / 4).toBe(true);
      ends.add(samples.at(-1)!.angle);
    }
    // 着いた 720°（1,080°）は、0° にしない
    if (id === 'idle-1' || id === ROTARY) expect([ends.has(period), ends.has(0)]).toEqual([true, false]);
  });
});
