import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { inspect } from '../../src/engine';
import { MODELS, type SampleId } from '../../src/samples';
import { sampleEngine, STANDARD } from '../../src/share/experiment';
import { TEXTS } from '../../src/text';
import * as f from '../../src/text/format';
import { createComparer, type Outcome } from '../../src/ui/model/compare';
import { createPlayer } from '../../src/ui/model/player';
import { ComparePanel } from '../../src/ui/panels/ComparePanel';
import { SHARED_IDS } from '../helpers';
import { button, choose, history, meter, press, region, settle, show } from './page';
import { frame } from './setup';

// 自然着火の、解説・値の欄・「直前へ」・「前と後」の見え方（docs/architecture.md 7.5・7.6）。計算の中身は、compare・player・explain-ignition で確かめる。

const { ja, en } = TEXTS;
const DIESEL: readonly SampleId[] = MODELS.diesel;
function step(count: number): void {
  for (let i = 0; i < count; i += 1) press('Step ▶');
  settle();
}
const values = (): HTMLElement => region('値の欄');
/** 「自然着火」の組。無ければ null */
const group = (): HTMLElement | null => within(values()).queryByRole('region', { name: ja.values.ignition.title });
const readings = (): Record<string, string> => Object.fromEntries([...group()!.querySelectorAll('dt')].map((each) => [each.textContent, each.nextElementSibling!.textContent]));
const rows = (): Map<string, string[]> => new Map(within(values()).getAllByRole('row').slice(1).map((row) => [...row.children].map(({ textContent }) => textContent)).map(([name, ...rest]) => [name!, rest]));
const story = (): string => region('解説').textContent;
function rebuild(written: Readonly<Record<string, string>>): void {
  press('組み替え');
  for (const [name, text] of Object.entries(written)) fireEvent.change(within(values()).getByRole('textbox', { name }), { target: { value: text } });
  press('この値で、始めからやり直す');
}

describe('値の欄の「自然着火」の組（UI-17、7.5）', () => {
  it('公開済みの 8 つの実験には出さず、計算していないことを、終わりに 1 行だけ書く（SHR-05）', () => {
    show();
    for (const id of SHARED_IDS) {
      choose(id);
      const notes = within(values()).getAllByText(ja.values.ignition.omitted);
      expect([id, group(), notes.length, values().textContent.endsWith(ja.values.ignition.omitted)]).toEqual([id, null, 1, true]);
    }
    for (const id of ['knock-1', ...DIESEL] as const) {
      choose(id);
      expect([id, group() === null, values().textContent.includes(ja.values.ignition.omitted)]).toEqual([id, false, false]);
    }
  });

  it('ガソリン: 進み・遅れ・燃えていない混合気の温度・ノッキングの強さ。値は、図と同じ瞬間の状態から', () => {
    show();
    choose('knock-1');
    expect(readings()).toEqual({ 着火の進み: '0%', いまの着火の遅れ: '—', 燃えていない混合気: '—', ノッキングの強さ: 'まだ求められない' });
    step(25);
    const player = createPlayer(sampleEngine('knock-1'));
    for (let i = 0; i < 25; i += 1) player.step();
    const { progress, delay, endGas } = inspect(player.engine, player.record.state, 0).autoignition!;
    expect(readings()).toEqual({ 着火の進み: f.progress(progress), いまの着火の遅れ: f.ignitionDelay(delay!), 燃えていない混合気: f.temperature(endGas!), ノッキングの強さ: 'まだ求められない' });
    expect(readings()['燃えていない混合気']).toMatch(/^\d{3} ℃$/);
    step(1);
    // 火が付いた後は、待つものが無い。強さは残る
    expect(readings()).toEqual({ 着火の進み: '100%', いまの着火の遅れ: '—', 燃えていない混合気: '—', ノッキングの強さ: '8.5%' });
    step(40);
    expect(readings()['ノッキングの強さ']).toBe('8.5%');
  });

  it('ノッキングの強さと噴いた量は、直近の 720° だけ。それより前のものは残さない', () => {
    show();
    for (const [id, name, switched, count, first, after] of [['knock-1', 'ノッキングの強さ', '点火する', 26, '8.5%', '起きていない'], ['diesel-idle-1', '噴いた軽油', '噴射する', 24, '3.9 mg', '—']] as const) {
      choose(id);
      step(count);
      screen.getByRole('checkbox', { name: switched }).click();
      step(47);
      expect([id, readings()[name]]).toEqual([id, first]);
      step(1);
      expect([id, readings()[name]]).toEqual([id, after]);
    }
  });

  it('ガソリン: 起きなければ「起きていない」。火花より前なら「自然着火」', () => {
    show();
    choose('knock-1');
    rebuild({ オクタン価: '100' });
    press('値');
    press('10 サイクル');
    settle();
    expect(readings()['ノッキングの強さ']).toBe('起きていない');
    rebuild({ オクタン価: '80', 圧縮比: '25' });
    press('値');
    screen.getByRole('checkbox', { name: '点火する' }).click();
    step(25);
    expect(readings()['ノッキングの強さ']).toBe('自然着火');
  });

  it('軽油: 進み・遅れ・噴いた量。進みは切り捨て、1 秒を超える遅れは「1 s 以上」', () => {
    show();
    choose('diesel-cold-1');
    const seen: string[] = [];
    for (let i = 0; i < 24; i += 1) {
      const { 着火の進み: progress, いまの着火の遅れ: delay, 噴いた軽油: injected } = readings();
      seen.push(`${progress} ${delay} ${injected}`);
      step(1);
    }
    expect(Object.keys(readings())).toEqual(['着火の進み', 'いまの着火の遅れ', '噴いた軽油']);
    expect([seen[0], seen[22]]).toEqual(['0% — —', '20% — 4.7 mg']);
    expect(seen.some((each) => each.includes('1 s 以上'))).toBe(true);
    expect(seen[12]).toMatch(/^\d+% [\d.]+ ms 4\.7 mg$/);
    choose('diesel-idle-1');
    step(24);
    expect(readings()).toEqual({ 着火の進み: '100%', いまの着火の遅れ: '—', 噴いた軽油: '3.9 mg' });
  });

  it('`Run` の間も、着くまでは、ノッキングと噴いた量を先に見せない。NaN や無限大も出ない', () => {
    show();
    for (const [id, name, first, after] of [['knock-1', 'ノッキングの強さ', 'まだ求められない', '8.5%'], ['diesel-idle-1', '噴いた軽油', '—', '3.9 mg']] as const) {
      choose(id);
      press('1/200');
      press('▶ Run');
      const seen = new Set<string>();
      for (let count = 0; !seen.has(after); count += 1) {
        if (count > 20_000) throw new Error('起きません');
        frame();
        const at = Number.parseFloat(meter('角度'));
        const now = readings()[name]!;
        seen.add(now);
        if (now === after) expect(at).toBeGreaterThanOrEqual(id === 'knock-1' ? 389 : 359);
        expect(values().textContent).not.toMatch(/NaN|Infinity|undefined|∞/);
      }
      expect([...seen]).toEqual([first, after]);
      press('⏸ Pause');
      settle();
    }
  });
});

describe('解説の欄（7.6）', () => {
  it('選んだときと、起きたときと、`Run` の間に、3 つの実験の文が出る', () => {
    show();
    choose('knock-1');
    expect(story()).toContain('この教材では、圧力の波も、音も、傷みも計算していません。');
    step(26);
    expect(story()).toContain('自然に火が付きました（ノッキング）。圧力は 5.80 MPa から 6.01 MPa に跳ね上がりました。');
    choose('diesel-idle-1');
    expect(story()).toContain('調速機');
    step(24);
    expect(story()).toContain('4.8° 先の 354.8° で火が付きました。');
    press('1/10');
    press('▶ Run');
    for (let count = 0; !story().includes('直近の着火は、'); count += 1) {
      if (count > 2000) throw new Error('出ません');
      frame();
    }
    press('⏸ Pause');
    settle();
    choose('diesel-cold-1');
    step(12);
    expect(story()).toContain('圧縮行程・着火待ち');
    step(10);
    expect(story()).toContain('噴いた軽油に、火は付きませんでした。');
  });
});

describe('「直前へ」のボタン（STP-13、7.5）', () => {
  const names = (): readonly string[] => within(screen.getByRole('group', { name: '直前へ' })).getAllByRole('button').map(({ textContent }) => textContent);

  it('公開済みの実験は 3 つのまま。ノッキングの実験は 4 つ、軽油では、点火の代わりに自然着火', () => {
    show();
    for (const id of SHARED_IDS) {
      choose(id);
      expect([id, names()]).toEqual([id, ['止まった', '逆転', '点火']]);
    }
    choose('knock-1');
    expect(names()).toEqual(['止まった', '逆転', '点火', 'ノッキング']);
    expect(button('ノッキング').title).toBe('ノッキングした区間の直前へ戻ります。火花より前の自然着火も探します。');
    for (const id of DIESEL) {
      choose(id);
      expect([id, names()]).toEqual([id, ['止まった', '逆転', '自然着火']]);
    }
  });

  it('押すと、起きた区間の直前へ戻り、1 つ進めると、そのできごとの解説になる', () => {
    show();
    for (const [id, name, at, told] of [['knock-1', 'ノッキング', '25', '（ノッキング）'], ['diesel-idle-1', '自然着火', '23', 'で火が付きました。']] as const) {
      choose(id);
      expect(button(name).disabled).toBe(true);
      step(30);
      press(name);
      settle();
      expect([history(), button(name).disabled]).toEqual([`${at} / 30`, true]);
      press('Step ▶');
      settle();
      expect(story()).toContain(told);
    }
    choose('diesel-cold-1');
    press('10 サイクル');
    settle();
    expect(button('自然着火').disabled).toBe(true);
  });
});

describe('「前と後」の、ノッキングと着火の遅れ（7.5、2bB-05）', () => {
  /** 前と後の結果を渡して、行の文字を読む */
  function told(name: string, before: Partial<Outcome>, after: Partial<Outcome>, text = ja): readonly string[] | null {
    const { outcome } = createComparer(createPlayer(sampleEngine('idle-1')), STANDARD);
    const plain: Outcome = { ...outcome, knock: null, delay: null };
    const { unmount } = render(<ComparePanel before={{ ...plain, ...before }} comparer={{ outcome: { ...plain, ...after } }} text={text} />);
    const row = screen.queryByRole('row', { name: new RegExp(`^${name}`) });
    const cells = row === null ? null : [...row.children].slice(1).map(({ textContent }) => textContent);
    unmount();
    return cells;
  }

  it('ノッキングの 3 通りと、火花より前の自然着火', () => {
    const { name } = ja.compare.knock;
    expect(told(name, { knock: { kind: 'knock', angle: 379.77, left: 0.0849 } }, { knock: { kind: 'none' } })).toEqual(['379.8° で起きた（残り 8.5%）', '起きていない']);
    expect(told(name, { knock: { kind: 'early', angle: 361.28 } }, { knock: { kind: 'unknown' } })).toEqual(['361.3° で自然着火', 'まだ求められない']);
    expect(told(en.compare.knock.name, { knock: { kind: 'knock', angle: 379.77, left: 0.0849 } }, { knock: { kind: 'none' } }, en)).toEqual([expect.stringMatching(/379\.8°.*8\.5%/), en.compare.knock.none]);
    // 片方だけが計算しているときも、行は出す
    expect(told(name, { knock: null }, { knock: { kind: 'none' } })).toEqual(['まだ求められない', '起きていない']);
    expect(told(name, {}, {})).toBeNull();
  });

  it('着火の遅れの 6 通り。逆向きに回って付いたら、角度の差を書かない', () => {
    const { name } = ja.compare.delay;
    const lit = (angle: number | null) => ({ kind: 'lit', injected: 350, angle: 354.81, delay: { angle, age: 0.00086 } }) as const;
    expect(told(name, { delay: lit(4.81) }, { delay: lit(null) })).toEqual(['350° → 354.8°（4.8°・0.86 ms）', '350° → 354.8°（0.86 ms）']);
    expect(told(name, { delay: { kind: 'exhausted', progress: 0.99999 } }, { delay: { kind: 'turned' } })).toEqual(['付いていない（進み 99%）', '付く前に逆転した']);
    expect(told(name, { delay: { kind: 'waiting', injected: 350 } }, { delay: { kind: 'none' } })).toEqual(['着火待ち（350° で噴射）', '噴射していない']);
    expect(told(name, { delay: { kind: 'unknown' } }, { delay: null })).toEqual(['まだ求められない', 'まだ求められない']);
    expect(told(name, {}, {})).toBeNull();
    const both = told(en.compare.delay.name, { delay: { kind: 'exhausted', progress: 0.209 } }, { delay: { kind: 'waiting', injected: 350 } }, en);
    expect(both).toEqual([expect.stringContaining('20%'), expect.stringContaining('350°')]);
  });

  it('ノッキングの実験では、行と、得なことではないという 2 つの文が並ぶ（GEN-04）', () => {
    show();
    choose('knock-1');
    press('10 サイクル');
    settle();
    rebuild({ オクタン価: '100' });
    press('10 サイクル');
    settle();
    press('前と後');
    expect([rows().get('オクタン価'), rows().get('ノッキング')]).toEqual([['90', '100'], [expect.stringMatching(/^3\d\d\.\d° で起きた（残り [\d.]+%）$/), '起きていない']]);
    expect(rows().has('着火の遅れ')).toBe(false);
    expect(values().textContent).toContain(`${ja.story.knocking.real}${ja.story.knocking.omitted}`);
  });

  it('冷えた始動で、圧縮比を 10 から 18 に組み替えると、付かなかったことと、付いたことが並ぶ', () => {
    show();
    choose('diesel-cold-1');
    press('10 サイクル');
    settle();
    rebuild({ 圧縮比: '18' });
    step(13);
    press('前と後');
    expect(rows().get('着火の遅れ')).toEqual([expect.stringMatching(/^付いていない（進み \d+%）$/), '350° → 362.9°（12.9°・3.42 ms）']);
    expect(rows().has('ノッキング')).toBe(false);
    expect(values().textContent).not.toContain(ja.story.knocking.real);
  });

  it('公開済みの実験には、行も文も足さない（SHR-05）', () => {
    show();
    for (const id of SHARED_IDS) {
      choose(id);
      step(3);
      rebuild({ 圧縮比: '9' });
      press('前と後');
      expect([id, rows().has('ノッキング'), rows().has('着火の遅れ'), values().textContent.includes(ja.story.knocking.real)]).toEqual([id, false, false, false]);
      press('値');
    }
  });
});

describe('英語の画面（UI-04）', () => {
  it('解説・値の欄・直前へ・前と後が、英語になる', () => {
    show();
    for (const [id, count, name] of [['knock-1', 26, 'Knock'], ['diesel-idle-1', 24, 'Ignition']] as const) {
      choose(id);
      step(count);
      press('English');
      const panel = region(en.tabs.title);
      expect(within(panel).getByRole('region', { name: en.values.ignition.title }).textContent).not.toMatch(/[ぁ-んァ-ヶ一-龠]/);
      expect(button(name).disabled).toBe(false);
      expect(region(en.story.title).textContent).not.toMatch(/[ぁ-んァ-ヶ一-龠]/);
      press(en.tabs.names.compare);
      expect(panel.textContent).not.toMatch(/[ぁ-んァ-ヶ一-龠]/);
      press(en.tabs.names.values);
      press('日本語');
    }
  });
});
