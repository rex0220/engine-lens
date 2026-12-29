import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { inspect } from '../../src/engine';
import { build, sampleEngine, type Settings, settingsOf, weightsFor } from '../../src/share/experiment';
import { LANGUAGES, type Language, ROTARY_TEXTS, TEXTS } from '../../src/text';
import { displacement, mass, percent, torque, volume } from '../../src/text/format';
import { createComparer } from '../../src/ui/model/compare';
import { createPlayer } from '../../src/ui/model/player';
import { PISTON_WORDS, PISTONS, ROTARY } from '../helpers';
import { button, choose, figure, history, meter, press, region, select, settle, show, slide } from './page';

// ロータリーの、解説・値の欄・前と後・振動（UI-08・22、DEF-17、GEN-04・05、docs/architecture.md 10.5・10.6・10.9）。計算は ../compare-rotary.test.ts、解説は ../explain-rotary.test.ts。

const APPLY = 'この値で、始めからやり直す';
const { ja } = ROTARY_TEXTS;
const values = (language: Language = 'ja'): HTMLElement => region(TEXTS[language].tabs.title);
const plain = (text: string): string => text.replaceAll('\u200b', '');
const tables = (): string[][][] => within(values()).queryAllByRole('table').map((table) => within(table).getAllByRole('row').map((row) => [...row.children].map(({ textContent }) => plain(textContent))));
const readings = (of: ParentNode = values()): Record<string, string> => Object.fromEntries([...of.querySelectorAll('dt')].map((name) => [name.textContent, name.nextElementSibling!.textContent]));
const groupOrNull = (): HTMLElement | null => within(values()).queryByRole('region', { name: ja.values.rotary.title });
const stepTo = (count: number): void => {
  for (let i = 0; i < count; i += 1) press('Step ▶');
  settle();
};
/** 並びを替えて、始めからやり直す */
function rebuild(layout: Settings['layout'], write: Readonly<Record<string, string>> = {}): void {
  press('組み替え');
  select('気筒の並び', layout);
  for (const [name, text] of Object.entries(write)) fireEvent.change(within(values()).getByRole('textbox', { name }), { target: { value: text } });
  press(APPLY);
}
/** 前と後の表の、名前と値 */
function compared(): Readonly<Record<string, readonly string[]>> {
  press('前と後');
  return Object.fromEntries(tables()[0]!.slice(1).map(([name, ...each]) => [name!, each]));
}
const [WORK, WALL] = [ja.compare.heat.work, ja.compare.heat.wall].map(plain) as [string, string];
const COUPLES = Object.values(ja.compare.couples).map(plain);
/** 同じ並びを、画面を使わずに進めた結果 */
function outcomeOf(layout: Settings['layout'], steps: number) {
  const settings = { ...settingsOf('idle-1'), ...weightsFor(layout), layout };
  const player = createPlayer(build('idle-1', settings).engine);
  for (let i = 0; i < steps; i += 1) player.step();
  return createComparer(player, settings).outcome;
}
const sharesOf = (layout: Settings['layout'], steps: number): readonly string[] => {
  const { heat } = outcomeOf(layout, steps);
  if (heat.kind !== 'shares') throw new Error(heat.kind);
  return [heat.work, heat.wall].map((share) => percent(share, 1));
};

describe('値の欄（DEF-17、UI-08、10.5）', () => {
  it('「ロータリー」の組の 3 つの数は、形から求めた値と同じ。cc で、小数なし', () => {
    show();
    choose(ROTARY);
    const { rotor, chambers: [{ shapeAt }] } = sampleEngine(ROTARY);
    // 円弧の横腹と、ふくらみは、最大と最小の差に効かないので、3√3·e·R·幅 になる（PHY-18）
    const { eccentricity, radius, width } = rotor!;
    const swept = 3 * Math.sqrt(3) * eccentricity * radius * width;
    expect(shapeAt(270).volume - shapeAt(0).volume).toBeCloseTo(swept, 12);
    expect(readings(groupOrNull()!)).toEqual({ '部屋 1 つの容積の増減': displacement(swept), '出力軸の 2 回転に吸う量': displacement(2 * swept), 'ふつうの書き方の排気量': displacement(swept) });
    expect(Object.values(readings(groupOrNull()!))).toEqual(['125 cc', '250 cc', '125 cc']);
    // 補足は、ほかの行と同じく、重ねると出る
    expect([...groupOrNull()!.querySelectorAll<HTMLElement>('[title]')].map(({ title }) => title)).toEqual([ja.values.rotary.sweptNote, ja.values.rotary.drawnNote, ja.values.rotary.displacementNote]);
    // 絞りを動かしても、進めても、変わらない
    slide('絞り', 1);
    stepTo(3);
    expect(Object.values(readings(groupOrNull()!))).toEqual(['125 cc', '250 cc', '125 cc']);
    // 圧縮比を替えても、最大と最小の差は同じ
    rebuild('rotary', { 圧縮比: '7' });
    press('値');
    expect(Object.values(readings(groupOrNull()!))).toEqual(['125 cc', '250 cc', '125 cc']);
  });

  it('「往復する部品」の行は出さない。名前には、選んだ部屋を付ける。収支の列も、部屋の言葉になる', () => {
    show();
    choose(ROTARY);
    stepTo(40);
    const player = createPlayer(sampleEngine(ROTARY));
    for (let i = 0; i < 40; i += 1) player.step();
    const { engine, record: { state } } = player;
    for (const [room, letter] of ['A', 'B', 'C'].entries()) {
      press(`${letter} 室`);
      const { torque: turning, volume: size } = inspect(engine, state, room);
      const seen = readings();
      expect(Object.keys(seen)).not.toContain('往復する部品');
      expect(seen).toMatchObject({ [`${letter} 室のガスのトルク`]: torque(turning.cylinderGas), [`${letter} 室の容積`]: volume(size), [`${letter} 室のガスの質量`]: mass(state.chambers[room]!.mass) });
      expect(tables()[0]![0]!.slice(1)).toEqual(['初め', 'この部屋', 'ほかの部屋', '摩擦と負荷', '終わり']);
    }
  });

  it('ピストンの実験には「往復する部品」の行があり、「ロータリー」の組は無い（SHR-05）', () => {
    show();
    for (const id of PISTONS) {
      choose(id);
      expect([id, groupOrNull(), Object.keys(readings()).includes('往復する部品')]).toEqual([id, null, true]);
    }
  });
});

describe('前と後（UI-22、10.5）', () => {
  it('並びが違うときだけ、燃えた熱の割合の 2 行と、説明を出す。値は、それぞれの 1 サイクルのもの', () => {
    show();
    choose('twin-1');
    press('10 サイクル');
    settle();
    rebuild('rotary');
    expect([compared()[WORK], compared()[WALL], values().textContent.includes(ja.compare.heat.note)]).toEqual([[expect.stringMatching(/^\d+\.\d%$/), 'まだ求められない'], [expect.stringMatching(/^\d+\.\d%$/), 'まだ求められない'], true]);
    stepTo(71);
    expect(compared()[WALL]![1]).toBe('まだ求められない');
    stepTo(1);
    expect([WORK, WALL].map((name) => compared()[name]![1])).toEqual(sharesOf('rotary', 72));
    // 平均の回転数の、すぐ下に並べる
    const names = Object.keys(compared());
    expect(names.slice(names.indexOf('平均の回転数'), names.indexOf('平均の回転数') + 4)).toEqual(['平均の回転数', WORK, WALL, '最高圧力']);
    // 並びを替えずに組み替えたら、出さない
    rebuild('rotary', { 圧縮比: '9' });
    expect([Object.keys(compared()).filter((name) => [WORK, WALL].includes(name)), values().textContent.includes(ja.compare.heat.note)]).toEqual([[], false]);
  }, 60_000);

  it('ピストンどうしでも、並びを替えれば出す。燃えた熱がほとんど無ければ、割合の代わりに、そう書く', () => {
    show();
    stepTo(48);
    rebuild('2-360');
    fireEvent.click(screen.getByRole('checkbox', { name: '点火する' }));
    // 2 番の気筒は、仮の、燃えている状態から始まるので、2 サイクル目を見る
    stepTo(96);
    expect([WORK, WALL].map((name) => compared()[name])).toEqual(sharesOf('1', 48).map((share) => [share, '燃えた熱が、ほとんどありません']));
  });

  it('偶力の行は、ピストンの 2 気筒以上があるときだけ。速さが 0 になったところは、それぞれの並びの名前で書く', () => {
    const count = (): number => Object.keys(compared()).filter((name) => COUPLES.includes(name)).length;
    show();
    // 軽いはずみ車で、逆転させる
    rebuild('rotary', { はずみ車の慣性: '0.005' });
    slide('進角', 40);
    while (!region('解説').textContent.includes('逆転')) stepTo(1);
    rebuild('1');
    expect([count(), compared()['速さが 0 になったか']]).toEqual([0, [expect.stringMatching(/^1 サイクル目、A 室の.*行程の [\d.]+° で逆転/), 'なっていない']]);
    stepTo(1);
    rebuild('2-360');
    expect(count()).toBe(2);
    while (!region('解説').textContent.includes('逆転')) stepTo(1);
    rebuild('rotary');
    expect([count(), compared()['速さが 0 になったか']![0]]).toEqual([2, expect.stringMatching(/^1 サイクル目、1 番の.*行程の [\d.]+° で逆転/)]);
  }, 60_000);
});

describe('振動（PHY-19、10.5）', () => {
  it('偶力の表は出さない。おもり 100% なら、どの揺れも残らない', () => {
    show();
    choose(ROTARY);
    stepTo(3);
    press('振動');
    expect(tables()).toHaveLength(1);
    expect(tables()[0]!.slice(1).map(([, plainSize, now, gone]) => [plainSize !== '0 N', now, gone])).toEqual([[true, '0 N', '100%'], [true, '0 N', '100%'], [false, '0 N', 'もともと 0'], [false, '0 N', 'もともと 0']]);
    choose('twin-1');
    stepTo(3);
    expect(tables()).toHaveLength(2);
  });
});

describe('画面の全体の言葉（GEN-04・05、10.6 の表、3aB-09）', () => {
  /** 選ぶ欄と、比べる相手の名前と、実験の名前を除いた、画面の文。読み上げの名前と、補足も入れる */
  function written(): string {
    const page = document.body.cloneNode(true) as HTMLElement;
    for (const each of page.querySelectorAll('select, [data-change], dialog')) each.remove();
    const named = [...page.querySelectorAll('[aria-label], [title]')].flatMap((each) => [each.getAttribute('aria-label') ?? '', each.getAttribute('title') ?? '']);
    return [page.textContent, ...named].join('\n');
  }
  const COMPARED: Readonly<Record<Language, readonly string[]>> = {
    // DEF-17 の、ピストンと比べる 1 文と、並びの欄の名前
    ja: [ROTARY_TEXTS.ja.values.rotary.drawnNote, ROTARY_TEXTS.ja.settings.names.layout],
    en: [ROTARY_TEXTS.en.values.rotary.drawnNote, ROTARY_TEXTS.en.settings.names.layout],
  };

  it.each(Object.keys(LANGUAGES) as Language[])('%s: 図・計測・解説・値の欄・振動の、どこにも、ピストンの言葉が残っていない', (language) => {
    show();
    choose(ROTARY);
    if (language === 'en') press('English');
    const t = ROTARY_TEXTS[language];
    const seen = new Set<string>();
    for (const count of [0, 3, 9, 24, 2, 10]) {
      for (let i = 0; i < count; i += 1) press(t.controls.step);
      settle();
      for (const number of [1, 2, 3]) {
        press(t.cylinder.name(number));
        for (const tab of ['values', 'vibration'] as const) {
          press(t.tabs.names[tab]);
          const text = COMPARED[language].reduce((rest, each) => rest.replaceAll(each, ''), written());
          expect(PISTON_WORDS[language].exec(text)?.[0] ?? null, `${count} ${number} ${tab}`).toBeNull();
          seen.add(text);
        }
      }
    }
    expect(seen.size).toBeGreaterThan(30);
  }, 60_000);

  it('「できごとの直前へ」の説明は、部屋の名前で書く。押すと、その部屋が点火した区間の手前へ戻る', () => {
    show();
    choose(ROTARY);
    stepTo(40);
    const note = (): string => button('点火').title;
    for (const [letter, position] of [['A', 35], ['C', 11]] as const) {
      press(`${letter} 室`);
      expect(note()).toBe(`${letter} 室が点火した区間の直前へ戻ります。`);
      press('点火');
      settle();
      expect([meter(`${letter} 室の角度`), history().split(' / ')[0], figure().getAttribute('aria-label')!.includes(`${letter} 室は圧縮`)]).toEqual(['525°', String(position), true]);
    }
    expect(screen.queryAllByText(/番が点火/)).toEqual([]);
  });
});

