import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SAMPLE_IDS } from '../../src/samples';
import { sampleEngine } from '../../src/share/experiment';
import { TEXTS } from '../../src/text';
import { createPlayer } from '../../src/ui/model/player';
import { createRecent } from '../../src/ui/model/recent';
import { createTeller } from '../../src/ui/model/teller';
import { ControlPanel } from '../../src/ui/panels/ControlPanel';
import { StoryPanel } from '../../src/ui/panels/StoryPanel';
import { button, choose, figure, history, meter, part, pass, press, reason, settle, show, slide, slider } from './page';
import { frame, isBooked, setCalm, setCost } from './setup';

const OTHERS = ['◀ Step Back', 'Step ▶', '次の行程', '10 サイクル', '100 サイクル'];

describe('画面の部品（UI-01・UI-02・UI-10）', () => {
  it('操作には、すべて名前と役割がある', () => {
    show();
    expect(screen.getAllByRole('button').map((each) => each.textContent)).toEqual([
      '動かす', '作る', 'URL をコピーコピーしました', 'JA', 'EN', '?', '▶ Run', '◀ Step Back', 'Step ▶', '次の行程', 'ほかの操作', '10 サイクル', '100 サイクル', 'Reset', '1/10', '1/50', '1/200', '止まった', '逆転', '点火',
      '断面図', '波形', 'PV 線図', '値', '組み替え', '前と後', '振動',
    ]);
    expect(screen.getAllByRole('group').map((each) => each.getAttribute('aria-label') ?? each.getAttribute('label'))).toEqual(['画面', '単気筒', '多気筒', 'ディーゼル', '水素', 'ロータリー', '言語', '速さ', '直前へ', '大きく見る図', '値の欄']);
    expect(screen.getAllByRole('slider')).toEqual(['履歴', '絞り', '負荷', '進角'].map(slider));
    // 動いている間に読み上げが続かないように、知らせる場所は、コピーできたことと、「作る」から動かしたエンジンの名前と、進めないわけの 3 か所だけ
    expect(screen.getAllByRole('status').map(({ textContent }) => textContent)).toEqual(['', '', '']);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: '点火する' }).checked).toBe(true);
    expect(screen.getByRole('combobox', { name: /^実験/ })).toBeDefined();
    expect(screen.getAllByRole('region').map((each) => each.getAttribute('aria-label'))).toEqual(['操作', '解説', '断面図', '標準と違う値', '波形', 'PV 線図', '計測', '値の欄']);
  });

  it('「ほかの操作」は、開いているかどうかが分かる', () => {
    show();
    expect(button('ほかの操作').getAttribute('aria-expanded')).toBe('false');
    press('ほかの操作');
    expect(button('ほかの操作').getAttribute('aria-expanded')).toBe('true');
  });

  it('実験を選ぶと、その初めの状態になる。速さは保ち、動いていた Run は終わる（UI-07）', () => {
    show();
    press('1/200');
    for (const id of SAMPLE_IDS) {
      press('▶ Run');
      pass(3);
      choose(id);
      expect([history(), isBooked(), button('1/200').getAttribute('aria-pressed')]).toEqual(['0 / 0', true, 'true']);
      frame(); // 替える前の描画が残っていても、何も起きない
      expect([history(), isBooked(), button('▶ Run').disabled]).toEqual(['0 / 0', false, false]);
    }
    choose('balancer-1');
    expect([meter('回転数'), slider('絞り').value]).toEqual(['3,000 rpm', '0.47']);
  });

  it('画面の文に「モデル」を使わない（UI-07）', () => {
    show();
    expect(document.body.innerHTML).not.toContain('モデル');
  });
});

describe('動かす（UI-02・UI-05）', () => {
  it('Step で 15° 進み、Step Back で戻る。計測は図と一緒に動き、終わると記録の値になる', () => {
    show();
    expect([meter('角度'), meter('回転数'), meter('はずみ車の残り'), button('◀ Step Back').disabled]).toEqual(['0°', '1,000 rpm', '100%', true]);
    press('Step ▶');
    expect([history(), meter('角度')]).toEqual(['1 / 1', '0°']);
    pass(13);
    expect(Number.parseFloat(meter('角度'))).toBeGreaterThan(4);
    expect(Number.parseFloat(meter('角度'))).toBeLessThan(10);
    settle();
    expect([meter('角度'), button('◀ Step Back').disabled]).toEqual(['15°', false]);
    press('◀ Step Back');
    settle();
    expect([history(), meter('角度')]).toEqual(['0 / 1', '0°']);
    press('次の行程');
    settle();
    expect([history(), meter('角度')]).toEqual(['12 / 12', '180°']);
  });

  it('Run と Pause は 1 つのボタンで切り替わる。図は描くたびに動き、文字は毎秒 10 回まで', () => {
    show();
    press('▶ Run');
    const [turns, texts] = [new Set<string>(), new Set<string>()];
    for (let count = 0; count < 60; count += 1) {
      frame();
      turns.add(part('crank')!.getAttribute('d')!);
      texts.add(meter('角度'));
    }
    expect(turns.size).toBeGreaterThanOrEqual(59);
    expect([texts.size >= 8, texts.size <= 11]).toEqual([true, true]);
    press('⏸ Pause');
    settle();
    expect(button('▶ Run').disabled).toBe(false);
    expect(Number.parseFloat(meter('角度')) % 15).toBe(0);
  });

  it('裏に回したタブから戻っても、空いた時間のぶんを一度に進めない', () => {
    show();
    press('▶ Run');
    frame();
    const before = Number(slider('履歴').value);
    frame(3_600_000);
    expect(Number(slider('履歴').value) - before).toBeLessThanOrEqual(2);
  });

  it('まとめて進めている間は、「止める」と Reset と実験のほかを押せず、進んだサイクルの数を出す', () => {
    show();
    setCost(1);
    press('10 サイクル');
    pass(2);
    expect([...OTHERS, '止まった', '逆転', '点火'].map((name) => button(name).disabled)).toEqual(Array.from({ length: 8 }, () => true));
    expect([...['履歴', '絞り', '負荷', '進角'].map((name) => slider(name).disabled), screen.getByRole<HTMLInputElement>('checkbox').disabled]).toEqual([true, true, true, true, true]);
    expect([button('Reset').disabled, button('1/10').disabled, screen.getByRole<HTMLSelectElement>('combobox').disabled]).toEqual([false, false, false]);
    expect(screen.getByText(/まとめて進めています: \d+ \/ 10 サイクル/)).toBeDefined();
    pass(3);
    press('■ 止める');
    expect(isBooked()).toBe(true);
    const stopped = history();
    settle();
    expect([history(), button('Step ▶').disabled]).toEqual([stopped, false]);
    press('10 サイクル');
    press('Reset');
    settle();
    expect(history()).toBe('0 / 0');
    setCost(0);
    press('10 サイクル');
    settle();
    expect([history(), meter('角度')]).toEqual(['480 / 480', '0°']);
  });

  it('止まったら、進めないわけを出す。戻ると消える', () => {
    show();
    choose('light-flywheel-1');
    expect(reason()).toBe('');
    for (let count = 0; reason() === ''; count += 1) {
      if (count > 200) throw new Error('止まりません');
      press('Step ▶');
    }
    expect(reason()).toMatch(/^止まっています。ガスがクランクを回すトルクは 0\.6 N·m で、/);
    settle();
    expect(meter('回転数')).toBe('0 rpm');
    press('◀ Step Back');
    expect(reason()).toBe('');
  });

  it.each(['step-limit', 'out-of-range'] as const)('計算できないわけ（%s）を書く', (halt) => {
    const player = { ...createPlayer(sampleEngine('idle-1')), halt };
    render(<StoryPanel player={player} teller={createTeller(player, createRecent(player))} text={TEXTS.ja} />);
    expect(screen.getByRole('status').textContent).toBe(TEXTS.ja.story.failed[halt]);
  });

  it('古い記録が捨てられた後だけ、戻れるいちばん古い番号も出す（STP-06、1D-04）', () => {
    const player = createPlayer(sampleEngine('idle-1'), { limit: 20 });
    const shown = (language: 'ja' | 'en'): readonly string[] => {
      const { unmount } = render(<ControlPanel player={player} act={() => {}} cylinder={0} runButton={null} text={TEXTS[language]} />);
      const range = slider(TEXTS[language].controls.history);
      const seen = [range.getAttribute('aria-valuetext')!, range.nextElementSibling!.textContent, range.min];
      unmount();
      return seen;
    };
    for (let i = 0; i < 19; i += 1) player.step();
    expect(shown('ja')).toEqual(['19 / 19', '19 / 19', '0']);
    player.step();
    expect(shown('ja')).toEqual(['20 / 20（1 から）', '20 / 20（1 から）', '1']);
    player.seek(5);
    expect(shown('en')).toEqual(['5 / 20 (from 1)', '5 / 20 (from 1)', '1']);
    player.control({ load: 1 });
    expect(shown('ja')[0]).toBe('6 / 6（1 から）');
  });

  it('「直前へ」は、過去にあるものだけを押せる（UI-06）', () => {
    show();
    choose('early-spark-1');
    const off = (): boolean[] => ['止まった', '逆転', '点火'].map((name) => button(name).disabled);
    expect(off()).toEqual([true, true, true]);
    press('10 サイクル');
    settle();
    expect(off()).toEqual([true, false, false]);
    press('点火');
    expect([meter('角度'), off()]).toEqual(['315°', [true, true, true]]);
    slide('履歴', 11);
    press('逆転');
    expect([meter('角度'), history()]).toEqual(['330°', '10 / 11']);
  });

  it('「視差効果を減らす」では、Step の途中を見せない。動かしている間に替えても効く（UI-10）', () => {
    setCalm(true);
    show();
    press('Step ▶');
    expect(meter('角度')).toBe('15°');
    settle();
    press('▶ Run');
    for (let count = 0; count < 60; count += 1) {
      frame();
      expect(Number.parseFloat(meter('角度')) % 15).toBe(0);
    }
    setCalm(false);
    pass(4);
    expect(part('crank')!.getAttribute('d')).not.toBe('');
  });
});

describe('操作のつまみ（STP-07、5.5）', () => {
  it('つかんで動かす間は数字だけが変わり、離したときに 1 件の記録になる', () => {
    show();
    const knob = slider('絞り');
    fireEvent.pointerDown(knob);
    for (const value of [0.2, 0.35, 0.5]) slide('絞り', value);
    expect([knob.getAttribute('aria-valuetext'), history(), isBooked()]).toEqual(['50.0%', '0 / 0', false]);
    fireEvent.pointerUp(knob);
    expect(history()).toBe('1 / 1');
    fireEvent.pointerUp(knob);
    expect(history()).toBe('1 / 1');
    // 離した後にキーで動かしたら、待ってから記録になる
    slide('絞り', 0.6);
    expect(isBooked()).toBe(true);
    settle();
    expect(history()).toBe('2 / 2');
  });

  it('キーで動かしたときは、最後に押してから 0.3 秒後に記録になる', () => {
    show();
    slide('進角', 11);
    pass(10);
    slide('進角', 12);
    pass(17);
    expect([history(), slider('進角').value]).toEqual(['0 / 0', '12']);
    pass(3);
    expect([history(), isBooked()]).toEqual(['1 / 1', false]);
    // 途中でフォーカスが離れても同じ
    slide('負荷', 2.5);
    fireEvent.blur(slider('負荷'));
    expect(history()).toBe('1 / 1');
    settle();
    expect([history(), slider('負荷').getAttribute('aria-valuetext')]).toEqual(['2 / 2', '2.5 N·m']);
  });

  it('点火の切り替えは、すぐ記録になる。Reset で元に戻る', () => {
    show();
    fireEvent.click(screen.getByRole('checkbox'));
    expect([history(), screen.getByRole<HTMLInputElement>('checkbox').checked]).toEqual(['1 / 1', false]);
    press('Reset');
    expect([history(), screen.getByRole<HTMLInputElement>('checkbox').checked]).toEqual(['0 / 0', true]);
  });
});

describe('断面図（UI-03）', () => {
  const gas = (): readonly [string, string | null] => [part('gas-name')!.textContent, figure().getAttribute('aria-label')];

  it('ガスの色が変わるところで、文字も変わる', () => {
    show();
    const seen: string[] = [];
    const colors = new Set<string | null>();
    for (let count = 0; count < 48; count += 1) {
      const [name, label] = gas();
      expect(label).toBe(`断面図: ${name}`);
      if (seen.at(-1) !== name) seen.push(name);
      colors.add(part('gas')!.getAttribute('fill'));
      press('Step ▶');
      settle();
    }
    expect(seen).toEqual(['吸気', '圧縮', '燃焼中', '膨張', '排気']);
    expect(colors.size).toBe(5);
  });

  it('燃える燃料が無ければ、点火しても「燃焼中」と書かず、色も変えない（GEN-04）', () => {
    show();
    slide('絞り', 0);
    slide('負荷', 0);
    // 初めの混合気が燃えて、出ていくまで進める
    for (let count = 0; count < 5; count += 1) {
      press('次の行程');
      settle();
    }
    const seen = new Set<string>();
    const colors = new Set<string | null>();
    let sparks = 0;
    for (let count = 0; count < 48; count += 1) {
      seen.add(gas()[0]);
      colors.add(part('gas')!.getAttribute('fill'));
      sparks += part('spark') === null ? 0 : 1;
      press('Step ▶');
      settle();
    }
    expect([sparks, [...seen].sort()]).toEqual([1, ['吸気', '圧縮', '膨張', '排気'].sort()]);
    expect([colors.size, colors.has('var(--color-burning)')]).toEqual([4, false]);
  });

  it('火花の印は、点火した区間だけに、点火の角度から後に出る。記録の角度で止まっていても残る（1B-09）', () => {
    show();
    choose('early-spark-1');
    /** 図のクランクの角度（度） */
    const angle = (): number => {
      const [x = NaN, y = NaN] = part('crank')!.getAttribute('d')!.split('L')[1]!.split(' ').map(Number);
      return (Math.atan2(x, -y) * 180) / Math.PI + (x < 0 ? 360 : 0);
    };
    const lit = { before: 0, after: 0, still: 0 };
    for (let count = 1; count <= 12; count += 1) {
      press('Step ▶');
      while (isBooked()) {
        frame();
        // 315° → 330° は、下死点から始めて 10 件目。点火は 320°
        const isFired = count === 10 && angle() >= 320;
        expect([count, angle(), part('spark') !== null]).toEqual([count, angle(), isFired]);
        if (count === 10) lit[isFired ? (isBooked() ? 'after' : 'still') : 'before'] += 1;
      }
    }
    expect([lit.before > 3, lit.after > 3, lit.still]).toEqual([true, true, 1]);
  });

  it('逆転すると「逆転」と書き、矢印の向きが変わる。速さが 0 なら「速さ 0」、止まれば「停止」で、矢印は無い', () => {
    show();
    choose('light-flywheel-1');
    const seen = new Map<string, string | undefined>();
    for (let count = 0; count < 40; count += 1) {
      seen.set(part('turning')?.textContent ?? '正転', part('arrow')?.getAttribute('d') ?? undefined);
      press('Step ▶');
      settle();
    }
    expect([...seen.keys()].sort()).toEqual(['停止', '正転', '逆転', '速さ 0'].sort());
    expect([seen.get('速さ 0'), seen.get('停止')]).toEqual([undefined, undefined]);
    // 弧の両端が入れ替わり、回る向きの印（円弧の最後の旗）も変わる
    const [forward, backward] = ['正転', '逆転'].map((name) => /^M(\S+ \S+)A66 66 0 0 (\d) (\S+ \S+)$/.exec(seen.get(name)!)!.slice(1));
    expect([forward![1], backward]).toEqual(['1', [forward![2], '0', forward![0]]]);
  });

  it('バランサー軸は、あるときだけ描く', () => {
    show();
    expect(part('shaft')).toBeNull();
    choose('balancer-1');
    expect(screen.getByText('バランサー軸')).toBeDefined();
    // クランクと逆の向きに、同じ角度だけ回る
    press('次の行程');
    pass(20);
    const turned = (element: Element | null | undefined): number => Number(/rotate\((.*?)\)/.exec(element!.getAttribute('transform')!)![1]);
    const crank = turned(part('crank')!.previousElementSibling);
    expect([crank > 10, turned(part('shaft'))]).toEqual([true, -crank]);
  });

  it.each(SAMPLE_IDS)('%s: 動かしている間、図と計測に NaN や無限大が出ない', (id) => {
    show();
    choose(id);
    press('1/10');
    press('▶ Run');
    for (let count = 0; count < 200; count += 1) {
      frame(33);
      expect(document.body.innerHTML).not.toMatch(/NaN|Infinity|undefined|∞/);
    }
  });
});
