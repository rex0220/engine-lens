import { describe, expect, it } from 'vitest';
import { type Engine, initialState, inspect } from '../src/engine';
import { AMBIENT } from '../src/engine/gas';
import { accountsOf, type StrokeAccount } from '../src/explain';
import { type SampleId } from '../src/samples';
import { sampleEngine } from '../src/share/experiment';
import { createPlayer, type Player } from '../src/ui/model/player';
import { createRecent, type Section } from '../src/ui/model/recent';
import { BELT, move, SAMPLE_IDS, withState } from './helpers';

function sectionsOf(player: Player, cylinder = 0): readonly Section[] {
  const { near, far } = createRecent(player).at(player.record.position, cylinder);
  return [...far, ...near];
}
/** `count` 件進めた後の、直近の区間。 */
function after(id: SampleId, count: number): { readonly engine: Engine; readonly sections: readonly Section[] } {
  const player = createPlayer(sampleEngine(id));
  for (let i = 0; i < count && player.halt === null; i += 1) player.step();
  return { engine: player.engine, sections: sectionsOf(player) };
}
const energy = (engine: Engine, state: Section['from']): number => inspect(engine, state).kineticEnergy;
const named = ({ stroke, start, end }: StrokeAccount): string => `${stroke} ${start.toFixed(1)} ${end.toFixed(1)}`;

describe('行程ごとの収支（GEN-04、AD-23）', () => {
  it('上死点と下死点で区切る。排気の終わりは 720° と書く。いまの行程は、途中まで', () => {
    const { engine, sections } = after('idle-1', 50);
    expect(accountsOf(engine, sections, 0).map(named)).toEqual([
      'intake 0.0 180.0', 'compression 180.0 360.0', 'expansion 360.0 540.0', 'exhaust 540.0 720.0', 'intake 0.0 30.0',
    ]);
    expect(accountsOf(engine, sections, 0).map(({ count }) => count)).toEqual([12, 12, 12, 12, 2]);
    expect(accountsOf(engine, [], 0)).toEqual([]);
  });

  it('速さが 0 になったところでも区切り、逆向きの行程は角度が減る', () => {
    const { engine, sections } = after('light-flywheel-1', 60);
    const accounts = accountsOf(engine, sections, 0);
    expect(accounts.slice(0, 3).map(named)).toEqual(['intake 0.0 180.0', 'compression 180.0 327.8', 'compression 327.8 261.8']);
    expect(accounts[1]!.after).toBe(0);
    expect(accounts[2]!.before).toBe(0);
    // 設計書 付録 C.1 の表
    expect(accounts[0]!.before).toBeCloseTo(27.4, 1);
    expect(accounts[0]!.after).toBeCloseTo(4.3, 1);
    expect(accounts[1]!.gas).toBeCloseTo(-0.5, 1);
    expect(accounts[1]!.resistance).toBeCloseTo(3.8, 1);
  });

  it.each(SAMPLE_IDS)('%s: どの気筒でも、初めの勢い ＋ この気筒 ＋ ほかの気筒 − 摩擦と負荷 ＝ 終わりの勢いで、前の行程の終わりが、次の初めになる', (id) => {
    const { engine, sections } = after(id, 90);
    engine.chambers.forEach((_, cylinder) => {
      const accounts = accountsOf(engine, sections, cylinder);
      // ベルトのずれの実験は、初めの排気行程のうちに、弁が当たって終わる（付録 G.3）
      expect(accounts.length).toBeGreaterThan(id === BELT ? 0 : 2);
      accounts.forEach(({ before, gas, others, resistance, after: rest }, i) => {
        expect(others === null).toBe(engine.chambers.length === 1);
        const scale = before + Math.abs(gas) + Math.abs(others ?? 0) + resistance + rest;
        expect(Math.abs(before + gas + (others ?? 0) - resistance - rest)).toBeLessThan(1e-6 * scale);
        expect(resistance).toBeGreaterThan(0);
        if (i > 0) expect(before).toBe(accounts[i - 1]!.after);
      });
      expect(accounts[0]!.before).toBe(energy(engine, sections[0]!.from));
      expect(accounts.at(-1)!.after).toBe(energy(engine, sections.at(-1)!.next));
    });
  });

  it('6 気筒では、選んだ気筒の上死点と下死点で区切る。3 番は 480° から始まり、仕事は、その気筒のもの（6.6）', () => {
    const player = createPlayer(sampleEngine('six-1'));
    for (let i = 0; i < 60; i += 1) player.step();
    const sections = sectionsOf(player, 2);
    const accounts = accountsOf(player.engine, sections, 2);
    expect(accounts.map(named)).toEqual(['expansion 480.0 540.0', 'exhaust 540.0 720.0', 'intake 0.0 180.0', 'compression 180.0 360.0', 'expansion 360.0 540.0', 'exhaust 540.0 660.0']);
    expect(accounts.map(({ count, isFirst }) => [count, isFirst])).toEqual([[4, true], [12, false], [12, false], [12, false], [12, false], [8, false]]);
    // 仕事を、容積と圧力から別に求める
    let first = 0;
    const shares = accounts.map(({ gas, count }) => {
      const samples = sections.slice(first, (first += count)).flatMap((section) => section.samples);
      const works = samples.slice(1).map(({ volume, pressure }, i) => {
        const before = samples[i]!;
        return ((pressure + before.pressure) / 2 - AMBIENT.pressure) * (volume - before.volume);
      });
      const [work, moved] = [works, works.map(Math.abs)].map((each) => each.reduce((sum, value) => sum + value, 0)) as [number, number];
      // 途中の点を直線でつなぐので、その粗さだけずれる
      expect(Math.abs(gas - work)).toBeLessThan(0.005 * moved);
      return gas / moved;
    });
    expect(shares[4]!).toBeGreaterThan(0.5); // 膨張は、おもに受け取り
    expect(accounts[4]!).toMatchObject({ way: 'expand' });
  });

  it('摩擦と負荷は、角度で積み上げた値と合う。途中で負荷を変えても、行程は続く', () => {
    const player = createPlayer(sampleEngine('idle-1'));
    for (let i = 0; i < 4; i += 1) player.step();
    player.control({ load: 3 });
    for (let i = 0; i < 6; i += 1) player.step();
    const { engine } = player;
    const accounts = accountsOf(engine, sectionsOf(player), 0);
    expect(accounts.map(named)).toEqual(['intake 0.0 150.0']);
    let whole = 0;
    for (const { samples, from } of sectionsOf(player)) {
      samples.slice(1).forEach(({ angle, speed }, i) => {
        const before = samples[i]!;
        const omega = ((speed + before.speed) / 2) * (Math.PI / 30);
        whole += (engine.friction + from.controls.load + engine.frictionPerSpeed * omega) * (angle - before.angle) * (Math.PI / 180);
      });
    }
    expect(accounts[0]!.resistance).toBeCloseTo(whole, 4);
  });

  it('逆向きに 0° を越えると、前のサイクルの排気を 720° から戻る', () => {
    const engine = sampleEngine('idle-1');
    const sections = [];
    for (let from = withState(initialState(engine), { cycle: 1, angle: 30, omega: -100 }); sections.length < 4; ) {
      const { next, balance } = move(engine, from);
      sections.push({ from, next, balance });
      from = next;
    }
    expect(accountsOf(engine, sections, 0).map(named)).toEqual(['intake 30.0 0.0', 'exhaust 720.0 690.0']);
    expect(accountsOf(engine, sections.slice(0, 3), 0).map(named)).toEqual(['intake 30.0 0.0', 'exhaust 720.0 705.0']);
  });

  it('行程の途中から渡せば、届いた範囲だけになる', () => {
    const { engine, sections } = after('idle-1', 20);
    const [first] = accountsOf(engine, sections.slice(5), 0);
    expect(named(first!)).toBe('intake 75.0 180.0');
    expect(first!.before).toBe(energy(engine, sections[5]!.from));
  });
});
