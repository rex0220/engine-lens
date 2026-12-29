import { describe, expect, it } from 'vitest';
import { advance, type Balance } from '../src/engine/section';
import { build, type Settings, settingsOf, weightsFor } from '../src/share/experiment';
import { TEXTS } from '../src/text';
import { createComparer, type Heat, type Outcome } from '../src/ui/model/compare';
import { createPlayer, type Player } from '../src/ui/model/player';

// 「前と後」に出す、燃えた熱の行き先（UI-22、docs/architecture.md 10.5・10.9、付録 H.9）。表の行は ui/rotary-values.test.tsx。

const LAYOUTS = ['1', '2-360', '4', 'rotary'] as const;
const always = (): boolean => true;
function settle(player: Player): void {
  while (player.isBusy) player.advance(1, always);
}
interface Run {
  readonly player: Player;
  readonly outcome: () => Outcome;
  /** `count` サイクル進める */
  readonly cycles: (count: number) => Outcome;
}
/** 標準のアイドルを、その並びに替えたもの */
function run(layout: Settings['layout'], changes: Partial<Settings> = {}): Run {
  const settings = { ...settingsOf('idle-1'), ...weightsFor(layout), layout, ...changes };
  const player = createPlayer(build('idle-1', settings).engine);
  const comparer = createComparer(player, settings);
  const outcome = (): Outcome => comparer.outcome;
  return {
    player,
    outcome,
    cycles(count) {
      player.skip(count);
      settle(player);
      return outcome();
    },
  };
}
const sectionsPer = ({ player: { engine } }: Run): number => engine.period / 15;
/** 直近の 1 サイクルを、エンジンで動かし直して、全部の部屋の収支から足したもの */
function sumsOf(target: Run): Readonly<Record<'burned' | 'work' | 'wall', number>> {
  const { player: { engine, latest, recordAt } } = target;
  const sums = { burned: 0, work: 0, wall: 0 };
  for (let position = latest - sectionsPer(target); position < latest; position += 1) {
    const result = advance(engine, recordAt(position).state);
    if (result.type !== 'moved') throw new Error('進めません');
    for (const { burnHeat, gasWork, wallHeat } of result.balance.chambers as Balance['chambers']) {
      sums.burned += burnHeat;
      sums.work += gasWork;
      sums.wall += wallHeat;
    }
  }
  return sums;
}
const shares = ({ heat }: Outcome): Extract<Heat, { kind: 'shares' }> => {
  if (heat.kind !== 'shares') throw new Error(`割合がありません: ${heat.kind}`);
  return heat;
};
/** % で、小数 1 桁まで */
const percents = (outcome: Outcome): readonly number[] => [shares(outcome).work, shares(outcome).wall].map((share) => Math.round(share * 1000) / 10);

describe('燃えた熱の行き先（UI-22、10.5）', () => {
  it.each(LAYOUTS)('%s: 割合は、直近の 1 サイクルの、全部の気筒か部屋の収支から求めた値と同じ', (layout) => {
    const target = run(layout);
    expect(target.outcome().heat).toEqual({ kind: 'unknown' });
    for (let i = 0; i < 3; i += 1) {
      const { heat } = target.cycles(1);
      const { burned, work, wall } = sumsOf(target);
      if (heat.kind !== 'shares') throw new Error('割合がありません');
      expect(heat.work).toBeCloseTo(work / burned, 12);
      expect(heat.wall).toBeCloseTo(wall / burned, 12);
      // 2 つを足しても、100% にならない
      expect(1 - heat.work - heat.wall).toBeGreaterThan(0.05);
    }
  });

  it('1 サイクルに届くまでは「まだ求められない」。ロータリーは 1,080°、ピストンは 720°', () => {
    for (const [layout, count] of [['rotary', 72], ['1', 48]] as const) {
      const { player, outcome } = run(layout);
      const kinds = Array.from({ length: count + 1 }, () => {
        player.step();
        return outcome().heat.kind;
      });
      expect(kinds, layout).toEqual([...Array<string>(count - 1).fill('unknown'), 'shares', 'shares']);
    }
  });

  it('初めの 1 サイクルと、絞りを変えた次の 1 サイクルは、付録 H.9 の値。仕事の割合は、負にもなる', () => {
    const target = run('rotary');
    expect(percents(target.cycles(1))).toEqual([8.7, 72.4]);
    expect(percents(target.cycles(3))).toEqual([9.4, 72.4]);
    target.player.control({ throttle: 1 });
    expect(percents(target.cycles(1))).toEqual([28.4, 55]);
    expect(percents(target.cycles(1))).toEqual([34.7, 49.5]);
    target.player.control({ throttle: 0.05 });
    expect(percents(target.cycles(1))).toEqual([28.4, 56.1]);
    expect(percents(target.cycles(1))).toEqual([-25.8, 56.5]);
    // 1 J 以上なら、−100% を越えても、そのまま
    target.player.control({ throttle: 0 });
    expect(percents(target.cycles(1))).toEqual([-107.1, 4.9]);
    expect(sumsOf(target).burned).toBeGreaterThan(1);
    // 1 J 未満なら、割合を出さない（3aB-01）
    expect(target.cycles(1).heat).toEqual({ kind: 'little' });
    expect(sumsOf(target).burned).toBeCloseTo(0.013, 3);
  });

  it('点火なしなら、割合を出さない', () => {
    for (const layout of ['rotary', '2-360'] as const) expect(run(layout, { spark: false }).cycles(2).heat, layout).toEqual({ kind: 'little' });
  });

  it('途中まで戻っても、履歴のいちばん新しい記録の値。操作を変えてすぐは、前のまま', () => {
    const target = run('rotary');
    const { heat } = target.cycles(2);
    target.player.seek(10);
    settle(target.player);
    expect(target.outcome().heat).toEqual(heat);
    target.player.seek(144);
    target.player.control({ load: 3 });
    expect(target.outcome().heat).toEqual(heat);
  });
});

describe('出力軸の 90 回転の後の、並びごとの違い（TST-03、10.4 の表）', () => {
  it.each([['1', 45, [19.2, 56.5]], ['2-360', 45, [17.3, 60.6]], ['rotary', 30, [10.6, 74.9]]] as const)('%s', (layout, cycles, expected) => {
    expect(percents(run(layout).cycles(cycles))).toEqual(expected);
  }, 60_000);
});

describe('欄の説明（UI-22、10.5）', () => {
  it('足しても 100% にならないこと、残りのわけ、仕事の中身を書く。「排気と一緒に出ていった」とは書かない', () => {
    const { ja: { compare: { heat: ja } }, en: { compare: { heat: en } } } = TEXTS;
    for (const word of ['摩擦', '100% になりません', '吸気と排気によるエネルギーの出入り', '中に残るエネルギーの増減']) expect(ja.note).toContain(word);
    for (const word of ['friction', 'not add up to 100%', 'intake and exhaust', 'left inside']) expect(en.note).toContain(word);
    for (const text of [...Object.values(ja), ...Object.values(en)]) expect(text).not.toMatch(/排気と一緒|with the exhaust/);
  });
});
