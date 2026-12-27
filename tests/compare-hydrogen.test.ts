import { describe, expect, it } from 'vitest';
import { inspect, trace } from '../src/engine';
import { type Backfire, backfireIn, type Charge, chargeIn, returnedIn } from '../src/explain';
import { build, type Settings, settingsOf } from '../src/share/experiment';
import { createComparer, type Outcome } from '../src/ui/model/compare';
import { createPlayer, type Player } from '../src/ui/model/player';
import { SAMPLE_IDS } from '../src/samples';
import { HYDROGEN } from './helpers';

// 「前と後」と値の欄に出す、水素の結果（docs/architecture.md 8.5、UI-18、2cB-04・2cR-04）。

const always = (): boolean => true;
function settle(player: Player): void {
  while (player.isBusy) player.advance(1, always);
}
interface Run {
  readonly player: Player;
  readonly outcome: () => Outcome;
  readonly step: (count: number) => Run;
}
/** 組み替えて、`count` 区間進める */
function run(changes: Partial<Settings> = {}, count = 0, id: 'backfire-1' | 'hydrogen-idle-1' = 'backfire-1'): Run {
  const settings = { ...settingsOf(id), ...changes };
  const player = createPlayer(build(id, settings).engine);
  const comparer = createComparer(player, settings);
  const self: Run = {
    player,
    outcome: () => comparer.outcome,
    step: (more) => {
      for (let i = 0; i < more; i += 1) player.step();
      settle(player);
      return self;
    },
  };
  return self.step(count);
}
/** 記録 `from + 1` から `to` までの区間を、計算し直したもの */
const tracesOf = ({ player }: Run, from: number, to: number) => Array.from({ length: to - from }, (_, i) => trace(player.engine, player.recordAt(from + i).state)!);

describe('閉じたときの空気（8.5 の表）', () => {
  it('火が付いていなければ、1 回あたりと、720° ぶん揃えば 1 秒あたり', () => {
    const idle = run({}, 15, 'hydrogen-idle-1');
    const { closing } = idle.outcome();
    expect(closing).toMatchObject({ kind: 'closed', rate: null, charge: { isLit: false, injection: null } });
    const whole = idle.step(33).outcome().closing;
    if (whole?.kind !== 'closed' || whole.rate === null) throw new Error('求められません');
    // 1 秒あたりは、直近の 720° の時間で割る
    const traces = tracesOf(idle, 0, 48);
    const seconds = traces.reduce((sum, { elapsed }) => sum + elapsed, 0);
    const closed = traces.flatMap(({ points }) => points).filter(({ state }) => state.angle === 220).at(-1)!.state;
    expect(whole.charge.air).toBe(inspect(idle.player.engine, closed).hydrogen!.air);
    expect(whole.rate).toBeCloseTo(whole.charge.air / seconds, 15);
    // 1,000 rpm の 1 サイクルは 0.12 秒
    expect(seconds).toBeGreaterThan(0.115);
    expect(seconds).toBeLessThan(0.125);
  });

  it('その吸気で火が付いていれば、1 秒あたりは出さない。直噴なら、噴いた量も持つ', () => {
    expect(run({}, 48).outcome().closing).toMatchObject({ kind: 'closed', rate: null, charge: { isLit: true, injection: null } });
    const direct = run({ supply: 'direct' }, 48).outcome().closing;
    expect(direct).toMatchObject({ kind: 'closed', charge: { isLit: false } });
    expect(direct?.kind === 'closed' && [direct.rate! > 0.001, direct.charge.injection!.mass > 6e-6]).toEqual([true, true]);
  });

  it('途中で速さが 0 になったら、720° ぶんあっても、1 秒あたりは出さない', () => {
    // 圧縮の途中で逆転する。逆転の前に閉じた 1 回は、そのまま出す
    const back = run({ from: 'kick', spot: 200, rpm: 250, inertia: 0.2, load: 0 }, 0, 'hydrogen-idle-1');
    let checked = 0;
    for (let i = 0; i < 120 && back.player.halt === null; i += 1) {
      back.step(1);
      const { closing, average, zero } = back.outcome();
      if (zero === null || average.degrees < 720 || closing?.kind !== 'closed') continue;
      checked += 1;
      expect(closing.rate).toBeNull();
    }
    expect(checked).toBeGreaterThan(3);
  });

  it('720° のあいだに閉じていなければ「閉じていない」。足りなければ「まだ求められない」', () => {
    const idle = run({}, 0, 'hydrogen-idle-1');
    expect([idle.outcome().closing, idle.step(14).outcome().closing]).toEqual([{ kind: 'unknown' }, { kind: 'unknown' }]);
    // 弱く蹴ると、圧縮を越えられずに揺れて止まる。揺れながら 2 回閉じた後は、吸気弁の閉じる所を、正転では通らない
    const rocking = run({ from: 'kick', spot: 200, rpm: 150, inertia: 0.2, load: 0 }, 54, 'hydrogen-idle-1');
    const { oldest } = rocking.player;
    const closes = tracesOf(rocking, oldest, 54).map(({ events, points }) => events.some(({ kind }) => kind === 'intake-close') && points.at(-1)!.state.angle > points[0]!.state.angle);
    expect([oldest, closes.filter(Boolean).length, rocking.outcome().closing?.kind]).toEqual([0, 2, 'closed']);
    while (rocking.player.halt === null) rocking.step(1);
    expect([rocking.player.halt, rocking.outcome().average.degrees >= 720, rocking.outcome().closing]).toEqual(['stopped', true, { kind: 'open' }]);
  });

  it('2 回以上閉じていれば、いちばん新しいもの', () => {
    const charge = (air: number): Charge => ({ air, share: 0.28, isLit: false, injection: null });
    const section = (each: Charge | null) => ({ events: [], highestPressure: 1e5, hydrogen: { returned: 1e-8, fire: null, charge: each, spark: null } });
    const sections = [section(null), section(charge(1e-4)), section(null), section(charge(2e-4)), section(null)];
    expect([chargeIn(sections)?.air, chargeIn(sections.slice(0, 3))?.air, chargeIn(sections.slice(0, 1)), chargeIn([])]).toEqual([2e-4, 1e-4, null, null]);
    expect([returnedIn(sections), returnedIn([]), returnedIn([{ events: [], highestPressure: 1e5, hydrogen: null }])]).toEqual([5e-8, 0, 0]);
  });
});

describe('バックファイア（8.5 の表、2cB-04・2cR-04）', () => {
  it('回数・最高圧力・戻ったガスの合計は、計算し直した値と同じ。最高圧力は、火の付いた区間と戻った区間だけから', () => {
    const base = run({}, 48);
    const traces = tracesOf(base, 0, 48);
    const isLit = (each: (typeof traces)[number]): boolean => each.events.some(({ kind }) => kind === 'intake-ignition');
    const burning = traces.filter((each) => isLit(each) || each.returned[0]! >= 1e-7);
    expect(base.outcome().backfire).toEqual({ kind: 'returned', count: 4, highest: Math.max(...burning.map(({ highestPressures }) => highestPressures[0]!)), mass: traces.reduce((sum, { returned }) => sum + returned[0]!, 0) });
    // 圧縮の圧力（1.6 MPa）は入れない
    const { backfire, highestPressure } = base.outcome();
    expect(backfire?.kind === 'returned' && backfire.highest).toBeLessThan(0.2e6);
    expect(highestPressure).toBeGreaterThan(1.5e6);
  });

  it('付いたのが範囲より前なら、回数は 0。火が付いただけなら、戻ったガスがあったかを分ける', () => {
    const count = (each: Backfire | null): string => (each?.kind === 'returned' ? `${each.count} 回・戻った` : each?.kind === 'lit' ? `${each.count} 回・${each.hasReturned ? '少し' : '戻らない'}` : `${each?.kind}`);
    const seen: string[] = [];
    const cold = run({ spot: 530 });
    for (let i = 0; i < 9; i += 1) seen.push(count(cold.step(1).outcome().backfire));
    // 102.4° で付いた区間では、まだ戻らない。次の区間で 16.6 mg 戻る
    expect(seen).toEqual([...Array<string>(6).fill('unknown'), '1 回・戻らない', '1 回・戻った', '1 回・戻った']);
    // 204° の火の区間（0.0005 mg）を、直前の記録に持つだけで始める。「戻っていない」とは出さない
    const { player } = run({}, 14);
    const settings = settingsOf('backfire-1');
    const other = createPlayer(player.engine, { opening: { state: player.record.state, before: player.recordAt(13).state } });
    expect(createComparer(other, settings).outcome.backfire).toEqual({ kind: 'lit', count: 1, hasReturned: true });
    // その次の区間だけなら、付いたのは、範囲より前
    player.step();
    const after = createPlayer(player.engine, { opening: { state: player.record.state, before: player.recordAt(14).state } });
    expect(count(createComparer(after, settings).outcome.backfire)).toBe('0 回・戻った');
  });

  it('0.1 mg に届かない区間は、いくつ重なっても「バックファイア」にしない。合計が超えても、有ったことは残す', () => {
    const lit = { kind: 'intake-ignition', angle: 100, cylinder: 0, hydrogen: 0.28 } as const;
    const section = (returned: number, isLit: boolean, highestPressure = 1e5, cylinder = 0) => ({ events: isLit ? [{ ...lit, cylinder }] : [], highestPressure, hydrogen: { returned, fire: null, charge: null, spark: null } });
    expect(backfireIn([section(0.9e-7, true), section(0.9e-7, true), section(0.9e-7, false)], true, 0)).toEqual({ kind: 'lit', count: 2, hasReturned: true });
    expect(backfireIn([section(0, true)], true, 0)).toEqual({ kind: 'lit', count: 1, hasReturned: false });
    expect(backfireIn([section(1e-7, false, 1.4e5), section(0, true, 1.2e5), section(0, false, 9e5)], true, 0)).toEqual({ kind: 'returned', count: 1, highest: 1.4e5, mass: 1e-7 });
    // 戻らなかった火のほうが高ければ、その圧力
    expect(backfireIn([section(1e-7, false, 1.2e5), section(0, true, 1.4e5), section(0, false, 9e5)], true, 0)).toMatchObject({ kind: 'returned', highest: 1.4e5 });
    // ほかの気筒の火は数えない
    expect([backfireIn([section(0, true, 1e5, 1)], true, 0), backfireIn([section(0, true, 1e5, 1)], false, 0), backfireIn([], false, 0)]).toEqual([{ kind: 'none' }, { kind: 'unknown' }, { kind: 'unknown' }]);
    // 火の付いていない区間の、続きの、0.1 mg に届かないぶんだけでは、「起きていない」
    expect(backfireIn([section(0.5e-7, false)], true, 0)).toEqual({ kind: 'none' });
  });

  it('720° ぶんの記録があって、火が付かなければ「起きていない」', () => {
    for (const changes of [{ spot: 400 }, { supply: 'direct' }] as const) {
      const watched = run(changes, 47);
      expect([changes, watched.outcome().backfire, watched.step(1).outcome().backfire]).toEqual([changes, { kind: 'unknown' }, { kind: 'none' }]);
    }
  });
});

describe('ほかの実験と、`Run` の間（SHR-05、2cB-07）', () => {
  it('水素の実験だけが持つ', () => {
    for (const id of SAMPLE_IDS) {
      const player = createPlayer(build(id).engine);
      player.step();
      settle(player);
      const { closing, backfire, knock, delay } = createComparer(player, settingsOf(id)).outcome;
      expect([id, closing !== null, backfire !== null]).toEqual([id, HYDROGEN.includes(id), HYDROGEN.includes(id)]);
      if (HYDROGEN.includes(id)) expect([knock, delay]).toEqual([null, null]);
    }
  });

  it('図が着くまで、起きたことを先に知らせない', () => {
    const watched = run({}, 2);
    const { player } = watched;
    player.run();
    player.advance(0.001, always);
    expect([player.record.position, watched.outcome().backfire?.kind]).toEqual([3, 'unknown']);
    while (player.finished < 3) player.advance(1 / 60, always);
    expect(watched.outcome().backfire?.kind).toBe('returned');
  });
});
