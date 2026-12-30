import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SAMPLE_IDS } from '../../src/samples';
import { FIELDS, fieldsIn, formOf, partsOf, valueOf } from '../../src/share/fields';
import { BUILD_TEXTS, nameField, namePart, TEXTS } from '../../src/text';
import { laidOut } from '../../src/ui/model/json-text';
import { full } from '../definitions';
import { area, canRun, checks, choosing, copySample, enter, enterBuild, field, fieldOrNull, goto, json, jsonText, leave, notice, openPart, partName, pick, rewrite, t, type, withDrawing, withTimers, verdict, volumes, wait, write } from './build-page';
import { button, press, region, show } from './page';

// 「作る」の欄・JSON・図・検査の対応（BLD-02〜04、docs/architecture.md 11.3〜11.5）。欄ごとに変わる図の表は own-figures.test.tsx、値の書き方は build-edit.test.ts で見る。

withTimers();
withDrawing();
const open = (): void => {
  show();
  enterBuild();
};
const contents = (): HTMLElement => region(t.contents.title);
/** 選べる部品の名前 */
const parts = (): readonly string[] => within(screen.getByRole('group', { name: t.contents.choose })).getAllByRole('button').map(({ textContent }) => textContent);
const drawing = (): string => screen.getByRole('img', { name: /^断面図/ }).innerHTML;
const timing = (): string => screen.getByRole('img', { name: /^時期の図/ }).getAttribute('aria-label')!;

describe('欄と JSON（BLD-02・03）', () => {
  it('どの実験のどの部品も、欄がすべて出る。値は、JSON に書いてあるとおり。2 つの言語で', () => {
    for (const language of ['ja', 'en'] as const) {
      const own = BUILD_TEXTS[language];
      localStorage.setItem('engine-lens-language', language);
      show();
      enterBuild(language);
      for (const id of SAMPLE_IDS) {
        fireEvent.change(pick(own.bench.source), { target: { value: id } });
        press(own.bench.copy);
        const definition = full(id);
        const form = formOf(definition);
        const seen = new Set<string>();
        for (const { key, fields } of partsOf(definition)) {
          press(namePart(own, key, form));
          expect(partName()).toBe(namePart(own, key, form));
          const group = document.getElementById('build-part')!;
          expect(group.textContent).not.toMatch(/undefined|NaN|\[object|null/);
          for (const each of fields) {
            const input = document.getElementById(`build-${each.place}`);
            if (each.optional !== undefined && definition[each.optional] === undefined) {
              expect([each.place, input]).toEqual([each.place, null]);
              continue;
            }
            seen.add(each.place);
            const label = nameField(own, each, form, each.kind === 'ids' ? 0 : null);
            expect(within(group).getByLabelText(label)).toBe(input);
            const { value } = input as HTMLInputElement;
            const written = each.kind === 'share' ? Number(value) / 100 : each.kind === 'number' ? Number(value) : value;
            if (each.place !== 'name') expect([id, each.place, each.kind === 'share' ? Number((written as number).toPrecision(12)) : written]).toEqual([id, each.place, each.kind === 'switch' ? String(valueOf(definition, each)) : valueOf(definition, each)]);
          }
        }
        expect([...seen].sort()).toEqual(fieldsIn(definition).map(({ place }) => place).sort());
      }
      cleanup();
      localStorage.clear();
    }
    expect(FIELDS.length).toBeGreaterThan(35);
  });

  it('欄で変えると、図・容積・時期の図がすぐに変わり、JSON はその値だけが変わる。JSON で変えると、欄が変わる', () => {
    open();
    const [written, before] = [jsonText(), [drawing(), volumes(), timing()]];
    expect(volumes()).toBe('排気量 250.1 cc・燃焼室 27.8 cc');
    openPart('気筒');
    type('行程', '80');
    expect([drawing() === before[0], volumes(), timing() === before[2]]).toEqual([false, '排気量 307.9 cc・燃焼室 34.2 cc', true]);
    expect(jsonText()).toBe(written.replace('"stroke": 65', '"stroke": 80'));
    openPart('吸気弁');
    type('閉じる角度', '250');
    expect(timing()).toContain('250°');
    rewrite((now) => (now.intake.close = 180));
    openPart('吸気弁');
    expect(field('閉じる角度').value).toBe('180');
    expect(timing()).toContain('180°');
  });

  it('容積の数は、形ごとに書き分ける。ロータリーに、部屋の数を掛けた値は出さない（3bB-01）', () => {
    open();
    const shown = (id: (typeof SAMPLE_IDS)[number]): string => (copySample(id), volumes());
    expect(shown('rotary-1')).toBe('1 室 125.1 cc・出力軸 2 回転ぶん 250.2 cc・いちばん小さいとき 13.9 cc');
    expect(shown('six-1')).toMatch(/^1 気筒 41\.7 cc・合計 250\.1 cc・燃焼室 4\.6 cc・点火の順 1-5-3-6-2-4$/);
    // 点火の順は、気筒の ID で書く
    rewrite((now) => now.cylinders.forEach((each: { id: string }, i: number) => (each.id = 'ABCDEF'.charAt(i))));
    expect(volumes()).toContain('点火の順 A-E-C-F-B-D');
  });

  it('JSON を手で書いた順番・空白・知らない書き方の数は、欄で変えても、ほかのところは残る', () => {
    open();
    const written = jsonText().replace('"bore": 70', '"bore"  :\t7.0e1').replace(/\n/g, '\n\n');
    write(written);
    openPart('気筒');
    expect(field('内径').value).toBe('7.0e1');
    type('行程', '66');
    expect(jsonText()).toBe(written.replace('"stroke": 65', '"stroke": 66'));
  });

  it('途中の文字は JSON に入れず、その間は動かせない。離れると、前の値に戻り、捨てたことを知らせる（3bB-14）', () => {
    open();
    openPart('気筒');
    const written = (): string => localStorage.getItem('engine-lens-draft') ?? '';
    type('内径', '80');
    const kept = written();
    for (const text of ['', '-', '8.', '8０a']) {
      type('内径', text);
      expect([field('内径').value, field('内径').getAttribute('aria-invalid'), canRun(), verdict(), written() === kept]).toEqual([text, 'true', false, t.check.unfinished, true]);
    }
    leave();
    expect([field('内径').value, field('内径').getAttribute('aria-invalid'), canRun(), notice()]).toEqual(['80', 'false', true, t.notices.dropped('内径', '80')]);
    // 打ち直せば、知らせは消える
    type('内径', '81');
    expect(notice()).toBe('');
    leave();
    expect(notice()).toBe('');
  });

  it('範囲の外の数は、そのまま書いて、欄と検査で知らせる。直すと、動かせる', () => {
    open();
    openPart('気筒');
    type('内径', '500');
    expect([json().cylinders[0].bore, canRun(), verdict()]).toEqual([500, false, 'エラー 1 件']);
    openPart('気筒');
    expect([field('内径').getAttribute('aria-invalid'), field('行程').getAttribute('aria-invalid'), checks()]).toEqual(['true', 'false', ['エラー気筒 › 内径20 以上 200 以下にしてください。']]);
    expect(region(t.figure.title).textContent).toContain(t.figure.stale);
    type('内径', '200');
    expect([canRun(), checks(), region(t.check.title).textContent.includes(t.check.clean), region(t.figure.title).textContent.includes(t.figure.stale)]).toEqual([true, [], true, false]);
  });

  it('名前は、変換が決まるまで JSON に書かない。JSON の欄でも、同じ', () => {
    open();
    const written = jsonText();
    openPart('全体');
    const input = field('名前');
    act(() => input.focus());
    enter(input, 'えんじん', 'insertCompositionText', true);
    expect([input.value, input.getAttribute('aria-invalid'), canRun(), button(t.bench.undo).disabled]).toEqual(['えんじん', 'false', false, true]);
    enter(input, '機関', 'insertCompositionText', true);
    fireEvent.compositionEnd(input);
    expect([input.value, canRun(), button(t.bench.undo).disabled]).toEqual(['機関', true, false]);
    expect(jsonText()).toBe(written.replace('標準のアイドルの写し', '機関'));
    act(() => area().focus());
    enter(area(), jsonText().replace('機関', 'きかん'), 'insertCompositionText', true);
    expect(canRun()).toBe(false);
    enter(area(), written, 'insertCompositionText', true);
    fireEvent.compositionEnd(area());
    expect([canRun(), json().name]).toEqual([true, '標準のアイドルの写し']);
    // 変換中に離れたら、残らない
    enter(area(), written.replace('写し', 'x'), 'insertCompositionText', true);
    press(t.contents.parts);
    expect([canRun(), jsonText()]).toEqual([true, written]);
  });

  it('JSON の変換を取りやめたら、書いてある改行も変えない', () => {
    localStorage.setItem('engine-lens-draft', JSON.stringify({ v: 1, turn: 1, e: 'idle-1', set: {}, text: laidOut(full('idle-1')).replaceAll('\n', '\r\n') }));
    open();
    const saved = localStorage.getItem('engine-lens-draft');
    const { value } = (press(t.contents.json), area());
    act(() => area().focus());
    enter(area(), `と${value}`, 'insertCompositionText', true);
    enter(area(), value, 'insertCompositionText', true);
    fireEvent.compositionEnd(area());
    expect([value.includes('\r'), localStorage.getItem('engine-lens-draft') === saved, button(t.bench.undo).disabled]).toEqual([false, true, true]);
    // 欄で変えても、改行は CRLF のまま
    openPart('気筒');
    type('内径', '71');
    expect(JSON.parse(localStorage.getItem('engine-lens-draft')!).text).toBe(laidOut(full('idle-1')).replaceAll('\n', '\r\n').replace('"bore": 70', '"bore": 71'));
  });
});

describe('選ぶ欄（BLD-02、AD-62、11.3）', () => {
  it('気筒を増やすと、選んだ大きさの決まりで寸法が決まる。変わった項目の名前を、並べて知らせる', () => {
    open();
    choosing('気筒の並び', '4');
    expect([volumes(), notice()]).toEqual(['1 気筒 250.1 cc・合計 1,000.6 cc・燃焼室 27.8 cc・点火の順 1-3-4-2', t.notices.changed(['気筒の ID'])]);
    press(t.bench.undo);
    choosing(t.entry.sizing.title, 'whole');
    expect(volumes()).toBe('排気量 250.1 cc・燃焼室 27.8 cc'); // 選び直しただけでは変わらない
    choosing('気筒の並び', '4');
    expect(volumes()).toContain('合計 250.1 cc');
    expect(notice()).toContain('内径、行程、コンロッドの長さ');
    expect(json().cylinders[3].bore).toBe(44.09724);
  });

  it('並びを替えて、選んでいた部品が無くなったら、「全体」になる。フォーカスは、替えた欄に残る（3bB-14）', () => {
    open();
    openPart('気筒');
    press('全体');
    choosing('気筒の並び', 'rotary');
    expect([document.activeElement, partName()]).toEqual([pick('気筒の並び'), '全体']);
    expect(parts()).toEqual(['全体', 'ローター', '出力軸', '吸気口', '排気口', '始め方と操作']);
    press('ローター');
    press(t.bench.undo);
    expect(partName()).toBe('全体');
    expect(parts()).toEqual(['全体', '気筒', 'クランク', '吸気弁', '排気弁', '追加の計算', '始め方と操作']);
  });

  it('燃料を替えると、その燃料の欄になり、足した・消した項目を知らせる。1 回で元に戻せる', () => {
    open();
    const written = jsonText();
    press(t.contents.parts);
    choosing('燃料', 'diesel');
    for (const name of ['噴射の時期', '噴く量', '壁の温度', '絞りの全開の面積']) expect(notice()).toContain(name);
    openPart('始め方と操作');
    expect([field('噴射の時期').value, field('噴く量').value, fieldOrNull('絞り')]).toEqual(['10', '30', null]);
    // 噴射の時期は、点火の進角とは別のもの。写した元の値を、横に出さない
    expect(contents().textContent).not.toContain(t.entry.origin('10°'));
    const diesel = jsonText();
    rewrite((now) => delete now.start.advance); // 書いてなくても、同じ
    openPart('始め方と操作');
    expect([field('噴射の時期').value, contents().textContent.includes(t.entry.origin('10°'))]).toEqual(['', false]);
    write(diesel);
    leave();
    press(t.bench.undo);
    press(t.bench.undo);
    press(t.bench.undo);
    expect(jsonText()).toBe(written);
    press(t.contents.parts);
    press(t.bench.redo);
    expect(json().fuel).toBe('diesel');
  });

  it('同じものを選び直しても、何も起きない', () => {
    open();
    choosing('気筒の並び', '1');
    choosing('燃料', 'gasoline');
    expect([button(t.bench.undo).disabled, notice()]).toEqual([true, '']);
  });

  it('動かせない組も選べ、わけを出す。押すと、その欄へ移る（3bB-08）', () => {
    open();
    choosing('燃料', 'diesel');
    choosing('気筒の並び', '6');
    expect([verdict(), canRun()]).toEqual(['未対応 1 件', false]);
    expect(checks()[0]).toContain('気筒が 2 つ以上のエンジンには、まだ軽油を使えません。');
    copySample('idle-1');
    openPart('追加の計算');
    for (const name of [t.entry.calculates.octane, t.entry.calculates.belt]) fireEvent.click(screen.getByRole('checkbox', { name }));
    expect([verdict(), json().octane, json().belt.slip]).toEqual(['未対応 1 件', 100, 0]);
    expect(checks()[0]).toContain('ノッキングとベルトのずれは、まだ一緒に計算できません。');
    press(t.contents.parts);
    fireEvent.click(screen.getByRole('checkbox', { name: t.entry.calculates.octane }));
    expect([canRun(), json().octane, json().belt]).toEqual([true, undefined, { slip: 0, lift: full('belt-1').belt.lift }]);
  });

  it('2 気筒以上の、始め方とバランサー軸は、押せない。違う値を JSON に書いたら、直せる', () => {
    open();
    copySample('twin-1');
    openPart('クランク');
    expect([field('バランサー軸').disabled, contents().textContent.includes(TEXTS.ja.rebuild.singleOnly)]).toEqual([true, true]);
    openPart('始め方と操作');
    expect(pick('始め方').disabled).toBe(true);
    rewrite((now) => {
      now.balancer.shaft = 0.5;
      now.start.from = 'kick';
    });
    expect(verdict()).toBe('未対応 2 件');
    openPart('クランク');
    expect(field('バランサー軸').disabled).toBe(false);
    type('バランサー軸', '0');
    openPart('始め方と操作');
    choosing('始め方', 'running');
    expect(canRun()).toBe(true);
  });

  it('増えた気筒の ID には、写した元が無いので、そのことは書かない。変えた ID には書く', () => {
    open();
    choosing('気筒の並び', '4');
    openPart('気筒');
    expect([field('4 番の ID').value, contents().textContent.includes(t.entry.origin(t.nothing))]).toEqual(['4', false]);
    type('1 番の ID', '前');
    expect(contents().textContent).toContain(t.entry.origin('1'));
  });

  it('始める所の名前は、形で変わる: 吸気の上死点・排気の初め・吸気の始まり（9.3・10.6）', () => {
    open();
    const { fromChoices, fromExhaust, fromIntake } = TEXTS.ja.settings;
    const names = (['idle-1', 'belt-1', 'rotary-1'] as const).map((sample) => {
      copySample(sample);
      openPart('始め方と操作');
      return [...pick('始め方').options].find(({ value }) => value === 'running')!.textContent;
    });
    expect(names).toEqual([fromChoices.running, fromExhaust, fromIntake]);
  });

  it('気筒で値が違えば、そう書く。欄で変えると、そろう。ID は 1 つずつ', () => {
    open();
    copySample('twin-1');
    rewrite((now) => (now.cylinders[1].bore = 50));
    openPart('気筒');
    expect([contents().textContent.includes(t.entry.uneven), verdict()]).toEqual([true, '未対応 1 件']);
    const { value } = field('内径');
    type('内径', '56');
    type('内径', value); // 1 番の気筒と同じ値でも、書けば、そろう
    expect([contents().textContent.includes(t.entry.uneven), canRun()]).toEqual([false, true]);
    type('2 番の ID', '1');
    expect([checks()[0]!.includes('"1" という気筒が 2 つあります'), field('1 番の ID').getAttribute('aria-invalid'), field('2 番の ID').getAttribute('aria-invalid')]).toEqual([true, 'false', 'true']);
    type('2 番の ID', '後ろ');
    expect(json().cylinders.map(({ id }: { id: string }) => id)).toEqual(['1', '後ろ']);
  });
});

describe('写した元と「戻す」（UI-08、3bB-03）', () => {
  it('違う値の横に、写した元の値と「戻す」を出す。押すと、その欄へ移り、戻した値を読み上げる', () => {
    open();
    openPart('始め方と操作');
    expect(contents().textContent).not.toContain(t.entry.restore);
    type('絞り', '50');
    expect([json().start.throttle, (openPart('始め方と操作'), contents().textContent.includes(t.entry.origin('12.4%')))]).toEqual([0.5, true]);
    press(t.entry.restoreOf('絞り', '12.4%'));
    expect([json().start.throttle, notice()]).toEqual([0.124, t.notices.restored('絞り', '12.4%')]);
    openPart('始め方と操作');
    type('絞り', '50');
    press(t.entry.restoreOf('絞り', '12.4%'));
    expect([document.activeElement, field('絞り').value, contents().textContent.includes(t.entry.restore)]).toEqual([field('絞り'), '12.4', false]);
  });

  it('写した元に無い計算は、「戻す」で消える。写した元にあったものは、まるごと戻る', () => {
    open();
    openPart('追加の計算');
    const box = (name: string): HTMLInputElement => screen.getByRole<HTMLInputElement>('checkbox', { name });
    fireEvent.click(box(t.entry.calculates.octane));
    type('オクタン価', '88');
    press(t.entry.restoreOf('オクタン価', t.nothing));
    expect([document.activeElement, box(t.entry.calculates.octane).checked, notice()]).toEqual([box(t.entry.calculates.octane), false, t.notices.removed('オクタン価')]);
    copySample('belt-1');
    openPart('追加の計算');
    fireEvent.click(box(t.entry.calculates.belt));
    expect(fieldOrNull('ベルトのずれ')).toBeNull();
    const { slip, lift } = full('belt-1').belt;
    expect(contents().textContent).toContain(t.entry.origin(t.entry.list([`ベルトのずれ ${slip}`, `弁の揚程 ${lift}`])));
    press(t.entry.restoreOf('ベルトのずれ', t.entry.list([`ベルトのずれ ${slip}`, `弁の揚程 ${lift}`])));
    expect([document.activeElement, field('ベルトのずれ').value, field('弁の揚程').value]).toEqual([field('ベルトのずれ'), String(slip), String(lift)]);
  });

  it('6 気筒の長い数も、7 桁で見せ、押せば元の数そのものに戻る', () => {
    open();
    copySample('six-1');
    const written = jsonText();
    openPart('気筒');
    type('内径', '40');
    press(t.entry.restoreOf('内径', String(Number(full('six-1').cylinders[0].bore.toPrecision(7)))));
    expect(jsonText()).toBe(written);
  });

  it('燃料と並びと名前には、「戻す」を出さない。燃料と並びは、写した元の値を書く', () => {
    open();
    choosing('気筒の並び', 'rotary');
    choosing('燃料', 'hydrogen');
    expect(contents().textContent).toContain(t.entry.origin(TEXTS.ja.settings.layouts['1']));
    expect(contents().textContent).toContain(t.entry.origin('ガソリン'));
    expect(within(contents()).queryByRole('button', { name: /^戻す/ })).toBeNull();
  });
});

describe('検査の欄と、4 つの状態（BLD-04、3bB-07、11.4）', () => {
  it('JSON として読めない: 欄は押せず、行と桁を出す。押すと、その文字へ移る', () => {
    open();
    const written = jsonText();
    write(written.replace('"bore": 70', '"bore": 7O'));
    expect([verdict(), checks()]).toEqual(['エラー 1 件', [`エラー${t.check.at(8, 16)}${t.check.syntax}`]]);
    expect(area().getAttribute('aria-invalid')).toBe('true');
    press(t.contents.parts);
    expect([partName(), contents().textContent.includes(t.entry.broken), region(t.figure.title).textContent.includes(t.figure.stale)]).toEqual([null, true, true]);
    goto(0);
    expect([document.activeElement, area().value.slice(area().selectionStart, area().selectionStart + 1), area().selectionStart]).toEqual([area(), 'O', written.indexOf('"bore": 7') + 9]);
    press(t.contents.parts);
    press(t.entry.openJson);
    expect([document.activeElement, area().value[area().selectionStart]]).toEqual([area(), 'O']);
  });

  it('全体がオブジェクトでない: 欄は押せず、わけを出す（3bR-01）', () => {
    open();
    for (const text of ['null', '[]', '3', '"a"', 'true']) {
      write(text);
      press(t.contents.parts);
      expect([text, partName(), contents().textContent.includes(t.entry.broken), checks().length, canRun()]).toEqual([text, null, true, 1, false]);
      goto(0);
      expect(document.activeElement).toBe(area());
    }
  });

  it('部品の形が違う: 読める部品だけを出し、「気筒の並び」と燃料は「選んでください」。選ぶと、部品を作る', () => {
    open();
    // 燃料は、選べば直るとき（吸気か始め方が壊れているとき）だけ、「選んでください」
    const cases: readonly (readonly [string, (now: Record<string, unknown>) => void])[] = [
      ['空の気筒', (now) => (now.cylinders = [])],
      ['7 個の気筒', (now) => (now.cylinders = Array.from({ length: 7 }, (_, i) => ({ ...full('idle-1').cylinders[0], id: String(i) })))],
      ['気筒が無い', (now) => delete now.cylinders],
      ['気筒が文字', (now) => (now.cylinders = 'x')],
      ['両方', (now) => (now.rotor = full('rotary-1').rotor)],
      ['排気が数', (now) => (now.exhaust = 3)],
      ['釣り合いが無い', (now) => delete now.balancer],
      ['吸気が無い', (now) => delete now.intake],
      ['始め方が配列', (now) => (now.start = [])],
    ];
    for (const [name, change] of cases) {
      copySample('idle-1');
      rewrite(change);
      press(t.contents.parts);
      press('全体');
      const layout = pick('気筒の並び');
      expect([name, layout.selectedOptions[0]!.textContent, layout.getAttribute('aria-invalid'), pick('燃料').selectedOptions[0]!.textContent, canRun()]).toEqual([name, t.entry.choose, 'true', /吸気|始め方/.test(name) ? t.entry.choose : 'ガソリン', false]);
      choosing('気筒の並び', '1');
      expect([name, canRun(), pick('気筒の並び').value, pick('燃料').value]).toEqual([name, true, '1', 'gasoline']);
    }
    copySample('idle-1');
    rewrite((now) => delete now.start);
    press(t.contents.parts);
    choosing('燃料', 'gasoline');
    expect([canRun(), json().start]).toEqual([true, full('idle-1').start]);
  });

  it('値の誤り: 書けない値は、その文字のまま欄に出し、赤い枠を付ける。知らない燃料なら、ガソリンの欄を出す', () => {
    open();
    rewrite((now) => {
      now.fuel = 'coal';
      now.cylinders[0].bore = '70';
      now.start.spark = 1;
      now.start.throttle = null;
    });
    expect(verdict()).toBe('エラー 4 件');
    press(t.contents.parts);
    expect([pick('燃料').selectedOptions[0]!.textContent, pick('燃料').getAttribute('aria-invalid')]).toEqual(['"coal"', 'true']);
    openPart('気筒');
    expect([field('内径').value, field('内径').getAttribute('aria-invalid')]).toEqual(['"70"', 'true']);
    openPart('始め方と操作');
    expect([field('絞り').value, pick('点火').selectedOptions[0]!.textContent, pick('点火').getAttribute('aria-invalid')]).toEqual(['null', '1', 'true']);
  });

  it('1 度も通っていなければ、図を出さない。通れば出し、その後に誤っても、最後の形を残す', () => {
    localStorage.setItem('engine-lens-draft', JSON.stringify({ v: 1, turn: 1, e: 'idle-1', set: {}, text: '{ "name": "x" }' }));
    open();
    expect([region(t.figure.title).textContent, screen.queryByRole('img', { name: /^断面図/ })]).toEqual([`${t.figure.title}${t.figure.none}`, null]);
    copySample('rotary-1');
    expect(screen.getByRole('img', { name: /^断面図/ })).toBeDefined();
    const shown = volumes();
    write('{');
    expect([volumes(), region(t.figure.title).textContent.includes(t.figure.stale)]).toEqual([shown, true]);
    // 断面図も、時期の図も、薄くする
    const faint = (): number => region(t.figure.title).querySelectorAll('.opacity-45').length;
    expect(faint()).toBe(2);
    press(t.bench.undo);
    expect(faint()).toBe(0);
  });

  it('形式と版が誤っていれば、JSON のその行へ移る。欄では、見せるだけ', () => {
    open();
    rewrite((now) => Object.assign(now, { format: 'other', version: 9 }));
    press(t.contents.parts);
    expect(contents().textContent).toContain(t.entry.formats('other', '9'));
    goto(0);
    expect([document.activeElement, area().value.slice(area().selectionStart, area().selectionEnd)]).toEqual([area(), '"other"']);
  });

  it('知らせは 50 件まで。残りは数だけ', () => {
    open();
    rewrite((now) => {
      for (let i = 0; i < 61; i += 1) now[`x${i}`] = i;
    });
    expect([verdict(), checks().length, checks().at(-1)]).toEqual(['エラー 61 件', 51, t.check.more(11)]);
  });
});

describe('検査の結果から、その場所へ（BLD-04、3bB-14）', () => {
  it('欄のあるものは、部品を開いて欄へ。気筒の ID は、その気筒のもの', () => {
    open();
    copySample('twin-1');
    rewrite((now) => {
      now.exhaust.open = 1;
      now.cylinders[1].id = '';
    });
    openPart('全体');
    const at = (text: string): void => goto(checks().findIndex((each) => each.includes(text)));
    at('排気弁 › 開く角度');
    expect([partName(), document.activeElement?.id]).toEqual(['排気弁', 'build-exhaust.open']);
    at('2 番の ID');
    expect([partName(), document.activeElement]).toEqual(['気筒', field('2 番の ID')]);
    type('2 番の ID', '2');
    expect(document.activeElement).toBe(field('2 番の ID')); // 直して結果が消えても、欄に残る
  });

  it('欄に無いものは、JSON のその行へ。無い項目は、それを書く部品へ。全部が無ければ、選ばずに初めへ', () => {
    open();
    rewrite((now) => {
      now.extra = 5;
      delete now.cylinders[0].rod;
      delete now.crankshaft;
    });
    const at = (text: string): string => {
      goto(checks().findIndex((each) => each.includes(text)));
      return area().value.slice(area().selectionStart, area().selectionEnd);
    };
    expect(at('extra')).toBe('5');
    expect(document.activeElement).toBe(area());
    expect(at('クランク')).toBe('');
    // 気筒の部品は出ているので、無い項目も、欄へ移る
    goto(checks().findIndex((each) => each.includes('コンロッド')));
    expect(document.activeElement).toBe(field('コンロッドの長さ'));
    expect(field('コンロッドの長さ').value).toBe('');
    type('コンロッドの長さ', '120');
    expect(json().cylinders[0].rod).toBe(120);
  });

  it('CRLF と BOM のある作りかけでも、欄の中の、その文字へ移る', () => {
    localStorage.setItem('engine-lens-draft', JSON.stringify({ v: 1, turn: 1, e: 'idle-1', set: {}, text: '\uFEFF{\r\n  "name": "A",\r\n  "version": x\r\n}' }));
    open();
    goto(0);
    expect([checks()[0]!.includes(t.check.at(3, 14)), area().value.includes('\r'), area().value[area().selectionStart]]).toEqual([true, false, 'x']);
  });
});

describe('大きさの上限（BLD-09、3bB-16）', () => {
  it('打っているうちに 16 KB を超えたら、文字は残し、検査をせずに知らせる。貼り付けなら、作りかけは変えない', () => {
    open();
    const written = jsonText();
    const large = written.replace('標準のアイドルの写し', 'あ'.repeat(6000));
    act(() => area().focus());
    enter(area(), large, 'insertFromPaste');
    expect([area().value === written, notice().includes('16 KB'), button(t.bench.undo).disabled]).toEqual([true, true, true]);
    enter(area(), large, 'insertText');
    expect([area().value === large, checks()[0]!.includes('大きすぎます'), canRun()]).toEqual([true, true, false]);
    // もう超えているものでも、貼って小さくなるなら、受け付ける
    enter(area(), written, 'insertFromPaste');
    expect([area().value === written, canRun()]).toEqual([true, true]);
  });
});

it('検査の結果の数は、入力が 1 秒止まってから、1 回だけ読み上げる（BLD-10）', () => {
  open();
  wait(1000);
  const heard = (): string => region(t.modes.build).querySelector('[role="status"]')!.textContent;
  expect(heard()).toBe(t.check.ok);
  openPart('気筒');
  for (const text of ['7', '70', '700', '7000']) {
    type('内径', text);
    wait(300);
    expect(heard()).toBe(t.check.ok);
  }
  wait(700);
  expect(heard()).toBe('エラー 1 件');
});
