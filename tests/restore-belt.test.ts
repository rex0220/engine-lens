import { describe, expect, it } from 'vitest';
import { createSession, type Engine, initialState, restoreState, type State } from '../src/engine';
import { advance } from '../src/engine/section';
import { belted, checkRoundTrip, copied, engineOf, type Json, links, open, overlapped, sample, withState } from './helpers';

const kick = (json: Json): void => void (json.start.from = 'kick');
const ratio = (value: number) => (json: Json): void => void (json.cylinders[0].compressionRatio = value);
const backward = belted(4, (json) => {
  kick(json);
  ratio(14)(json);
  json.crankshaft.inertia = 0.02;
  Object.assign(json.start, { rpm: 400, advance: 45, load: 0 });
});
/** 当たるまでの、すべての状態。最後が、衝突した状態 */
function statesOf(engine: Engine): readonly State[] {
  const session = createSession(engine);
  const states = [session.current.state];
  while (session.step() === null) {
    states.push(session.current.state);
    if (states.length > 2000) throw new Error('当たらない');
  }
  expect(session.step()).toBe('collided');
  return states;
}
const passes = (engine: Engine, state: State): boolean => restoreState(engine, copied(state)) !== null;

/** 当たる弁・向き・深さの違うもの（TST-04 に並べるもの） */
const CRASHES: readonly (readonly [string, Json])[] = [
  ['5 コマ遅れ', belted(5)],
  ['5 コマ早い', belted(-5)],
  ['逆転で当たる', backward],
  ['ちょうど 0° で当たる', belted(-5, ratio(9.58483698))],
  ['2 つの弁の範囲が重なる', overlapped(0, 15)],
  ['1 点だけで触れる', belted(7, (json) => (json.belt.lift = 65 / 9))],
  ...([[2, 23], [2, 22.968597737], [5, 9.2899299603], [7, 8.2222222215]] as const).flatMap(([slip, value]) =>
    [1, -1].map((side): readonly [string, Json] => [`圧縮比 ${value} の ${side * slip} コマ`, belted(side * slip, ratio(value))])),
];

describe('ベルトのある状態の検査（SHR-02・SHR-06、設計書 9.3）', () => {
  it.each(CRASHES)('%s: 始めから衝突までのどの状態も通り、ビットまで同じで、前の記録とつながる', (_, json) => {
    const engine = engineOf(json);
    const states = statesOf(engine);
    expect(checkRoundTrip(engine, states)).toBe(states.length);
    const [before, hit] = [states.at(-2)!, states.at(-1)!];
    const session = open(engine, restoreState(engine, copied(hit))!, before);
    expect(session.current.events.at(-1)?.kind).toBe('collision');
    expect(session.step()).toBe('collided');
    expect(session.stepBack()).toBe(true);
    expect(session.step()).toBeNull();
    expect(session.current.state).toEqual(hit);
  });

  it.each(CRASHES)('%s: 端にいるものは、着ける向きの速さと、速さ 0 だけを通す', (_, json) => {
    const engine = engineOf(json);
    const hit = statesOf(engine).at(-1)!;
    expect(passes(engine, withState(hit, { omega: 0 }))).toBe(true);
    expect(passes(engine, withState(hit, { omega: hit.omega / 3 }))).toBe(true);
    expect(passes(engine, withState(hit, { omega: -hit.omega }))).toBe(false);
    // 反対の端では、向きが逆になる
    const [{ from, to } = { from: { angle: NaN }, to: { angle: NaN } }] = engine.valveTrain!.contacts;
    const other = hit.angle === from.angle ? to.angle : from.angle;
    expect(passes(engine, withState(hit, { angle: other }))).toBe(false);
    expect(passes(engine, withState(hit, { angle: other, omega: -hit.omega }))).toBe(true);
    expect(passes(engine, withState(hit, { angle: other, omega: 0 }))).toBe(true);
  });

  it.each(CRASHES)('%s: 端から 10^-6° ずれたものは、回っていれば断る。中へずれたものは、止まっていても断る', (_, json) => {
    const engine = engineOf(json);
    const hit = statesOf(engine).at(-1)!;
    const inward = Math.sign(hit.omega);
    const moved = (by: number): number => (((hit.angle + by) % 720) + 720) % 720;
    for (const by of [1e-6, -1e-6]) expect(passes(engine, withState(hit, { angle: moved(by) }))).toBe(false);
    expect(passes(engine, withState(hit, { angle: moved(inward * 1e-6), omega: 0 }))).toBe(false);
    expect(passes(engine, withState(hit, { angle: moved(-inward * 1e-6), omega: 0 }))).toBe(true);
  });

  it('範囲の中の角度は、目盛りの上でも、どの速さでも断る', () => {
    const engine = engineOf(belted(5)); // 704.980649°〜3.097411°
    const state = initialState(engine);
    for (const omega of [100, 0, -100]) {
      for (const angle of [705, 0]) expect(passes(engine, withState(state, { angle, omega }))).toBe(false);
      for (const angle of [690, 15]) expect(passes(engine, withState(state, { angle, omega }))).toBe(true);
    }
    for (const angle of [710.5, 719.999999, 1.5]) expect(passes(engine, withState(state, { angle, omega: 0 }))).toBe(false);
    expect(passes(engineOf(belted(4)), withState(state, { angle: 0 }))).toBe(true); // 当たらない定義では、いままでと同じ
  });

  it('範囲が 0° をまたがなくても同じ', () => {
    const engine = engineOf(belted(-3, ratio(16))); // 1.220°〜18.037°
    const state = initialState(engine);
    expect(passes(engine, withState(state, { angle: 15 }))).toBe(false);
    for (const angle of [0, 30, 705]) expect(passes(engine, withState(state, { angle }))).toBe(true);
  });

  it('2 つの端が同じ角度なら、どちら向きの速さも通す', () => {
    const engine = engineOf(belted(5));
    const end = { angle: 30.5, valves: ['exhaust' as const] };
    const touching: Engine = { ...engine, valveTrain: { ...engine.valveTrain!, contacts: [{ from: end, to: end }] } };
    for (const omega of [100, 0, -100]) expect(passes(touching, withState(initialState(touching), { angle: 30.5, omega }))).toBe(true);
    expect(passes(touching, withState(initialState(touching), { angle: 30.500001 }))).toBe(false);
  });

  it('ベルトの無い定義では、目盛りの外で回っている状態を、いままでどおり断る', () => {
    const engine = engineOf(sample('idle-1'));
    const state = initialState(engine);
    expect(passes(engine, state)).toBe(true);
    expect(passes(engine, withState(state, { angle: 704.980649 }))).toBe(false);
  });

  it('当たる角度の手前を、直前の記録とはつながない。つなぐと、衝突が 2 回起きる（1A-03）', () => {
    // 速さが 0 で着いたことにして、角度だけが、許す差（10^-6°）の中で違うものを渡す
    const engine = engineOf(belted(5));
    const before = statesOf(engine).at(-2)!;
    const result = advance(engine, before);
    if (result.type !== 'moved') throw new Error('進めません');
    const { next } = result;
    expect(links(engine, before, next)).toBe(true);
    expect(links(engine, before, withState(next, { angle: next.angle - 4e-7 }))).toBe(false);
    expect(links(engine, before, withState(next, { angle: next.angle + 4e-7 }))).toBe(false);
  });
});
