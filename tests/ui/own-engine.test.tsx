import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { SampleId } from '../../src/samples';
import { type Origin, settingsOf } from '../../src/share/experiment';
import { FIRST_LOOK } from '../../src/share/look';
import { BUILD_TEXTS, TEXTS, textFor } from '../../src/text';
import { writtenOf } from '../../src/ui/model/opened';
import { createPlayer } from '../../src/ui/model/player';
import { full } from '../definitions';
import { engineOf, type Json, overlapped, SAMPLE_IDS } from '../helpers';
import { checks, choosing, copySample, enterBuild, field, json, leaveBuild, notice, openPart, partName, rewrite, run, t } from './build-page';
import { button, choose, figure, history as records, pass, press, reason, region, settle, show, slide, slider } from './page';
import { isBooked } from './setup';

// 自分のエンジンを動かす（BLD-05・BLD-06、UI-08、docs/architecture.md 11.6）。値の比べ方は own-changes.test.ts で確かめる。

const T = TEXTS.ja;
const own = textFor('ja', engineOf(full('idle-1')), true);
const CHANGED = own.changes.title;
const changes = (): readonly (readonly [string, string | undefined])[] =>
  [...region(CHANGED).querySelectorAll('[data-change]')].map((each) => {
    const pressed = each.querySelector('button');
    return [each.textContent.replace(pressed?.textContent ?? '', '').trim(), pressed?.textContent];
  });
/** 操作の「戻す」の、読み上げの名前 */
const restoring = (name: string): string => own.changes.action(own.changes.restore, name);
const restoreIn = (name: string): void => press(own.changes.action(t.ownChanges.restore, name));
const values = (): HTMLElement => region('値の欄');
/** 「前と後」の行 */
const rows = (): Map<string, readonly string[]> => {
  press('前と後');
  return new Map(within(values()).getAllByRole('row').slice(1).map((row) => [...row.children].map(({ textContent }) => textContent!)).map(([name, ...rest]) => [name!, rest]));
};
const comparison = (): string => {
  press('前と後');
  return values().textContent.replace(/^値の欄値組み替え前と後振動/, '');
};
const steps = (count: number): void => {
  for (let i = 0; i < count; i += 1) press('Step ▶');
  settle();
};
/** 「作る」で、JSON を書き換えて動かす */
function make(change: (json: Json) => void): void {
  enterBuild();
  rewrite(change);
  run();
}
const isOn = (name: string): boolean => button(name).getAttribute('aria-pressed') === 'true';
const sampleName = (): string => screen.getByRole<HTMLSelectElement>('combobox', { name: /^実験/ }).selectedOptions[0]!.textContent;
/** 共有されたエンジンを開く */
function share(change: (json: Json) => void, origin: Origin = { sample: 'idle-1', settings: settingsOf('idle-1') }): void {
  const definition = full('idle-1');
  change(definition);
  const written = writtenOf({ ...origin, origin, player: createPlayer(engineOf(definition)), look: FIRST_LOOK });
  if (!written.ok) throw new Error(written.why);
  history.replaceState(null, '', `/#${written.text}`);
  fireEvent(window, new Event('hashchange'));
}

describe('写した元と違う値（UI-08、11.6）', () => {
  it('写しただけなら「なし」。定義・いまの操作・初めの値だけの 3 つで、書き方とボタンが違う', () => {
    show();
    enterBuild();
    run();
    expect(region(CHANGED).textContent).toBe('写した元と違う値: なし');
    make((now) => {
      now.cylinders[0].bore = 80;
      now.balancer.counterweight = 0.25;
      now.start.throttle = 0.5;
    });
    expect(changes()).toEqual([
      ['釣り合いおもり 25%（写した元 50%）', '「作る」で戻す'],
      ['内径 80 mm（写した元 70）', '「作る」で戻す'],
      ['絞り 50%（写した元 12.4%）', '戻す'],
    ]);
    // 操作の「戻す」は、その場で、写した元の値になる。初めの値の違いが残る
    press(restoring('絞り'));
    expect([slider('絞り').value, document.activeElement]).toEqual(['0.124', region(CHANGED)]);
    expect(changes()[2]).toEqual(['絞りの初めの値 50%（写した元 12.4%）', '「作る」で戻す']);
    expect(isOn('動かす')).toBe(true);
    // 初めの値と違う操作も、写した元と比べる
    slide('負荷', 3);
    settle();
    expect(changes()[3]).toEqual(['負荷 3 N·m（写した元 0）', '戻す']);
  });

  it('「『作る』で戻す」は、「作る」のその欄へ移る。まだ書き換えない。別の部品や JSON を見ていても（P52）', () => {
    show();
    make((now) => {
      now.cylinders[0].bore = 80;
      now.exhaust.open = 490;
      now.octane = 90;
      now.fuel = 'gasoline';
    });
    for (const [name, part, label] of [['内径', '気筒', '内径'], ['排気弁 › 開く角度', '排気弁', '開く角度'], ['オクタン価', '追加の計算', 'オクタン価']] as const) {
      const before = json;
      restoreIn(name);
      expect([isOn('作る'), partName(), document.activeElement]).toEqual([true, part, field(label)]);
      expect(before().octane).toBe(90); // JSON の欄を開いたまま出る
      leaveBuild();
    }
  });

  it('並びと燃料は、選び直す欄へ移る', () => {
    show();
    enterBuild();
    choosing('燃料', 'hydrogen');
    choosing('燃料', 'diesel');
    run();
    expect(changes()[0]).toEqual(['燃料 軽油（写した元 ガソリン）', '「作る」で戻す']);
    restoreIn('燃料');
    expect(document.activeElement).toBe(screen.getByRole('combobox', { name: '燃料' }));
  });

  it('燃料が違うと、操作は、両方の名前と値を並べ、ボタンは無い', () => {
    show();
    enterBuild();
    choosing('燃料', 'diesel');
    run();
    const list = changes();
    const { start: now } = json2();
    expect(list.slice(-3)).toEqual([
      [`噴く量 ${Number((now.amount * 100).toPrecision(7))}%（写した元は、絞り 12.4%）`, undefined],
      [`噴射の時期 ${now.advance}°（写した元は、進角 10°）`, undefined],
      ['噴射 オン（写した元は、点火 オン）', undefined],
    ]);
    expect(list.map(([text]) => text).some((text) => text.startsWith('絞りの全開の面積 無し（写した元 50 mm²）'))).toBe(true);
  });
  /** いま動かしている定義。「作る」の JSON から読む */
  function json2(): Json {
    enterBuild();
    const now = json();
    leaveBuild();
    return now;
  }

  it('ロータリーにすると、同じ名前の別のものに、どちらの形のものかを付ける', () => {
    show();
    enterBuild();
    choosing('気筒の並び', 'rotary');
    run();
    const names = changes().map(([text]) => text);
    expect(names.filter((text) => text.startsWith('釣り合いおもり')).map((text) => text.replace(/ .*/, ''))).toEqual(['釣り合いおもり（ロータリー）', '釣り合いおもり（ピストン）']);
    expect(names.filter((text) => text.startsWith('絞りの全開の面積')).map((text) => text.replace(/ .*/, ''))).toEqual(['絞りの全開の面積（ロータリー）', '絞りの全開の面積（ピストン）']);
    expect(new Set(names).size).toBe(names.length);
  });

  it('作りかけを直した後は、「『作る』で戻す」を出さない。操作の「戻す」は残る。もう一度動かすと出る', () => {
    show();
    make((now) => (now.cylinders[0].bore = 80));
    slide('負荷', 2);
    settle();
    enterBuild();
    rewrite((now) => (now.cylinders[0].bore = 81));
    leaveBuild();
    expect(changes()).toEqual([['内径 80 mm（写した元 70）', undefined], ['負荷 2 N·m（写した元 0）', '戻す']]);
    enterBuild();
    press(t.bench.undo);
    leaveBuild();
    expect(changes()[0]![1]).toBe('「作る」で戻す');
    // 書き方だけの違いは、同じもの
    enterBuild();
    const now = json();
    rewrite((each) => void Object.assign(each, JSON.parse(JSON.stringify(now))));
    leaveBuild();
    expect(changes()[0]![1]).toBe('「作る」で戻す');
  });

  it('写した元は、組み替えの値も含む。貼り付けとファイルでは替わらない', () => {
    show();
    press('組み替え');
    fireEvent.change(within(values()).getByRole('textbox', { name: 'はずみ車の慣性' }), { target: { value: '0.3' } });
    press(T.rebuild.apply);
    enterBuild();
    run();
    expect(changes()).toEqual([]);
    make((now) => {
      const { crankshaft } = full('six-1');
      now.crankshaft = crankshaft;
    });
    expect(changes()).toEqual([['はずみ車の慣性 0.05 kg·m²（写した元 0.3）', '「作る」で戻す']]);
  });

  it('まとめて進めている間は、操作の「戻す」を押せない', () => {
    show();
    make((now) => (now.start.load = 1));
    press('100 サイクル');
    expect(button(restoring('負荷')).disabled).toBe(true);
    press('■ 止める');
    expect(button(restoring('負荷')).disabled).toBe(false);
  });
});

describe('「前と後」（AD-64、BLD-06）', () => {
  const none = (name: string): string => t.ownCompare.none(name);

  it('写した元を動かしていなければ、その名前を書いて、そう言う。組み替えたものなら、そう書く', () => {
    show();
    enterBuild();
    run();
    expect(comparison()).toBe(none(T.samples['idle-1']));
    steps(3);
    expect(comparison()).toBe(none(T.samples['idle-1']));
    choose('six-1');
    press('組み替え');
    fireEvent.change(within(values()).getByRole('textbox', { name: 'はずみ車の慣性' }), { target: { value: '0.3' } });
    press(T.rebuild.apply);
    enterBuild();
    press(t.bench.copy);
    run();
    expect(comparison()).toBe(none(t.rebuilt(T.samples['six-1'])));
  });

  it('写した元を動かしていれば、排気量と、違う値を上に並べ、続けて結果を並べる', () => {
    show();
    steps(4);
    make((now) => {
      now.cylinders[0].bore = 80;
      now.name = '太い';
    });
    steps(2);
    const found = rows();
    expect([...found.keys()].slice(0, 4)).toEqual(['1 気筒の排気量', '合計の排気量', '内径', '速さが 0 になったか']);
    expect(['1 気筒の排気量', '合計の排気量', '内径', T.compare.when.name].map((name) => found.get(name))).toEqual([['250.1 cc', '326.7 cc'], ['250.1 cc', '326.7 cc'], ['70 mm', '80 mm'], ['1 サイクル目までの 60°', '1 サイクル目までの 30°']]);
    expect(within(values()).getByRole('table', { name: own.compare.title })).toBeTruthy();
    // 続けて直して動かしても、「前」は写した元のまま
    make((now) => (now.cylinders[0].bore = 90));
    expect(rows().get('内径')).toEqual(['70 mm', '90 mm']);
    expect(rows().get(T.compare.when.name)![0]).toBe('1 サイクル目までの 60°');
  });

  it('覚えるのは、写した元を動かした、最後の結果。`Reset` の直後や、操作を変えただけで離れたら、前に覚えたものを残す', () => {
    show();
    const before = (): string => rows().get(T.compare.when.name)![0]!;
    steps(4);
    choose('six-1'); // ほかへ移ると、覚える
    choose('idle-1');
    enterBuild();
    press(t.bench.copy);
    run();
    expect(before()).toBe('1 サイクル目までの 60°');
    choose('idle-1');
    steps(6);
    press('Reset');
    slide('負荷', 1);
    enterBuild();
    run();
    expect(before()).toBe('1 サイクル目までの 60°');
    choose('idle-1');
    steps(1);
    slide('負荷', 1);
    settle();
    steps(1);
    make((now) => (now.name = 'x'));
    expect(before()).toBe('1 サイクル目までの 30°');
    expect(rows().get(T.compare.controlled.name)).toEqual(['変えた', '変えていない']);
    expect(rows().get('負荷の終わりの値')).toEqual(['1 N·m', '0 N·m']);
  });

  it('別のものを写して動かすと、その写した元のものに替わる。戻せば、また出る', () => {
    show();
    steps(4);
    choose('kick-start-1');
    steps(2);
    enterBuild();
    copySample('idle-1');
    run();
    expect(rows().get(T.compare.when.name)![0]).toBe('1 サイクル目までの 60°');
    enterBuild();
    copySample('kick-start-1');
    run();
    expect(rows().get(T.compare.when.name)![0]).toBe('1 サイクル目までの 30°');
    enterBuild();
    copySample('six-1');
    run();
    expect(comparison()).toBe(none(T.samples['six-1']));
  });

  it('共有されたエンジンでも、写した元を動かしていれば並べる。開くときに離れた実験も、覚える', () => {
    show();
    steps(5);
    share((now) => (now.cylinders[0].compressionRatio = 9));
    expect(rows().get('圧縮比')).toEqual(['10', '9']);
    expect(rows().get(T.compare.when.name)).toEqual(['1 サイクル目までの 75°', T.compare.when.start]);
    share((now) => (now.cylinders[0].compressionRatio = 9), { sample: 'light-flywheel-1', settings: settingsOf('light-flywheel-1') });
    expect(comparison()).toBe(none(T.samples['light-flywheel-1']));
  });

  it('共有 URL で途中から開いた実験は、直前の記録があっても、ここで 1 区間でも動かすまで、覚えない', () => {
    show();
    const origin: Origin = { sample: 'idle-1', settings: settingsOf('idle-1') };
    const player = createPlayer(engineOf(full('idle-1')));
    player.setAnimated(false);
    for (let i = 0; i < 6; i += 1) player.step();
    const written = writtenOf({ ...origin, player, look: FIRST_LOOK });
    if (!written.ok) throw new Error(written.why);
    const openSample = (): void => {
      history.replaceState(null, '', `/#${written.text}`);
      fireEvent(window, new Event('hashchange'));
      expect(records()).toMatch(/^1\D+1/);
    };
    openSample();
    enterBuild();
    run();
    expect(comparison()).toBe(none(T.samples['idle-1']));
    openSample();
    steps(1);
    enterBuild();
    run();
    expect(rows().get(T.compare.when.name)![0]).toBe('1 サイクル目までの 30°');
  });

  it('2 気筒以上では、質量と面積が 1 気筒ぶんだと分かるように書き、質量の合計も出す', () => {
    show();
    steps(1);
    enterBuild();
    choosing('気筒の並び', '4');
    run();
    const found = rows();
    expect(found.get('1 気筒の排気量')).toEqual(['250.1 cc', '250.1 cc']);
    expect(found.get('合計の排気量')).toEqual(['250.1 cc', '1,000.6 cc']);
    expect(found.get('往復する部品の質量（合計）')).toEqual(['0.25 kg', '1 kg']);
    expect(found.has('1 気筒の往復する部品の質量')).toBe(false); // 1 気筒ぶんは同じ
    make((now) => {
      for (const each of now.cylinders) each.reciprocatingMass = 0.3;
      now.intake.area = 410;
    });
    expect(rows().get('1 気筒の往復する部品の質量')).toEqual(['0.25 kg', '0.3 kg']);
    expect(rows().get('往復する部品の質量（合計）')).toEqual(['0.25 kg', '1.2 kg']);
    expect(rows().get('1 気筒の吸気弁 › 通り道の面積')).toEqual(['400 mm²', '410 mm²']);
  });

  it('ロータリーと比べると、1 室か 1 気筒と、2 回転ぶんで書く。質量の合計は出さない', () => {
    show();
    steps(1);
    enterBuild();
    choosing('気筒の並び', 'rotary');
    run();
    const found = rows();
    expect(found.has('1 気筒の排気量')).toBe(false);
    expect(found.get('1 室か 1 気筒の排気量')![0]).toBe('250.1 cc');
    const [one, two] = ['1 室か 1 気筒の排気量', '出力軸 2 回転ぶんの排気量'].map((name) => Number.parseFloat(found.get(name)![1]!));
    expect(two! / one!).toBeCloseTo(2, 2);
    expect(found.get('ローターの質量')![0]).toBe('無し');
    expect([...found.keys()].some((name) => name.includes('（合計）'))).toBe(false);
    expect([...found.keys()].filter((name) => name.startsWith('釣り合いおもり'))).toEqual(['釣り合いおもり（ロータリー）', '釣り合いおもり（ピストン）']);
  });

  it('片方だけが計算するものは、「計算していない」。燃料が違って片方にしか無い操作の終わりの値は、変えたときだけ', () => {
    show();
    steps(1);
    make((now) => (now.octane = 90));
    expect(rows().get('ノッキング')).toEqual([t.ownCompare.omitted, T.compare.unknown]);
    enterBuild();
    openPart('全体');
    choosing('燃料', 'diesel');
    run();
    const names = (): readonly string[] => [...rows().keys()].filter((name) => name.endsWith('終わりの値'));
    expect(rows().get('噴く量の初めの値')![0]).toBe('無し');
    expect(rows().get('絞りの初めの値')![1]).toBe('無し');
    expect(names()).toEqual([]);
    slide('噴く量', 0.5);
    settle();
    expect([names(), rows().get('噴く量の終わりの値')]).toEqual([['噴く量の終わりの値'], ['無し', '50%']]);
    slide('負荷', 2);
    settle();
    expect(rows().get('負荷の終わりの値')).toEqual(['0 N·m', '2 N·m']);
  });

  it('どの 2 つの実験を写しても、行の名前が重ならず、数でない値が出ない', () => {
    show();
    choose('six-1');
    steps(1);
    for (const id of SAMPLE_IDS) {
      choose(id);
      steps(1);
    }
    for (const from of ['idle-1', 'diesel-idle-1', 'rotary-1', 'hydrogen-idle-1'] as const) {
      enterBuild();
      copySample(from);
      for (const id of SAMPLE_IDS) {
        enterBuild();
        rewrite((now) => {
          for (const key of Object.keys(now)) delete now[key];
          Object.assign(now, full(id));
        });
        run();
        press('前と後');
        const names = within(values()).getAllByRole('rowheader').map(({ textContent }) => textContent);
        expect([from, id, names.filter((each, i) => names.indexOf(each) !== i)]).toEqual([from, id, []]);
        expect(/NaN|undefined|Infinity/.test(values().textContent + region(CHANGED).textContent)).toBe(false);
        press('値');
        expect(/NaN|undefined|Infinity/.test(values().textContent)).toBe(false);
      }
    }
  });
});

describe('「組み替え」の欄（11.6）', () => {
  it('作りかけが、動いているものと同じなら、開くだけ。違えば、写してから開く。「元に戻す」で、前の作りかけに戻れる', () => {
    show();
    make((now) => (now.name = '一つ目'));
    press('組み替え');
    expect(within(values()).queryByRole('button', { name: t.ownRebuild.copy })).toBeNull();
    press(t.ownRebuild.open);
    expect([isOn('作る'), document.activeElement, notice()]).toEqual([true, region(t.modes.build), '']);
    rewrite((now) => (now.name = '二つ目'));
    leaveBuild();
    press(t.ownRebuild.copy);
    expect([isOn('作る'), document.activeElement, notice(), json().name]).toEqual([true, region(t.modes.build), t.notices.copied('一つ目'), '一つ目']);
    press(t.bench.undo);
    expect(json().name).toBe('二つ目');
    // 知らせは、入り直すと消える
    leaveBuild();
    enterBuild();
    expect(notice()).toBe('');
  });

  it('共有されたエンジンは、写してから開く。作りかけが無くても、写したものは、作りかけとして残る', () => {
    show();
    share((now) => (now.name = 'もらいもの'));
    press('組み替え');
    press(t.ownRebuild.copy);
    expect([notice(), json().name, button(t.bench.undo).disabled]).toEqual([t.notices.first('もらいもの'), 'もらいもの', true]);
    leaveBuild();
    expect(within(values()).getByRole('button', { name: t.ownRebuild.open })).toBeTruthy();
    choose('rotary-1');
    enterBuild();
    expect(json().name).toBe('もらいもの');
    // 動かすと、自分のエンジンになる
    run();
    expect([sampleName(), screen.getByRole<HTMLSelectElement>('combobox', { name: /^実験/ }).selectedOptions[0]!.closest('optgroup')!.label]).toEqual(['もらいもの', t.own]);
  });

  it('つまみを動かした後に写すと、いまの操作が、始めの値になる', () => {
    show();
    make((now) => (now.name = '一つ目'));
    enterBuild();
    rewrite((now) => (now.name = '二つ目'));
    leaveBuild();
    slide('負荷', 4);
    settle();
    press('組み替え');
    press(t.ownRebuild.copy);
    expect(json().start.load).toBe(4);
  });
});

describe('検査を通ったときの注意（BLD-05、11.6）', () => {
  const notes = (): readonly string[] => [...document.querySelectorAll(`ul[aria-label="${t.check.notes.title}"] > li`)].map(({ textContent }) => textContent);
  const C = t.check.notes;

  it('通ったときだけ出す。計算していないことは、「値」の欄と同じ文', () => {
    show();
    enterBuild();
    for (const id of ['idle-1', 'knock-1', 'belt-1', 'diesel-idle-1', 'hydrogen-idle-1', 'four-1', 'rotary-1'] as const satisfies readonly SampleId[]) {
      copySample(id);
      const [first, second, ...more] = notes();
      expect([id, first, more]).toEqual([id, C.unchecked, id === 'idle-1' ? [C.optional] : []]);
      run();
      press('値');
      expect(values().textContent.endsWith(second!)).toBe(true);
      expect(second).toMatch(/^このエンジンでは、/);
      enterBuild();
    }
    rewrite((now) => (now.start.rpm = 0));
    expect([notes(), checks().length]).toEqual([[], 1]);
  });

  it('ロータリーの、吸気口の遅れと歯車。直すと消える', () => {
    show();
    enterBuild();
    copySample('rotary-1');
    expect(notes()).toHaveLength(2);
    rewrite((now) => {
      now.rotor.eccentricity = 10;
      Object.assign(now.intake, { open: -60, close: 250 });
    });
    expect(notes().slice(2)).toEqual([C.latePort('1.25°')]);
    rewrite((now) => {
      Object.assign(now.rotor, { eccentricity: 11, compressionRatio: 5 });
      now.intake.open = 0;
    });
    expect(notes().slice(2)).toEqual([C.gear]);
    press(t.bench.undo);
    press(t.bench.undo);
    expect(notes()).toHaveLength(2);
  });

  it('英語でも出る', () => {
    show();
    press('English');
    enterBuild('en');
    expect([...document.querySelectorAll(`ul[aria-label="${BUILD_TEXTS.en.check.notes.title}"] > li`)].map(({ textContent }) => textContent)).toEqual([BUILD_TEXTS.en.check.notes.unchecked, expect.stringMatching(/^For this engine, Engine Lens does not calculate/), BUILD_TEXTS.en.check.notes.optional]);
  });
});

describe('文の置き換え（BLD-06、3bB-11）', () => {
  it('弁がピストンに当たると、「作る」でずれを変えるように書く。断面図の下に、太さの断りを出す', () => {
    show();
    enterBuild();
    rewrite((now) => {
      const json2 = overlapped(-1, 6.725317815201886);
      for (const key of Object.keys(now)) delete now[key];
      Object.assign(now, { format: 'engine-lens-engine', version: 1, ...json2 });
    });
    run();
    press('100 サイクル');
    settle();
    press('Step ▶');
    settle();
    expect(reason()).toContain('「作る」でずれを変えて');
    expect(reason()).not.toContain('組み替え');
    expect(isBooked()).toBe(false);
  });

  it('公開済みの実験に戻すと、いままでの文に戻る（SHR-05）', () => {
    show();
    make((now) => (now.name = 'x'));
    choose('idle-1');
    expect(region('標準と違う値').textContent).toBe('標準と違う値: なし');
    expect(comparison()).toBe(T.compare.none);
    press('値');
    expect(values().textContent).toContain('この実験では、');
    expect(figure()).toBeTruthy();
    expect(records()).toBe('0 / 0');
    pass(1);
  });
});
