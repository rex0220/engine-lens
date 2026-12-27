import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { controlOf, initialState } from '../../src/engine';
import { MODELS, type SampleId } from '../../src/samples';
import { sampleEngine } from '../../src/share/experiment';
import { TEXTS } from '../../src/text';
import { Cutaway } from '../../src/ui/panels/Cutaway';
import { IGNITED, PLAIN, withState } from '../helpers';
import { button, choose, figure, history, meter, part, pass, press, region, select, settle, show, slide, slider } from './page';
import { frame, setCalm } from './setup';

// ノッキングとディーゼルの実験の、操作・組み替え・断面図・波形（docs/architecture.md 7.4・7.5、UI-17）。

const WAVE = /^波形/;
const label = (): string => figure().getAttribute('aria-label')!;
const parts = (name: string, of?: RegExp): readonly Element[] => [...figure(of).querySelectorAll(`[data-part="${name}"]`)];
const news = (): readonly string[] => parts('news').map(({ textContent }) => textContent);
/** 目盛り 1 つずつ、`count` 回進める */
function step(count: number): void {
  for (let i = 0; i < count; i += 1) press('Step ▶');
  settle();
}
const controls = (): readonly string[] => within(region('操作')).getAllByRole('slider').map((each) => each.closest('label')!.textContent.replace(/[\d.,-].*$/, '').trim());
const changes = (): string => region('標準と違う値').textContent;
/** 印を置いた横の場所 */
const xOf = (element: Element): number => Number(/translate\((\S+) /.exec(element.getAttribute('transform')!)![1]);
const DIESEL: readonly SampleId[] = MODELS.diesel;

describe('燃料ごとの操作（UI-06・UI-17、AD-35）', () => {
  it('軽油では、噴く量・負荷・噴射の時期・噴射する。ガソリンでは、絞り・負荷・進角・点火する', () => {
    show();
    for (const id of [...PLAIN, 'knock-1'] as const) {
      choose(id);
      expect([id, controls().slice(-3), screen.queryByRole('checkbox', { name: '点火する' }) !== null, screen.queryByRole('checkbox', { name: '噴射する' })]).toEqual([id, ['絞り', '負荷', '進角'], true, null]);
    }
    for (const id of DIESEL) {
      choose(id);
      expect([id, controls().slice(-3), screen.queryByRole('checkbox', { name: '点火する' }), screen.queryByRole('checkbox', { name: '噴射する' }) !== null]).toEqual([id, ['噴く量', '負荷', '噴射の時期'], null, true]);
    }
    expect([slider('噴く量').value, slider('噴く量').min, slider('噴く量').max, slider('噴く量').step]).toEqual(['0.3', '0', '1', '0.01']);
    expect(slider('噴射の時期').closest('label')!.title).toBe('上死点の何度前に噴くか');
  });

  it('動かした後と、過去の位置で操作してから、燃料の違う実験に選び直しても、その実験の初めになる', () => {
    show();
    for (const [id, name, other] of [['diesel-idle-1', '噴く量', 'knock-1'], ['knock-1', '絞り', 'diesel-cold-1'], ['diesel-cold-1', '噴く量', 'idle-1']] as const) {
      choose(id);
      step(5);
      slide(name, 0.6);
      settle();
      expect(history()).toBe('6 / 6');
      press('◀ Step Back');
      settle();
      expect(slider(name).value).toBe(String(controlOf(sampleEngine(id).definition.start, name === '絞り' ? 'throttle' : 'amount')));
      press('◀ Step Back');
      settle();
      // 過去の位置で操作すると、そこから先を作り直す（STP-05）
      slide(name, 0.7);
      settle();
      expect([history(), slider(name).value]).toEqual(['5 / 5', '0.7']);
      slide('負荷', 3); // 確定する前のつまみも、持ち越さない
      choose(other);
      settle();
      expect([history(), slider('負荷').value]).toEqual(['0 / 0', String(sampleEngine(other).definition.start.load)]);
      step(1);
      expect(history()).toBe('1 / 1');
    }
  });

  it('噴射を切ると火が付かない。戻すと付く。標準と違う値にも出て、1 つずつ戻せる', () => {
    show();
    choose('diesel-idle-1');
    expect(changes()).toBe('標準と違う値: なし');
    screen.getByRole('checkbox', { name: '噴射する' }).click();
    slide('噴射の時期', 15);
    settle();
    expect(changes()).toBe('標準と違う値: 噴射の時期 15°（標準 10°） 戻す噴射 オフ（標準 オン） 戻す');
    step(24);
    expect([label(), news(), parts('mist').length]).toEqual(['断面図: 膨張', [], 0]);
    press('戻す: 噴射');
    press('戻す: 噴射の時期');
    settle();
    expect([changes(), screen.getByRole<HTMLInputElement>('checkbox', { name: '噴射する' }).checked]).toEqual(['標準と違う値: なし', true]);
    press('10 サイクル');
    settle();
    expect([meter('角度'), news()[0]]).toEqual(['360°', '着火まで']);
  });
});

describe('燃料ごとの組み替え（UI-08・UI-14、AD-36）', () => {
  it('オクタン価はノッキングの実験だけ、壁の温度は軽油だけにある', () => {
    show();
    press('組み替え');
    const has = (name: RegExp): boolean => within(region('値の欄')).queryAllByRole('textbox', { name }).length > 0;
    for (const id of [...PLAIN, 'knock-1', ...DIESEL] as const) {
      choose(id);
      expect([id, has(/^オクタン価/), has(/^壁の温度/)]).toEqual([id, id === 'knock-1', DIESEL.includes(id)]);
    }
  });

  it('組み替えると、その値で始めからになる。範囲の外は断り、標準に戻すと、燃料ごとの標準の値になる', () => {
    show();
    press('組み替え');
    const field = (name: RegExp): HTMLInputElement => within(region('値の欄')).getByRole<HTMLInputElement>('textbox', { name });
    const apply = (): HTMLButtonElement => button('この値で、始めからやり直す');
    for (const [id, name, usual, wrong, next, before, after, title] of [
      ['knock-1', /^オクタン価/, '90', '100.1', '95', 'オクタン価 90（標準 100）', 'オクタン価 95（標準 100）', 'オクタン価'],
      ['diesel-cold-1', /^壁の温度/, '27', '251', '80', '壁の温度 27 ℃（標準 147）', '壁の温度 80 ℃（標準 147）', '壁の温度'],
    ] as const) {
      choose(id);
      step(3);
      expect([field(name).value, changes().includes(before)]).toEqual([usual, true]);
      fireEvent.change(field(name), { target: { value: wrong } });
      expect(apply().disabled).toBe(true);
      fireEvent.change(field(name), { target: { value: next } });
      fireEvent.click(apply());
      expect([history(), changes().includes(after)]).toEqual(['0 / 0', true]);
      press(`戻して始めから: ${title}`);
      expect([history(), changes().includes(title)]).toEqual(['0 / 0', false]);
    }
  });

  it('組み替えると、結末が変わる。オクタン価 100 ではノッキングせず、圧縮比 18 では冷えていても火が付く', () => {
    show();
    choose('knock-1');
    press('戻して始めから: オクタン価');
    step(26);
    expect([label(), news()]).toEqual(['断面図: 膨張', []]);
    choose('diesel-cold-1');
    press('戻して始めから: 圧縮比');
    step(12);
    expect([label(), news()]).toEqual(['断面図: 着火待ち', []]);
    // 噴いた次の区間で付く（付録 E.3 の表）
    step(1);
    expect(news()).toEqual(['着火まで', '12.9°・3.42 ms']);
  });
});

describe('断面図（UI-17）', () => {
  it('点火プラグは、軽油では噴射ノズルになる。印も模式と書き足すのは、自然着火を計算する実験だけ', () => {
    show();
    const hasNote = (): boolean => region('断面図').textContent.includes(TEXTS.ja.cutaway.marks);
    for (const id of [...PLAIN, 'knock-1'] as const) {
      choose(id);
      expect([id, parts('plug').length, parts('nozzle').length, hasNote()]).toEqual([id, 1, 0, id === 'knock-1']);
    }
    for (const id of DIESEL) {
      choose(id);
      expect([id, parts('plug').length, parts('nozzle').length, hasNote()]).toEqual([id, 0, 1, true]);
    }
  });

  it('噴いて同じ区間で付いたとき、着いた図に、霧と炎と「着火まで」の角度と時間が残る。Step Back で消え、戻ると出る', () => {
    show();
    choose('diesel-idle-1');
    step(23);
    expect([label(), news(), parts('mist').length]).toEqual(['断面図: 圧縮', [], 0]);
    step(1);
    expect(label()).toBe('断面図: 燃焼中、着火まで、4.8°・0.86 ms');
    expect([news(), parts('mist').length, parts('ignition').length, parts('knock').length]).toEqual([['着火まで', '4.8°・0.86 ms'], 1, 4, 0]);
    step(1);
    expect([label(), news(), parts('mist').length, parts('ignition').length]).toEqual(['断面図: 燃焼中', [], 0, 0]);
    press('◀ Step Back');
    settle();
    expect(news()).toEqual(['着火まで', '4.8°・0.86 ms']);
  });

  it.each(['Step', 'Run', '視差効果を減らす', 'まとめて進める'])('%s の後でも、着火の遅れは文字で残る（2bB-04）', (way) => {
    show();
    choose('diesel-idle-1');
    if (way === '視差効果を減らす') setCalm(true);
    if (way === 'まとめて進める') {
      press('10 サイクル');
      settle();
    }
    if (way === 'Run') {
      press('▶ Run');
      for (let count = 0; !history().startsWith('24 '); count += 1) {
        if (count > 5000) throw new Error('24 区間目に着かない');
        frame();
      }
      press('⏸ Pause');
      settle();
    } else step(24);
    expect(news()).toHaveLength(2);
    expect(news()[0]).toBe('着火まで');
    expect(news()[1]).toMatch(/^[45]\.\d°・0\.\d\d ms$/);
  });

  it('動いている間は、噴く前・着火待ち・付いた後の順に変わる。付くまでは、結果を先に見せない', () => {
    show();
    choose('diesel-idle-1');
    step(23);
    press('1/200');
    press('Step ▶');
    const seen: string[] = [];
    for (let count = 0; count < 5000; count += 1) {
      const now = `${label()} 霧${parts('mist').length} 炎${parts('ignition').length}`;
      if (seen.at(-1) !== now) seen.push(now);
      if (seen.length === 3) break;
      frame();
    }
    expect(seen).toEqual(['断面図: 圧縮 霧0 炎0', '断面図: 着火待ち 霧1 炎0', '断面図: 燃焼中、着火まで、4.8°・0.86 ms 霧1 炎4']);
    settle();
  });

  it('冷えた始動では、噴いた後もずっと「着火待ち」で、排気弁が開くと行程の名前に戻る', () => {
    show();
    choose('diesel-cold-1');
    step(12);
    expect([label(), news(), parts('mist').length, parts('ignition').length]).toEqual(['断面図: 着火待ち', [], 1, 0]);
    // 着火待ちの色は、燃焼の色と分ける
    expect(part('gas')!.getAttribute('fill')).toBe('var(--color-waiting)');
    step(5);
    expect([label(), parts('mist').length]).toEqual(['断面図: 着火待ち', 0]);
    step(6);
    expect([label(), meter('角度')]).toEqual(['断面図: 膨張', '525°']);
  });

  it('ノッキングした区間に、印と文字が出る。次の区間では消える', () => {
    show();
    choose('knock-1');
    step(25);
    expect([label(), news(), parts('knock').length]).toEqual(['断面図: 燃焼中', [], 0]);
    step(1);
    expect([label(), news(), parts('knock').length, parts('ignition').length]).toEqual(['断面図: 膨張、ノッキング', ['ノッキング'], 2, 0]);
    step(1);
    expect([news(), parts('knock').length]).toEqual([[], 0]);
  });

  it('火花より前の自然着火は、図には炎だけで、読み上げの名前に入れる（PHY-12、2bD-06）', () => {
    const engine = sampleEngine('knock-1');
    const state = withState(initialState(engine), { angle: 375 }, { fired: true, autoignition: { progress: 1, reference: null, injected: null } });
    const events = [{ kind: 'ignition', angle: 361.3, cylinder: 0, waited: null }] as const;
    for (const [text, name] of [[TEXTS.ja, '断面図: 膨張、自然着火'], [TEXTS.en, 'Auto-ignition']] as const) {
      const { container, unmount } = render(<Cutaway engine={engine} shown={{ position: 1, state, events, elapsed: null }} cylinder={0} size={{ width: 460, height: 420 }} isSmall={false} strongest={0} returned={null} text={text} />);
      expect([container.querySelectorAll('[data-part="ignition"]').length, container.querySelectorAll('[data-part="news"]').length]).toEqual([4, 0]);
      expect(container.querySelector('svg')!.getAttribute('aria-label')).toContain(name);
      unmount();
    }
  });

  it('逆向きに回っていて付いたら、時間だけを書く（2bR-02）', () => {
    const engine = sampleEngine('diesel-idle-1');
    const state = withState(initialState(engine), { angle: 345, omega: -50 }, { fired: true, burn: { age: 0.0001, duration: 0.005 }, autoignition: { progress: 1, reference: null, injected: null } });
    const events = [{ kind: 'ignition', angle: 348, cylinder: 0, waited: { angle: 350, age: 0.0123 } }] as const;
    for (const [text, name] of [[TEXTS.ja, '断面図: 圧縮、着火まで、12.3 ms'], [TEXTS.en, null]] as const) {
      const { container, unmount } = render(<Cutaway engine={engine} shown={{ position: 1, state, events, elapsed: null }} cylinder={0} size={{ width: 460, height: 420 }} isSmall={false} strongest={0} returned={null} text={text} />);
      const [title, time] = [...container.querySelectorAll('[data-part="news"]')].map(({ textContent }) => textContent);
      expect([title, time]).toEqual([text.cutaway.delay.title, '12.3 ms']);
      if (name !== null) expect(container.querySelector('svg')!.getAttribute('aria-label')).toBe(name);
      unmount();
    }
  });

  it('正転に戻って、噴いた所より手前で付いたときも、時間だけを書く', () => {
    const engine = sampleEngine('diesel-idle-1');
    const state = withState(initialState(engine), { angle: 345, omega: 50 }, { fired: true, burn: { age: 0.0001, duration: 0.005 }, autoignition: { progress: 1, reference: null, injected: null } });
    const events = [{ kind: 'ignition', angle: 339.8, cylinder: 0, waited: { angle: 350, age: 0.042 } }] as const;
    const { container } = render(<Cutaway engine={engine} shown={{ position: 1, state, events, elapsed: null }} cylinder={0} size={{ width: 460, height: 420 }} isSmall={false} strongest={0} returned={null} text={TEXTS.ja} />);
    expect([...container.querySelectorAll('[data-part="news"]')].map(({ textContent }) => textContent)).toEqual(['着火まで', '42.0 ms']);
  });
});

describe('狭い欄の断面図（UI-01・UI-17）', () => {
  it('遅れが 1 行に入らなければ、角度と時間を 2 行に分ける。読み上げの名前は変わらない', () => {
    const engine = sampleEngine('diesel-idle-1');
    const state = withState(initialState(engine), { angle: 375 }, { fired: true, autoignition: { progress: 1, reference: null, injected: null } });
    const events = [{ kind: 'ignition', angle: 362.9, cylinder: 0, waited: { angle: 350, age: 0.00342 } }] as const;
    // 幅 768・高さ 1,024 の窓の欄と、幅 1,440・高さ 900 の窓の欄
    for (const [size, lines] of [[{ width: 344, height: 640 }, ['着火まで', '12.9°', '3.42 ms']], [{ width: 696, height: 560 }, ['着火まで', '12.9°・3.42 ms']]] as const) {
      const { container, unmount } = render(<Cutaway engine={engine} shown={{ position: 1, state, events, elapsed: null }} cylinder={0} size={size} isSmall={false} strongest={null} returned={null} text={TEXTS.ja} />);
      expect([...container.querySelectorAll('[data-part="news"]')].map(({ textContent }) => textContent)).toEqual(lines);
      expect(container.querySelector('svg')!.getAttribute('aria-label')).toContain('着火まで、12.9°・3.42 ms');
      unmount();
    }
  });
});

describe('波形（UI-17）', () => {
  /** 横の場所を角度に直す。いまの角度の線が、角度の分かる 2 つの目盛りにあるときの場所から求める */
  function scale(): (x: number) => number {
    const hereAt = (): number => Number(part('here', WAVE)!.getAttribute('cx'));
    const [x0, a0] = [hereAt(), Number.parseFloat(meter('角度'))];
    press('◀ Step Back');
    settle();
    const [x1, a1] = [hereAt(), Number.parseFloat(meter('角度'))];
    press('Step ▶');
    settle();
    return (x) => a0 + ((x - x0) * (a1 - a0)) / (x1 - x0);
  }

  it('自然着火を計算する実験だけに、火が付いた角度の印が出る。印は、できごとの角度にある', () => {
    show();
    press('波形');
    for (const [id, count, names, angle] of [['knock-1', 26, ['点火', 'knock-angle', 'ノッキング'], 379.8], ['diesel-idle-1', 24, ['噴射', 'ignition-angle', '着火'], 354.8]] as const) {
      choose(id);
      step(count - 1);
      const [mark, kind, name] = names;
      expect([id, parts(kind, WAVE), parts('ignition-name', WAVE)]).toEqual([id, [], []]);
      step(1);
      expect([figure(WAVE).textContent.includes(mark), parts(kind, WAVE).length, parts('ignition-name', WAVE).map(({ textContent }) => textContent)]).toEqual([true, 1, [name]]);
      const angleOf = scale();
      expect(Math.abs(angleOf(xOf(parts(kind, WAVE)[0]!)) - angle)).toBeLessThan(0.5);
      // 次のサイクルでは、前の 720° の印を薄く残し、名前は新しいものだけに付ける
      step(48);
      expect([parts(kind, WAVE).map((each) => each.closest('[opacity]')!.getAttribute('opacity')), parts('ignition-name', WAVE).length]).toEqual([['0.45', '1'], 1]);
    }
    // 火花や噴射を切って、直近の 720° に印が無くなっても、前の印は薄い（2bD-04）
    for (const [id, count, box, kind] of [['knock-1', 26, '点火する', 'knock-angle'], ['diesel-idle-1', 24, '噴射する', 'ignition-angle']] as const) {
      choose(id);
      step(count);
      screen.getByRole('checkbox', { name: box }).click();
      settle();
      step(47);
      const opacities = () => parts(kind, WAVE).map((each) => each.closest('[opacity]')!.getAttribute('opacity'));
      expect([id, opacities()]).toEqual([id, ['1']]);
      step(1);
      expect([id, opacities(), parts('ignition-name', WAVE).length]).toEqual([id, ['0.45'], 1]);
    }
    choose('idle-1');
    step(30);
    expect([parts('ignition-angle', WAVE), parts('knock-angle', WAVE), parts('wait', WAVE)]).toEqual([[], [], []]);
  });

  it('読み上げの名前に、出ている印と、火を待っていることを足す。公開済みの実験では変わらない（2bD-06、SHR-05）', () => {
    const name = (): string => figure(WAVE).getAttribute('aria-label')!;
    show();
    press('波形');
    select('波形の縦軸', 'pressure');
    for (const id of PLAIN) {
      choose(id);
      step(26);
      expect([id, name()]).toEqual([id, id === 'twin-1' || id === 'four-1' || id === 'six-1' ? '波形: 1 番、圧力' : '波形: 圧力']);
    }
    choose('knock-1');
    step(25);
    expect(name()).toBe('波形: 圧力');
    step(1);
    expect(name()).toBe('波形: 圧力、379.8° でノッキング');
    step(48); // 次のサイクルでは、新しいほう
    expect(name()).toBe('波形: 圧力、380.3° でノッキング');
    screen.getByRole('checkbox', { name: '点火する' }).click();
    settle();
    step(48);
    expect(name()).toBe('波形: 圧力、前の 720° の 380.3° でノッキング');
    press('English');
    expect(figure(/^Waveform/).getAttribute('aria-label')).toBe('Waveform: Pressure, Knock at 380.3° in the previous 720°');
    press('日本語');

    choose('diesel-cold-1');
    step(12);
    expect(name()).toBe('波形: 圧力、着火待ち');
    step(10);
    expect(name()).toBe('波形: 圧力、着火せず');
    // 塗りの出ない縦軸では、書かない
    select('波形の縦軸', 'temperature');
    expect(name()).toBe('波形: 温度');
    choose('diesel-idle-1');
    step(24);
    expect(name()).toBe('波形: 温度、354.8° で着火');
    // 塗りが出ていても、付いたのなら、印のほうだけ
    select('波形の縦軸', 'pressure');
    expect([parts('wait', WAVE).length, name()]).toEqual([1, '波形: 圧力、354.8° で着火']);
    // 小さい図では、印を描かないので、塗りの名前を書く（2bS-02）
    press('断面図');
    expect([parts('ignition-angle', WAVE).length, parts('wait', WAVE).length, name()]).toEqual([0, 1, '波形: 圧力、着火の遅れ']);
    press('English');
    expect(figure(/^Waveform/).getAttribute('aria-label')).toBe('Waveform: Pressure, Ignition delay');
    press('日本語');
    // 塗りの出ない縦軸では、書かない
    press('波形');
    select('波形の縦軸', 'temperature');
    press('断面図');
    expect([parts('wait', WAVE).length, name()]).toEqual([0, '波形: 温度']);
    // 付いていなければ、大きい図と同じ
    choose('diesel-cold-1');
    press('波形');
    select('波形の縦軸', 'pressure');
    press('断面図');
    expect(name()).toBe('波形: 圧力');
    step(12);
    expect(name()).toBe('波形: 圧力、着火待ち');
    step(10);
    expect(name()).toBe('波形: 圧力、着火せず');
  });

  it('印の行を足すのは、自然着火を計算する実験だけ。公開済みの実験の図は、場所も変わらない（SHR-05）', () => {
    show();
    press('波形');
    /** 目盛りの上の端 */
    const top = (): number => Number(/^M\S+ (\S+)V/.exec(figure(WAVE).querySelector('path.stroke-here')!.getAttribute('d')!)![1]);
    for (const id of PLAIN) {
      choose(id);
      expect([id, top()]).toEqual([id, 56]);
    }
    for (const id of IGNITED) {
      choose(id);
      expect([id, top()]).toEqual([id, 70]);
    }
  });

  it('圧力の波形に、着火の遅れの帯が出る。ほかの縦軸では出ない', () => {
    show();
    press('波形');
    choose('diesel-idle-1');
    select('波形の縦軸', 'pressure');
    step(23);
    expect(parts('wait', WAVE)).toEqual([]);
    step(1);
    const angleOf = scale();
    const [wait] = parts('wait', WAVE);
    const [from, wide] = [Number(wait!.getAttribute('x')), Number(wait!.getAttribute('width'))];
    expect([Math.round(angleOf(from)), Math.round(10 * angleOf(from + wide)) / 10]).toEqual([350, 354.8]);
    expect(parts('wait-name', WAVE).map(({ textContent }) => textContent)).toEqual(['着火の遅れ']);
    select('波形の縦軸', 'temperature');
    expect([parts('wait', WAVE), parts('wait-name', WAVE), parts('ignition-angle', WAVE).length]).toEqual([[], [], 1]);
  });

  it('動いている間、印と帯は、起きるまで出ない', () => {
    show();
    press('波形');
    choose('diesel-idle-1');
    select('波形の縦軸', 'pressure');
    step(23);
    press('1/200');
    press('Step ▶');
    const seen: string[] = [];
    for (let count = 0; count < 5000 && seen.length < 3; count += 1) {
      const now = `${parts('wait-name', WAVE).map(({ textContent }) => textContent).join()} 着火${parts('ignition-angle', WAVE).length}`;
      if (seen.at(-1) !== now) seen.push(now);
      frame();
    }
    expect(seen).toEqual([' 着火0', '着火待ち 着火0', '着火の遅れ 着火1']);
    settle();
  });

  it('待っている間は「着火待ち」、付かずに終わると「着火せず」', () => {
    show();
    press('波形');
    choose('diesel-cold-1');
    select('波形の縦軸', 'pressure');
    const name = (): readonly string[] => parts('wait-name', WAVE).map(({ textContent }) => textContent);
    step(12);
    expect(name()).toEqual(['着火待ち']);
    step(15);
    expect([name(), parts('ignition-angle', WAVE)]).toEqual([['着火せず'], []]);
  });

  it('操作の記録を見ているときも、直前の区間の印が残る', () => {
    show();
    press('波形');
    choose('knock-1');
    step(26);
    slide('負荷', 10);
    settle();
    expect([history(), parts('knock-angle', WAVE).length, parts('ignition-name', WAVE).length]).toEqual(['27 / 27', 1, 1]);
    pass(2);
    expect(button('◀ Step Back').disabled).toBe(false);
  });
});

describe('軽油の実験でも、値が壊れない（UI-05）', () => {
  it.each(DIESEL.flatMap((id) => (['torque', 'pressure', 'temperature', 'speed'] as const).map((wave) => [id, wave] as const)))('%s: 波形（%s）と、残りの図を動かしても、NaN や無限大が出ない', (id, wave) => {
    show();
    choose(id);
    press('波形');
    select('波形の縦軸', wave);
    if (wave === 'speed') press('PV 線図');
    press('1/10');
    press('▶ Run');
    for (let count = 0; count < 60; count += 1) {
      frame(100);
      expect(document.body.innerHTML).not.toMatch(/NaN|Infinity|undefined|∞/);
    }
  });
});
