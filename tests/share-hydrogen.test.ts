import { describe, expect, it } from 'vitest';
import { type ControlChanges, type Engine, initialState, inspect, type Lit, type State, trace } from '../src/engine';
import { advance } from '../src/engine/section';
import type { SampleId } from '../src/samples';
import { decodeShare, encodeShare, MAX_LENGTH } from '../src/share';
import { type Settings, settingsOf } from '../src/share/experiment';
import { FIRST_LOOK, TABS, WAVES } from '../src/share/look';
import { TEXTS, tellStory } from '../src/text';
import { createComparer } from '../src/ui/model/compare';
import { openText, textOf } from '../src/ui/model/opened';
import { createPlayer, type Player } from '../src/ui/model/player';
import { createRecent } from '../src/ui/model/recent';
import { createTeller } from '../src/ui/model/teller';
import { HYDROGEN, IGNITED, move, picker, PLAIN, randomNumbers, run, withState } from './helpers';
import { bits, built, checkRecord, opened, problem, rangesFor, read, start, swapped, valueOf, written } from './shared';

// 水素の実験の共有 URL（SHR-01〜06、docs/architecture.md 8.7・8.9）。ほかの実験と同じ決まりは share.test.ts で確かめる。

/** 値の場所 */
const [ANGLE, OMEGA, FUEL, FIRED, AGE, DURATION, PROGRESS, BURNED, LIT] = [1, 2, 7, 8, 9, 10, 11, 12, 13];
/** 1 つの状態の値の数 */
const COUNT = 18;
const LITS: readonly Lit[] = ['none', 'returning', 'settled'];

const stateAt = (engine: Engine, angle: number): State => run(engine, initialState(engine), (state) => state.cycle === 0 && state.angle === angle).state;
/** 途中の角度の状態だけを書いた URL。直前の記録は無い */
function textAt(sample: SampleId, changes: Partial<Settings>, state: State | number): string {
  const { settings, engine } = built(sample, changes);
  return written({ sample, settings, engine, opening: { state: typeof state === 'number' ? stateAt(engine, state) : state } });
}
/** `now` の、いくつかの場所を書き換える */
const edited = (text: string, changes: Readonly<Record<number, string>>): string =>
  text.replace(valueOf(text, 'now'), Object.entries(changes).reduce((list, [index, value]) => swapped(list, Number(index), value), valueOf(text, 'now')));
const moved = (sample: SampleId, changes: Partial<Settings>, count: number): Player => {
  const player = createPlayer(built(sample, changes).engine);
  for (let i = 0; i < count; i += 1) player.step();
  return player;
};
/** `count` 区間動かした記録の URL。直前の記録も入る */
const textFor = (sample: SampleId, changes: Partial<Settings>, count: number): string => textOf({ sample, settings: built(sample, changes).settings, player: moved(sample, changes, count), look: FIRST_LOOK })!;
/** いまの記録の、日本語の解説の全文 */
const storyOf = (player: Player): string => Object.values(tellStory(createTeller(player, createRecent(player)).story!, TEXTS.ja)).flat().join(' ');
/** 吸気中に火が付いて、ガスが戻った区間の URL と、直噴した区間の URL */
const lit = textFor('backfire-1', {}, 3);
const straight = textFor('hydrogen-idle-1', { supply: 'direct' }, 15);

describe('水素の記録の、共有 URL の往復（SHR-01・04・06）', () => {
  it('状態は 18 個。`duration` の後に、着火の進み、燃えた後のガス、印（none が 0、returning が 1、settled が 2）', () => {
    const { settings, engine } = built('backfire-1');
    const state = stateAt(engine, 45);
    const { cycle, angle, omega, time, cycleEnergy, chambers: [{ mass, energy, fuel }] } = state;
    const head = [cycle, angle, omega, time, cycleEnergy, mass, energy, fuel].join();
    const textWith = (chamber: Parameters<typeof withState>[2]): string => valueOf(written({ sample: 'backfire-1', settings, engine, opening: { state: withState(state, {}, chamber) } }), 'now');
    LITS.forEach((mark, i) => {
      expect(textWith({ burn: { age: 0.001, duration: 0.005 }, hydrogen: { burned: 1.5e-5, lit: mark } })).toBe(`${head},0,0.001,0.005,0,0.000015,${i},1,12,5,1`);
      expect(textWith({ burn: null, fuel, hydrogen: { burned: 0, lit: mark } })).toBe(`${head},0,,,0,0,${i},1,12,5,1`);
    });
    // 進みがあるのは、水素が 4% 以上あるときだけ
    const ready = stateAt(engine, 30);
    const { progress } = ready.chambers[0].autoignition!;
    expect(progress).toBeGreaterThan(0.9);
    expect(valueOf(textAt('backfire-1', {}, ready), 'now').split(',').slice(FIRED, -4)).toEqual(['0', '', '', String(progress), String(ready.chambers[0].hydrogen!.burned), '0']);
  });

  it('組み替えの値と操作は、決まった順に、見本と違うものだけを書く', () => {
    for (const [sample, set] of [
      ['hydrogen-idle-1', 'inertia:0.1,ratio:12,supply:direct,spot:600,mass:0.5,weight:0.25,shaft:0.75,from:kick,rpm:900,throttle:0.5,load:2,advance:10,spark:0'],
      ['backfire-1', 'supply:direct,spot:455.5,advance:-5'],
      ['backfire-1', 'spot:400'],
    ] as const) {
      const text = `${start(sample)}&set=${set}`;
      const shared = read(text);
      expect(encodeShare(shared)).toBe(text);
      const given = Object.fromEntries(set.split(',').map((item) => item.split(':')).map(([key, value]) => [key, key === 'from' || key === 'supply' ? value : key === 'spark' ? value === '1' : Number(value)]));
      expect(shared.settings).toEqual({ ...settingsOf(sample), ...given });
      expect(shared.engine.definition).toMatchObject({ fuel: 'hydrogen', supply: shared.settings.supply, hotSpot: shared.settings.spot });
    }
  });

  it.each<[string, SampleId, Partial<Settings>, number]>([
    ['水素のアイドル', 'hydrogen-idle-1', {}, 120],
    ['バックファイア。止まるまで', 'backfire-1', {}, 700],
    ['直噴', 'backfire-1', { supply: 'direct' }, 120],
    ['直噴で、火花を切る。次の吸気で火が付く（2cR-05）', 'backfire-1', { supply: 'direct', spark: false }, 300],
    ['直噴のキック（2cA-02）', 'hydrogen-idle-1', { supply: 'direct', from: 'kick', throttle: 1 }, 60],
    ['1 区間に何度も火が付く', 'backfire-1', { spot: 900, rpm: 100, inertia: 5 }, 60],
    ['逆転して、吸気弁がまた開いた後に火が付く（2cA-04）', 'hydrogen-idle-1', { from: 'kick', spot: 900, rpm: 100, inertia: 0.2, advance: 60, load: 0 }, 60],
    ['500 ℃。180° で、進みが 91%（2cA-05）', 'backfire-1', { spot: 500 }, 60],
  ])('%s: すべての記録が、直前の記録とできごとも含めて、ビットまで同じに戻る', (_, sample, changes, limit) => {
    const { settings, engine } = built(sample, changes);
    const player = createPlayer(engine);
    checkRecord(player, sample, settings);
    let count = 0;
    for (; count < limit; count += 1) {
      player.step();
      if (player.halt !== null) break;
      checkRecord(player, sample, settings);
    }
    expect(count).toBeGreaterThan(10);
  });

  it.each([1, 2, 3, 4])('種 %d: でたらめに組み替え、途中で操作しても、往復して同じ。長さは 2,000 文字に届かず、直前の記録が必ず入る', (seed) => {
    const random = randomNumbers(700 + seed);
    const pick = picker(random);
    const kinds = new Set<string>();
    const marks = new Set<string>();
    let longest = 0;
    // 初めの 2 つは、組み替えない
    for (let i = 0; i < 18; i += 1) {
      const sample = HYDROGEN[i % HYDROGEN.length]!;
      const changes = i < HYDROGEN.length ? {} : Object.fromEntries(rangesFor(sample).filter(() => random() < 0.3).map(([key, { min, max }]) => [key, pick(min, max)]));
      const { settings, engine } = built(sample, { ...changes, ...(i >= HYDROGEN.length ? { supply: random() < 0.5 ? 'port' : 'direct', spot: pick(450, 900), throttle: random(), advance: pick(-20, 60) } : {}) });
      const player = createPlayer(engine);
      for (let n = 0; n < 60 && player.halt === null; n += 1) {
        if (random() < 0.1) player.control([{ throttle: random() }, { load: pick(0, 20) }, { advance: pick(-20, 60) }, { spark: random() < 0.6 }][Math.floor(random() * 4)] as ControlChanges);
        else player.step();
        for (const { kind } of player.record.events) kinds.add(kind);
        marks.add(player.record.state.chambers[0].hydrogen!.lit);
        const text = checkRecord(player, sample, settings, { figure: 'section', wave: 'temperature', tab: 'vibration', cylinder: 0 });
        expect(text.includes('&last=')).toBe(player.record.position > 0);
        for (const key of ['now', 'last']) if (text.includes(`&${key}=`)) expect(valueOf(text, key).split(',')).toHaveLength(COUNT);
        longest = Math.max(longest, text.length);
      }
    }
    for (const kind of ['intake-ignition', 'injection']) expect(kinds).toContain(kind);
    expect(marks).toEqual(new Set(LITS));
    expect(longest).toBeGreaterThan(450);
    expect(longest).toBeLessThan(900);
  });

  it('範囲の端を組み合わせた 128 通りの、すべての区間の終わりが、URL から同じ値に戻る（2cA-05・2cA-06）', () => {
    let count = 0;
    for (const supply of ['port', 'direct'] as const) for (const ratio of [4, 25]) for (const spot of [200, 900]) for (const rpm of [100, 6000]) for (const throttle of [0, 1]) for (const ahead of [-20, 60]) for (const spark of [true, false]) {
      const { settings, engine } = built('hydrogen-idle-1', { supply, ratio, spot, rpm, throttle, advance: ahead, spark });
      let before = initialState(engine);
      for (let i = 0; i < 100; i += 1) {
        const result = advance(engine, before);
        if (result.type !== 'moved') break;
        const { opening } = read(written({ sample: 'hydrogen-idle-1', settings, engine, opening: { state: result.next, before } }));
        if (bits(opening.state) !== bits(result.next) || bits(opening.before!) !== bits(before)) throw new Error(`違う: ${JSON.stringify([settings, result.next])}`);
        before = result.next;
        count += 1;
      }
    }
    expect(count).toBeGreaterThan(7000);
  });

  it('どの数も、いちばん長い書き方だったとしても、2,000 文字に収まる（SHR-06）', () => {
    const LONGEST = '-1.2345678901234567e-100'; // `String()` の書く、いちばん長い形。指数は 3 桁まで
    for (const sample of HYDROGEN) {
      const values = Array.from({ length: COUNT }, () => LONGEST).join();
      const set = Object.keys(settingsOf(sample)).map((key) => `${key}:${LONGEST}`).join();
      expect(`${start(sample)}&set=${set}&now=${values}&last=${values}&fig=section&wave=temperature&tab=vibration&cyl=1`.length, sample).toBeLessThan(MAX_LENGTH);
    }
  });

  it('見え方のすべての組が、往復して同じ（SHR-03）', () => {
    for (const sample of HYDROGEN) {
      const { settings, engine, opening } = read(start(sample));
      for (const figure of ['section', 'wave', 'pv'] as const) for (const wave of WAVES) for (const tab of TABS) {
        const look = { figure, wave, tab, cylinder: 0 };
        expect(read(written({ sample, settings, engine, opening, look })).look).toEqual(look);
      }
    }
  });
});

describe('水素の、他人の作った URL の検査（SHR-02）', () => {
  it('値の数や、書き方が、燃料に合わなければ開かない。直前の記録も同じ', () => {
    // 軽油の状態も 18 個だが、そのまま開けることは無い
    const others = (['idle-1', 'knock-1', 'diesel-idle-1', 'diesel-cold-1'] as const).map((id) => [id, textFor(id, {}, 24)] as const);
    for (const text of [lit, straight]) expect(problem(text)).toBe('ok');
    for (const [id, other] of others) for (const own of [lit, straight]) {
      for (const [sample, wrong, right] of [['backfire-1', other, lit], [id, own, other]] as const) {
        expect([sample, problem(`${start(sample)}&now=${valueOf(wrong, 'now')}`)]).not.toEqual([sample, 'ok']);
        expect([sample, problem(`${start(sample)}&now=${valueOf(right, 'now')}&last=${valueOf(wrong, 'last')}`)]).not.toEqual([sample, 'ok']);
      }
    }
    const parts = valueOf(lit, 'now').split(',');
    for (const list of [parts.slice(0, -1), [...parts, '1'], [...parts.slice(0, LIT), ...parts.slice(LIT + 1)], [...parts.slice(0, PROGRESS), '', ...parts.slice(PROGRESS)]]) {
      expect(problem(`${start('backfire-1')}&now=${list.join()}`)).toBe('unreadable');
    }
  });

  it('入れ方と、熱い所の温度は、水素にだけ書ける。ある値は、範囲と書き方を調べる（8.4）', () => {
    for (const item of ['supply:direct', 'spot:650']) {
      for (const sample of [...PLAIN, ...IGNITED, ...HYDROGEN]) expect([sample, item, problem(`${start(sample)}&set=${item}`)]).toEqual([sample, item, HYDROGEN.includes(sample) ? 'ok' : 'unreadable']);
    }
    for (const sample of HYDROGEN) for (const item of ['octane:95', 'wall:50', 'amount:0.5', 'injection:0', 'layout:4', 'fuel:gasoline']) expect([sample, item, problem(`${start(sample)}&set=${item}`)]).toEqual([sample, item, 'unreadable']);
    for (const [item, expected] of [
      ['supply:port', 'unreadable'], // 見本と同じ値
      ['supply:', 'unreadable'],
      ['supply:Direct', 'unreadable'],
      ['supply:toString', 'unreadable'],
      ['supply:1', 'unreadable'],
      ['spot:600', 'unreadable'],
      ['spot:', 'unreadable'],
      ['spot:6e2', 'unreadable'],
      ['spot:199.9', 'out-of-range'],
      ['spot:200', 'ok'],
      ['spot:900', 'ok'],
      ['spot:900.1', 'out-of-range'],
      ['supply:direct,supply:direct', 'unreadable'],
      ['spot:500,supply:direct', 'ok'], // 順は問わない。書き直すと、決まった順になる
    ] as const) expect([item, problem(`${start('backfire-1')}&set=${item}`)]).toEqual([item, expected]);
    expect(encodeShare(read(`${start('backfire-1')}&set=spot:500,supply:direct`))).toBe(`${start('backfire-1')}&set=supply:direct,spot:500`);
  });

  it.each(['', '1.0', '+1', '-0', '1e3', 'NaN', 'Infinity', ' 1', '01'])('数の書き方 `%s` を、足した値のどこにあっても断る', (wrong) => {
    for (const place of [PROGRESS, BURNED, LIT]) {
      expect(problem(edited(lit, { [place]: wrong })), String(place)).toBe('unreadable');
      expect(problem(lit.replace(valueOf(lit, 'last'), swapped(valueOf(lit, 'last'), place, wrong))), String(place)).toBe('unreadable');
    }
  });

  it.each(['3', '-1', '0.5', 'none', 'returning', 'true', '1,'])('印 `%s` は、読めない URL とする', (wrong) => {
    expect(problem(edited(lit, { [LIT]: wrong }))).toBe('unreadable');
  });

  /** 設計書 8.3 の表の行ごとの、エンジンが作った状態と、1 か所だけ変えたもの。どれも、直前の記録の無い URL */
  type Row = readonly [name: string, text: () => string, changes: Readonly<Record<string, Readonly<Record<number, string>>>>];
  const flame = { [AGE]: '0.0005', [DURATION]: '0.002' };
  const rows: readonly Row[] = [
    ['燃えておらず、吸気弁が開いている', () => textAt('backfire-1', { spot: 500 }, 90), {
      '進みが 1': { [PROGRESS]: '1' }, '進みが負': { [PROGRESS]: '-1e-9' }, '進みがあるのに、水素が無い': { [FUEL]: '0' }, '進みがあるのに、水素が薄い': { [FUEL]: '1e-7' }, '進みがあるのに、燃えている': flame,
      '燃えた後のガスが負': { [BURNED]: '-1e-12' }, '燃えた後のガスが、全体より多い': { [BURNED]: '0.001' }, '燃えた後のガスが多く、空気が足りない': { [BURNED]: '0.00009' },
    }],
    ['吸気弁が開いたまま、ちょうど 180°。進みは 0 に戻さない（2cA-05）', () => textAt('backfire-1', { spot: 500 }, 180), { '点火してある': { [FIRED]: '1' }, '進みが 1': { [PROGRESS]: '1' } }],
    ['燃えておらず、吸気弁が閉じている', () => textAt('backfire-1', { spot: 500 }, 345), {
      '進みがある': { [PROGRESS]: '1e-9' }, '進みがあって、ちょうど閉じる角度': { [PROGRESS]: '1e-9', [ANGLE]: '220', [OMEGA]: '0' }, '進みがあって、ちょうど開く角度': { [PROGRESS]: '1e-9', [ANGLE]: '710', [OMEGA]: '0' },
    }],
    ['吸気中に火が付いて、燃えている', () => textAt('backfire-1', {}, 45), { '進みがある': { [PROGRESS]: '1e-9' }, '進みが 1': { [PROGRESS]: '1' }, '燃え終わる時間を過ぎている': { [AGE]: '0.01', [DURATION]: '0.01' } }],
    ['直噴した後', () => textAt('hydrogen-idle-1', { supply: 'direct' }, 300), { '進みがある': { [PROGRESS]: '1e-9' }, '水素が、噴ける量より多い': { [FUEL]: '0.0001' } }],
  ];
  it.each(rows)('%s: そのままなら開き、1 か所だけ変えると、ありえない状態として断る（8.3 の表）', (_, make, changes) => {
    const text = make();
    expect(text).not.toContain('&last=');
    expect(problem(text)).toBe('ok');
    expect(textOf(opened(text))).toBe(text);
    for (const [name, change] of Object.entries(changes)) expect(problem(edited(text, change)), name).toBe('impossible');
    // 直前の記録に書いてあっても、同じ
    const [name, change] = Object.entries(changes)[0]!;
    expect(problem(`${text}&last=${valueOf(edited(text, change), 'now')}`), name).toBe('impossible');
    // 印は、3 つともありうる
    for (const mark of ['0', '1', '2']) expect(problem(edited(text, { [LIT]: mark })), mark).toBe('ok');
  });

  it.each([1, 2, 3])('種 %d: でたらめに書き換えても、例外が出ない。読めたものは、書き直すと同じになり、動かしても解説が壊れない', (seed) => {
    const random = randomNumbers(800 + seed);
    const seen = new Map<string, number>();
    for (let i = 0; i < 1200; i += 1) {
      const full = [lit, straight][i % 2]!;
      const letters = `${full}0123456789.,:=&-+e%`;
      const at = Math.floor(random() * full.length);
      const text = full.slice(0, at) + (random() < 0.7 ? letters[Math.floor(random() * letters.length)]! : '') + full.slice(at + (random() < 0.7 ? 1 : 0));
      const result = decodeShare(text);
      const answer = result.ok ? 'ok' : result.problem;
      seen.set(answer, (seen.get(answer) ?? 0) + 1);
      if (!result.ok) continue;
      if (encodeShare(result.shared)?.split('&').sort().join() !== text.split('&').sort().join()) throw new Error(text);
      if (i % 5 !== 0) continue;
      const { player, settings } = openText(text) as Exclude<ReturnType<typeof openText>, string>;
      const recent = createRecent(player);
      const [teller, comparer] = [createTeller(player, recent), createComparer(player, settings)];
      for (let n = 0; n < 4; n += 1) {
        const said = `${Object.values(TEXTS).flatMap((words) => Object.values(tellStory(teller.story!, words)).flat()).join(' ')} ${JSON.stringify(comparer.outcome)}`;
        if (/NaN|undefined|Infinity/.test(said)) throw new Error(`${text}\n${said}`);
        player.step();
      }
    }
    for (const kind of ['ok', 'unreadable', 'impossible']) expect(seen.get(kind) ?? 0, kind).toBeGreaterThan(20);
  });
});

describe('水素の途中を開いた画面（SHR-03・SHR-04）', () => {
  it('バックファイアの区間の URL を開くと、同じ解説が出る。1 件戻って進めても、ビットまで同じ', () => {
    const player = moved('backfire-1', {}, 3);
    const { player: other, notice, settings } = opened(lit);
    expect([notice, other.latest]).toEqual([null, 1]);
    expect(storyOf(other)).toBe(storyOf(player));
    expect(storyOf(other)).toContain('7.8 mg のガスが吸気側へ戻りました（バックファイア）');
    expect(createComparer(other, settings).outcome.backfire).toMatchObject({ kind: 'returned', count: 1 });
    other.stepBack();
    expect([other.record.position, bits(other.record.state)]).toEqual([0, bits(player.recordAt(2).state)]);
    other.step();
    expect(bits(other.record.state)).toBe(bits(player.record.state));
  });

  it('195°→210°（0.0005 mg）を直前の記録に持つ URL で、「戻っていない」とも「バックファイア」とも出ない（2cR-04）', () => {
    const text = textFor('backfire-1', {}, 14);
    const { player, settings } = opened(text);
    expect(player.record.state.angle).toBe(210);
    expect(storyOf(player)).toContain('0.1 mg 未満です');
    expect(storyOf(player)).not.toMatch(/戻りませんでした|バックファイア/);
    expect(createComparer(player, settings).outcome.backfire).toEqual({ kind: 'lit', count: 1, hasReturned: true });
    player.step();
    expect(storyOf(player)).toContain('0.2 mg のガスが吸気側へ戻りました（バックファイア）');
  });

  it('弁の開閉の角度で、速さ 0 から開く側へ動き出す URL は、印がどれでも、前の吸気の火のぶんを数えない（2cR-01）', () => {
    const { settings, engine } = built('backfire-1', { spot: 200, load: 0 });
    const energyAt = (angle: number, pressure: number): number => (pressure * engine.chambers[0].shapeAt(angle).volume) / 0.35;
    // 220° では大気圧の 2 倍で、逆向きに押し戻される。710° ではほとんど真空で、正転に引かれる
    for (const [angle, mass, pressure] of [[220, 3e-4, 202_650], [710, 6e-7, 1000]] as const) for (const mark of LITS) {
      const state = withState(initialState(engine), { angle, omega: 0 }, { mass, energy: energyAt(angle, pressure), fuel: 0, hydrogen: { burned: mass, lit: mark } });
      const { player } = opened(written({ sample: 'backfire-1', settings, engine, opening: { state } }));
      expect(player.record.state.chambers[0].hydrogen!.lit).toBe(mark);
      const { returned, next } = trace(player.engine, player.record.state)!;
      expect([angle, mark, angle === 220 ? next.angle < 220 : next.angle > 710, returned, next.chambers[0].hydrogen!.lit]).toEqual([angle, mark, true, [0], 'none']);
      expect(bits(move(engine, state).next)).toBe(bits(next));
    }
  });

  it('直前の記録の、水素の値が違えば、いまの状態だけを開いて知らせる（AD-22）', () => {
    const last = valueOf(lit, 'last');
    for (const [name, list] of Object.entries({ 進み: swapped(last, PROGRESS, '0.5'), 燃えた後のガス: swapped(last, BURNED, '0.000005') })) {
      const { player, notice } = opened(lit.replace(`last=${last}`, `last=${list}`));
      expect([name, notice, player.latest]).toEqual([name, { kind: 'dropped' }, 0]);
    }
    // いまの記録の印が違っても、つながらない
    const text = lit.replace(valueOf(lit, 'now'), swapped(valueOf(lit, 'now'), LIT, '2'));
    expect([opened(text).notice, opened(text).player.latest]).toEqual([{ kind: 'dropped' }, 0]);
  });

  it('URL を開いた直後も、値の欄に出す値は、エンジンの値と同じ', () => {
    for (const text of [lit, straight]) {
      const { player } = opened(text);
      const { engine, opening: { state } } = read(text);
      expect(inspect(player.engine, player.record.state).hydrogen).toEqual(inspect(engine, state).hydrogen);
      expect(inspect(engine, state).hydrogen!.share).toBeGreaterThan(0);
    }
  });
});
